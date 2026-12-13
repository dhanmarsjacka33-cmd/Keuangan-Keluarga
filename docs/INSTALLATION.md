# Instalasi Apps Script

1. Buka https://script.google.com dengan akun Google admin dan buat project **Keuangan Keluarga**.
2. Salin semua file .gs, .html, dan appsscript.json dari repository ke project Apps Script.
3. Jalankan fungsi initializeDatabase() dari editor Apps Script dan berikan izin. Fungsi ini membuat spreadsheet database serta tabel awal.
4. Simpan URL spreadsheet dari hasil eksekusi.
5. Tambahkan pasangan melalui fungsi pembantu sementara:
   function addSpouseOnce(){ return addFamilyMember('EMAIL_PASANGAN','Istri'); }
   Ganti placeholder dengan email Google pasangan, jalankan sekali, lalu hapus fungsi pembantu agar email pribadi tidak tertinggal di kode.
6. Bagikan spreadsheet database sebagai Editor ke akun pasangan.
7. Deploy > New deployment > Web app. Pilih Execute as: User accessing the web app. Pilih akses yang mengizinkan pengguna membuka halaman login Google; allowlist email tetap memeriksa akses di server.
8. Uji dengan akun admin dan pasangan sebelum memakai data asli.

## Sinkronisasi opsional dengan clasp
Install Node.js dan clasp, jalankan clasp login. Salin .clasp.json.example sebagai .clasp.json dan isi Script ID. File .clasp.json diabaikan Git. Gunakan clasp pull/push untuk sinkronisasi. Jangan commit token atau kredensial.

## Saldo awal
Setelah database dibuat, ambil account_id dari sheet ACCOUNTS. Buat fungsi pembantu lokal untuk memanggil setOpeningBalance(accountId, nominal, '2026-12-13') bagi setiap akun. Setiap akun hanya boleh memiliki satu saldo awal pada fondasi ini.
