// tokens/tokens.json (dari Figma / Tokens Studio) -> src/styles/tokens.css + src/generated/tokens.ts
// Isi JSON diperlakukan sebagai input tidak tepercaya: semua nama dan nilai divalidasi sebelum jadi CSS.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mergeFigma, readInbox } from "./figma-variables.mjs";

// Kontrak token tiap komponen yang membaca variannya dari JSON. `fallback` selalu ditulis agar
// variabel tidak diwarisi dari komponen sejenis yang membungkusnya; "@x" berarti salin nilai key x.
export const COMPONENTS = {
  button: {
    defaults: { variant: "primary", size: "md" },
    variant: {
      required: ["bg", "fg"],
      fallback: { "bg-hover": "@bg", border: "transparent", "border-width": "0px", shadow: "0 0 #0000", "shadow-active": "@shadow" },
    },
    size: { required: ["height", "padding-x", "font-size", "line-height"], fallback: {} },
  },
  badge: {
    defaults: { variant: "neutral" },
    variant: { required: ["bg", "fg"], fallback: { border: "transparent", "border-width": "0px" } },
  },
  alert: {
    defaults: { variant: "info" },
    variant: { required: ["bg", "fg"], fallback: { border: "transparent", "border-width": "1px" } },
  },
};

// efek khusus skin (grup "effect"): generator membuat rule CSS-nya hanya untuk efek yang didefinisikan
const EFFECTS = {
  "body-background": { target: "body", property: "background-image" },
  "body-attachment": { target: "body", property: "background-attachment" },
  "body-size": { target: "body", property: "background-size" },
  "body-animation": { target: "body", property: "animation" },
  // shortcut: blur bergantung nama kelas .bg-surface/.bg-surface-elevated/.bg-overlay, ganti ke token di komponen kalau ada surface tanpa kelas itu
  backdrop: { target: ":is(.bg-surface, .bg-surface-elevated)", property: "backdrop-filter" },
  "overlay-backdrop": { target: ".bg-overlay", property: "backdrop-filter" },
};

const SET_NAME = /^(primitive|theme\/(light|dark)|(brand|skin)\/[a-z][a-z0-9-]*(\/dark)?)$/;
const SEGMENT = /^[a-z0-9][a-z0-9-]*$/;
const NAME = /^[a-z][a-z0-9-]*$/;
export const LENGTH_TYPES = ["borderRadius", "borderWidth", "dimension", "sizing", "spacing", "fontSizes", "lineHeights"];

const fail = (path, message) => {
  throw new Error(`${path}: ${message}`);
};

export function* leaves(node, path, where) {
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith("$")) continue;
    const at = `${where}.${key}`;
    if (!SEGMENT.test(key)) fail(at, "nama hanya boleh huruf kecil, angka, dan tanda hubung");
    if (!child || typeof child !== "object") fail(at, "harus berupa token atau grup");
    if ("$value" in child) yield { path: [...path, key], where: at, token: child };
    else yield* leaves(child, [...path, key], at);
  }
}

const withUnit = (value) => (/^-?(\d*\.)?\d+$/.test(value) && Number(value) !== 0 ? `${value}px` : value);

function shadow(layer, where) {
  const { x, y, blur, spread = 0, color, type = "dropShadow" } = layer ?? {};
  if ([x, y, blur, color].includes(undefined)) fail(where, "bayangan butuh x, y, blur, dan color");
  const lengths = [x, y, blur, spread].map((v) => withUnit(String(v)));
  return [...(type === "innerShadow" ? ["inset"] : []), ...lengths, color].join(" ");
}

export function cssValue({ $value, $type }, names, where) {
  let value;
  if (($type === "boxShadow" || $type === "shadow") && typeof $value === "object" && $value) {
    value = [$value].flat().map((layer) => shadow(layer, where));
    value = value.join(", ");
  } else if (typeof $value === "string" || typeof $value === "number") {
    value = String($value).trim();
    if (LENGTH_TYPES.includes($type)) value = withUnit(value);
  } else fail(where, "nilai harus teks, angka, atau boxShadow");

  value = value.replace(/\{([^{}]*)\}/g, (_, ref) => {
    const name = ref.replaceAll(".", "-");
    if (!names.has(name)) fail(where, `referensi {${ref}} tidak ditemukan`);
    return `var(--ds-${name})`;
  });

  // cegah nilai keluar dari deklarasinya (menutup rule, komentar, memuat URL luar)
  if (!value || /[;{}<>\\@\n\r]|\/\*|url\s*\(/i.test(value)) fail(where, `nilai tidak diizinkan: ${JSON.stringify(value)}`);
  let depth = 0;
  for (const char of value) {
    depth += char === "(" ? 1 : char === ")" ? -1 : 0;
    if (depth < 0) break;
  }
  if (depth !== 0 || (value.split('"').length - 1) % 2 || (value.split("'").length - 1) % 2) {
    fail(where, `kurung atau tanda kutip tidak berpasangan: ${JSON.stringify(value)}`);
  }
  return value;
}

function selector(set) {
  if (set === "primitive") return ":root";
  if (set === "theme/light") return ':root,\n[data-theme="light"]';
  if (set === "theme/dark") return '[data-theme="dark"]';
  const [kind, name, dark] = set.split("/");
  const own = `[data-${kind}="${name}"]`;
  return dark ? `[data-theme="dark"]${own},\n[data-theme="dark"] ${own}` : own;
}

const rule = (select, lines) => `${select} {\n${lines.map((line) => `  ${line};\n`).join("")}}\n`;
// urutan cascade tidak boleh bergantung pada urutan key JSON (Tokens Studio bisa mengubahnya)
const rank = (set) => ["primitive", "theme/light", "theme/dark", "brand", "skin"].findIndex((p) => set === p || set.startsWith(`${p}/`));

// brand/skin hanya boleh menimpa variable yang sudah ada, supaya salah ketik tidak lolos diam-diam
function checkOverrides(parsed) {
  const sets = new Map(parsed);
  const globals = new Set(["primitive", "theme/light"].flatMap((set) => (sets.get(set) ?? []).map((t) => t.path.join("-"))));
  for (const [set, tokens] of parsed) {
    const [kind, name, dark] = set.split("/");
    if (kind === "skin" && name === "flat") fail(set, '"flat" dicadangkan untuk tampilan tanpa skin');
    if (kind === "skin" && dark && !sets.has(`skin/${name}`)) fail(set, `butuh juga set skin/${name}`);
    for (const { path, where } of tokens) {
      if (path[0] === "effect") {
        if (kind !== "skin") fail(where, "efek hanya boleh di set skin");
        if (path.length !== 2 || !Object.hasOwn(EFFECTS, path[1])) {
          fail(where, `efek tidak dikenal. Yang tersedia: ${Object.keys(EFFECTS).join(", ")}`);
        }
      } else if ((kind === "brand" || kind === "skin") && !globals.has(path.join("-"))) {
        fail(where, "variable tidak dikenal; samakan namanya dengan yang ada di primitive atau theme/light");
      }
    }
  }
}

function effectRules(skin, parsed) {
  const keys = (set) => (new Map(parsed).get(set) ?? []).filter((t) => t.path[0] === "effect").map((t) => t.path[1]);
  const light = keys(`skin/${skin}`);
  const blocks = new Map();
  for (const key of new Set([...light, ...keys(`skin/${skin}/dark`)])) {
    const { target, property } = EFFECTS[key];
    const scope = light.includes(key) ? "" : '[data-theme="dark"]';
    const select = `${scope}[data-skin="${skin}"] ${target}`;
    const lines = blocks.get(select) ?? [];
    lines.push(`${property}: var(--ds-effect-${key})`);
    if (property === "backdrop-filter") lines.push(`-webkit-backdrop-filter: var(--ds-effect-${key})`);
    blocks.set(select, lines);
  }
  return [...blocks].map(([select, lines]) => {
    const css = rule(select, lines);
    // gerak latar selalu bisa dimatikan pengguna, apa pun isi tokennya
    if (!lines.some((line) => line.startsWith("animation:"))) return css;
    return `${css}@media (prefers-reduced-motion: reduce) {\n${rule(select, ["animation: none"])}}\n`;
  });
}

function component(name, node, names) {
  const spec = COMPONENTS[name];
  const where = `component.${name}`;
  if (!spec) fail(where, `komponen belum mendukung token. Yang tersedia: ${Object.keys(COMPONENTS).join(", ")}`);
  const root = `[data-ds="${name}"]`;
  const rules = [];
  const lists = {};
  const { radius, ...groups } = node;
  if (!radius || !("$value" in radius)) fail(`${where}.radius`, "wajib ada");
  rules.push(rule(root, [`--ds-${name}-radius: ${cssValue(radius, names, `${where}.radius`)}`]));

  for (const key of Object.keys(groups)) if (!spec[key] || key === "defaults") fail(`${where}.${key}`, "key tidak dikenal");

  for (const axis of ["variant", "size"].filter((a) => spec[a])) {
    const { required, fallback } = spec[axis];
    const options = Object.entries(node[axis] ?? {}).filter(([key]) => !key.startsWith("$"));
    lists[axis] = options.map(([option]) => option);
    const base = spec.defaults[axis];
    if (!lists[axis].includes(base)) fail(`${where}.${axis}.${base}`, "ini nilai default komponen, tidak boleh dihapus");

    for (const [option, props] of options) {
      const at = `${where}.${axis}.${option}`;
      if (!NAME.test(option)) fail(at, "nama harus diawali huruf; hanya huruf kecil, angka, dan tanda hubung");
      const values = {};
      for (const [prop, token] of Object.entries(props)) {
        if (prop.startsWith("$")) continue;
        if (!required.includes(prop) && !(prop in fallback)) {
          fail(`${at}.${prop}`, `key tidak dikenal. Yang tersedia: ${[...required, ...Object.keys(fallback)].join(", ")}`);
        }
        values[prop] = cssValue(token ?? {}, names, `${at}.${prop}`);
      }
      for (const prop of required) if (!(prop in values)) fail(`${at}.${prop}`, "wajib ada");
      for (const [prop, value] of Object.entries(fallback)) values[prop] ??= value.startsWith("@") ? values[value.slice(1)] : value;
      rules.push(
        rule(
          `${root}[data-${axis}="${option}"]`,
          Object.entries(values).map(([prop, value]) => `--ds-${name}-${prop}: ${value}`),
        ),
      );
    }
  }
  return { rules, lists };
}

export function buildTokens(source) {
  const { component: components = {}, ...rest } = source;
  const sets = Object.entries(rest).filter(([set]) => !set.startsWith("$"));
  for (const [set] of sets) if (!SET_NAME.test(set)) fail(set, "nama token set tidak dikenal");
  sets.sort(([a], [b]) => rank(a) - rank(b));

  const parsed = sets.map(([set, node]) => [set, [...leaves(node, [], set)]]);
  const names = new Set(parsed.flatMap(([, tokens]) => tokens.map((t) => t.path.join("-"))));
  const skins = parsed
    .map(([set]) => set.split("/"))
    .filter(([kind, , dark]) => kind === "skin" && !dark)
    .map(([, name]) => name);

  const css = parsed.map(([set, tokens]) => {
    const lines = tokens.map((t) => `--ds-${t.path.join("-")}: ${cssValue(t.token, names, t.where)}`);
    const scheme = set === "theme/light" ? ["color-scheme: light"] : set === "theme/dark" ? ["color-scheme: dark"] : [];
    return rule(selector(set), [...scheme, ...lines]);
  });

  checkOverrides(parsed);
  css.push(...skins.flatMap((skin) => effectRules(skin, parsed)));

  const componentRules = [];
  const exports = [`export const skins = ${JSON.stringify(skins)} as const;\n`];
  for (const name of Object.keys(COMPONENTS)) if (!components[name]) fail(`component.${name}`, "wajib ada");
  for (const [name, node] of Object.entries(components)) {
    if (name.startsWith("$")) continue;
    const { rules, lists } = component(name, node, names);
    componentRules.push(...rules);
    for (const [axis, options] of Object.entries(lists)) {
      exports.push(`export const ${name}${axis[0].toUpperCase()}${axis.slice(1)}s = ${JSON.stringify(options)} as const;\n`);
    }
  }

  const note = "/* DIGENERATE dari tokens/tokens.json oleh scripts/build-tokens.mjs. Jangan diedit. */\n";
  // @layer base: utilitas Tailwind milik consumer tetap bisa menimpa variabel komponen
  return {
    css: `${note}${css.join("\n")}\n@layer base {\n${componentRules.join("\n")}}\n`,
    ts: note + exports.join(""),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
  try {
    const source = JSON.parse(readFileSync(at("tokens/tokens.json"), "utf8"));
    const inbox = readInbox(at("tokens/figma-inbox"));
    const pending = Object.keys(inbox);
    if (pending.length && process.argv.includes("--inbox-empty")) {
      throw new Error(`inbox Figma belum dilebur (${pending.join(", ")}). Jalankan: pnpm tokens:figma-import`);
    }
    // inbox ikut dibangun (tanpa mengubah tokens.json) agar preview PR menampilkan perubahan dari Figma
    if (pending.length) console.warn(`Memakai inbox Figma yang belum dilebur: ${pending.join(", ")}`);
    const { css, ts } = buildTokens(pending.length ? mergeFigma(source, inbox) : source);
    mkdirSync(at("src/generated"), { recursive: true });
    writeFileSync(at("src/styles/tokens.css"), css);
    writeFileSync(at("src/generated/tokens.ts"), ts);
  } catch (error) {
    console.error(`Build token gagal — ${error.message}`);
    process.exit(1);
  }
}
