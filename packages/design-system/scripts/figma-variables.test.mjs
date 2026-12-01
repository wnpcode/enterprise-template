import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildTokens } from "./build-tokens.mjs";
import { mergeFigma, toFigma } from "./figma-variables.mjs";

const real = JSON.parse(readFileSync(new URL("../tokens/tokens.json", import.meta.url), "utf8"));
const exported = () => toFigma(real);
const color = (hex, components, alpha = 1) => ({ $type: "color", $value: { colorSpace: "srgb", components, alpha, hex } });

test("ekspor lalu impor tanpa perubahan tidak mengubah apa pun", () => {
  assert.deepEqual(mergeFigma(real, exported()), real);
});

test("mode terang dan gelap punya variabel dan tipe yang sama", () => {
  const files = exported();
  const types = (node, path = "") =>
    "$type" in node ? [`${path}:${node.$type}`] : Object.entries(node).flatMap(([key, child]) => types(child, `${path}/${key}`));
  for (const file of Object.keys(files).filter((name) => name.endsWith(".light.json"))) {
    assert.deepEqual(types(files[file.replace(".light.", ".dark.")]).sort(), types(files[file]).sort(), file);
  }
});

test("format ekspor: warna sRGB, ukuran px, alias antar collection", () => {
  const files = exported();
  assert.equal(files["primitive.json"].white.$value.hex, "#ffffff");
  assert.deepEqual(files["component.json"].button.size.md.height.$value, { value: 40, unit: "px" });
  assert.deepEqual(files["theme.light.json"].color.primary.$extensions["com.figma.aliasData"], {
    targetVariableName: "blue/600",
    targetVariableSetName: "primitive",
  });
});

test("hanya variabel yang diubah di Figma yang berubah", () => {
  const files = exported();
  const light = files["theme.light.json"];
  light.color.primary = color("#0f766e", [15 / 255, 118 / 255, 110 / 255]);
  light.color.ring.$extensions["com.figma.aliasData"].targetVariableName = "green/700";
  const result = mergeFigma(real, { "theme.light.tokens.json": light });
  const expected = structuredClone(real);
  expected["theme/light"].color.primary.$value = "#0f766e";
  expected["theme/light"].color.ring.$value = "{green.700}";
  assert.deepEqual(result, expected);
});

test("ukuran berubah ditulis px; yang tidak berubah tetap rem", () => {
  const component = exported()["component.json"];
  component.button.size.md.height.$value = { value: 44, unit: "px" };
  const { size } = mergeFigma(real, { "component.json": component }).component.button;
  assert.equal(size.md.height.$value, "44px");
  assert.equal(size.sm.height.$value, "2rem");
});

test("ekspor tanpa info alias tetapi nilainya sama mempertahankan referensi", () => {
  const light = exported()["theme.light.json"];
  delete light.color.primary.$extensions;
  assert.deepEqual(mergeFigma(real, { "theme.light.json": light }), real);
});

test("varian baru dari Figma masuk ke component", () => {
  const component = exported()["component.json"];
  component.button.variant.soft = {
    bg: color("#e0f2fe", [224 / 255, 242 / 255, 254 / 255]),
    fg: { ...component.button.variant.primary.fg },
  };
  const { soft } = mergeFigma(real, { "component.json": component }).component.button.variant;
  assert.equal(soft.bg.$value, "#e0f2fe");
  assert.equal(soft.fg.$value, "{color.primary-foreground}");
});

test("skin gelap: override baru disimpan, isian yang sama dengan terang tidak", () => {
  const files = exported();
  const dark = files["skin.neo.dark.json"];
  dark.radius.md.$value = { value: 6, unit: "px" };
  const result = mergeFigma(real, { "skin.neo.dark.json": dark });
  assert.equal(result["skin/neo/dark"].radius.md.$value, "6px");
  assert.equal(result["skin/neo/dark"].radius.lg, undefined);
});

test("skin gelap tetap memakai nilai lama bila hanya terang yang diubah di Figma", () => {
  const files = exported();
  const light = files["skin.neo.light.json"];
  light.radius.lg.$value = { value: 2, unit: "px" };
  const result = mergeFigma(real, { "skin.neo.light.json": light, "skin.neo.dark.json": files["skin.neo.dark.json"] });
  assert.equal(result["skin/neo"].radius.lg.$value, "2px");
  assert.equal(result["skin/neo/dark"].radius.lg.$value, "14px");
});

test("skin baru dari Figma masuk dan terdaftar", () => {
  const files = (hex, components) => ({
    color: { background: color(hex, components) },
    effect: { "body-background": { $type: "string", $value: "linear-gradient(#fff7ed, #ffedd5)" } },
  });
  const result = mergeFigma(real, {
    "skin.soft.dark.json": files("#000000", [0, 0, 0]),
    "skin.soft.light.json": files("#ffffff", [1, 1, 1]),
  });
  assert.equal(result["skin/soft/dark"].color.background.$value, "#000000");
  // efek yang sama dengan terang tidak perlu disimpan sebagai override gelap
  assert.equal(result["skin/soft/dark"].effect, undefined);
  assert.match(buildTokens(result).ts, /skins = \[.*"soft"\]/);
});

for (const [label, files, message] of [
  ["nama file asing", () => ({ "light.json": {} }), /nama file tidak dikenal/],
  ["file kosong", () => ({ "theme.light.json": {} }), /tidak berisi variabel/],
  ["dua file untuk satu set", () => ({ "primitive.json": exported()["primitive.json"], "primitive.tokens.json": {} }), /dua file/],
  [
    "nama variabel berbahaya",
    () => ({ "primitive.json": JSON.parse('{"__proto__":{"$value":"x","$type":"string"}}') }),
    /nama hanya boleh/,
  ],
  ["nilai keluar deklarasi", () => ({ "primitive.json": { x: { $type: "string", $value: "red; } body {" } } }), /tidak diizinkan/],
  ["alias ke variabel yang tidak ada", () => ({ "primitive.json": { x: { $type: "string", $value: "{tidak.ada}" } } }), /tidak ditemukan/],
  ["ukuran bukan px", () => ({ "primitive.json": { x: { $type: "dimension", $value: { value: 1, unit: "rem" } } } }), /dalam px/],
]) {
  test(`menolak: ${label}`, () => assert.throws(() => mergeFigma(real, files()), message));
}
