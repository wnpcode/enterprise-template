# Flow UI/UX: mengedit komponen dari Figma

Tim UI/UX mengubah tampilan lewat Figma, lalu perubahannya masuk ke kode sebagai Pull Request. Sumber kebenarannya satu: `packages/design-system/tokens/tokens.json`.

Ada dua jalur dari Figma. Pilih salah satu untuk **satu perubahan**; jangan mencampur keduanya dalam PR yang sama.

| | A. Tokens Studio (disarankan) | B. Figma Variables bawaan |
|---|---|---|
| Alat | Plugin Tokens Studio di Figma | Variables bawaan Figma, tanpa plugin |
| Kirim ke repo | Push dari plugin | Export mode, lalu upload file di web GitHub |
| Ambil dari repo | Pull dari plugin | Unduh file dari Storybook publik, lalu Import mode |
| Bantuan developer | Review | Melebur file ke `tokens.json`, lalu review |
| Paket Figma | Semua paket | Paket yang mendukung mode variable (Professional ke atas) |

```
A: Figma (Tokens Studio) ─ push ─────────────▶ tokens.json ─┐
B: Figma Variables ─ export ─▶ figma-inbox/ ─ dilebur ─────┴▶ Pull Request → CI + Storybook → merge → rilis
```

Bagian 1–2 untuk jalur A, bagian 3 untuk jalur B, bagian 4 untuk mendapatkan **komponen** di Figma (bukan hanya token), sisanya berlaku untuk semua.

## 1. Jalur A: setup sekali saja

1. Di Figma, pasang plugin **Tokens Studio for Figma**.
2. Buat GitHub fine-grained token yang hanya berlaku untuk repo ini, dengan izin **Contents: Read and write** dan **Pull requests: Read and write**. Simpan hanya di plugin; jangan ditaruh di file Figma atau chat.
3. Di plugin: Settings → Sync providers → GitHub.
   - Repository: `wnpcode/enterprise-template`
   - Default branch: `main`
   - File path: `packages/design-system/tokens/tokens.json` (mode satu file)
4. Pilih format token **W3C DTCG**.
5. **Pull** untuk memuat token.

## 2. Jalur A: alur setiap perubahan

1. **Pull** dulu agar bekerja di atas versi terbaru.
2. Buat branch baru dari plugin, mis. `design/tombol-soft`. Jangan push langsung ke `main`.
3. Edit token, lalu **Push** ke branch itu dan buka Pull Request.
4. CI memvalidasi token dan membangun Storybook. Kalau gagal, log CI menyebut token yang salah, mis. `component.button.variant.soft.fg: wajib ada`.
5. Review visual: unduh artifact `storybook` dari run CI, ekstrak, jalankan `npx http-server <folder>` (membuka `index.html` langsung tidak jalan). Gunakan toolbar **Theme** dan **Skin**.
6. Developer mengecek daftar di bagian 8, menambah changeset (`pnpm changeset`), lalu merge. Storybook publik diperbarui otomatis setelah merge ke `main`.

## 3. Jalur B: Figma Variables bawaan

Figma tidak bisa mengirim variable ke GitHub sendiri, jadi file dipindahkan dengan upload. Lihat panduan Figma: [Modes for variables](https://help.figma.com/hc/en-us/articles/15343816063383).

### Nama collection, mode, dan file

| Collection di Figma | Mode | Nama file |
|---|---|---|
| `primitive` | satu | `primitive.json` |
| `theme` | `light`, `dark` | `theme.light.json`, `theme.dark.json` |
| `brand/<nama>`, `skin/<nama>` | `light`, `dark` | mis. `skin.neo.light.json`, `skin.neo.dark.json` |
| `component` | satu | `component.json` |

Nama collection harus persis seperti di tabel karena dipakai untuk menyambungkan alias antar collection. Nama variable memakai `/` sebagai grup, mis. `color/primary`.

### Setup sekali saja

1. Unduh file dari Storybook publik: `<alamat-storybook>/figma-variables/<nama-file>`, mis. `.../figma-variables/theme.light.json`. File ini dibuat dari `main` setiap deploy.
2. Di Figma, buat collection sesuai tabel, lalu import berurutan: `primitive` → `theme` → `brand`/`skin` → `component`. Untuk collection dengan dua mode, seret kedua file sekaligus atau pakai klik kanan mode → **Import mode**.
3. Pastikan nama mode `light` dan `dark`.

### Setiap perubahan

1. Ambil file terbaru dari Storybook publik dan **Import mode** ke collection yang akan diubah, supaya tidak menimpa perubahan orang lain.
2. Edit variable.
3. Klik kanan mode → **Export mode**, lalu ganti nama file sesuai tabel. Untuk collection dua mode, ekspor dan upload **kedua** file.
4. Di web GitHub, buka `packages/design-system/tokens/figma-inbox/`, **Add file → Upload files**, pilih "Create a new branch", dan buka Pull Request.
5. CI membangun Storybook dengan nilai baru. Langkah terakhir CI sengaja **merah** ("inbox Figma belum dilebur") sampai developer melanjutkan.
6. Developer, di branch PR:

   ```bash
   pnpm tokens:figma-import
   git diff packages/design-system/tokens/tokens.json
   git add -A packages/design-system/tokens
   ```

   Periksa diff-nya: hanya variable yang memang diubah yang boleh berubah. Kalau referensi seperti `{color.primary}` berubah menjadi warna mentah, batalkan dan cek alias di Figma.

### Perilaku import

- File yang diupload menggantikan isi token set-nya: variable yang dihapus di Figma ikut terhapus. Set yang filenya tidak diupload tidak berubah.
- Di mode `dark` brand dan skin, Figma mewajibkan semua variable berisi nilai. Isian yang sama dengan `light` tidak disimpan sebagai override.
- Ukuran memakai px di Figma (`2.5rem` tampil 40). Variable yang tidak diubah tetap tersimpan dalam rem.
- Shadow, font, durasi, dan `color-mix(...)` menjadi variable **string**: bisa diedit sebagai teks, tetapi tidak bisa ditempel ke layer sebagai warna atau efek.

## 4. Komponen di Figma (plugin)

Plugin di `packages/design-system/figma-plugin/` membuat komponen `Button`, `Badge`, dan `Alert` di Figma, tersambung ke variable, lalu mengekspor perubahannya kembali ke kode.

```
Storybook publik: kit.json ─▶ Import ─▶ edit komponen ─▶ Export ─▶ component.json ─▶ figma-inbox/ ─▶ PR
```

### Pasang sekali saja

Perlu **Figma desktop** (Mac atau Windows); plugin development tidak bisa dipasang dari browser. Tim yang bekerja di Figma web cukup satu orang yang melakukan ini sekali, lihat [Kalau tim memakai Figma web](#kalau-tim-memakai-figma-web).

1. Unduh folder `packages/design-system/figma-plugin/` dari repo (minimal `manifest.json`, `code.js`, `ui.html`).
2. Di Figma desktop: **Plugins → Development → Import plugin from manifest…**, pilih `manifest.json`.

### Import dari kode

1. Unduh `<alamat-storybook>/figma-variables/kit.json`.
2. Jalankan plugin **Enterprise DS Sync**, pilih file itu, klik **Import**.

Hasilnya collection `primitive`, `theme` (`light`, `dark`), `component`, dan tiga component set di halaman yang sedang dibuka. Variable dan komponen yang sudah ada **tidak ditimpa**. Untuk menyamakan nilai dengan kode, centang **Timpa variable** sebelum Import; untuk menggambar ulang komponen, hapus component set-nya dulu. Paket Figma yang hanya mengizinkan satu mode akan melewati mode `dark` dan menampilkan peringatan.

### Mengubah dan menambah style

| Ingin | Caranya di Figma |
|---|---|
| Ubah warna atau ukuran | Ubah variable di collection `component`, atau ubah langsung di komponennya |
| Tambah varian (mis. `soft`) | Duplikasi komponen di dalam component set, ganti properti `variant` menjadi `soft`, lalu ubah warnanya |
| Tambah ukuran Button (mis. `xl`) | Duplikasi komponen `variant=primary`, ganti `size` menjadi `xl`, ubah tinggi, padding, dan teks |
| Warna hover atau bayangan | Ubah/tambah variable `button/variant/<nama>/bg-hover` atau `.../shadow` (tidak tergambar di komponen) |

Aturan saat Export:

- Pakai warna dari collection `theme` supaya dark mode tetap jalan. Warna manual diekspor sebagai nilai mentah.
- Satu nilai token diwakili satu komponen: warna dibaca dari `size=md`, ukuran dari `variant=primary`, radius dari varian default. Komponen lain yang berbeda hanya memunculkan peringatan, jadi samakan atau periksa dulu.
- Varian baru hanya membawa warna dan garis. Hover dan bayangan tidak ikut tersalin; tambahkan variable-nya bila perlu.
- Nama varian dan ukuran: huruf kecil, angka, tanda hubung, diawali huruf.

### Kirim ke kode

1. Ambil `kit.json` terbaru dan Import dengan **Timpa** sebelum mulai mengedit, supaya Export tidak mengembalikan nilai lama.
2. Klik **Export component.json**, unduh, lalu upload ke `packages/design-system/tokens/figma-inbox/` lewat web GitHub dan buka PR (sama seperti jalur B).
3. Developer menjalankan `pnpm tokens:figma-import` dan memeriksa diff.

Kalau varian baru merujuk variable theme yang juga baru, upload file theme-nya sekalian (jalur B).

### Kalau tim memakai Figma web

Plugin hanya dibutuhkan untuk menggambar komponen pertama kali. Setelah itu perubahan dikirim lewat variable (jalur B).

**Sekali, di desktop.** Satu orang dengan Mac atau Windows memasang plugin, membuka file tim, lalu **Import** `kit.json`. Anggota lain cukup punya akses edit lewat browser.

**Sebelum mengedit.** Import mode file terbaru `component.json` dari `/figma-variables/` ke collection `component` (modenya bernama `value`), supaya nilai lama tidak menimpa perubahan di kode.

**Edit.** Ubah **variable** di collection `component` atau `theme`. Warna yang diisi langsung di layer tanpa variable tidak ikut terkirim.

**Tambah varian**, mis. `soft` untuk Button:

1. Di collection `component`, buat variable berikut. `bg` dan `fg` wajib.

   | Variable | Tipe |
   |---|---|
   | `button/variant/soft/bg`, `.../fg` | Color |
   | `.../bg-hover`, `.../border` (opsional) | Color |
   | `.../border-width` (opsional) | Number |
   | `.../shadow` (opsional) | String |

2. Isi dengan alias ke variable `theme`, mis. `color/info-subtle`, supaya dark mode tetap jalan.
3. Agar terlihat di desain, duplikasi komponen di component set, ganti properti `variant` menjadi `soft`, lalu sambungkan fill dan teks ke variable baru.

**Kirim.** Klik kanan mode collection `component` → **Export mode**, ganti nama file menjadi `component.json`, upload ke `tokens/figma-inbox/`, dan buka PR. Developer menjalankan `pnpm tokens:figma-import`. Kalau varian baru memakai variable `theme` yang juga baru, upload kedua file mode `theme` sekalian.

Batasan di web:

- Perubahan langsung di layer hanya bisa dikirim lewat tombol Export plugin di desktop.
- Garis tepi Alert digambar dari `color-mix` dan tidak tersambung ke variable, jadi gambarnya tidak berubah saat variable `border` diedit.
- Varian yang ditambahkan developer dari kode tidak otomatis tergambar. Duplikasi komponennya secara manual; Import ulang di desktop hanya menambah variable-nya, karena component set yang sudah ada dilewati.
- Alur ini belum diuji di Figma asli. Coba dulu Export mode tanpa perubahan: setelah di-import, `tokens.json` harus tetap sama.

### Yang tidak ikut kembali

- Perubahan struktur: layer atau ikon baru, gap, padding Badge dan Alert, font, dan tebal huruf. Kirim sebagai catatan desain untuk developer.
- Effects (bayangan) yang ditambahkan langsung di layer.
- Menghapus komponen varian di Figma tidak menghapus varian di kode; minta developer.

## 5. Isi token

| Token set | Dipakai untuk |
|---|---|
| `primitive` | Palet warna, font, radius, shadow, motion |
| `theme/light`, `theme/dark` | Warna semantik (`color.primary`, `color.border`, …) |
| `brand/<nama>` dan `/dark` | Override warna per brand |
| `skin/<nama>` dan `/dark` | Gaya permukaan: neo, glass, clay, fluid, aurora, swiss, atau [buatan sendiri](#7-membuat-style-skin-baru) |
| `component` | Varian dan ukuran Button, Badge, Alert |

- Di komponen, rujuk token semantik (`{color.primary}`), bukan warna mentah, supaya dark mode, brand, dan skin tetap bekerja.
- Transparansi: `color-mix(in oklab, {color.info} 30%, transparent)`.
- Nama token, varian, brand, dan skin: huruf kecil, angka, dan tanda hubung.
- Nilai tidak boleh berisi `;`, `{ }` di luar referensi, `url(...)`, atau komentar CSS.

## 6. Mengubah komponen

**Ubah tampilan.** Edit nilainya. Contoh: `component.button.radius` → `{radius.full}` membuat semua tombol berbentuk pil tanpa memengaruhi Card atau Input.

**Tambah varian.** Buat grup baru di bawah `component.<komponen>.variant`:

| Komponen | Wajib | Opsional |
|---|---|---|
| `button` | `bg`, `fg` | `bg-hover`, `border`, `border-width`, `shadow`, `shadow-active` |
| `badge` | `bg`, `fg` | `border`, `border-width` |
| `alert` | `bg`, `fg` | `border`, `border-width` |

Di jalur B, buat variable `button/variant/soft/bg` dan seterusnya di collection `component`. Di jalur A, contoh isi JSON untuk `component.button.variant.soft`:

```json
"soft": {
  "bg": { "$value": "{color.info-subtle}", "$type": "color" },
  "fg": { "$value": "{color.info-subtle-fg}", "$type": "color" },
  "bg-hover": { "$value": "{color.muted}", "$type": "color" }
}
```

Hasilnya: `<Button variant="soft">` langsung valid di TypeScript dan muncul di story **Button → All Variants**.

**Tambah ukuran** (hanya Button): grup baru di `component.button.size` dengan `height`, `padding-x`, `font-size`, `line-height`. Tinggi di bawah `2.75rem` (44px) terlalu kecil untuk target sentuh di mobile.

**Hapus atau ganti nama varian** adalah perubahan yang merusak: aplikasi yang memakainya gagal typecheck. Varian default (`button.primary`, `button.md`, `badge.neutral`, `alert.info`) tidak bisa dihapus.

## 7. Membuat style (skin) baru

Skin baru langsung muncul di toolbar **Skin** Storybook, Pengaturan `apps/web`, dan playground. Developer tidak perlu menulis kode.

**Nama:** huruf kecil, angka, tanda hubung, mis. `soft`. `flat` sudah dipakai untuk tampilan tanpa skin.

**Jalur A (Tokens Studio).** Duplikasi set `skin/neo` dan `skin/neo/dark`, ganti nama menjadi `skin/soft` dan `skin/soft/dark`, lalu edit.

**Jalur B (Figma Variables).**

1. Buat collection `skin/soft` dengan mode `light` dan `dark`. Paling mudah dengan menyalin: seret `skin.neo.light.json` dan `skin.neo.dark.json` dari `/figma-variables/` ke collection baru itu.
2. Edit variable, lalu Export kedua mode dengan nama `skin.soft.light.json` dan `skin.soft.dark.json`.
3. Upload keduanya ke `tokens/figma-inbox/` dan buka PR. Developer menjalankan `pnpm tokens:figma-import`.

**Variable yang bisa ditimpa:** semua yang ada di `primitive` dan `theme`, dengan nama yang persis sama. Yang paling sering: `color/background`, `color/surface`, `color/primary`, `color/border`, `color/input`, `radius/md`, `radius/lg`, `radius/xl`, `shadow/sm`, `shadow/md`, `shadow/raised`, `shadow/inset`, `font/sans`. Nama yang tidak dikenal ditolak CI.

**Efek** (grup `effect`, tipe string; hanya untuk skin):

| Variable | Contoh nilai | Berlaku pada |
|---|---|---|
| `effect/body-background` | `linear-gradient(160deg, #fff7ed, #ffedd5)` | latar halaman |
| `effect/body-attachment` | `fixed` | latar halaman |
| `effect/body-size` | `140% 140%` | latar halaman |
| `effect/body-animation` | `ds-fluid-flow 24s ease-in-out infinite alternate` | gerak latar |
| `effect/backdrop` | `blur(20px) saturate(160%)` | Card, Dialog, dan permukaan lain |
| `effect/overlay-backdrop` | `blur(8px)` | tirai di belakang Dialog dan Sheet |

- Efek di `light` juga berlaku di `dark`, kecuali `dark` mengisinya dengan nilai lain.
- Gerak latar hanya bisa memakai `ds-fluid-flow` (durasinya bebas) dan otomatis mati bila pengguna meminta pengurangan gerak.
- Gambar dari URL (`url(...)`) tidak diizinkan.
- `backdrop` baru terlihat kalau `color/surface` transparan, mis. `rgb(255 255 255 / 0.6)`. Cek ulang kontras teks di atas latar tersebut.

**Belum bisa:** komponen di file Figma tidak memperlihatkan skin, jadi periksa hasilnya di Storybook dari PR. Label di Pengaturan memakai nama skin sampai developer menambah terjemahan `settings.skin<Nama>`.

**Menghapus atau mengganti nama skin** adalah perubahan yang merusak untuk aplikasi yang memakainya; `neo` adalah default `apps/web`.

## 8. Yang dicek developer saat review

- Kontras teks minimal 4.5:1 di light **dan** dark, termasuk status hover (lihat tab Accessibility di Storybook; belum otomatis di CI).
- Skin baru: periksa di Storybook (toolbar **Skin**, light dan dark). Brand baru diaktifkan developer lewat `<ThemeProvider brand="<nama>">`.
- Menghapus atau mengganti nama varian → changeset **major**.

## 9. Menjaga Figma tetap sama

- Jalur A: setelah Pull, gunakan fitur export Tokens Studio ke **Figma Variables/Styles**.
- Jalur B: **Import mode** dari file terbaru di `/figma-variables/`.

## Batasan saat ini

- Baru Button, Badge, dan Alert yang punya token per komponen. Komponen lain mengikuti token global (warna, radius, shadow).
- `data-tone` (warna sidebar/header) dan keyframes animasi latar masih ditulis di `src/styles/index.css`.
- Plugin Figma tidak memuat skin.
- `linkButton` di `apps/web/src/shared/linkButton.ts` (tautan berbentuk tombol) punya salinan style sendiri, jadi tidak ikut token Button.

## Untuk developer

- `pnpm --filter @wnp_code/design-system tokens:figma-export` menulis file Figma ke `dist/figma-variables/` (jalankan setelah `build`, karena build mengosongkan `dist`). Selama inbox berisi, `build` dan `storybook` memakainya tanpa mengubah `tokens.json`.
- `pnpm --filter @wnp_code/design-system tokens` membuat ulang `src/styles/tokens.css` dan `src/generated/tokens.ts` (keduanya di-gitignore). Script `build`, `test`, `typecheck`, dan `storybook` sudah menjalankannya.
- Setelah mengedit `tokens.json` saat Storybook atau `dev` sedang jalan, jalankan perintah di atas (apps membaca `dist`, jadi butuh `build`).
- Menambah token ke komponen lain: daftarkan di `COMPONENTS` pada `scripts/build-tokens.mjs`, tambahkan grupnya di `tokens.json`, lalu ganti kelas `cva` dengan kelas berbasis variabel seperti di `Badge.tsx`.
