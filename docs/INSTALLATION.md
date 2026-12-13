# Instalasi Keuangan Keluarga

Aplikasi dibagi menjadi dua deployment: GitHub Pages untuk tampilan dan Google Apps Script untuk backend.

## A. Siapkan backend Google Apps Script

1. Buka https://script.google.com dengan akun Google admin dan buat project **Keuangan Keluarga**.
2. Salin file backend dari repository ke project GAS: semua file `.gs`, `Bridge.html`, dan `appsscript.json`. Jangan salin `index.html` atau folder `assets/` ke GAS.
3. Jalankan `initializeDatabase()` dari editor Apps Script satu kali dan berikan izin. Fungsi ini membuat spreadsheet database beserta tabel awal.
4. Simpan URL spreadsheet hasil eksekusi.
5. Tambahkan pasangan melalui fungsi pembantu sementara:
   ```javascript
   function addSpouseOnce() {
     return addFamilyMember('EMAIL_PASANGAN', 'Istri');
   }
   ```
   Ganti placeholder dengan email Google pasangan, jalankan sekali, lalu hapus fungsi pembantu dari project.
6. Bagikan spreadsheet database sebagai **Editor** kepada akun pasangan. Dengan deployment sebagai pengguna yang mengakses, akun pasangan perlu memiliki izin ke spreadsheet.
7. Buka **Deploy > New deployment > Web app**. Pilih **Execute as: User accessing the web app**. Pilih akses yang mengizinkan anggota keluarga membuka web app; allowlist email tetap memeriksa siapa yang boleh memakai data.
8. Deploy dan salin URL berakhiran `/exec`. Jangan menaruh URL spreadsheet atau kredensial lain di frontend.
9. Setelah mengubah file GAS, buat versi deployment baru atau edit deployment yang sudah ada agar perubahan backend aktif.

### Otorisasi akun Google pertama kali

Jika halaman GitHub Pages tidak bisa mengotorisasi Google dari iframe, buka URL GAS `/exec` langsung di tab baru. Pada halaman **Keuangan Keluarga — koneksi backend**, tekan **Periksa akses akun Google** dan selesaikan layar izin Google. Setelah berhasil, kembali ke GitHub Pages dan muat ulang. Ulangi menggunakan akun pasangan saat menguji akun pasangan.

## B. Siapkan frontend GitHub Pages

1. Pastikan file `index.html` berada di root repository bersama folder `assets/`.
2. Buka `assets/config.js` dan isi `backendUrl` dengan URL deployment GAS yang berakhiran `/exec`. URL ini dapat dilihat publik dan bukan password/token.
3. Buka repository GitHub > **Settings > Pages**.
4. Pada **Build and deployment**, pilih **Deploy from a branch**, branch `main`, folder `/(root)`, lalu simpan.
5. Tunggu sampai GitHub menampilkan alamat website Pages. Untuk repository ini alamat project Pages yang diharapkan adalah:
   `https://dhanmarsjacka33-cmd.github.io/Keuangan-Keluarga/`
6. Origin yang diizinkan backend sudah dikonfigurasi di `Config.gs` sebagai `https://dhanmarsjacka33-cmd.github.io`. Bila memakai domain lain, sesuaikan `frontendOrigins` lalu deploy ulang GAS.

### Catatan paket dan privasi GitHub Pages

Menurut dokumentasi GitHub, GitHub Pages pada GitHub Free mensyaratkan repository public. Pada paket yang mendukung Pages dari repository private, situs yang diterbitkan tetap dapat diakses publik. Jangan menyimpan data pribadi keluarga di repository atau frontend. Bila tidak ingin source frontend dibuka publik, gunakan paket GitHub yang mendukung Pages dari repository private; tetap anggap URL situsnya dapat diakses publik.

## C. Cara kerja komunikasi

1. Halaman GitHub Pages memuat iframe backend GAS.
2. Frontend dan iframe bertukar pesan menggunakan `postMessage`; origin frontend diperiksa oleh bridge.
3. Bridge hanya meneruskan tiga aksi yang diizinkan: membaca dashboard, membuat transaksi, dan membuat tujuan tabungan.
4. GAS memeriksa akun Google dan memvalidasi data sebelum mengubah Google Sheets.

Frontend tidak memanggil Google Sheets secara langsung. Jangan menambah route RPC tanpa validasi akses dan validasi input di backend.

## D. Saldo awal

Setelah database dibuat, ambil `account_id` dari sheet `ACCOUNTS`. Buat fungsi pembantu lokal di GAS untuk memanggil `setOpeningBalance(accountId, nominal, '2026-12-13')` bagi setiap akun. Setiap akun hanya boleh memiliki satu saldo awal.

## E. Sinkronisasi dengan clasp (opsional)

Install Node.js dan clasp, lalu jalankan `clasp login`. Salin `.clasp.json.example` sebagai `.clasp.json` dan isi Script ID. File `.clasp.json` diabaikan Git.

File `.claspignore` sengaja hanya memasukkan file `.gs`, `Bridge.html`, dan `appsscript.json`, sehingga frontend GitHub Pages tidak ikut dikirim ke project GAS.

## F. Catatan pengujian

Pastikan akun admin dan pasangan dapat masuk, akun yang tidak diizinkan ditolak, dan perubahan saldo hanya terjadi melalui GAS. Gunakan data dummy sebelum seluruh skenario pada `TESTING.md` lulus.
