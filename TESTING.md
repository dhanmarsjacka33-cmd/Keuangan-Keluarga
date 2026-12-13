# Skenario Uji Awal

Gunakan data dummy, bukan saldo keluarga sebenarnya.

1. Jalankan initializeDatabase dua kali. Pastikan hanya satu spreadsheet dibuat dan tabel USERS, ACCOUNTS, CATEGORIES, SAVING_GOALS, TRANSACTIONS, AUDIT_LOGS tersedia.
2. Masukkan saldo awal: Dompet Suami Rp2.000.000, Dompet Istri Rp1.000.000, Modal Dagang Rp1.500.000. Buat Dana Darurat dan isi saldo awal Rp3.000.000. Total kekayaan harus Rp7.500.000.
3. Transfer Rp500.000 dari Dompet Suami ke Dompet Istri. Total tetap Rp7.500.000 dan pemasukan/pengeluaran tidak berubah.
4. Transfer Rp1.000.000 dari Dompet Istri ke Dana Darurat. Total tetap Rp7.500.000.
5. Catat pengeluaran Rp200.000 dari Dompet Istri. Total menjadi Rp7.300.000 dan pengeluaran bulan berjalan bertambah Rp200.000.
6. Uji nominal nol, negatif, desimal, transfer ke akun sama, saldo tidak cukup, kategori salah, dan email yang tidak diizinkan. Semua harus ditolak.
7. Uji akses kedua akun, transaksi bersamaan, audit log, akses langsung spreadsheet, serta backup dan pemulihan.

Status: kode fondasi awal; belum diverifikasi melalui eksekusi Apps Script. Jangan gunakan untuk data sungguhan sebelum seluruh pengujian selesai.
