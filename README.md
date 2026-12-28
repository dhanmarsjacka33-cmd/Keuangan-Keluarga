# Keuangan Keluarga

Aplikasi keuangan keluarga dengan **GitHub Pages sebagai frontend**, **Google Apps Script sebagai backend**, dan **Google Sheets sebagai database**.

## Arsitektur
- Frontend: halaman statis HTML, CSS, dan JavaScript yang diterbitkan melalui GitHub Pages.
- Backend: Google Apps Script. GAS menangani login email/kata sandi anggota keluarga, sesi aplikasi, validasi transaksi, saldo, dan penyimpanan.
- Database: Google Sheets, diakses hanya dari GAS.
- Komunikasi frontend-backend: jembatan iframe GAS + `postMessage` yang memanggil satu endpoint RPC ber-allowlist. Frontend tidak memakai `fetch()` langsung ke Content Service dan tidak menggunakan JSONP untuk data keuangan.
- Source control: GitHub.\n- Riwayat transaksi: pencarian dan filter dikerjakan di backend, dengan pagination.
- Habit Keluarga memakai tabel HABITS dan HABIT_LOGS terpisah dari transaksi. Terdapat tiga jenis: pribadi, dibagikan untuk dipantau pasangan, dan kebiasaan bersama. Untuk target bersama, Suami dan Istri mencatat penyelesaian masing-masing pada tanggal yang sama.\n- Koreksi dan pembatalan: memakai transaksi pembalik dan jejak audit; baris transaksi asli tidak dihapus.\n- Perlindungan kirim ulang: request_id disimpan di transaksi untuk mencegah duplikasi setelah respons lambat.

## Aturan inti
Kas Keluarga = Dompet Suami + Dompet Istri + seluruh Tabungan + Modal Dagang. Kas Keluarga adalah total kekayaan hasil perhitungan, bukan akun yang dapat dipakai untuk transaksi. Tidak ada Dompet/Uang Bersama.

Transfer antar akun hanya memindahkan alokasi uang, tidak dihitung sebagai pemasukan atau pengeluaran. Setiap tujuan tabungan memiliki akun saldo sendiri.

## Penjualan tunai dan Piutang Modal Dagang
Penjualan tunai menggunakan satu formulir yang otomatis membuat pemasukan sebesar harga jual dan pengeluaran modal barang pada akun sumber yang dipilih; kedua catatan disimpan bersama dan dibatalkan sebagai satu kesatuan. Penjualan yang belum lunas dapat dicatat bersama nama dan nomor WhatsApp pelanggan serta modal barang. Jika modal belum dicatat sebagai pengeluaran, aplikasi otomatis mencatatnya satu kali pada akun sumber dan tanggal pembayaran yang dipilih; jika sudah dicatat, pengguna dapat menandainya agar tidak terpotong lagi. Penjualan kredit belum menjadi pemasukan kas. Setiap pembayaran pelanggan yang benar-benar diterima dicatat sebagai pemasukan pada akun tujuan, sementara sisa piutang dan laba/rugi kotor dihitung otomatis. Pengingat WhatsApp membuka pesan penagihan yang sudah diisi otomatis.

Backend piutang berada di `Receivables.gs`. Skema database menambahkan tabel `RECEIVABLES` dan kolom `receivable_id` di akhir tabel `TRANSACTIONS` secara aditif, tanpa menghapus atau menulis ulang data transaksi lama.

## Struktur file
- `index.html`, `assets/` — frontend GitHub Pages.
- `assets/config.js` — URL deployment GAS (URL deployment bukan password atau token).
- `RpcBridge.html` — jembatan RPC aktif yang dipanggil oleh `Auth.gs`; `Bridge.html` adalah file lama dan tidak dipakai.
- `Config.gs` — konfigurasi backend dan origin frontend yang diizinkan.
- `Database.gs` — pembuatan tabel dan helper database.
- `Auth.gs` — halaman bridge, RPC allowlist, dan profil pengguna.
- `FinanceService.gs` — transaksi, saldo, transfer, tujuan tabungan, riwayat, koreksi, dan pembatalan.
- `Receivables.gs` — pencatatan penjualan kredit, daftar piutang, dan penerimaan pembayaran.
- `HabitService.gs` — target kebiasaan, pencatatan harian, visibilitas pasangan, statistik 7 hari, dan arsip.
- `docs/` — aturan bisnis dan panduan instalasi.
- `TESTING.md` — skenario uji sebelum dipakai dengan data sebenarnya.

## Catatan keamanan
Jangan masukkan ID spreadsheet, token, password, email pribadi, atau data transaksi ke GitHub. URL deployment GAS di `assets/config.js` memang terlihat oleh pengunjung website; URL itu bukan kredensial. Akses data tetap wajib diperiksa ulang oleh GAS berdasarkan sesi aplikasi yang valid dan akun anggota keluarga yang aktif. Kata sandi awal hanya diberikan melalui inisialisasi admin, tidak disimpan sebagai teks biasa, dan wajib diganti saat login pertama.

GitHub Pages adalah website publik. Jangan meletakkan data keluarga di frontend atau di file repository. Bila akun GitHub menggunakan paket Free, repository untuk GitHub Pages harus public; source code website akan dapat dibaca publik. Pertimbangkan hal ini sebelum mengaktifkan Pages.

Fondasi kode ini belum diverifikasi melalui deployment dan pengujian langsung di Apps Script. Gunakan data dummy sampai seluruh skenario uji lulus.


## PWA / pemasangan di HP
- Aplikasi dapat dipasang melalui Chrome Android menggunakan tombol **Pasang aplikasi** atau menu browser **Instal aplikasi / Tambahkan ke layar utama**.
- Kerangka HTML, CSS, JavaScript, konfigurasi backend, manifest, dan ikon disimpan melalui service worker agar halaman dapat dibuka kembali saat offline.
- Pencatatan transaksi dan kebiasaan tetap membutuhkan internet karena penyimpanan utama berada di Google Apps Script dan Google Sheets. Mode offline belum menyimpan transaksi lokal untuk sinkronisasi tertunda.
