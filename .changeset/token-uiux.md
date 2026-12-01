---
"@wnp_code/design-system": minor
---

Token dan varian komponen kini bersumber dari `tokens/tokens.json` (bisa diedit tim UI/UX lewat Figma, memakai Tokens Studio, Export/Import mode Figma Variables, atau plugin komponen di `figma-plugin/`). `Button`, `Badge`, dan `Alert` membaca warna, radius, ukuran, dan daftar varian dari token, dan merender `data-ds`, `data-variant`, `data-size`. Skin baru dari token otomatis tersedia (export `skins`), termasuk efek latar dan blur. Nama prop dan nilai varian bawaan tidak berubah; yang berubah adalah nama kelas CSS di elemen.
