# Implementasi HiFin Verification ke APK contoh

## Hasil inspeksi APK contoh

- Package name dari AndroidManifest.xml: `com.nikumods.esp`
- Launcher awal: `com.lunarwire.LoginActivity`
- Halaman utama yang terdaftar: `com.lunarwire.MainActivity`
- Application class: `bin.mt.signature.KillerApplication`
- DEX yang sudah ada: `classes.dex`, `classes2.dex`, `classes3.dex`
- Permission `android.permission.INTERNET` sudah ada.
- `LoginActivity` saat ini `exported=true` dan memiliki intent-filter `MAIN` + `LAUNCHER`.

`VerificationActivity.java` dalam folder `android-helper` sudah diatur dengan:

- Worker: `https://hifin-verification-api.ssuu9640.workers.dev`
- App ID: `APP001`
- Tujuan setelah verifikasi berhasil: `com.lunarwire.LoginActivity`
- Package Name dikirim otomatis dengan `getPackageName()`; pada APK contoh nilainya `com.nikumods.esp`.

## Prasyarat sebelum APK digabung

1. Deploy Worker terpadu v3, bukan Worker awal yang hanya menyediakan `/health` dan endpoint admin dasar.
2. Rotasi `LICENSE_HASH_SECRET` yang sempat tampil di chat, lalu jangan menggantinya setelah license key mulai diterbitkan.
3. Di Admin Panel daftarkan aplikasi dengan App ID `APP001`, Package Name `com.nikumods.esp`, status Enabled.
4. Buat satu license key uji.
5. Uji endpoint `/api/config`, `/api/verify`, dan `/api/session/check` sebelum membagikan APK.

## Build kelas Java menjadi DEX dengan GitHub Actions

Source Java tidak dapat langsung dimasukkan ke APK. Build workflow tersedia di `.github/workflows/build-verification-dex.yml`.

1. Buat repository GitHub kosong.
2. Upload isi proyek dari ZIP ini ke repository, termasuk folder tersembunyi `.github/workflows`.
3. Buka tab **Actions** repository. Izinkan Actions bila GitHub meminta.
4. Pilih workflow **Build HiFin Verification DEX**.
5. Tekan **Run workflow**.
6. Tunggu sampai job berstatus hijau.
7. Buka hasil run dan unduh artifact `hifin-verification-classes4-dex`.
8. Ekstrak artifact. Ambil `classes4.dex` saja untuk digabung ke APK target. File helper APK unsigned hanya untuk pemeriksaan, bukan dipasang sebagai pengganti APK target.

Workflow memakai JDK 17, Android SDK platform 35, dan Gradle 8.9 agar sesuai dengan Android Gradle Plugin 8.7.3 yang ada pada modul helper.

## Gabungkan ke APK dengan MT Manager

Kerjakan pada salinan APK, jangan pada satu-satunya file asli.

1. Buka APK target menggunakan MT Manager sebagai arsip.
2. Tambahkan file `classes4.dex` ke direktori root APK, sejajar dengan `classes.dex`, `classes2.dex`, dan `classes3.dex`. Jangan menimpa DEX yang sudah ada.
3. Buka `AndroidManifest.xml` melalui Manifest Editor MT Manager.
4. Pada deklarasi `com.lunarwire.LoginActivity`, hapus hanya intent-filter yang berisi action `android.intent.action.MAIN` dan category `android.intent.category.LAUNCHER`.
5. Ubah `android:exported` untuk `com.lunarwire.LoginActivity` menjadi `false`. Manifest contoh tidak menunjukkan intent-filter lain untuk Activity ini. Activity tetap dapat dibuka oleh Activity lain dalam aplikasi yang sama.
6. Tambahkan Activity berikut di dalam elemen `<application>`:

```xml
<activity
    android:name="com.hifin.verification.VerificationActivity"
    android:exported="true"
    android:screenOrientation="portrait">
    <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
    </intent-filter>
</activity>
```

7. Jangan menambahkan permission INTERNET lagi; permission itu sudah ada di manifest APK contoh.
8. Jangan menghapus atau mengganti `android:name="bin.mt.signature.KillerApplication"`, deklarasi `MainActivity`, `TunSvc`, atau `CoreSvc`.
9. Simpan manifest, rebuild APK, lalu sign APK dengan MT Manager.

## Mengapa LoginActivity dibuat non-exported?

Di APK asli `LoginActivity` berstatus `exported=true`. Sekadar menghapus label launcher belum cukup untuk mencegah aplikasi lain membuka Activity itu secara langsung dan melewati layar verifikasi. Menjadikannya `exported=false` tetap memungkinkan `VerificationActivity` di dalam package yang sama memanggilnya setelah server menyetujui key.

## Uji wajib sebelum distribusi

- Instal APK hasil rebuild pada perangkat uji.
- Saat pertama dibuka, layar HiFin Verification harus tampil.
- Key yang salah harus ditolak.
- Key yang benar untuk `APP001` harus membuka `com.lunarwire.LoginActivity`.
- Tutup dan buka lagi aplikasi; sesi valid seharusnya lolos pemeriksaan sesi server.
- Coba disable/revoke key dari Admin Panel; sesi berikutnya harus ditolak.
- Uji tanpa internet: layar verifikasi tidak boleh melewati gate secara otomatis.

## Batasan dan catatan tanda tangan

- Mengubah APK lalu menandatanganinya kembali mengubah sertifikat penandatangan. APK hasilnya mungkin tidak dapat dipasang sebagai update di atas aplikasi asli yang memiliki sertifikat berbeda. Simpan APK asli dan data penting; untuk uji bersih mungkin perlu menghapus aplikasi asli terlebih dahulu, yang dapat menghapus data aplikasi.
- Bila `KillerApplication` atau kode native aplikasi memeriksa sertifikat/integritas APK, perubahan manifest/DEX dan penandatanganan ulang dapat menyebabkan aplikasi menolak berjalan. Hal ini belum dapat dipastikan hanya dari manifest; uji hasil build terlebih dahulu.
- Installation ID pada helper adalah UUID di SharedPreferences, bukan hardware attestation. Hapus data/reinstall dapat menghasilkan ID baru.
- App ID dan package name adalah identitas yang dikirim client, bukan bukti kriptografis bahwa APK tidak dimodifikasi.
- APK target belum dimodifikasi atau diuji pada perangkat dalam proses pembuatan dokumen ini. Workflow menghasilkan DEX helper saja; penggabungan manifest, penandatanganan, dan pengujian tetap dilakukan pada salinan APK oleh pemilik aplikasi.
