# CekBerkas PPHP

Aplikasi web untuk memeriksa kesesuaian dokumen administrasi hasil pekerjaan (SP/SPK/Kontrak, BA Pemeriksaan, BAST, BA Pembayaran, Kuitansi, Resume, dll).

- Gratis, tanpa server, tanpa biaya bulanan.
- Semua dokumen diproses **di perangkat sendiri** (tidak dikirim ke mana pun).
- Bisa di-install di HP dan laptop, dan tetap jalan tanpa internet.
- Membaca Word (.docx), PDF, dan foto/scan (OCR bahasa Indonesia).

## Cara online-kan (gratis), pilih salah satu

### A. Netlify Drop (paling mudah, ±2 menit)
1. Ekstrak ZIP ini sampai muncul folder `cekberkas`.
2. Buka https://app.netlify.com/drop lalu daftar/masuk gratis (bisa pakai akun Google).
3. Seret **folder `cekberkas`** ke halaman itu.
4. Netlify memberi alamat seperti `https://nama-acak.netlify.app`. Nama bisa diganti di *Site configuration → Change site name*, misalnya `cekberkas-pphp`.
5. Buka alamat itu di HP, lalu pasang (lihat di bawah).

### B. GitHub Pages
1. Buat akun di github.com, lalu buat repository baru (mis. `cekberkas`, Public).
2. *Add file → Upload files*, lalu seret **isi** folder `cekberkas` (bukan foldernya) dan Commit.
3. Buka *Settings → Pages*: Source = *Deploy from a branch*, Branch = `main`, folder `/ (root)`, lalu Save.
4. Tunggu 1–2 menit. Alamatnya: `https://NAMAAKUN.github.io/cekberkas/`.

## Pasang di HP / laptop
- **Android (Chrome):** buka alamatnya, menu ⋮, lalu *Instal aplikasi / Tambahkan ke layar utama*.
- **iPhone (Safari):** tombol Bagikan, lalu *Tambah ke Layar Utama*.
- **Laptop (Chrome/Edge):** klik ikon instal di ujung kanan kolom alamat.

Buka sekali dalam keadaan online, setelah itu bisa dipakai offline. Fitur foto (OCR) mengunduh ±8 MB saat pertama kali dipakai.

## Catatan
- Jangan membuka `index.html` dengan klik dua kali (file://). Pembaca PDF/foto dan mode offline hanya jalan bila dibuka lewat alamat http(s).
- Riwayat tersimpan di browser masing-masing perangkat. Gunakan *Riwayat → Cadangkan / Pulihkan* untuk memindahkan.
- Tarif pajak, denda, batas materai, dan Standar Harga Satuan bisa diubah di menu *Pengaturan*.

## Struktur
```
index.html            tampilan
css/style.css         gaya
js/util.js            angka, terbilang, tanggal
js/extract.js         pembaca Word/PDF/foto
js/model.js           jenis dokumen, jenis belanja, tabel rincian
js/rules.js           semua aturan pemeriksaan
js/report.js          laporan cetak/Word
js/app.js             antarmuka
sw.js                 mode offline
vendor/               pustaka pihak ketiga (JSZip, PDF.js, Tesseract.js)
```
