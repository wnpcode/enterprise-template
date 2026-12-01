import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildTokens } from "./build-tokens.mjs";

const real = JSON.parse(readFileSync(new URL("../tokens/tokens.json", import.meta.url), "utf8"));
const edit = (change) => {
  const copy = structuredClone(real);
  change(copy);
  return copy;
};
const color = ($value) => ({ $value, $type: "color" });

test("varian baru masuk ke CSS dan TypeScript, dengan fallback", () => {
  const { css, ts } = buildTokens(edit((t) => (t.component.button.variant.soft = { bg: color("{color.muted}"), fg: color("#111") })));
  assert.match(css, /\[data-variant="soft"\] \{\n {2}--ds-button-bg: var\(--ds-color-muted\);/);
  assert.match(css, /--ds-button-bg-hover: var\(--ds-color-muted\);/);
  assert.match(ts, /buttonVariants = \[.*"soft"\]/);
});

test("boxShadow Tokens Studio dan angka tanpa unit", () => {
  const { css } = buildTokens(
    edit((t) => {
      t.primitive.radius.md = { $value: "6", $type: "borderRadius" };
      t.primitive.shadow.sm = { $value: { x: "0", y: "1", blur: "2", color: "#000", type: "innerShadow" }, $type: "boxShadow" };
    }),
  );
  assert.match(css, /--ds-radius-md: 6px;/);
  assert.match(css, /--ds-shadow-sm: inset 0 1px 2px 0 #000;/);
});

test("urutan cascade tidak bergantung pada urutan key", () => {
  const reversed = Object.fromEntries(Object.entries(real).reverse());
  const { css } = buildTokens(reversed);
  assert.ok(css.indexOf(':root,\n[data-theme="light"]') < css.indexOf('[data-theme="dark"] {'));
  assert.ok(css.indexOf('[data-theme="dark"] {') < css.indexOf('[data-brand="acme"]'));
});

test("skin baru terdaftar, efeknya jadi rule, gerak bisa dimatikan", () => {
  const effect = ($value) => ({ $value, $type: "other" });
  const { css, ts } = buildTokens(
    edit((t) => {
      t["skin/soft"] = {
        color: { background: color("#fff7ed") },
        effect: { "body-background": effect("linear-gradient(#fff, {color.background})"), "body-animation": effect("ds-fluid-flow 9s") },
      };
      t["skin/soft/dark"] = { effect: { backdrop: effect("blur(4px)") } };
    }),
  );
  assert.match(ts, /skins = \[.*"swiss","soft"\]/);
  assert.match(css, /\[data-skin="soft"\] body \{\n {2}background-image: var\(--ds-effect-body-background\);/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n\[data-skin="soft"\] body \{\n {2}animation: none;/);
  assert.match(css, /\[data-theme="dark"\]\[data-skin="soft"\] :is\(\.bg-surface, \.bg-surface-elevated\) \{\n {2}backdrop-filter/);
  assert.doesNotMatch(css, /\[data-skin="neo"\] body/);
});

for (const [label, change, message] of [
  ["nilai menutup rule", (t) => (t.primitive.white = color("red; } body { display:none")), /primitive\.white: /],
  ["url luar", (t) => (t.primitive.white = color("url(https://x.test/a)")), /tidak diizinkan/],
  ["kurung terbuka", (t) => (t.primitive.white = color("rgb(0 0 0")), /tidak berpasangan/],
  ["nama token berbahaya", (t) => (t.primitive["a}b"] = color("#000")), /nama hanya boleh/],
  ["nama set berbahaya", (t) => (t['skin/x"]'] = {}), /token set/],
  [
    "referensi hilang",
    (t) => (t.component.badge.variant.info.bg = color("{color.nope}")),
    /component\.badge\.variant\.info\.bg: referensi/,
  ],
  ["key varian salah", (t) => (t.component.alert.variant.info.background = color("#000")), /key tidak dikenal/],
  ["varian tanpa fg", (t) => delete t.component.alert.variant.info.fg, /fg: wajib ada/],
  ["salah ketik di skin", (t) => (t["skin/neo"].color.backgroud = color("#000")), /skin\/neo\.color\.backgroud: variable tidak dikenal/],
  ["salah ketik di brand", (t) => (t["brand/acme"].color.primry = color("#000")), /variable tidak dikenal/],
  ["efek tidak dikenal", (t) => (t["skin/neo"].effect = { glow: color("#000") }), /efek tidak dikenal/],
  ["efek di luar skin", (t) => (t["theme/light"].effect = { backdrop: color("#000") }), /hanya boleh di set skin/],
  ["efek memuat url", (t) => (t["skin/neo"].effect = { "body-background": color("url(https://x.test/a)") }), /tidak diizinkan/],
  ["nama flat", (t) => (t["skin/flat"] = {}), /dicadangkan/],
  ["gelap tanpa terang", (t) => (t["skin/soft/dark"] = {}), /butuh juga set skin\/soft/],
  ["default dihapus", (t) => delete t.component.button.variant.primary, /default komponen/],
]) {
  test(`menolak: ${label}`, () => assert.throws(() => buildTokens(edit(change)), message));
}
