import subprocess
import unittest
from unittest.mock import patch

import server


class UjiWorker(unittest.TestCase):
    def setUp(self):
        self.bot = dict(id="1", name="Induk")
        self.induk = dict(workspace="Induk", paneKey="chat:1", state="done", updatedAt=100,
                          title="Tugas induk", lastAssistantMessage="Beres.")
        self.anak = dict(workspace="Proyek", paneKey="worker:2", parentPaneKey="chat:1",
                         state="working", updatedAt=30, taskTitle="Uji proyek",
                         prompt="rahasia", lastAssistantMessage="rahasia")

    def kartu(self, *sesi, remote=False):
        agen = [{k: v for k, v in a.items() if k not in ("parentPaneKey", "taskTitle", "prompt")}
                for a in (self.induk, *sesi)]
        ruang = [dict(agents=[self.induk]), dict(agents=list(sesi))]
        with patch.object(server, "orca", side_effect=[agen, ruang]) as cli:
            hasil = server.baca_agen_remote()[0] if remote else server.baca_agen()
            if any(a["state"] == "working" for a in sesi):
                self.assertEqual(cli.call_args.args[:2], ("worktree", "ps"))
                if remote:
                    self.assertIn("meizura", cli.call_args.args)
        return server.rangkum([self.bot], hasil, [], [], 100)[0]

    def test_worker_lintas_workspace(self):
        kartu = self.kartu(self.anak)
        self.assertEqual(kartu["keadaan"], "kerja")
        self.assertEqual(kartu["tugas"], "Uji proyek")
        self.assertEqual(kartu["diperbarui"], 30)
        self.assertEqual(kartu["pesan"], "")
        self.assertNotIn("rahasia", str(kartu))

    def test_cucu_aktif_dan_worker_terbaru(self):
        cucu = dict(self.anak, paneKey="cucu:3", parentPaneKey="worker:2", updatedAt=40,
                    taskTitle="Uji turunan")
        for state in ("done", "working"):
            kartu = self.kartu(cucu, dict(self.anak, state=state), remote=True)
            self.assertEqual(kartu["keadaan"], "kerja")
            self.assertEqual(kartu["tugas"], "Uji turunan")
            self.assertEqual(kartu["sumber"], "meizura")

    def test_selesai_siklus_dan_induk_lain(self):
        for anak in (dict(self.anak, state="done"), dict(self.anak, parentPaneKey="chat:10"),
                     dict(self.anak, parentPaneKey="worker:2")):
            kartu = self.kartu(anak)
            self.assertEqual(kartu["keadaan"], "selesai")
            self.assertEqual(kartu["tugas"], "Tugas induk")

    def test_ps_timeout_tidak_menghilangkan_agen(self):
        agen = [dict(self.induk, state="working")]
        with patch.object(server, "orca", side_effect=[agen, subprocess.TimeoutExpired("ps", 5)]), \
                patch("sys.stderr"):
            self.assertEqual(server.baca_agen(), agen)

    def test_worker_baru_muncul_di_ps(self):
        ruang = [dict(agents=[self.anak])]
        with patch.object(server, "orca", side_effect=[[self.induk], ruang]):
            agen = server.baca_agen()
        kartu = server.rangkum([self.bot], agen, [], [], 100)[0]
        self.assertEqual(kartu["keadaan"], "kerja")
        self.assertEqual(kartu["tugas"], "Uji proyek")
