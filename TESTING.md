# Skenario Uji Awal

Gunakan data dummy, bukan saldo keluarga sebenarnya.

## Infrastruktur frontend/backend

1. Buka GitHub Pages dan pastikan aset `assets/config.js`, `assets/styles.css`, dan `assets/app.js` termuat tanpa 404.
2. Pastikan URL deployment GAS di `assets/config.js` benar dan iframe bridge berhasil melakukan handshake.
3. Pastikan origin yang tidak tercantum di `APP_CONFIG.frontendOrigins` tidak mendapat respons RPC.
4. Pastikan bridge menolak metode RPC yang tidak ada dalam allowlist.
5. Pastikan frontend tidak mengakses Google Sheets atau menyimpan data transaksi secara lokal.
6. Uji sesi akun Google admin dan pasangan; akun yang belum diizinkan harus ditolak backend.
7. Uji bila browser memblokir autentikasi dalam iframe. Ikuti petunjuk membuka URL GAS di tab baru, autentikasi, lalu muat ulang halaman Pages.

## Aturan dan perhitungan keuangan

1. Jalankan `initializeDatabase()` dua kali. Pastikan hanya satu spreadsheet dibuat dan tabel USERS, ACCOUNTS, CATEGORIES, SAVING_GOALS, TRANSACTIONS, AUDIT_LOGS tersedia.
2. Masukkan saldo awal: Dompet Suami Rp2.000.000, Dompet Istri Rp1.000.000, Modal Dagang Rp1.500.000. Buat Dana Darurat dan isi saldo awal Rp3.000.000. Total kekayaan harus Rp7.500.000.
3. Transfer Rp500.000 dari Dompet Suami ke Dompet Istri. Total tetap Rp7.500.000 dan pemasukan/pengeluaran tidak berubah.
4. Transfer Rp1.000.000 dari Dompet Istri ke Dana Darurat. Total tetap Rp7.500.000.
5. Catat pengeluaran Rp200.000 dari Dompet Istri. Total menjadi Rp7.300.000 dan pengeluaran bulan berjalan bertambah Rp200.000.
6. Uji nominal nol, negatif, desimal, transfer ke akun sama, saldo tidak cukup, kategori salah, dan email yang tidak diizinkan. Semua harus ditolak.
7. Uji transaksi bersamaan, audit log, akses langsung spreadsheet, serta backup dan pemulihan.

Status: pengguna sudah berhasil menghubungkan frontend GitHub Pages dengan backend Apps Script. Fitur riwayat lengkap, koreksi, pembatalan, dan migrasi kolom request_id pada versi ini baru selesai di source code GitHub; fitur tersebut belum diuji langsung di Apps Script sampai file backend diperbarui dan deployment versi baru diterbitkan. Uji dahulu dengan data dummy atau salinan spreadsheet.


## Riwayat, koreksi, pembatalan, dan perlindungan pengiriman ulang

1. Setelah penerapan backend, pastikan kolom `request_id` muncul sebagai kolom baru di ujung header `TRANSACTIONS`. Kolom lama dan seluruh baris transaksi harus tetap utuh.
2. Buka riwayat transaksi tanpa filter. Pastikan jumlah halaman dan jumlah transaksi sesuai dengan data di `TRANSACTIONS`.
3. Cari berdasarkan keterangan, akun, kategori, dan email/nama pencatat. Coba filter tanggal, jenis, akun, serta kategori secara terpisah dan bersamaan.
4. Coba buat transaksi biasa dengan nominal yang valid. Pastikan satu baris masuk ke `TRANSACTIONS` dan saldo berubah satu kali.
5. Tekan simpan satu kali lalu ulangi permintaan dengan `request_id` yang sama. Pastikan tidak tercipta transaksi kedua.
6. Koreksi satu transaksi uji. Pastikan baris lama tetap ada, satu transaksi pembalik dan satu transaksi pengganti tercatat, saldo mencerminkan transaksi pengganti, dan `AUDIT_LOGS` mencatat tindakan CORRECT.
7. Batalkan satu transaksi uji. Pastikan baris lama tetap ada, transaksi pembalik tercatat, saldo kembali sesuai, dan `AUDIT_LOGS` mencatat tindakan CANCEL.
8. Coba koreksi atau batalkan transaksi yang sama untuk kedua kali. Backend harus menolak tindakan kedua.
9. Pastikan saldo awal tidak memiliki tombol koreksi/batal dari riwayat.
10. Pastikan transaksi transfer yang dibatalkan menghasilkan transfer pembalik sehingga total kekayaan keluarga tidak berubah.
11. Pastikan pengeluaran yang dibatalkan menambah kembali saldo akun sumber; pemasukan yang dibatalkan mengurangi kembali saldo akun penerima.
12. Lakukan pengujian terlebih dahulu pada data dummy atau salinan spreadsheet. Jangan menguji koreksi/pembatalan pertama kali pada transaksi keluarga yang belum diverifikasi.
