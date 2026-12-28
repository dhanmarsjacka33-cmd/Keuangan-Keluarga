# Instalasi Keuangan Keluarga

Aplikasi memakai GitHub Pages sebagai frontend, Google Apps Script (GAS) sebagai backend, dan Google Sheets sebagai database.

## A. Backend Google Apps Script

1. Buka project Apps Script yang sudah terhubung dengan database keluarga.
2. Pastikan file berikut ada di project GAS: seluruh file `.gs`, file HTML **`RpcBridge.html`** (nama file di editor Apps Script: `RpcBridge`), dan `appsscript.json`. File `Bridge.html` lama tidak dipakai oleh versi ini.
3. Periksa bahwa `Auth.gs` menjalankan `HtmlService.createTemplateFromFile('RpcBridge')`. Nama file HTML harus sama persis dengan nama template tersebut.
4. Pastikan tabel `USERS` berisi akun keluarga aktif dengan email yang benar. Di **Project Settings > Script Properties**, tambahkan `KK_INITIAL_PASSWORD` dengan nilai kata sandi awal yang disepakati. Simpan file backend terbaru, lalu jalankan `initializeFamilyPasswords()` satu kali dari editor Apps Script menggunakan akun admin/deployer. Fungsi ini hanya mengisi hash kata sandi awal untuk akun aktif yang belum memiliki kata sandi; kata sandi asli tidak disimpan. Setelah berhasil, hapus Script Property `KK_INITIAL_PASSWORD`.
5. Pastikan `appsscript.json` memiliki pengaturan berikut:
   - `webapp.executeAs`: `USER_DEPLOYING`
   - `webapp.access`: `ANYONE_ANONYMOUS`
   - OAuth scope `https://www.googleapis.com/auth/spreadsheets`.
6. Buka **Deploy > Manage deployments**, edit deployment Web App yang digunakan, pilih **Execute as: Me** dan **Who has access: Anyone**, lalu pilih **New version** dan deploy. Pastikan URL `/exec` tetap sama seperti yang dipakai frontend.
7. Setelah mengubah file backend, selalu terbitkan versi deployment baru. Menyimpan file di editor saja tidak memperbarui deployment aktif.

### Aktivasi Piutang Modal Dagang

Untuk mengaktifkan fitur piutang pada database keluarga yang sudah berjalan, perbarui backend dengan file berikut dari branch `main`:

- Ganti isi `Database.gs`, `FinanceService.gs`, dan `Auth.gs` dengan versi terbaru.
- Tambahkan file script baru bernama `Receivables.gs` dan salin seluruh isinya.
- Ganti isi file HTML `RpcBridge.html` dengan versi terbaru agar dua aksi piutang masuk ke allowlist RPC.
- Simpan seluruh perubahan, lalu terbitkan **New version** pada deployment Web App yang sama. URL `/exec` tidak perlu diganti.
- Setelah deployment baru aktif, buka aplikasi dan tekan Perbarui. Pemanggilan awal akan membuat tabel `RECEIVABLES` dan menambahkan kolom `receivable_id` di ujung tabel `TRANSACTIONS` secara otomatis. Migrasi ini bersifat tambahan; jangan menghapus sheet atau menjalankan reset database.

Jangan menjalankan ulang inisialisasi kata sandi untuk aktivasi fitur piutang. Tidak diperlukan reset atau penghapusan data keluarga.


### Pembaruan pencatatan modal barang pada piutang

Untuk mengaktifkan formulir piutang yang mencatat modal barang:

1. Ganti isi file `Database.gs`, `Receivables.gs`, dan `FinanceService.gs` pada project Apps Script dengan versi terbaru dari branch `main`.
2. Simpan perubahan, lalu buka **Deploy > Manage deployments**, edit Web App yang sama, pilih **New version**, dan deploy. URL `/exec` tetap sama.
3. Saat aplikasi membaca tabel `RECEIVABLES`, backend akan menambahkan kolom `cost_amount`, `cost_account_id`, `cost_date`, `cost_already_recorded`, dan `cost_transaction_id` di bagian paling kanan. Data dan kolom lama tidak dihapus atau ditulis ulang.
4. Setelah backend aktif, muat ulang aplikasi GitHub Pages. Tidak perlu membuat spreadsheet baru atau menjalankan ulang `initializeDatabase()`.

Penting: perbarui dan deploy GAS **sebelum** menggunakan formulir frontend terbaru. Jika fitur modal belum terdeteksi, tombol Simpan piutang akan dinonaktifkan sampai ketiga file backend mendukungnya. Piutang lama tetap dipertahankan dan nilai modalnya tidak akan ditebak atau dipotong otomatis.

### Catatan autentikasi

- Pengguna masuk memakai email anggota keluarga yang sudah aktif di tabel `USERS` dan kata sandi.
- Kata sandi awal diambil dari Script Property `KK_INITIAL_PASSWORD`. Pengguna wajib menggantinya saat login pertama kali dengan kata sandi minimal 8 karakter.
- Backend hanya menyimpan hash kata sandi dengan salt; kata sandi asli tidak disimpan.
- Setelah login, aplikasi menyimpan sesi selama 30 hari pada browser/perangkat tersebut.
- Pengguna tidak perlu keluar dari akun Google Chrome atau mengganti akun Google. Login aplikasi tidak lagi memakai Google Sign-In atau kode OTP email.

## B. Frontend GitHub Pages

1. Pastikan `index.html`, `assets/`, `manifest.webmanifest`, dan `sw.js` berada di repository.
2. Periksa `assets/config.js`. Nilai `backendUrl` harus berupa URL deployment GAS yang berakhiran `/exec`.
3. Buka repository GitHub > **Settings > Pages**. Gunakan branch `main` dan folder `/(root)`.
4. Alamat halaman untuk repository ini adalah:
   `https://dhanmarsjacka33-cmd.github.io/Keuangan-Keluarga/`
5. Origin frontend yang diizinkan backend disimpan di `Config.gs` sebagai `https://dhanmarsjacka33-cmd.github.io`. Bila domain berubah, sesuaikan daftar origin dan deploy ulang GAS.

## C. Pemeriksaan koneksi

1. Buka halaman GitHub Pages dan muat ulang penuh setelah deployment Pages berhasil.
2. Banner koneksi harus berubah menjadi **Terhubung ke backend** sebelum permintaan login dikirim.
3. Jika muncul pesan **Jembatan GAS belum mengirim sinyal siap**, periksa bahwa file HTML bernama `RpcBridge` ada di project GAS dan versi Web App terbaru sudah dideploy. File yang dipanggil `Auth.gs` adalah `RpcBridge`, bukan `Bridge`.
4. Setelah koneksi bridge berstatus siap, masuk menggunakan email dan kata sandi akun keluarga.

## D. Sinkronisasi menggunakan clasp (opsional)

File `.claspignore` memasukkan seluruh file `.gs`, `RpcBridge.html`, dan `appsscript.json` ke pengiriman GAS. File frontend GitHub Pages tidak ikut dikirim ke project GAS. File HTML aktif yang wajib ikut terkirim adalah `RpcBridge.html`; file `Bridge.html` lama tidak digunakan oleh backend versi ini.

## E. Pengujian dan keamanan

Gunakan data uji atau salinan spreadsheet untuk skenario transaksi, koreksi, pembatalan, dan pengujian awal. Jangan menaruh ID spreadsheet, token sesi, password, atau data transaksi keluarga di repository publik. URL deployment GAS di frontend bukan password, tetapi semua aksi data tetap harus divalidasi oleh backend.
