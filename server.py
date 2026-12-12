#!/usr/bin/env python3
"""Kantor FahmyID: pantau bot Orca. Jalankan: python3 server.py  |  uji: python3 server.py --uji"""
import json
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 8765
HARI = 86400_000
KONTEN = ("Aldi", "Azra", "Wahyu", "Repliz", "omen")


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
    out = subprocess.run(["orca", *perintah, "--json"], capture_output=True, text=True, timeout=30, check=True).stdout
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

    def do_GET(self):
        # Tolak Host asing supaya situs lain tidak bisa membaca pesan bot lewat DNS rebinding.
        # virtual.fahra.my.id diizinkan: hostname tunnel Cloudflare resmi untuk dashboard ini.
        if self.headers.get("Host") not in self.HOST_DIIZINKAN:
            return self.kirim(403, "text/plain", b"ditolak")
        if self.path in STATIS:
            berkas, jenis = STATIS[self.path]
            return self.kirim(200, jenis, (Path(__file__).parent / berkas).read_bytes())
        if self.path != "/api/state":
            return self.kirim(404, "text/plain", b"tidak ada")
        try:
            with kunci_cache:
                if time.time() - cache["pada"] > 4:
                    cache.update(isi=ambil(), pada=time.time())
                isi = cache["isi"]
            self.kirim(200, "application/json", json.dumps(isi).encode())
        except Exception as e:
            print("gagal membaca Orca:", e, file=sys.stderr)
            self.kirim(503, "application/json", json.dumps({"galat": "Orca tidak terbaca. Pastikan Orca terbuka."}).encode())

    def log_message(self, *a):
        pass


def uji():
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
    print("uji lulus")


if __name__ == "__main__":
    if "--uji" in sys.argv:
        uji()
    else:
        print(f"Kantor FahmyID: http://127.0.0.1:{PORT}")
        ThreadingHTTPServer(("127.0.0.1", PORT), Halaman).serve_forever()
