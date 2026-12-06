# HiFin Verification System — unified starter v1.1

Paket ini menyatukan Admin Panel, Cloudflare Worker, Firebase, dan Android Verification Helper agar semuanya memakai satu kontrak API. Worker terpadu berada di `worker/src/index.js` dan merupakan file yang harus dipasang pada Worker Cloudflare yang sudah dibuat.

## Status integrasi

Konfigurasi Firebase pada paket ini cocok dengan project yang digunakan pada percakapan:

- Firebase Project ID: `hifin-verification`
- Firebase Auth: Email/Password
- Worker: `https://hifin-verification-api.ssuu9640.workers.dev`
- Super Admin UID sudah diset pada environment Worker dan dokumen admin telah berhasil didaftarkan.
- Firebase Web App API Key, Auth Domain, dan App ID pada `admin/index.html` sudah menggunakan konfigurasi project tersebut.

Jangan mengirim Service Account JSON, private key, password, Firebase ID token, atau Worker Secrets kepada siapa pun. Firebase Web API Key adalah bagian konfigurasi client Firebase dan memang tampil pada halaman web; jangan menyamakannya dengan private key Service Account.

## Isi paket

- `worker/src/index.js` — satu backend terpadu untuk Admin Panel dan Android.
- `admin/index.html` — panel administrator berbasis Firebase Authentication.
- `firebase/public/index.html` — salinan siap-hosting dari Admin Panel.
- `firebase/firestore.rules` — menolak akses langsung dari browser/Android ke Firestore.
- `android-helper/` — source Java dan konfigurasi Gradle untuk membuat DEX verifikasi.
- `docs/api-reference.md` — dokumentasi endpoint.
- `docs/firestore-schema.md` — struktur dokumen Firestore.

## 1. Perbarui Worker Cloudflare yang sudah ada

Worker yang sedang berjalan adalah `hifin-verification-api`. Jangan membuat Worker baru.

Sebelum deploy, perbarui Secret `LICENSE_HASH_SECRET` menjadi nilai acak baru karena nilai sebelumnya sempat terlihat di chat. Jalankan di Termux:

```bash
openssl rand -hex 32
```

Simpan hasilnya langsung di Cloudflare Dashboard, jangan tempel ke chat atau ke dalam file source.

Pada Cloudflare Dashboard:

1. Buka Workers & Pages → `hifin-verification-api` → Edit Code.
2. Buka file `worker/src/index.js` dari paket ini.
3. Ganti seluruh kode Worker lama dengan isi file tersebut.
4. Pilih Save and Deploy.

Pastikan pengaturan Worker berikut tetap tersedia:

| Nama | Jenis | Isi |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Secret | Seluruh JSON Service Account Firebase |
| `LICENSE_HASH_SECRET` | Secret | Secret acak baru, minimal 32 karakter |
| `FIREBASE_WEB_API_KEY` | Secret | Boleh tetap disimpan dari konfigurasi awal; Worker terpadu memverifikasi token Firebase memakai signing keys Google |
| `SUPER_ADMIN_UID` | Variable | UID Super Admin yang sudah didaftarkan |

Jangan taruh Service Account JSON atau secret di source code, APK, halaman HTML, atau GitHub.

Uji URL berikut setelah deploy:

`https://hifin-verification-api.ssuu9640.workers.dev/health`

Respons yang diharapkan memuat `success: true`, `status: "online"`, dan `project: "hifin-verification"`.

Worker terpadu mendukung dua keluarga endpoint admin: endpoint `/admin/...` untuk Admin Panel dan alias `/api/apps` serta `/api/licenses` untuk kompatibilitas dengan Backend A sebelumnya.

## 2. Terbitkan Admin Panel melalui Firebase Hosting

File panel sudah dikonfigurasi dengan Firebase Web App project `hifin-verification` dan Worker URL di atas.

Dari Termux, pindah ke folder `firebase` di dalam folder proyek yang sudah diekstrak. Contoh:

```bash
pkg install nodejs-lts -y
npm install -g firebase-tools
cd ~/HiFin-Verification-System/firebase
cp .firebaserc.example .firebaserc
```

Periksa `.firebaserc`; pastikan project ID adalah `hifin-verification`. Lalu login dan deploy Hosting:

```bash
firebase login
firebase deploy --only hosting
```

Jika nama folder proyek di perangkat berbeda, sesuaikan perintah `cd`. Setelah deployment, buka URL Hosting yang diberikan Firebase, kemudian login memakai akun Super Admin Firebase yang sudah dibuat.

Panel akan memanggil `GET /api/admin/me` lebih dahulu. Akun hanya boleh masuk jika ID token valid dan dokumen `admins/{uid}` memiliki role `admin` atau `super_admin` serta status aktif. Bootstrap Super Admin sudah berhasil pada project ini sehingga tidak perlu dijalankan berulang.

Untuk CORS, Worker menggunakan `*` secara default dan semua operasi admin tetap memerlukan Firebase ID token. Setelah domain Hosting diketahui, `ADMIN_ORIGIN` boleh ditetapkan menjadi origin panel yang tepat di Cloudflare untuk membatasi origin browser.

## 3. Daftarkan aplikasi pertama di Admin Panel

Gunakan data contoh berikut untuk APK contoh yang telah diinspeksi dalam proyek starter:

| Kolom | Nilai contoh |
|---|---|
| App ID | `APP001` |
| Application Name | `HiFin Inject` |
| Package Name | `com.nikumods.esp` |
| Status | Enabled |
| Default Duration | `24` jam |
| Default Maximum Devices | `1` |

Package Name wajib benar-benar sama dengan package aplikasi target. Data contoh di atas merujuk pada APK contoh dalam paket starter. Jika APK yang akan dipasangi verifikasi berbeda, gunakan package name APK tersebut.

App ID `APP001` dipakai pada Android Helper bawaan. Jika memilih App ID berbeda, ubah `APP_ID` di `VerificationActivity.java` sebelum membangun helper DEX.

## 4. Buat dan uji license key

Pada tab Key Management:

1. Pilih aplikasi `APP001`.
2. Pilih Random Key atau Custom Key.
3. Pilih durasi jam/hari/custom.
4. Pilih kapan masa berlaku dimulai: aktivasi pertama atau saat key dibuat.
5. Atur Maximum Devices.
6. Tekan Generate Verification Key dan simpan key yang ditampilkan. Key asli hanya diberikan satu kali.

Worker menyimpan hash key, bukan teks key asli. Hash memakai `SHA-256(LICENSE_HASH_SECRET + ':' + normalizedKey)`. Karena itu, jangan mengganti Secret setelah key mulai diterbitkan kecuali siap memigrasikan atau menerbitkan ulang semua key yang ada.

Uji terlebih dahulu dengan instalasi Android percobaan dan license key percobaan. Coba key valid, key salah, aplikasi dinonaktifkan, key disabled/revoked, kedaluwarsa, serta batas perangkat.

## 5. Fungsi backend yang tersedia

- Firebase ID token diverifikasi secara kriptografis menggunakan public signing keys Firebase.
- Role admin dibaca dari Firestore `admins/{uid}`.
- Aplikasi didaftarkan dengan App ID dan Package Name.
- License key random/custom disimpan sebagai hash.
- Masa berlaku dapat dimulai saat dibuat atau aktivasi pertama.
- Aktivasi pertama mencatat installation ID dan membatasi jumlah perangkat.
- Sesi Android berlaku 12 jam dan diperiksa ulang pada pembukaan aplikasi.
- Admin dapat enable, disable, revoke, dan reset aktivasi.
- Dynamic buttons HTTPS disimpan per aplikasi dan dikirim ke layar Android.
- Perubahan admin penting menghasilkan dokumen `auditLogs`.

## 6. Build Android Verification Helper

Lingkungan ini tidak menyediakan Android SDK/D8/Gradle sehingga paket ini menyediakan source Java, bukan DEX siap tempel.

Source sudah diarahkan ke:

- API Base: `https://hifin-verification-api.ssuu9640.workers.dev`
- App ID: `APP001`
- Original Entry Activity: `com.lunarwire.LoginActivity`

Pastikan App ID dan package name aplikasi sudah terdaftar sebelum build. Buka folder `android-helper` memakai Android Studio atau AndroidIDE dengan JDK 17 dan Android SDK yang sesuai, lalu build module `app`.

Setelah APK helper dibangun:

1. Ambil `classes.dex` dari APK helper.
2. Pada APK target yang sudah mempunyai `classes.dex`, `classes2.dex`, dan `classes3.dex`, namai DEX helper menjadi `classes4.dex`.
3. Masukkan `classes4.dex` ke root APK target.
4. Gabungkan deklarasi Activity dari `android-helper/target-manifest-snippet.xml` ke manifest target.
5. Jangan membuat deklarasi kedua untuk `com.lunarwire.LoginActivity` jika Activity itu sudah ada. Hapus hanya intent-filter MAIN/LAUNCHER dari deklarasi yang sudah ada, dan pertahankan Activity agar dapat dibuka setelah verifikasi.
6. Pastikan `VerificationActivity` yang baru menjadi satu-satunya Activity dengan intent-filter MAIN/LAUNCHER.
7. Rebuild dan sign APK. Uji pada salinan APK sebelum distribusi.

Layar verifikasi membuka `com.lunarwire.LoginActivity` setelah key valid, jadi alur login lama tetap dijalankan setelah gate HiFin.

## Batasan keamanan dan hal yang belum termasuk

- App ID dan Package Name yang dikirim client adalah identitas aplikasi, bukan bukti kriptografis. APK yang dimodifikasi dapat meniru nilai tersebut. Sistem ini tidak memeriksa SHA-256 sertifikat signing APK.
- Installation ID dibuat secara acak dan disimpan di SharedPreferences. Menghapus data atau instal ulang dapat menghasilkan ID baru; batas perangkat tetap diperiksa server-side, tetapi ini bukan hardware attestation.
- Sesi Android diperiksa saat aplikasi dibuka, bukan secara berkala selama aplikasi sedang berjalan.
- Audit log sudah ditulis tetapi belum ada halaman viewer audit log.
- UI untuk membuat akun admin tambahan belum disediakan. Admin tambahan perlu dibuat lewat Firebase Authentication, kemudian dokumen `admins/{uid}` dibuat melalui alur admin yang aman.
- Belum dibuat DEX akhir untuk APK target. Proses build, penggabungan manifest, signing, dan pengujian harus dilakukan di Android toolchain dan MT Manager.
- Free tiers memiliki kuota dan kebijakan yang dapat berubah. Pantau penggunaan Cloudflare Workers dan Firebase Spark. Paket ini tidak memerlukan Cloud Functions/Blaze.

## Troubleshooting singkat

- `ADMIN_ACCESS_DENIED`: pastikan dokumen `admins/{uid}` ada, `active: true` atau `status: "active"`, dan `role` adalah `super_admin` atau `admin`.
- `INVALID_AUTH_TOKEN`: keluar lalu login kembali ke Admin Panel; cek project ID Firebase pada konfigurasi web dan `project_id` Service Account.
- `WORKER_CONFIGURATION_INCOMPLETE` / pesan Secret: periksa nama Secret di Cloudflare dengan ejaan persis.
- `APPLICATION_NOT_AVAILABLE`: pastikan App ID terdaftar, status Enabled, dan package name cocok persis.
- `KEY_NOT_FOUND`: periksa key yang ditempel dan jangan ganti `LICENSE_HASH_SECRET` setelah key dibuat.
- Jika Worker mengembalikan 500, buka Worker → Logs untuk pesan runtime. Jangan mempublikasikan isi Secret atau log yang memuat token.

## 7. Implementasi ke APK contoh

Lihat `docs/IMPLEMENT-APK-INDONESIA.md` untuk hasil inspeksi package/Activity/manifest APK contoh, build `classes4.dex` melalui GitHub Actions, perubahan Manifest Editor MT Manager, langkah signing, dan daftar pengujian.

Workflow DEX berada di `.github/workflows/build-verification-dex.yml` dan dapat dijalankan manual dari tab GitHub Actions.
