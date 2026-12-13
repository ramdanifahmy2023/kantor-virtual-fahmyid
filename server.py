#!/usr/bin/env python3
"""Kantor FahmyID: pantau bot Orca. Jalankan: python3 server.py  |  uji: python3 server.py --uji"""
import hashlib
import hmac
import json
import secrets
import subprocess
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 8765
HARI = 86400_000
KONTEN = ("Aldi", "Azra", "Wahyu", "Repliz", "omen")
HOST_PUBLIK = "virtual.fahra.my.id"  # lewat Cloudflare Tunnel: wajib PIN
AKSES = Path.home() / ".config" / "kantor-virtual" / "akses.json"  # di luar repo, mode 600
GAGAL_MAKS, GAGAL_JEDA = 5, 600  # 5 salah dalam 10 menit = terkunci sementara


def muat_akses():
    if not AKSES.exists():
        AKSES.parent.mkdir(parents=True, exist_ok=True)
        AKSES.write_text(json.dumps({"pin": f"{secrets.randbelow(1000000):06d}", "rahasia": secrets.token_hex(32)}))
        AKSES.chmod(0o600)
    return json.loads(AKSES.read_text())


akses = muat_akses()
TOKEN_SESI = hmac.new(akses["rahasia"].encode(), b"sesi-kantor", hashlib.sha256).hexdigest()
gagal_masuk = []
kunci_masuk = threading.Lock()


def cek_pin(pin):
    """True: benar. False: salah. None: terkunci sementara karena terlalu sering salah."""
    sekarang = time.time()
    with kunci_masuk:
        gagal_masuk[:] = [t for t in gagal_masuk if sekarang - t < GAGAL_JEDA]
        if len(gagal_masuk) >= GAGAL_MAKS:
            return None
        if hmac.compare_digest(pin.encode(), akses["pin"].encode()):
            gagal_masuk.clear()
            return True
        gagal_masuk.append(sekarang)
        return False


def halaman_masuk(pesan=""):
    galat = f'<p class="galat">{pesan}</p>' if pesan else ""
    return f"""<!DOCTYPE html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Masuk · Kantor FahmyID</title>
<style>body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#081F38;font:16px system-ui,sans-serif;color:#10243A}}
form{{background:#fff;padding:28px;border-radius:16px;width:min(92vw,320px);box-shadow:0 10px 30px #0006;border-top:4px solid #E5B423}}
h1{{font-size:20px;margin:0 0 4px;color:#0F345B}}p{{margin:0 0 16px;color:#4A5B6E;font-size:14px}}
input{{width:100%;box-sizing:border-box;font:inherit;font-size:22px;letter-spacing:.3em;text-align:center;padding:10px;border:1px solid #D8DFE7;border-radius:10px}}
button{{margin-top:12px;width:100%;min-height:44px;border:0;border-radius:10px;background:#0F345B;color:#fff;font:600 15px system-ui,sans-serif;cursor:pointer}}
.galat{{color:#B02E25;font-weight:600}}</style></head><body>
<form method="post" action="/masuk"><h1>Kantor FahmyID</h1><p>Masukkan PIN untuk melihat status bot.</p>{galat}
<input name="pin" inputmode="numeric" autocomplete="one-time-code" autofocus required aria-label="PIN"><button>Masuk</button></form></body></html>""".encode()


def tim(nama):
    if "Nebula" in nama or nama == "Fahra":
        return "nebula"
    return "konten" if nama.startswith(KONTEN) else "sistem"


def rangkum(bots, agents, automations, runs, sekarang):
    hasil = []
    for b in bots:
        nama = b["name"]
        milik = [a for a in agents if a.get("workspace") == nama]
        terbaru = max(milik, key=lambda a: a.get("updatedAt") or 0, default={})
        status = {a.get("state") for a in milik}
        run = max((r for r in runs if r.get("workspaceDisplayName") == nama),
                  key=lambda r: r.get("createdAt") or 0, default={})
        pesan = (terbaru.get("lastAssistantMessage") or "").strip()
        umur = sekarang - (terbaru.get("updatedAt") or 0)
        catatan = ""
        if "working" in status:
            keadaan = "kerja"
        elif status & {"blocked", "waiting"}:
            keadaan = "boss"
        elif "failed" in str(run.get("status")) and sekarang - (run.get("createdAt") or 0) < HARI:
            keadaan, catatan = "gagal", run.get("error") or "Jadwal terakhir gagal."
        elif pesan.endswith("?") and umur < HARI and not (pesan.startswith("Halo") and len(pesan) < 200):
            # Sapaan pembuka ("Halo, mau mulai dari mana?") bukan pekerjaan yang mandek.
            keadaan = "boss"
        elif b.get("paused"):
            keadaan = "jeda"
        else:
            keadaan = "selesai"
        jadwal = [a for a in automations
                  if a.get("enabled") and (a.get("bot") or {}).get("botId") == b["id"] and a.get("nextRunAt")]
        berikut = min(jadwal, key=lambda a: a["nextRunAt"], default=None)
        hasil.append({
            "id": b["id"], "nama": nama, "tim": tim(nama), "keadaan": keadaan, "catatan": catatan,
            "tugas": terbaru.get("title") or "", "pesan": pesan[-1200:], "diperbarui": terbaru.get("updatedAt"),
            "berikut": berikut and {"nama": berikut["name"], "pada": berikut["nextRunAt"]},
        })
    return hasil


def orca(*perintah, kunci):
    out = subprocess.run(["orca", *perintah, "--json"], capture_output=True, text=True, timeout=10, check=True).stdout
    data = json.loads(out)
    if not data.get("ok", True):
        raise RuntimeError(data.get("error", {}).get("message", "orca gagal"))
    return data["result"][kunci]


def ambil():
    with ThreadPoolExecutor(4) as p:
        tugas = [p.submit(orca, *c, kunci=k) for c, k in (
            (("bot", "list"), "bots"), (("agent", "list"), "agents"),
            (("automations", "list"), "automations"), (("automations", "runs", "--limit", "100"), "runs"))]
        bots, agents, automations, runs = [t.result() for t in tugas]
    sekarang = int(time.time() * 1000)
    return {"pada": sekarang, "bots": rangkum(bots, agents, automations, runs, sekarang)}


kunci_cache = threading.Lock()
cache = {"pada": 0, "isi": None}


# Path "/kantor.js" dihindari: Cloudflare Tunnel (zona fahra.my.id) memblokir semua path berekstensi
# .js sebelum sampai ke origin ini (terverifikasi: path sama tanpa ekstensi .js selalu lolos).
KUOTA = Path.home() / ".config" / "kantor-virtual" / "kuota.json"


def baca_kuota(berkas=KUOTA):
    """Sisa kuota model dari berkas yang diisi manual. Tanpa berkas atau isi rusak: daftar kosong, tidak pernah angka karangan."""
    try:
        mentah = json.loads(Path(berkas).read_text())
        model = []
        for m in mentah.get("model", [])[:8]:
            sisa = m.get("sisa")
            if isinstance(m.get("nama"), str) and isinstance(sisa, (int, float)) and not isinstance(sisa, bool) and 0 <= sisa <= 100:
                reset = m.get("reset") if isinstance(m.get("reset"), str) else None
                model.append({"nama": m["nama"][:30], "sisa": round(sisa), "reset": reset})
        pada = mentah.get("diperbarui") if isinstance(mentah.get("diperbarui"), str) else None
        return {"model": model, "diperbarui": pada}
    except (OSError, ValueError, AttributeError):
        return {"model": [], "diperbarui": None}


STATIS = {"/": ("index.html", "text/html"), "/kantor-app": ("kantor.js", "text/javascript"),
          "/logo.png": ("logo.png", "image/png")}


class Halaman(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # perlu Content-Length yang benar supaya proxy (Cloudflare Tunnel) bisa membaca body

    def kirim(self, kode, jenis, isi):
        self.send_response(kode)
        self.send_header("Content-Type", jenis if jenis.startswith("image/") else jenis + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(isi)))
        self.send_header("Connection", "close")  # tutup tiap koneksi: hindari proxy memakai ulang koneksi yang bermasalah
        self.close_connection = True
        self.end_headers()
        self.wfile.write(isi)

    HOST_DIIZINKAN = (f"127.0.0.1:{PORT}", f"localhost:{PORT}", "virtual.fahra.my.id")

    def sudah_masuk(self):
        for bagian in self.headers.get("Cookie", "").split(";"):
            nama, _, nilai = bagian.strip().partition("=")
            if nama == "kv_sesi" and hmac.compare_digest(nilai.encode(), TOKEN_SESI.encode()):
                return True
        return False

    def do_POST(self):
        if self.headers.get("Host") != HOST_PUBLIK or self.path != "/masuk":
            return self.kirim(404, "text/plain", b"tidak ada")
        panjang = self.headers.get("Content-Length", "0")
        form = urllib.parse.parse_qs(self.rfile.read(int(panjang) if panjang.isdigit() and int(panjang) < 1024 else 0).decode("utf-8", "replace"))
        hasil = cek_pin(((form.get("pin") or [""])[0]).strip())
        if hasil is None:
            return self.kirim(429, "text/html", halaman_masuk("Terlalu sering salah. Tunggu 10 menit lalu coba lagi."))
        if not hasil:
            return self.kirim(401, "text/html", halaman_masuk("PIN salah."))
        self.send_response(303)
        self.send_header("Location", "/")
        self.send_header("Set-Cookie", f"kv_sesi={TOKEN_SESI}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict")
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.close_connection = True
        self.end_headers()

    def do_GET(self):
        # Tolak Host asing supaya situs lain tidak bisa membaca pesan bot lewat DNS rebinding.
        # virtual.fahra.my.id diizinkan: hostname tunnel Cloudflare resmi untuk dashboard ini.
        if self.headers.get("Host") not in self.HOST_DIIZINKAN:
            return self.kirim(403, "text/plain", b"ditolak")
        # Akses dari internet (lewat tunnel) wajib PIN. Akses dari Mac ini (127.0.0.1) tetap bebas.
        if self.headers.get("Host") == HOST_PUBLIK and not self.sudah_masuk():
            if self.path == "/":
                return self.kirim(200, "text/html", halaman_masuk())
            return self.kirim(401, "text/plain", b"masuk dulu")
        if self.path in STATIS:
            berkas, jenis = STATIS[self.path]
            return self.kirim(200, jenis, (Path(__file__).parent / berkas).read_bytes())
        if self.path == "/api/kuota":
            return self.kirim(200, "application/json", json.dumps(baca_kuota()).encode())
        if self.path != "/api/state":
            return self.kirim(404, "text/plain", b"tidak ada")
        try:
            with kunci_cache:
                if time.time() - cache["pada"] > 4:
                    try:
                        cache.update(isi=ambil())
                    except Exception as e:
                        # Orca sedang lambat: pakai data terakhir yang berhasil, dan coba lagi setelah 4 detik.
                        print("gagal membaca Orca:", e, file=sys.stderr)
                        if cache["isi"] is None:
                            raise
                    cache["pada"] = time.time()
                isi = cache["isi"]
            self.kirim(200, "application/json", json.dumps(isi).encode())
        except Exception:
            self.kirim(503, "application/json", json.dumps({"galat": "Orca tidak terbaca. Pastikan Orca terbuka."}).encode())

    def log_message(self, *a):
        pass


def uji_kuota():
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        b = Path(d) / "k.json"
        assert baca_kuota(b) == {"model": [], "diperbarui": None}  # tanpa berkas: kosong
        b.write_text(json.dumps({"diperbarui": "2026-12-13T10:00:00+07:00", "model": [
            {"nama": "Claude", "sisa": 62.4, "reset": "2026-12-13T14:00:00+07:00"},
            {"nama": "Rusak", "sisa": 140}, {"nama": 5, "sisa": 10}, {"nama": "Benar", "sisa": True}]}))
        h = baca_kuota(b)
        assert [m["nama"] for m in h["model"]] == ["Claude"] and h["model"][0]["sisa"] == 62  # yang tidak valid dibuang
        b.write_text("bukan json")
        assert baca_kuota(b)["model"] == []


def uji():
    uji_kuota()
    t = 10 * HARI
    bot = {"id": "1", "name": "Oji Operasional Nebula"}
    def satu(agents=(), runs=(), b=bot):
        return rangkum([b], list(agents), [], list(runs), t)[0]
    a = {"kind": "chat", "workspace": bot["name"], "state": "done", "updatedAt": t - 10, "lastAssistantMessage": "Beres."}
    gagal = {"workspaceDisplayName": bot["name"], "status": "dispatch_failed", "createdAt": t - 100, "error": "limit"}
    assert satu()["keadaan"] == "selesai" and satu()["tim"] == "nebula"
    assert satu([a])["keadaan"] == "selesai"
    assert satu([{**a, "state": "working"}], [gagal])["keadaan"] == "kerja"
    assert satu([{**a, "state": "blocked"}])["keadaan"] == "boss"
    assert satu([{**a, "kind": "terminal", "state": "working"}])["keadaan"] == "kerja"
    assert satu([{**a, "lastAssistantMessage": "Lanjut?"}])["keadaan"] == "boss"
    assert satu([{**a, "lastAssistantMessage": "Halo! Riset apa dulu?"}])["keadaan"] == "selesai"
    assert satu([{**a, "lastAssistantMessage": "Lanjut?", "updatedAt": t - 2 * HARI}])["keadaan"] == "selesai"
    assert satu([a], [gagal])["catatan"] == "limit"
    assert satu([a], [gagal, {**gagal, "status": "completed", "createdAt": t - 5}])["keadaan"] == "selesai"
    assert satu(b={**bot, "paused": True})["keadaan"] == "jeda"
    assert tim("Aldi Meta Ads") == "konten" and tim("Tracsh") == "sistem"
    gagal_masuk.clear()
    assert cek_pin(akses["pin"]) is True
    assert cek_pin("salah-pin") is False
    gagal_masuk.clear()
    assert [cek_pin("salah-pin") for _ in range(GAGAL_MAKS)] == [False] * GAGAL_MAKS
    assert cek_pin(akses["pin"]) is None  # terkunci walau PIN benar
    gagal_masuk.clear()
    print("uji lulus")


if __name__ == "__main__":
    if "--uji" in sys.argv:
        uji()
    else:
        print(f"Kantor FahmyID: http://127.0.0.1:{PORT}")
        ThreadingHTTPServer(("127.0.0.1", PORT), Halaman).serve_forever()
