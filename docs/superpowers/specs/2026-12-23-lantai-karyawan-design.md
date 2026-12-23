# Lantai karyawan (absensi Tracsh)

## Tujuan
Boss sekali lihat tahu siapa yang sudah masuk, pulang, sakit, izin, atau belum absen.

Bukan tujuan: mengubah data Tracsh, rekap gaji, menampilkan data pribadi.

## Posisi karyawan
| Kondisi hari ini | Tempat |
|---|---|
| Sudah absen masuk | Lantai 4 "Karyawan", di meja; yang telat diberi tanda |
| Sudah absen keluar, atau lewat 18.00 tanpa absen keluar | Jalan keluar gedung |
| Belum absen | Bermain dan beraktivitas di bawah kantor (halaman dan area parkir) |
| `sakit` | Parkiran, diinfus |
| `izin` | Parkiran, duduk dengan koper |

Usulan Fahra: setelah 16.00 yang belum absen ikut pulang. Hari tanpa satu pun absen dianggap libur, gedung karyawan kosong.
Istirahat 11.30-12.30 hanya animasi ke dapur/musola.

## Pendekatan
- Dipilih: lantai baru di dashboard yang ada. Memakai ulang kode 3D.
- Ditolak: halaman terpisah, karena menggandakan kode 3D.
- Ditolak: ganti mode di lantai bot, karena bot dan karyawan tidak terlihat bersamaan.

## Batasan
- `server.py` membaca `presences`, `employes`, `accounts` (baca saja), cache 60 detik.
- `accounts` memuat password dan cookie: hanya `id` dan `is_active` yang boleh dipakai.
- Ke browser hanya: nama panggilan, status, jam masuk/keluar, tanda telat.
- Token dibaca dari berkas rahasia di luar repo dan tidak ikut di-push.
- Tracsh gagal diakses: tampilkan data terakhir dan tandai usang, jangan anggap semua belum absen.

## Diserahkan ke pembangun
Tata letak meja, animasi, paginasi `employes` dan `accounts`.
