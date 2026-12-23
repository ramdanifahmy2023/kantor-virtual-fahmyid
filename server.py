#!/usr/bin/env python3
"""Kantor FahmyID: pantau bot Orca. Jalankan: python3 server.py  |  uji: python3 server.py --uji"""
import hashlib
from contextlib import closing
from datetime import datetime, timedelta, timezone
import hmac
import json
import secrets
import select
import subprocess
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPSConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 8765
OPENCLAW = Path.home() / ".openclaw" / "bin" / "openclaw"
SAFIRA_ID = "openclaw-safira"
ORCA_REMOTE_ENVIRONMENTS = ("meizura",)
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
        pemilik = max((a for a in milik if a.get("_worker")),
                      key=lambda a: a["_worker"]["updatedAt"], default=None)
        sumber = (pemilik or terbaru).get("_sumber")
        if pemilik:
            terbaru = pemilik["_worker"]
        status = {a.get("state") for a in milik}
        run = max((r for r in runs if r.get("workspaceDisplayName") == nama),
                  key=lambda r: r.get("createdAt") or 0, default={})
        pesan = (terbaru.get("lastAssistantMessage") or "").strip()
        umur = sekarang - (terbaru.get("updatedAt") or 0)
        catatan = ""
        if pemilik or "working" in status:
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
            "sumber": sumber,
            "berikut": berikut and {"nama": berikut["name"], "pada": berikut["nextRunAt"]},
        })
    return hasil


def orca(*perintah, kunci, batas=10):
    out = subprocess.run(["orca", *perintah, "--json"], capture_output=True, text=True, timeout=batas, check=True).stdout
    data = json.loads(out)
    if not data.get("ok", True):
        raise RuntimeError(data.get("error", {}).get("message", "orca gagal"))
    return data["result"][kunci]


def baca_agen(*lingkungan, batas=10):
    agen = orca("agent", "list", *lingkungan, kunci="agents", batas=batas)
    per_pane = {a["paneKey"]: a for a in agen if a.get("paneKey")}
    if not per_pane:
        return agen
    # agent list tidak menyertakan parentPaneKey untuk worker lintas workspace.
    try:
        ruang = orca("worktree", "ps", *lingkungan, kunci="worktrees", batas=batas)
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, RuntimeError):
        print("Hubungan worker Orca tidak terbaca.", file=sys.stderr)
        return agen
    sesi = {s["paneKey"]: s for w in ruang for s in w.get("agents", []) if s.get("paneKey")}
    for kunci, s in sesi.items():
        if s.get("state") != "working":
            continue
        judul = s.get("taskTitle") or per_pane.get(kunci, {}).get("title") or "Worker Orca"
        waktu = s.get("updatedAt") or 0
        dilihat = {kunci}
        atas = s.get("parentPaneKey")
        while atas and atas not in dilihat:
            dilihat.add(atas)
            a = per_pane.get(atas)
            if a and waktu >= a.get("_worker", {}).get("updatedAt", 0):
                a["_worker"] = {"title": judul, "updatedAt": waktu}
            atas = sesi.get(atas, {}).get("parentPaneKey")
    return agen


def baca_agen_remote():
    agen = []
    status = {}
    for lingkungan in ORCA_REMOTE_ENVIRONMENTS:
        try:
            hasil = baca_agen("--environment", lingkungan, batas=5)
            agen.extend({**a, "_sumber": lingkungan} for a in hasil)
            status[lingkungan] = {"ok": True}
        except Exception as e:
            print(f"gagal membaca agen {lingkungan}: {e}", file=sys.stderr)
            status[lingkungan] = {"ok": False}
    return agen, status


def sesi_openclaw(**pilihan):
    params = dict(rowMode="compact", configuredAgentsOnly=True, includeLastMessage=False,
                  includeDerivedTitles=False, **pilihan)
    hasil = subprocess.run(
        [str(OPENCLAW), "gateway", "call", "sessions.list", "--json", "--params", json.dumps(params)],
        capture_output=True, text=True, timeout=5, check=True)
    data = json.loads(hasil.stdout)
    if not isinstance(data, dict) or not isinstance(data.get("sessions"), list):
        raise ValueError("Daftar sesi tidak terbaca")
    return data["sessions"]


def baca_openclaw(sekarang):
    """Satu kartu Safira dari aktivitas Gateway OpenClaw di Mac."""
    kartu = {
        "id": SAFIRA_ID, "nama": "Safira", "tim": "sistem", "keadaan": "gagal",
        "catatan": "", "tugas": "OpenClaw · Safira", "pesan": "", "diperbarui": None, "berikut": None,
    }
    if not OPENCLAW.exists():
        return {**kartu, "catatan": "OpenClaw CLI tidak ada."}
    try:
        # activeMinutes menyaring waktu pembaruan dan bisa membuang pekerjaan yang panjang.
        sesi = sesi_openclaw(activeOnly=True) or sesi_openclaw(activeMinutes=120)
        terbaru = max(sesi, key=lambda s: s.get("updatedAt") or 0, default={})
        kartu["diperbarui"] = terbaru.get("updatedAt")
        if any(s.get("hasActiveRun") is True for s in sesi):
            return {**kartu, "keadaan": "kerja", "pesan": "Sedang bekerja."}
        if any(s.get("waitingForBackgroundProcess") is True for s in sesi):
            return {**kartu, "keadaan": "kerja", "pesan": "Menunggu proses latar selesai."}
        pending = subprocess.run(
            [str(OPENCLAW), "approvals", "pending", "--json"],
            capture_output=True, text=True, timeout=5, check=True)
        appr = json.loads(pending.stdout)
    except (OSError, subprocess.SubprocessError, ValueError):
        return {**kartu, "catatan": "OpenClaw tidak terbaca."}
    nunggu = appr.get("approvals") or appr.get("pending") or []
    if isinstance(nunggu, dict):
        nunggu = nunggu.get("items") or nunggu.get("approvals") or []
    if nunggu:
        return {**kartu, "keadaan": "boss", "catatan": f"{len(nunggu)} persetujuan menunggu."}
    for s in sesi:
        if s.get("status") in {"failed", "timeout", "error", "crashed"}:
            return {**kartu, "catatan": f"Sesi {s['status']}."}
    if any(s.get("abortedLastRun") for s in sesi):
        return {**kartu, "catatan": "Sesi terakhir dibatalkan."}
    return {**kartu, "keadaan": "selesai"}


def ambil():
    sekarang = int(time.time() * 1000)
    with ThreadPoolExecutor(6) as p:
        lokal = p.submit(baca_agen)
        tugas = [p.submit(orca, *c, kunci=k) for c, k in (
            (("bot", "list"), "bots"),
            (("automations", "list"), "automations"), (("automations", "runs", "--limit", "100"), "runs"))]
        remote = p.submit(baca_agen_remote)
        oc = p.submit(baca_openclaw, sekarang)
        bots, automations, runs = [t.result() for t in tugas]
        agents = lokal.result()
        agen_remote, status_remote = remote.result()
        agents.extend(agen_remote)
        hasil = rangkum(bots, agents, automations, runs, sekarang)
        try:
            hasil.append(oc.result())
        except Exception as e:
            print("gagal membaca OpenClaw:", e, file=sys.stderr)
            hasil.append({
                "id": SAFIRA_ID, "nama": "Safira", "tim": "sistem", "keadaan": "gagal",
                "catatan": "OpenClaw tidak terbaca.", "tugas": "OpenClaw", "pesan": "",
                "diperbarui": None, "berikut": None,
            })
    return {"pada": sekarang, "bots": hasil, "remote": status_remote}


JEDA_STATE = 4
kunci_cache = threading.Lock()
cache = {"berikut": 0, "isi": None}


def baca_state():
    # Semua tab dan polling berbagi satu pembacaan, termasuk saat CLI gagal.
    with kunci_cache:
        if time.monotonic() >= cache["berikut"]:
            try:
                isi = ambil()
                lama = cache["isi"]
                if lama and isi.get("remote"):
                    gagal = {n for n, s in isi["remote"].items() if not s.get("ok")}
                    lama_remote = {b["id"]: b for b in lama.get("bots", []) if b.get("sumber") in gagal}
                    for b in isi.get("bots", []):
                        if b["id"] in lama_remote:
                            b.update(lama_remote[b])
                    if gagal:
                        isi["peringatan"] = "Remote " + ", ".join(sorted(gagal)) + " terlambat. Menampilkan data terakhir."
            except Exception as e:
                print("gagal membaca Orca:", e, file=sys.stderr)
                if cache["isi"]:
                    isi = {**cache["isi"], "peringatan": "Pembaruan terlambat. Menampilkan data terakhir."}
                else:
                    isi = {"galat": "Orca tidak terbaca. Pastikan Orca terbuka."}
            cache.update(isi=isi, berikut=time.monotonic() + JEDA_STATE)
        return cache["isi"], cache["berikut"]


# Path "/kantor.js" dihindari: Cloudflare Tunnel (zona fahra.my.id) memblokir semua path berekstensi
# .js sebelum sampai ke origin ini (terverifikasi: path sama tanpa ekstensi .js selalu lolos).
ORCA_DATA = Path.home() / "Library" / "Application Support" / "orca"
MODEL_KUOTA = (("claude", "Claude", "session", "weekly"), ("codex", "Codex (GPT)", "session", "weekly"),
               ("antigravity", "Gemini / AGY", "gemini-5h", "gemini-weekly"), ("grok", "Grok", None, "weekly"))


def _baca(titik, sekarang):
    """Satu pembacaan Orca: [waktu, persen terpakai, waktu reset]. Sudah lewat waktu reset berarti kuota kembali penuh."""
    _, pakai, reset = titik
    sisa = 100 if reset and reset < sekarang else max(0, min(100, round(100 - pakai)))
    iso = datetime.fromtimestamp(reset).astimezone().isoformat() if reset and reset >= sekarang else None
    return {"sisa": sisa, "reset": iso}


def rangkum_kuota(seri, aktif, sekarang):
    """Sisa kuota per model dari catatan pembacaan Orca (hanya baca). Akun aktif ditampilkan, akun lain dihitung sebagai cadangan."""
    model, terbaru = [], 0
    for prov, nama, w_sesi, w_minggu in MODEL_KUOTA:
        wins = [w for w in (w_sesi, w_minggu) if w]
        akun = {}
        for kunci, v in seri.items():
            _, p, aid, w = kunci.split("|")
            if p == prov and w in wins and v.get("points"):
                akun.setdefault(aid, {})[w] = v["points"][-1]
        if not akun:
            continue
        pilih = aktif.get(prov) if aktif.get(prov) in akun else "default" if "default" in akun else next(iter(akun))
        bacaan = {w: _baca(t, sekarang) for w, t in akun[pilih].items()}
        terbaru = max(terbaru, max(t[0] for t in akun[pilih].values()))
        sesi, minggu = bacaan.get(w_sesi), bacaan.get(w_minggu)
        ketat = min((b["sisa"] for b in (sesi, minggu) if b), default=None)
        if ketat is None:
            continue
        item = {"nama": nama, "sisa": ketat, "sesi": sesi, "minggu": minggu,
                "batas": "sesi" if sesi and sesi["sisa"] == ketat else "minggu"}
        lain = [a for a in akun if a not in (pilih, "default")]
        if lain:
            siap = sum(all(_baca(t, sekarang)["sisa"] >= 20 for t in akun[a].values()) and len(akun[a]) == len(wins) for a in lain)
            item["cadangan"] = {"total": len(lain), "siap": siap}
        model.append(item)
    pada = datetime.fromtimestamp(terbaru).astimezone().isoformat() if terbaru else None
    return {"model": model, "diperbarui": pada}


_kuota_cache = {"pada": 0, "isi": {"model": [], "diperbarui": None}}
_akun_aktif = {"pada": 0, "isi": {}}


def akun_aktif():
    """Akun yang sedang dipakai Orca. Gagal atau lambat bukan masalah: tampilan jatuh ke akun bawaan."""
    def segarkan():
        try:
            keluar = subprocess.run(["orca", "account", "list", "--json"], capture_output=True, text=True, timeout=30).stdout
            hasil = json.loads(keluar).get("result", {})
            _akun_aktif["isi"] = {p: v.get("activeAccountId") for p, v in hasil.items() if isinstance(v, dict)}
        except (OSError, ValueError, AttributeError, subprocess.SubprocessError) as e:
            print("akun aktif tidak terbaca:", e, file=sys.stderr)
    if time.time() - _akun_aktif["pada"] > 300:   # lambat (sekitar 10 detik), jadi di latar belakang; sementara pakai nilai lama
        _akun_aktif["pada"] = time.time()
        threading.Thread(target=segarkan, daemon=True).start()
    return _akun_aktif["isi"]


def baca_kuota():
    if time.time() - _kuota_cache["pada"] > 30:
        _kuota_cache["pada"] = time.time()
        try:
            seri = json.loads((ORCA_DATA / "orca-usage-readings.json").read_text()).get("series", {})
            _kuota_cache["isi"] = rangkum_kuota(seri, akun_aktif(), time.time())
        except (OSError, ValueError, AttributeError) as e:
            print("gagal membaca kuota:", e, file=sys.stderr)
    return _kuota_cache["isi"]


TRACSH_ENV = Path.home() / ".orca/bots/fahra/secrets/tracsh-mcp.env"
WIB = timezone(timedelta(hours=7))
MAKS_HALAMAN = 50


class DataTidakLengkap(ValueError):
    pass


def halaman_tracsh(koneksi, token, arg):
    rpc = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
           "params": {"name": "list", "arguments": arg}}
    koneksi.request("POST", "/mcp/index.php", json.dumps(rpc).encode(),
                    {"Content-Type": "application/json", "Authorization": "Bearer " + token})
    with koneksi.getresponse() as resp:
        if resp.status != 200:
            raise ValueError("Tracsh tidak tersedia")
        hasil = json.load(resp)["result"]
    if hasil.get("isError"):
        raise ValueError("Tracsh menolak permintaan")
    halaman = json.loads(hasil["content"][0]["text"])
    if not isinstance(halaman["rows"], list):
        raise ValueError("Format Tracsh berubah")
    return halaman


def daftar_tracsh(token, resource):
    offset = 0
    with closing(HTTPSConnection("tracsh.com", timeout=5)) as koneksi:
        for _ in range(MAKS_HALAMAN):
            arg = {"resource": resource, "limit": 100, "offset": offset}
            halaman = halaman_tracsh(koneksi, token, arg)
            yield from halaman["rows"]
            lanjut = halaman["next_offset"]
            if lanjut is None:
                return
            if type(lanjut) is not int or lanjut <= offset:
                break
            offset = lanjut
    raise DataTidakLengkap("Halaman Tracsh tidak lengkap")


def ambil_karyawan(sekarang):
    token = next(baris.split("=", 1)[1].strip() for baris in TRACSH_ENV.read_text().splitlines()
                 if baris.startswith("TRACSH_MCP_TOKEN="))
    hari = sekarang.date()
    catatan = {}
    # Tracsh bisa menyisipkan baris lama sebelum maupun di antara absensi hari ini.
    for p in daftar_tracsh(token, "presences"):
        if datetime.fromisoformat(p["created"]).date() != hari:
            continue
        akun = str(p["accountId"])
        if akun not in catatan or p["created"] > catatan[akun]["created"]:
            catatan[akun] = p
    if not catatan:
        return {"libur": True, "karyawan": []}

    aktif = {str(a["id"]) for a in daftar_tracsh(token, "accounts") if str(a["is_active"]) == "1"}
    nama = {str(e["accountId"]): e["name"].split()[0] for e in daftar_tracsh(token, "employes")
            if str(e["accountId"]) in aktif}
    if not nama:
        raise ValueError("Daftar karyawan tidak tersedia")

    def jam(nilai):
        return datetime.fromisoformat(nilai).strftime("%H:%M") if nilai else None

    karyawan = []
    for akun, panggilan in sorted(nama.items(), key=lambda item: item[1].casefold()):
        p = catatan.get(akun)
        masuk = jam(p["checkIn"]) if p else None
        keluar = jam(p["checkOut"]) if p else None
        if p and p["status"] in ("sakit", "izin"):
            status = p["status"]
        elif keluar or sekarang.hour >= (18 if masuk else 16):
            status = "pulang"
        else:
            status = "masuk" if masuk else "belum"
        karyawan.append({"nama": panggilan, "status": status, "masuk": masuk, "keluar": keluar,
                         "telat": bool(masuk and str(p["is_late"]) == "1")})
    return {"libur": False, "karyawan": karyawan}


kunci_karyawan = threading.Lock()
cache_karyawan = None
cek_berikut = 0


def baca_karyawan():
    global cache_karyawan, cek_berikut
    with kunci_karyawan:
        if time.monotonic() >= cek_berikut:
            try:
                cache_karyawan = {**ambil_karyawan(datetime.now(WIB)), "usang": False}
            except DataTidakLengkap:
                cache_karyawan = {"tidakLengkap": True, "usang": True, "libur": False,
                                  "karyawan": cache_karyawan["karyawan"] if cache_karyawan else []}
            except Exception:
                # Pesan galat pemasok bisa memuat data pribadi.
                if cache_karyawan:
                    cache_karyawan = {**cache_karyawan, "usang": True}
            cek_berikut = time.monotonic() + 60
        return cache_karyawan


STATIS = {"/": ("index.html", "text/html"), "/kantor-app": ("kantor.js", "text/javascript"),
          "/logo.png": ("logo.png", "image/png")}


class Halaman(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # perlu Content-Length yang benar supaya proxy (Cloudflare Tunnel) bisa membaca body

    def kirim(self, kode, jenis, isi):
        try:
            self.send_response(kode)
            self.send_header("Content-Type", jenis if jenis.startswith("image/") else jenis + "; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(isi)))
            self.send_header("Connection", "close")  # tutup tiap koneksi: hindari proxy memakai ulang koneksi yang bermasalah
            self.close_connection = True
            self.end_headers()
            self.wfile.write(isi)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    HOST_DIIZINKAN = (f"127.0.0.1:{PORT}", f"localhost:{PORT}", HOST_PUBLIK)

    def host(self):
        """Host dinormalisasi: huruf kecil, tanpa titik trailing, tanpa :port untuk hostname publik."""
        h = (self.headers.get("Host") or "").strip().lower().rstrip(".")
        nama, _, _port = h.partition(":")
        return HOST_PUBLIK if nama == HOST_PUBLIK else h

    def jalur(self):
        """Path tanpa query string (?x=1 tidak boleh mengacaukan / dan /masuk)."""
        return urllib.parse.urlparse(self.path).path or "/"

    def sudah_masuk(self):
        for bagian in self.headers.get("Cookie", "").split(";"):
            nama, _, nilai = bagian.strip().partition("=")
            if nama == "kv_sesi" and hmac.compare_digest(nilai.encode(), TOKEN_SESI.encode()):
                return True
        return False

    def do_POST(self):
        if self.host() != HOST_PUBLIK or self.jalur() != "/masuk":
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
        self.send_header("Set-Cookie", f"kv_sesi={TOKEN_SESI}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax")
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.close_connection = True
        self.end_headers()

    def do_GET(self):
        # Tolak Host asing supaya situs lain tidak bisa membaca pesan bot lewat DNS rebinding.
        # virtual.fahra.my.id diizinkan: hostname tunnel Cloudflare resmi untuk dashboard ini.
        host = self.host()
        if host not in self.HOST_DIIZINKAN:
            return self.kirim(403, "text/plain", b"ditolak")
        # Akses dari internet (lewat tunnel) wajib PIN. Akses dari Mac ini (127.0.0.1) tetap bebas.
        jalur = self.jalur()
        if host == HOST_PUBLIK and not self.sudah_masuk():
            if jalur == "/":
                return self.kirim(200, "text/html", halaman_masuk())
            return self.kirim(401, "text/plain", b"masuk dulu")
        if jalur in STATIS:
            berkas, jenis = STATIS[jalur]
            return self.kirim(200, jenis, (Path(__file__).parent / berkas).read_bytes())
        if jalur == "/api/karyawan":
            isi = baca_karyawan()
            tersedia = isi and (isi["libur"] or isi["karyawan"])
            return self.kirim(200 if tersedia else 503, "application/json", json.dumps(isi).encode())
        if jalur == "/api/kuota":
            return self.kirim(200, "application/json", json.dumps(baca_kuota()).encode())
        if jalur == "/api/events":
            return self.alirkan()
        if jalur == "/api/state":
            isi, _ = baca_state()
            return self.kirim(503 if "galat" in isi else 200, "application/json", json.dumps(isi).encode())
        return self.kirim(404, "text/plain", b"tidak ada")

    def alirkan(self):
        self.close_connection = True
        self.connection.settimeout(15)
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-store, no-transform")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Connection", "close")
            self.end_headers()
            while True:
                isi, berikut = baca_state()
                self.wfile.write(b"data: " + json.dumps(isi).encode() + b"\n\n")
                self.wfile.flush()
                # Tunggu jadwal baca berikutnya atau tab ditutup.
                if select.select([self.connection], [], [], max(0, berikut - time.monotonic()))[0]:
                    return
        except OSError:
            return

    def log_message(self, *a):
        pass


def uji_kuota():
    t = 1_000_000
    def seri(prov, aid, w, pakai, reset): return {f"local|{prov}|{aid}|{w}": {"points": [[t - 60, pakai, reset]]}}
    d = {}
    d.update(seri("claude", "default", "session", 22, t + 3600)); d.update(seri("claude", "default", "weekly", 42, t + 90000))
    d.update(seri("codex", "A", "session", 89, t + 600)); d.update(seri("codex", "A", "weekly", 45, t + 90000))
    d.update(seri("codex", "B", "session", 0, t + 600)); d.update(seri("codex", "B", "weekly", 30, t + 90000))
    d.update(seri("codex", "C", "session", 100, t + 600)); d.update(seri("codex", "C", "weekly", 10, t + 90000))
    d.update(seri("grok", "default", "weekly", 93, t - 5))   # sudah lewat waktu reset: kembali penuh
    h = rangkum_kuota(d, {"codex": "A"}, t)
    m = {x["nama"]: x for x in h["model"]}
    assert m["Claude"]["sisa"] == 58 and m["Claude"]["batas"] == "minggu"      # yang paling ketat menang
    assert m["Codex (GPT)"]["sisa"] == 11 and m["Codex (GPT)"]["batas"] == "sesi"
    assert m["Codex (GPT)"]["cadangan"] == {"total": 2, "siap": 1}              # hanya B yang masih >= 20% di sesi dan minggu
    assert m["Grok"]["sisa"] == 100 and m["Grok"]["minggu"]["reset"] is None
    assert "Gemini / AGY" not in m                                                # tanpa pembacaan: tidak ditampilkan
    assert rangkum_kuota({}, {}, t) == {"model": [], "diperbarui": None}


def uji_state():
    from unittest.mock import patch
    contoh = {"pada": 123, "bots": []}
    with patch.dict(cache, berikut=0), patch(__name__ + ".ambil", side_effect=[contoh, TimeoutError(), contoh]) as baca:
        assert baca_state()[0] == baca_state()[0] == contoh and baca.call_count == 1
        cache["berikut"] = 0
        with patch("sys.stderr"):
            assert "peringatan" in baca_state()[0] and "peringatan" in baca_state()[0] and baca.call_count == 2
        cache["berikut"] = 0
        assert baca_state()[0] == contoh


def uji_agen_remote():
    from unittest.mock import patch
    agen = [{"workspace": "syakira aff naira", "state": "working"}]
    with patch(__name__ + ".orca", return_value=agen):
        remote, status = baca_agen_remote()
        assert remote[0]["workspace"] == "syakira aff naira" and remote[0]["_sumber"] == "meizura"
        assert status == {"meizura": {"ok": True}}
    with patch(__name__ + ".orca", side_effect=RuntimeError("remote mati")), patch("sys.stderr"):
        assert baca_agen_remote() == ([], {"meizura": {"ok": False}})


def uji():
    uji_state()
    uji_agen_remote()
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
    # Host publik tetap dikenali walau ada :port, huruf besar, atau titik trailing.
    class _H:
        def __init__(self, h): self.headers = {"Host": h}
        host = Halaman.host
    assert _H("virtual.fahra.my.id").host() == HOST_PUBLIK
    assert _H("virtual.fahra.my.id:443").host() == HOST_PUBLIK
    assert _H("VIRTUAL.FAHRA.MY.ID").host() == HOST_PUBLIK
    assert _H("virtual.fahra.my.id.").host() == HOST_PUBLIK
    assert _H("127.0.0.1:8765").host() == "127.0.0.1:8765"
    class _P:
        def __init__(self, path): self.path = path
        jalur = Halaman.jalur
    assert _P("/").jalur() == "/"
    assert _P("/?x=1").jalur() == "/"
    assert _P("/api/state?x=1").jalur() == "/api/state"
    assert SAFIRA_ID == "openclaw-safira"
    assert OPENCLAW.name == "openclaw"
    print("uji lulus")


if __name__ == "__main__":
    if "--uji" in sys.argv:
        uji()
    else:
        print(f"Kantor FahmyID: http://127.0.0.1:{PORT}")
        akun_aktif()  # mulai membaca akun aktif sekarang, supaya kuota pertama sudah memakai akun yang benar
        ThreadingHTTPServer(("127.0.0.1", PORT), Halaman).serve_forever()
