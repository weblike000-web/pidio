# Personal 2D Cartoon Puppet Studio — Perbaikan Audio Ekspor

Ini adalah **proyek aplikasi lengkap**, bukan patch. Folder `src/` berisi seluruh kode aplikasi React, PixiJS, mesin animasi, editor cerita, audio, penyimpanan, dan ekspor video.

## Menjalankan di browser biasa (Windows)

1. Install **Node.js versi 22 atau lebih baru** dari https://nodejs.org/
2. Ekstrak ZIP ini ke folder biasa.
3. Buka folder hasil ekstrak.
4. Klik dua kali `JALANKAN-APLIKASI.bat`.
5. Tunggu sampai dependensi selesai dipasang dan Vite menampilkan alamat lokal.
6. Buka alamat yang muncul (biasanya http://localhost:3000) di Chrome atau Edge.

Untuk penggunaan pertama, komputer perlu internet saat `npm install` mengunduh paket. Setelah paket terpasang, aplikasi dapat dijalankan secara lokal dengan `npm run dev`. Browser mengakses server lokal di komputer sendiri.

## Menjalankan manual

```bash
npm install
npm run dev
```

Kemudian buka `http://localhost:3000`.

## Catatan penting

- Aplikasi **tidak wajib dijalankan melalui Google AI Studio**. Google AI Studio hanya salah satu tempat untuk mengedit/mengembangkan kode.
- Jangan membuka `index.html` dengan klik dua kali (`file://`). Aplikasi React/Vite perlu dijalankan melalui server lokal seperti langkah di atas.
- Fitur mikrofon memerlukan izin browser. `localhost` dianggap konteks aman oleh browser modern.
- Ekspor video bergantung pada dukungan MediaRecorder browser; Chrome/Edge terbaru disarankan.
- Data proyek disimpan di penyimpanan browser (IndexedDB). Ekspor cadangan JSON secara berkala.
- Untuk ekspor storyboard yang dialognya belum memiliki rekaman/audio tersimpan, aplikasi membuat audio Gemini TTS terlebih dahulu agar suara dapat masuk ke video. Atur `GEMINI_API_KEY` pada file `.env` di folder proyek. Salin `.env.example` menjadi `.env`, lalu isi kuncinya. Rekaman mikrofon dan audio unggahan yang sudah tersimpan tidak memerlukan pembuatan ulang TTS.
- ZIP ini tidak menyertakan `node_modules`; dependensi dipasang dengan `npm install`.

## Isi dan fitur versi ini

- Fondasi studio wayang/kartun 2D berbasis React, TypeScript, dan PixiJS.
- Pustaka karakter, impor PNG, rig/skeleton, panggung dan kontrol dalang.
- Ekspresi serta gerakan Tahap 4 dan parser naskah.
- Rekaman suara per dialog dan efek suara.
- Pilihan rasio panggung 9:16 dan 16:9 serta ekspor video.
- Storyboard Tahap 5A: pemisahan/penggabungan kelompok adegan dan durasi.
- Kolom subtitle opsional per dialog; subtitle dirender langsung ke kanvas panggung dan hasil ekspor video.

## Status pengujian

Paket ini merupakan proyek sumber lengkap. Pemeriksaan arsip dan struktur file dilakukan. Build dan pengujian interaksi browser perlu dilakukan di komputer pengguna setelah `npm install`.


## Perbaikan audio ekspor

- Sebelum ekspor storyboard, dialog tanpa file audio akan dibuat menjadi audio TTS melalui endpoint lokal `/api/tts`.
- Audio TTS disimpan pada data proyek sehingga ekspor berikutnya dapat menggunakan audio yang sama tanpa membuat ulang.
- Audio rekaman mikrofon, unggahan, dan TTS dialirkan melalui Web Audio ke `MediaRecorder`.
- Browser `speechSynthesis` tidak dapat direkam langsung oleh `MediaRecorder`; karena itu dialog yang hanya mengandalkan suara bawaan browser akan disiapkan menjadi audio TTS sebelum ekspor.
- Jika API key belum tersedia atau pembuatan audio gagal, perekaman video tetap berjalan tanpa suara untuk dialog yang gagal disertai pesan peringatan. Rekam suara lewat mikrofon atau atur `GEMINI_API_KEY` untuk mengaktifkan suara AI.
- Untuk ekspor melalui tab Timeline, pastikan sumber audio sudah tersedia pada jalur audio timeline.


## AI Audio Director (analisis audio penuh)

- Impor satu audio MP3/WAV pada panel Timeline, lalu tekan **Analisis Audio** di panel **AI Audio Director**.
- Browser mengubah audio menjadi WAV mono 16 kHz agar ukuran unggahan lebih ringan.
- Server mengirim audio ke Gemini untuk membuat ringkasan, segmen dialog/efek suara dengan timestamp, arahan visual, dan draf naskah sesuai daftar parser.
- Fitur analisis memerlukan `GEMINI_API_KEY` yang valid pada file `.env` di folder proyek. Buat `.env` dengan menyalin `.env.example`, lalu isi kunci API.
- Hasil timestamp dan identifikasi pembicara adalah rancangan AI yang harus diperiksa/dikoreksi sebelum produksi final. Hasil naskah dapat disalin melalui tombol **Salin naskah**.
- Panel ini menghasilkan landasan dan draf naskah bertimestamp; penerapan otomatis setiap segmen menjadi keyframe animasi masih memerlukan tahap integrasi timeline lanjutan.
