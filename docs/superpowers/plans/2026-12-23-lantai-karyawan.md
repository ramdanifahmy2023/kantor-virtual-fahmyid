# Rencana lantai karyawan

Tujuan Boss bisa melihat kehadiran di kantor voxel tanpa mengubah Tracsh atau mengganggu panel bot.

1. Di branch fitur, tambah GET /api/karyawan di balik Host dan PIN yang ada. Baca list Tracsh saja, paginasi sampai lengkap, gabungkan lewat accountId aktif (is_active = 1). Cache 60 detik di memori. Kirim {karyawan: [{nama, status, masuk, keluar, telat}], usang, libur}. Nama memakai kata pertama karena tidak ada kolom panggilan. Jam HH:MM WIB atau null. Jika gagal, pertahankan snapshot terakhir atau balas 503 saat belum ada snapshot.
2. Pakai ulang meja, karakter, kontrol lantai dan daftar. Tambah lantai 4, panel Absen, lokasi parkir dan halaman. Ikuti tabel desain, pulang mulai 16.00 untuk yang belum absen dan 18.00 untuk yang belum keluar tanpa mengarang jam. Tanpa catatan hari ini berarti libur. Istirahat 11.30 sampai sebelum 12.30 hanya mengubah animasi.
3. Lulus jika uji sintetis meliputi semua posisi, batas waktu, paginasi, privasi payload, akses, cache dan kegagalan. Periksa tangkapan layar desktop dan ponsel di port uji, regresi bot dan diff. Review independen dan rilis terpisah. Jangan sentuh layanan live.
