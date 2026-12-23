import json
import subprocess
import unittest
from unittest.mock import patch

import server


class UjiOpenClaw(unittest.TestCase):
    def baca(self, aktif, terbaru=(), persetujuan=()):
        def cli(cmd, **kwargs):
            if cmd[1:4] == ["gateway", "call", "sessions.list"]:
                params = json.loads(cmd[cmd.index("--params") + 1])
                self.assertFalse(params.get("includeLastMessage"))
                if params.get("activeOnly"):
                    self.assertNotIn("activeMinutes", params)
                    data = {"sessions": aktif}
                else:
                    self.assertEqual(params["activeMinutes"], 120)
                    data = {"sessions": terbaru}
            else:
                self.assertEqual(cmd[1:3], ["approvals", "pending"])
                data = {"approvals": persetujuan}
            return subprocess.CompletedProcess(cmd, 0, json.dumps(data))

        with patch.object(server.Path, "exists", return_value=True), patch("subprocess.run", cli):
            return server.baca_openclaw(server.HARI)

    def test_tanpa_status_sepanjang_siklus_kerja(self):
        utama = dict(key="agent:main:main", updatedAt=server.HARI - 120_000)
        telegram = dict(key="agent:main:telegram:dummy", status="done", hasActiveRun=False,
                        updatedAt=server.HARI)
        proses = dict(utama, hasActiveRun=True)
        tunggu = dict(utama, hasActiveRun=False, activeRunIds=[], waitingForBackgroundProcess=True,
                      backgroundProcessCount=1, endedAt=server.HARI)
        for sesi in (proses, tunggu):
            kartu = self.baca([sesi], [telegram, sesi])
            self.assertEqual(kartu["keadaan"], "kerja")
            self.assertNotIn("idle", kartu["pesan"])
        selesai = dict(utama, hasActiveRun=False, activeRunIds=[])
        self.assertEqual(self.baca([], [telegram, selesai])["keadaan"], "selesai")
        self.assertEqual(self.baca([], [dict(selesai, status="running")])["keadaan"], "selesai")

    def test_perubahan_saat_poll_dan_prioritas(self):
        aktif = dict(hasActiveRun=True, updatedAt=1)
        gagal = dict(status="error", updatedAt=server.HARI)
        self.assertEqual(self.baca([], [gagal, aktif], [{}])["keadaan"], "kerja")
        self.assertEqual(self.baca([], [gagal], [{}])["keadaan"], "boss")
        self.assertEqual(self.baca([], [gagal])["keadaan"], "gagal")
        self.assertEqual(self.baca([], [dict(abortedLastRun=True)])["keadaan"], "gagal")
        self.assertEqual(self.baca([])["keadaan"], "selesai")

    def test_gateway_gagal_tanpa_membocorkan_keluaran(self):
        for error in (subprocess.TimeoutExpired("cmd", 5),
                      subprocess.CalledProcessError(1, "cmd", stderr="rahasia"), ValueError("rahasia")):
            with patch.object(server.Path, "exists", return_value=True), patch("subprocess.run", side_effect=error):
                kartu = server.baca_openclaw(server.HARI)
                self.assertEqual(kartu["keadaan"], "gagal")
                self.assertNotIn("rahasia", str(kartu))
