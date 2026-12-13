# Keuangan Keluarga

Aplikasi keuangan keluarga berbasis Google Apps Script + Google Sheets. GitHub menyimpan source code dan riwayat pengembangan.

## Aturan inti
Kas Keluarga = Dompet Suami + Dompet Istri + seluruh Tabungan + Modal Dagang. Kas Keluarga adalah total kekayaan hasil perhitungan, bukan akun yang dapat dipakai untuk transaksi. Tidak ada Dompet/Uang Bersama.

Transfer antar akun hanya memindahkan alokasi uang, tidak dihitung sebagai pemasukan atau pengeluaran. Setiap tujuan tabungan memiliki akun saldo sendiri.

## Teknologi
- Backend: Google Apps Script V8
- Database: Google Sheets
- UI: HTML, CSS, JavaScript mobile-first
- Source control: GitHub
- Sinkronisasi opsional: clasp

## File utama
- Config.gs — konfigurasi dan akses
- Database.gs — pembuatan tabel dan helper database
- Auth.gs — web app dan profil pengguna
- FinanceService.gs — transaksi, saldo, transfer, tujuan tabungan
- Index.html, Styles.html, Client.html — antarmuka
- docs/ — aturan bisnis, instalasi, dan pengujian

Jangan masukkan ID spreadsheet, token, password, email pribadi, atau data transaksi ke GitHub. Jangan gunakan data sungguhan sebelum pengujian selesai.
