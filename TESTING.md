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

## Penjualan tunai Modal Dagang

1. Pilih jenis **Penjualan tunai**. Pastikan akun penerima dan sumber modal default ke Modal Dagang; keduanya dapat diganti sesuai arus uang sebenarnya.
2. Masukkan harga jual Rp100.000 dan modal barang Rp70.000. Pastikan perkiraan laba kotor menampilkan Rp30.000.
3. Simpan satu kali. Pastikan backend menambahkan satu transaksi INCOME Rp100.000 ke akun penerima dan satu transaksi EXPENSE Rp70.000 dari akun sumber, dalam satu append; saldo bersih berubah Rp30.000 bila sumber dan tujuan akun sama.
4. Pastikan pemasukan bulan berjalan bertambah Rp100.000 dan pengeluaran bertambah Rp70.000; kategori masing-masing adalah Pendapatan Usaha dan Pembelian Stok Dagang.
5. Kirim ulang request dengan request_id yang sama. Pastikan kedua baris tidak digandakan.
6. Pastikan riwayat menandai kedua baris terkait penjualan tunai, tidak menyediakan koreksi satu per satu, dan pembatalan dari salah satu baris membuat dua transaksi pembalik.
7. Uji saldo sumber tidak cukup, modal nol (hanya satu pemasukan), modal melebihi harga jual, sumber dan penerima akun yang sama, serta sumber dan penerima berbeda.
8. Ulangi alur pemasukan biasa, pengeluaran, transfer, dan piutang. Pastikan mekanisme piutang tetap tidak berubah.

## Piutang Modal Dagang dan modal barang

1. Terapkan perubahan skema. Pastikan kolom `cost_amount`, `cost_account_id`, `cost_date`, `cost_already_recorded`, dan `cost_transaction_id` ditambahkan di ujung tabel `RECEIVABLES`; semua kolom dan baris lama tetap utuh.
2. Buat piutang dummy harga jual Rp500.000, modal Rp300.000, pilih Modal Dagang sebagai sumber dan status modal belum dicatat. Pastikan satu transaksi EXPENSE Rp300.000 kategori Pembelian Stok Dagang dibuat, saldo Modal Dagang berkurang Rp300.000, dan tidak ada pemasukan penjualan kredit.
3. Pastikan kartu piutang menampilkan modal Rp300.000 dan laba kotor Rp200.000. Jika modal lebih besar dari harga jual, tampilkan rugi kotor.
4. Buat piutang kedua dengan modal Rp300.000 dan status sudah dicatat sebagai pengeluaran. Pastikan nilai modal tetap tersimpan untuk menghitung laba kotor, tetapi tidak ada transaksi EXPENSE tambahan.
5. Catat pembayaran sebagian Rp200.000. Pastikan status menjadi DIBAYAR SEBAGIAN, sisa piutang Rp300.000, transaksi INCOME Rp200.000 tercatat pada tanggal pembayaran, dan saldo akun penerima bertambah Rp200.000.
6. Catat pelunasan Rp300.000. Pastikan status menjadi LUNAS, sisa piutang nol, saldo akun penerima bertambah Rp300.000, dan total pemasukan yang diakui tepat Rp500.000.
7. Kirim ulang permintaan dengan `request_id` sama. Pastikan tidak ada transaksi modal atau piutang yang digandakan. Uji pemulihan bila transaksi modal sudah tersimpan tetapi penulisan baris piutang gagal.
8. Uji saldo sumber tidak cukup, akun sumber tidak valid, modal nol, modal lebih besar dari harga jual, dan status modal sudah dicatat. Semua kondisi harus menghasilkan saldo dan laba/rugi yang tepat.
9. Pastikan transaksi modal tidak memakai `receivable_id`, sedangkan transaksi pembayaran tetap memakai `receivable_id` agar pengeluaran modal tidak mengurangi hitungan pembayaran piutang.
10. Pastikan piutang lama tetap ada dengan status modal belum memiliki data. Jangan memotong saldo atau menebak modal pada transaksi lama. Uji seluruh skenario dengan data dummy atau salinan spreadsheet.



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

## Database pelanggan

- [ ] Simpan pelanggan baru dengan nama dan nomor WhatsApp yang valid.
- [ ] Pastikan nomor WhatsApp yang sudah terdaftar tidak membuat pelanggan ganda.
- [ ] Pilih pelanggan tersimpan saat mencatat piutang; nama dan WhatsApp harus terisi otomatis.
- [ ] Pastikan riwayat piutang lama muncul pada pelanggan yang cocok dan saldo piutang tidak berubah.
- [ ] Pastikan riwayat pembelian dan total pembayaran per pelanggan sesuai dengan daftar piutang.


## Habit Keluarga: perkiraan waktu dan pengurutan
1. Edit kebiasaan pribadi dan isi Perkiraan waktu, misalnya Tahajjud 03:00, Qabliyah Shubuh 04:25, dan Shubuh Berjamaah 04:30. Simpan dan muat ulang Habit; jam harus tetap tersimpan.
2. Pastikan waktu tampil di bawah nama kebiasaan dalam daftar mingguan.
3. Tekan Urut waktu pada tab Saya, Pasangan, dan Bersama. Daftar yang sedang dibuka harus diurutkan paling pagi ke paling malam; kebiasaan tanpa waktu berada di bagian akhir dan mempertahankan urutan relatifnya.
4. Uji dua kebiasaan dengan jam yang sama; urutan relatif sebelumnya harus tetap.
5. Uji Atur urutan setelah Urut waktu. Nama habit harus tetap terbaca karena kontrol pindah ke baris bawah nama.
6. Pastikan pengurutan hanya mengubah preferensi urutan tampilan, bukan data centang, frekuensi, atau riwayat penyelesaian.
7. Perbarui Database.gs dan HabitService.gs pada Apps Script, lalu deploy versi Web App baru. Pastikan kolom scheduled_time ditambahkan di ujung tabel HABITS tanpa menghapus kolom atau data lama.
