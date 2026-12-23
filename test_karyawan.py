"""Uji absensi dengan data sintetis dan peladen lokal sementara."""
import http.client
import io
import json
import random
import threading
import unittest
from datetime import datetime
from unittest.mock import patch

import server


def absen(i, masuk=None, keluar=None, status="hadir", telat=0, tanggal="2026-12-23"):
    return dict(accountId=i, created=tanggal + " 08:00:00", status=status, is_late=telat,
                checkIn=masuk and tanggal + " " + masuk, checkOut=keluar and tanggal + " " + keluar)


class UjiKaryawan(unittest.TestCase):
    def setUp(self):
        self.data = {
            "presences": [absen(1, "07:45"), absen(2, "08:30", telat="1"),
                          absen(3, "08:00", "15:00"), absen(4, status="sakit"),
                          absen(5, status="izin"), absen(6, "08:00", tanggal="2026-12-22")],
            "accounts": [dict(id=str(i), is_active=int(i < 7), password="dummy", cookie="dummy")
                         for i in range(1, 8)],
            "employes": [dict(accountId=i, name="Uji%d Contoh" % i, phone="dummy") for i in range(1, 8)]
        }
        for p in (patch.object(server, "TRACSH_ENV"), patch.object(server, "TOKEN_SESI", "uji"),
                  patch.object(server, "cek_berikut", 0),
                  patch.object(server, "cache_karyawan", None)):
            p.start()
            self.addCleanup(p.stop)
        server.TRACSH_ENV.read_text.return_value = "TRACSH_MCP_TOKEN=dummy"

    def baca(self, jam):
        with patch.object(server, "daftar_tracsh", side_effect=lambda _, k: self.data[k]):
            return server.ambil_karyawan(datetime.fromisoformat("2026-12-23T" + jam + "+07:00"))

    def test_posisi_dan_privasi(self):
        data = self.baca("15:59")
        self.assertFalse(data["libur"])
        rows = data["karyawan"]
        self.assertEqual([r["status"] for r in rows], ["masuk", "masuk", "pulang", "sakit", "izin", "belum"])
        self.assertEqual(rows[1], dict(nama="Uji2", masuk="08:30", keluar=None, telat=True, status="masuk"))
        self.assertEqual(rows[2]["keluar"], "15:00")
        for r in rows:
            self.assertEqual(r.keys(), rows[1].keys())
        self.assertNotIn("dummy", json.dumps(data))

    def test_batas_wib(self):
        for jam, awal, akhir in [("11:30", "masuk", "belum"), ("12:30", "masuk", "belum"),
                                 ("16:00", "masuk", "pulang"), ("17:59", "masuk", "pulang"),
                                 ("18:00", "pulang", "pulang")]:
            rows = self.baca(jam)["karyawan"]
            self.assertEqual([r["status"] for r in rows], [awal, awal, "pulang", "sakit", "izin", akhir])
            self.assertIsNone(rows[0]["keluar"])
            self.assertIsNone(rows[-1]["masuk"])

    def test_libur(self):
        for rows in ([], [absen(1, "08:00", tanggal="2026-12-22")]):
            self.data["presences"] = rows
            self.assertEqual(self.baca("10:00"), {"libur": True, "karyawan": []})

    def test_paginasi(self):
        harapan = self.baca("10:00")
        rows = self.data["presences"]
        rows.extend([absen(1, "07:00", tanggal="2026-11-15") for _ in range(14)])
        random.Random(42).shuffle(rows)
        self.assertNotEqual(rows[0]["created"][:10], "2026-12-23")

        def halaman():
            metode, path, body, _ = koneksi.request.call_args.args
            self.assertEqual((metode, path), ("POST", "/mcp/index.php"))
            rpc = json.loads(body)
            self.assertEqual(rpc["params"]["name"], "list")
            arg = rpc["params"]["arguments"]
            data = self.data[arg["resource"]]
            i = arg["offset"]
            isi = dict(rows=data[i:i+2], next_offset=i+2 if i+2 < len(data) else None)
            respons = io.BytesIO(json.dumps(dict(result=dict(content=[dict(text=json.dumps(isi))]))).encode())
            respons.status = 200
            return respons

        with patch.object(server, "HTTPSConnection") as https:
            koneksi = https.return_value
            koneksi.getresponse.side_effect = halaman
            hasil = server.ambil_karyawan(datetime.fromisoformat("2026-12-23T10:00"))
            self.assertEqual(https.call_count, 3)
            self.assertEqual(koneksi.close.call_count, 3)
        self.assertEqual(hasil, harapan)

    def test_absen_ganda_acak(self):
        terbaru = absen(1, "07:45", "11:00")
        terbaru["created"] = "2026-12-23 11:00:00"
        self.data["presences"].append(terbaru)
        for seed in range(10):
            random.Random(seed).shuffle(self.data["presences"])
            self.assertEqual(self.baca("12:00")["karyawan"][0]["keluar"], "11:00")

    def test_batas_halaman(self):
        lama = self.baca("10:00")

        def halaman(koneksi, token, arg):
            return dict(rows=[absen(1, "08:00", tanggal="2026-12-22")], next_offset=arg["offset"]+1)

        for cache in (None, lama, {"libur": True, "karyawan": []}):
            server.cek_berikut = 0
            server.cache_karyawan = cache
            with patch.object(server, "halaman_tracsh", side_effect=halaman) as baca:
                hasil = server.baca_karyawan()
                self.assertEqual(baca.call_count, 50)
                self.assertTrue(hasil["tidakLengkap"])
                self.assertTrue(hasil["usang"])
                self.assertFalse(hasil["libur"])
                self.assertEqual(hasil["karyawan"], cache["karyawan"] if cache else [])
                self.assertEqual(server.baca_karyawan(), hasil)
                self.assertEqual(baca.call_count, 50)
            server.cek_berikut = 0
            with patch.object(server, "ambil_karyawan", return_value=lama):
                self.assertEqual(server.baca_karyawan(), {**lama, "usang": False})

    def test_halaman_terakhir_tepat_di_batas(self):
        def halaman(koneksi, token, arg):
            i = arg["offset"]
            if i == 49:
                return dict(rows=[absen(1, "08:00")], next_offset=None)
            return dict(rows=[], next_offset=i+1)

        with patch.object(server, "halaman_tracsh", side_effect=halaman):
            self.assertEqual(list(server.daftar_tracsh("dummy", "presences")), [absen(1, "08:00")])

    def test_hasil_parsial_dibuang(self):
        lama = self.baca("10:00")
        baris = {"presences": absen(6, "07:00"), "accounts": self.data["accounts"][0],
                 "employes": self.data["employes"][0]}
        for terpotong in baris:
            server.cache_karyawan = {**lama, "usang": False}

            def halaman(koneksi, token, arg):
                sumber = arg["resource"]
                return dict(rows=[baris[sumber]], next_offset=1 if sumber == terpotong else None)

            server.cek_berikut = 0
            with patch.object(server, "MAKS_HALAMAN", 1), patch.object(server, "halaman_tracsh", side_effect=halaman), \
                    patch.object(server, "datetime", wraps=datetime) as waktu:
                waktu.now.return_value = datetime.fromisoformat("2026-12-23T10:00+07:00")
                self.assertEqual(server.baca_karyawan(), {**lama, "usang": True, "tidakLengkap": True})

    def test_cache_dan_gagal(self):
        data = self.baca("10:00")
        with patch.object(server, "ambil_karyawan", side_effect=[TimeoutError(), data, ValueError(), data]) as ambil, \
                patch.object(server.time, "monotonic") as jam:
            jam.return_value = 1
            self.assertIsNone(server.baca_karyawan())
            jam.return_value = 61
            baru = server.baca_karyawan()
            jam.return_value = 120
            self.assertEqual(server.baca_karyawan(), baru)
            self.assertEqual(ambil.call_count, 2)
            jam.return_value = 121
            self.assertEqual(server.baca_karyawan(), {**data, "usang": True})
            jam.return_value = 181
            self.assertEqual(server.baca_karyawan(), {**data, "usang": False})

    def test_halaman_rusak_tidak_menimpa_cache(self):
        lama = self.baca("10:00")
        server.cache_karyawan = {**lama, "usang": False}
        with patch.object(server, "halaman_tracsh", return_value=dict(rows=[], next_offset=0)):
            self.assertEqual(server.baca_karyawan(), {**lama, "usang": True, "tidakLengkap": True})

    def test_absen_terbaru_dan_akun_nonaktif(self):
        self.data["presences"][:0] = [absen(7, "08:00"), absen(1, "07:45", "11:00")]
        rows = self.baca("12:00")["karyawan"]
        self.assertEqual(len(rows), 6)
        self.assertEqual(rows[0]["status"], "pulang")
        self.assertEqual(rows[0]["keluar"], "11:00")

    def test_host_dan_pin(self):
        with server.ThreadingHTTPServer(("127.0.0.1", 0), server.Halaman) as httpd, \
                patch.object(server, "baca_karyawan", return_value=None) as baca:
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            self.addCleanup(httpd.shutdown)

            def get(host, sesi="", path="/api/karyawan?uji=1"):
                conn = http.client.HTTPConnection(*httpd.server_address, timeout=2)
                conn.request("GET", path, headers={"Host": host, "Cookie": "kv_sesi=" + sesi})
                res = conn.getresponse()
                res.read()
                conn.close()
                return res.status
            self.assertEqual(get("asing.invalid", server.TOKEN_SESI), 403)
            self.assertEqual(get(server.HOST_PUBLIK), 401)
            self.assertEqual(get(server.HOST_PUBLIK + ":443", "salah"), 401)
            baca.assert_not_called()
            self.assertEqual(get(server.HOST_PUBLIK, server.TOKEN_SESI), 503)
            baca.return_value = dict(tidakLengkap=True, usang=True, libur=False, karyawan=[])
            self.assertEqual(get(server.HOST_PUBLIK, server.TOKEN_SESI), 503)
            baca.return_value = dict(libur=True, usang=False, karyawan=[])
            self.assertEqual(get(server.HOST_PUBLIK, server.TOKEN_SESI), 200)
            baca.return_value = self.baca("10:00")
            self.assertEqual(get(server.HOST_PUBLIK, server.TOKEN_SESI), 200)
            self.assertEqual(get("localhost:8765"), 200)
            self.assertEqual(get("localhost:8765", path="/kantor-app"), 200)
            self.assertEqual(get("localhost:8765", path="/kantor.js"), 404)
