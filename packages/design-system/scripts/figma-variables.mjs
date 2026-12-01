// Jalur Figma Variables bawaan: tokens.json <-> satu file DTCG per mode (Export/Import mode di Figma).
// tokens.json tetap sumber kebenaran; file di tokens/figma-inbox/ dilebur ke sana.
// Impor hanya mengubah variabel yang nilainya berbeda, jadi referensi, rem, dan shadow terstruktur tidak hilang.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildTokens, cssValue, LENGTH_TYPES, leaves } from "./build-tokens.mjs";

const FILE = /^(primitive|component|theme\.(?:light|dark)|(?:brand|skin)\.[a-z][a-z0-9-]*\.(?:light|dark))(?:\.tokens)?\.json$/;
const LENGTH = /^(-?(?:\d*\.)?\d+)(px|rem)?$/;
const REF = /^\{([^{}]+)\}$/;

function setOfFile(file) {
  const match = FILE.exec(file);
  if (!match) throw new Error(`${file}: nama file tidak dikenal. Contoh: theme.light.json, skin.neo.dark.json, component.json`);
  const [kind, name, mode] = match[1].split(".");
  if (kind === "theme") return `theme/${name}`;
  if (kind === "brand" || kind === "skin") return mode === "dark" ? `${kind}/${name}/dark` : `${kind}/${name}`;
  return kind;
}

const fileOfSet = (set) => {
  const [kind, name, dark] = set.split("/");
  if (kind === "brand" || kind === "skin") return `${kind}.${name}.${dark ? "dark" : "light"}.json`;
  return `${set.replace("/", ".")}.json`;
};
// di Figma, terang dan gelap adalah dua mode dari satu collection
const collectionOf = (set) => (set.startsWith("theme/") ? "theme" : set.replace(/\/dark$/, ""));
// brand/skin gelap hanya berisi override; dasarnya set terang
const baseOf = (set) => (/^(brand|skin)\/.+\/dark$/.test(set) ? set.slice(0, -"/dark".length) : null);

const flatten = (node, set) => new Map([...leaves(node ?? {}, [], set)].map((leaf) => [leaf.path.join("-"), { ...leaf, set }]));
const refKey = (ref) => ref.replaceAll("/", ".").replaceAll(".", "-");
const round = (number, digits) => Number(number.toFixed(digits));

function parseColor(text) {
  if (text === "transparent") return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text)?.[1];
  if (hex) {
    const full = hex.length < 6 ? [...hex].map((c) => c + c).join("") : hex;
    const [r, g, b, a = 255] = full.match(/../g).map((pair) => parseInt(pair, 16));
    return [r, g, b, round(a / 255, 3)];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[/,]\s*([\d.]+)\s*)?\)$/.exec(text);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Number(rgb[4] ?? 1)] : null;
}

const hexOf = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;

function colorCss([r, g, b, a]) {
  if (a === 1) return hexOf([r, g, b]);
  return r + g + b + a === 0 ? "transparent" : `rgb(${r} ${g} ${b} / ${a})`;
}

// nilai literal token kita dalam bentuk kanonik, untuk ekspor dan perbandingan
function literalOf({ $value, $type }, names) {
  const text = typeof $value === "object" ? cssValue({ $value, $type }, names, $type) : String($value).trim();
  const color = parseColor(text);
  if (color) return { type: "color", css: colorCss(color) };
  const length = LENGTH_TYPES.includes($type) && LENGTH.exec(text);
  if (length) return { type: "dimension", css: `${round(length[1] * (length[2] === "rem" ? 16 : 1), 4)}px` };
  return { type: "string", css: text };
}

function context(tokens, set) {
  const dark = set.endsWith("/dark");
  const base = baseOf(set);
  const own = new Map([...(base ? flatten(tokens[base], base) : []), ...flatten(tokens[set], set)]);
  const fallbacks = [...(dark ? ["theme/dark"] : []), "theme/light", "primitive"].map((name) => flatten(tokens[name], name));
  const maps = [own, ...fallbacks];
  const names = new Set(maps.flatMap((map) => [...map.keys()]));
  const find = (ref) => maps.find((map) => map.has(refKey(ref)))?.get(refKey(ref));
  return { own, names, find };
}

function describe(token, { find, names }, seen = new Set()) {
  const ref = typeof token.$value === "string" ? REF.exec(token.$value.trim())?.[1] : undefined;
  if (!ref) return literalOf(token, names);
  const target = find(ref);
  if (!target || seen.has(ref)) throw new Error(`referensi {${ref}} tidak ditemukan atau berputar`);
  return { ...describe(target.token, { find, names }, seen.add(ref)), alias: ref, target };
}

function setPath(node, path, value) {
  const [key, ...rest] = path;
  if (!rest.length) node[key] = value;
  else setPath((node[key] ??= {}), rest, value);
}

function deletePath(node, [key, ...rest]) {
  if (rest.length) deletePath(node[key], rest);
  if (!rest.length || Object.keys(node[key]).length === 0) delete node[key];
}

function figmaValue({ type, css }) {
  if (type === "dimension") return { value: parseFloat(css), unit: "px" };
  if (type !== "color") return css;
  const [r, g, b, alpha] = parseColor(css);
  return { colorSpace: "srgb", components: [r, g, b].map((c) => c / 255), alpha, hex: hexOf([r, g, b]) };
}

export function toFigma(tokens) {
  const files = {};
  for (const set of Object.keys(tokens).filter((key) => !key.startsWith("$"))) {
    const ctx = context(tokens, set);
    const out = {};
    for (const [key, leaf] of ctx.own) {
      const found = describe(leaf.token, ctx);
      const token = { $type: found.type, $value: figmaValue(found) };
      if (found.alias) {
        if (ctx.own.has(refKey(found.alias)) && refKey(found.alias) !== key) token.$value = `{${found.alias}}`;
        else {
          token.$extensions = {
            "com.figma.aliasData": {
              targetVariableName: found.target.path.join("/"),
              targetVariableSetName: collectionOf(found.target.set),
            },
          };
        }
      }
      setPath(out, leaf.path, token);
    }
    files[fileOfSet(set)] = out;
  }
  return files;
}

// satu file untuk plugin Figma (figma-plugin/): yang dibutuhkan Button, Badge, dan Alert
export function toKit(tokens) {
  const files = toFigma(tokens);
  const names = ["primitive.json", "theme.light.json", "theme.dark.json", "component.json"];
  return { files: Object.fromEntries(names.map((name) => [name, files[name]])) };
}

function figmaColor(value, where) {
  if (typeof value === "string") return parseColor(value) ? colorCss(parseColor(value)) : value;
  const { colorSpace, components, alpha = 1, hex } = value ?? {};
  const srgb = String(colorSpace).toLowerCase() === "srgb" && components?.length === 3 && components.every((c) => typeof c === "number");
  const rgb = srgb ? components.map((c) => Math.round(c * 255)) : parseColor(String(hex))?.slice(0, 3);
  if (!rgb || typeof alpha !== "number") throw new Error(`${where}: format warna tidak didukung (pakai sRGB)`);
  return colorCss([...rgb, round(alpha, 3)]);
}

function readFigma({ $type, $value, $extensions }, where) {
  const data = $extensions?.["com.figma.aliasData"];
  const target = data?.targetVariableName ?? data?.variableName;
  const inline = typeof $value === "string" ? REF.exec($value)?.[1] : undefined;
  const alias = (target ? String(target) : inline)?.replaceAll("/", ".");
  if (inline) return { alias };
  if ($type === "color") return { alias, css: figmaColor($value, where) };
  if ($type === "dimension" || $type === "number") {
    const { value, unit } = typeof $value === "number" ? { value: $value, unit: "px" } : ($value ?? {});
    if (typeof value !== "number" || unit !== "px") throw new Error(`${where}: ukuran harus angka dalam px`);
    return { alias, css: `${round(value, 4)}px` };
  }
  if (typeof $value !== "string") throw new Error(`${where}: tipe ${$type} tidak didukung`);
  return { alias, css: $value.trim() };
}

// ekspor Figma tanpa info alias tetapi nilainya sama dianggap tidak berubah: referensi dipertahankan
const unchanged = (incoming, current) =>
  incoming.alias ? refKey(incoming.alias) === refKey(current.alias ?? "") : incoming.css === current.css;

function toToken({ $type }, incoming, existing) {
  const kept = typeof existing?.$value === "object" ? undefined : existing?.$type;
  const fresh = $type === "color" ? "color" : $type === "dimension" || $type === "number" ? "dimension" : "other";
  const type = kept === "boxShadow" && !incoming.alias ? "other" : (kept ?? fresh);
  return { ...existing, $value: incoming.alias ? `{${incoming.alias}}` : incoming.css, $type: type };
}

const canonical = (token, names) => {
  const ref = typeof token.$value === "string" ? REF.exec(token.$value)?.[1] : undefined;
  return ref ? `ref:${refKey(ref)}` : literalOf(token, names).css;
};

export function mergeFigma(tokens, files) {
  const result = structuredClone(tokens);
  const order = (set) => (set === "primitive" ? 0 : set.startsWith("theme/") ? 1 : set === "component" ? 4 : baseOf(set) ? 3 : 2);
  const entries = Object.entries(files)
    .map(([file, json]) => ({ file, json, set: setOfFile(file) }))
    .sort((a, b) => order(a.set) - order(b.set));

  const done = new Set();
  for (const { file, json, set } of entries) {
    if (done.has(set)) throw new Error(`${file}: ada dua file untuk token set ${set}`);
    done.add(set);
    const incoming = [...leaves(json, [], file)];
    if (!incoming.length) throw new Error(`${file}: tidak berisi variabel`);

    // dibandingkan dengan nilai sebelum impor, yaitu yang terakhir diekspor ke Figma
    const before = context(tokens, set);
    const previous = flatten(tokens[set], set);
    const base = baseOf(set);
    const light = base ? flatten(result[base], base) : new Map();
    const writes = new Map();

    for (const { path, token, where } of incoming) {
      const key = path.join("-");
      const existing = before.own.get(key)?.token;
      const value = readFigma(token, where);
      const next = existing && unchanged(value, describe(existing, before)) ? existing : toToken(token, value, existing);
      // Figma mengisi semua mode; isian gelap yang sama dengan terang bukan override
      const fallback = !previous.has(key) && light.get(key)?.token;
      if (fallback && canonical(next, before.names) === canonical(fallback, before.names)) continue;
      writes.set(key, { path, next });
    }

    if (!result[set] && !writes.size) continue;
    const node = (result[set] ??= {});
    for (const [key, { path }] of previous) if (!writes.has(key)) deletePath(node, path);
    for (const { path, next } of writes.values()) setPath(node, path, next);
    const setOrder = result.$metadata?.tokenSetOrder;
    if (setOrder && !setOrder.includes(set)) setOrder.push(set);
  }

  buildTokens(result); // validasi seluruh hasil sebelum dipakai atau ditulis
  return result;
}

export function readInbox(dir) {
  if (!existsSync(dir)) return {};
  const names = readdirSync(dir).filter((name) => name !== ".gitkeep");
  return Object.fromEntries(
    names.map((name) => {
      setOfFile(name);
      try {
        return [name, JSON.parse(readFileSync(join(dir, name), "utf8"))];
      } catch (error) {
        throw new Error(`${name}: bukan JSON yang valid (${error.message})`, { cause: error });
      }
    }),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
  const [command, target] = process.argv.slice(2);
  try {
    const tokens = JSON.parse(readFileSync(at("tokens/tokens.json"), "utf8"));
    if (command === "export" && target) {
      const dir = resolve(target);
      mkdirSync(dir, { recursive: true });
      const outputs = { ...toFigma(tokens), "kit.json": toKit(tokens) };
      for (const [file, json] of Object.entries(outputs)) writeFileSync(join(dir, file), `${JSON.stringify(json, null, 2)}\n`);
      console.log(`File Figma ditulis ke ${dir}`);
    } else if (command === "import") {
      const inbox = at("tokens/figma-inbox");
      const files = readInbox(inbox);
      const names = Object.keys(files);
      if (!names.length) console.log("Inbox kosong, tidak ada yang diimpor.");
      else {
        writeFileSync(at("tokens/tokens.json"), `${JSON.stringify(mergeFigma(tokens, files), null, 2)}\n`);
        for (const name of names) rmSync(join(inbox, name));
        console.log(`Dilebur ke tokens.json: ${names.join(", ")}. Periksa git diff sebelum commit.`);
      }
    } else throw new Error("pakai: figma-variables.mjs export <folder> | import");
  } catch (error) {
    console.error(`Figma Variables gagal — ${error.message}`);
    process.exit(1);
  }
}
