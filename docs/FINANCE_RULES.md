# Aturan Keuangan Keluarga

## Kelompok saldo
1. Dompet Suami (HUSBAND_WALLET)
2. Dompet Istri (WIFE_WALLET)
3. Tabungan (SAVINGS), terdiri dari beberapa akun berdasarkan tujuan
4. Modal Dagang (BUSINESS_CAPITAL)

Tidak ada Kas Bersama atau Dompet Bersama.

## Kas Keluarga
Kas Keluarga = saldo Dompet Suami + saldo Dompet Istri + seluruh saldo Tabungan + saldo Modal Dagang. Ini angka total kekayaan, bukan akun transaksi dan tidak bisa diedit langsung.

## Jenis transaksi
- Pemasukan: akun tujuan bertambah.
- Pengeluaran: akun sumber berkurang.
- Transfer: akun sumber berkurang dan akun tujuan bertambah dalam satu transaksi. Total kekayaan tetap.
- Saldo awal: menetapkan saldo awal setiap akun satu kali.

Target tabungan bukan saldo tambahan. Memindahkan uang ke tabungan adalah transfer internal, bukan pengeluaran.

## Modal dagang
Modal Dagang adalah kelompok saldo yang dialokasikan untuk usaha. Omzet tidak sama dengan laba. Pencatatan piutang penjualan tersedia pada modul Piutang Modal Dagang. Persediaan dan laporan laba rugi masih memerlukan modul terpisah.

### Penjualan tunai
- Penjualan tunai dicatat melalui satu formulir dan satu panggilan backend yang membuat dua catatan buku kas secara bersamaan: pemasukan sebesar **harga jual penuh** ke akun penerima, serta pengeluaran sebesar **modal barang** dari akun sumber yang dipilih.
- Secara default, akun penerima dan sumber modal adalah Modal Dagang. Pengguna dapat memilih akun lain sesuai tempat uang penjualan diterima dan sumber uang pembelian barang dibayarkan.
- Pengeluaran modal memakai kategori **Pembelian Stok Dagang**; pemasukan memakai kategori **Pendapatan Usaha**. Jika modal barang nol, hanya pemasukan yang dibuat.
- Kedua catatan memakai identitas permintaan yang sama agar kirim ulang tidak menggandakan transaksi. Pembatalan dari riwayat membalik kedua catatan sebagai satu kesatuan; keduanya tidak dapat dikoreksi satu per satu.
- Laba/rugi kotor ditampilkan dan disimpan pada keterangan pemasukan sebagai harga jual dikurangi modal barang. Saldo akun berubah sesuai pemasukan dan pengeluaran yang benar-benar dicatat.
- Formulir ini bukan sistem persediaan atau laporan laba-rugi penuh; perhitungan stok tersisa dan HPP lintas stok memerlukan modul tersendiri.

## Piutang Modal Dagang
- Penjualan kredit disimpan sebagai piutang dan belum menjadi pemasukan. Ketika piutang dibuat, formulir juga meminta **modal barang** agar laba/rugi kotor dapat dihitung.
- Jika modal belum pernah dicatat sebagai pengeluaran, aplikasi membuat satu transaksi EXPENSE kategori **Pembelian Stok Dagang** dari akun sumber dan tanggal pembayaran yang dipilih. Saldo akun sumber berkurang pada saat pencatatan modal ini.
- Jika modal sudah pernah dicatat saat pembelian stok, pengguna memilih **Sudah dicatat sebagai pengeluaran**. Nilai modal tetap disimpan untuk menghitung laba/rugi kotor, tetapi tidak dibuatkan pengeluaran kedua.
- Harga jual dikurangi modal barang menjadi laba/rugi kotor. Penjualan kredit sendiri tidak menambah kas; kas hanya bertambah saat pembayaran pelanggan benar-benar diterima.
- Setiap pembayaran piutang dicatat sebagai transaksi pemasukan pada tanggal uang diterima dan menambah akun penerima yang dipilih. Pembayaran sebagian mengurangi sisa piutang.
- Nomor WhatsApp pelanggan disimpan bersama data piutang untuk membuka pengingat penagihan melalui WhatsApp Business pada Android.
- Kolom `receivable_id` pada TRANSACTIONS menghubungkan penerimaan pembayaran dan catatan pembaliknya dengan piutang. Transaksi pengeluaran modal tidak memakai `receivable_id` agar tidak salah dihitung sebagai pembayaran pelanggan.
- Piutang lama tetap tersimpan. Nilai modal tidak ditebak atau dipotong otomatis untuk data lama; modal lama yang belum dicatat harus disesuaikan satu kali secara manual atau melalui penyesuaian khusus.
- Piutang yang sudah lunas tetap tersimpan sebagai riwayat dan disembunyikan dari daftar piutang aktif secara default; riwayat dapat dibuka dari bagian **Riwayat piutang lunas**. Data penjualan dan pembayaran tidak dihapus.

## Keamanan dan koreksi
Akses diverifikasi di server berdasarkan email Google yang diizinkan. Transaksi dicatat dengan identitas pencatat. Koreksi/pembatalan transaksi dari UI belum tersedia; jangan menghapus baris transaksi secara manual.

## Database pelanggan

- Master pelanggan disimpan terpisah pada tabel `CUSTOMERS` dengan ID tetap, nama, nomor WhatsApp, catatan, dan status aktif.
- Penjualan piutang baru dapat dihubungkan ke `customer_id`; pelanggan tersimpan dapat dipilih kembali agar nama dan WhatsApp terisi otomatis.
- Riwayat piutang lama diimpor otomatis ke master pelanggan berdasarkan nomor WhatsApp yang dinormalisasi. Proses ini hanya menambahkan data pelanggan dan mengisi relasi `customer_id`; nilai penjualan, pembayaran, dan transaksi lama tidak diubah.
- Ringkasan pelanggan menampilkan jumlah penjualan, total nilai penjualan, total pembayaran, sisa piutang, dan riwayat pembelian.
