// code.js dijalankan dengan tiruan minimal Figma Plugin API. Tidak menggantikan uji di Figma asli.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { buildTokens } from "./build-tokens.mjs";
import { mergeFigma, toKit } from "./figma-variables.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const tokens = JSON.parse(read("tokens/tokens.json"));
const code = read("figma-plugin/code.js");
const TEXT_FIELDS = ["fontSize", "lineHeight"];

function createNode(type) {
  return {
    type,
    name: "",
    children: [],
    fills: [],
    strokes: [],
    boundVariables: {},
    data: {},
    width: 100,
    height: 100,
    appendChild(child) {
      this.children.push(child);
    },
    resize(width, height) {
      Object.assign(this, { width, height });
    },
    setBoundVariable(field, variable) {
      const alias = { type: "VARIABLE_ALIAS", id: variable.id };
      this.boundVariables[field] = TEXT_FIELDS.includes(field) ? [alias] : alias;
    },
    setPluginData(key, value) {
      this.data[key] = value;
    },
    getPluginData(key) {
      return this.data[key] ?? "";
    },
  };
}

function setup({ maxModes = 4 } = {}) {
  let next = 0;
  const collections = [];
  const variables = [];
  const sets = [];
  const posted = [];
  const figma = {
    variables: {
      getLocalVariableCollectionsAsync: async () => [...collections],
      getLocalVariablesAsync: async () => [...variables],
      createVariableCollection(name) {
        const collection = {
          id: `c${++next}`,
          name,
          modes: [{ modeId: `m${++next}`, name: "Mode 1" }],
          renameMode(id, mode) {
            this.modes.find((m) => m.modeId === id).name = mode;
          },
          addMode(mode) {
            if (this.modes.length >= maxModes) throw new Error("Limited to 1 modes only");
            const modeId = `m${++next}`;
            for (const v of variables.filter((item) => item.variableCollectionId === this.id)) {
              v.valuesByMode[modeId] = v.valuesByMode[this.modes[0].modeId];
            }
            this.modes.push({ modeId, name: mode });
            return modeId;
          },
        };
        collections.push(collection);
        return collection;
      },
      createVariable(name, collection, resolvedType) {
        const variable = {
          id: `v${++next}`,
          name,
          resolvedType,
          variableCollectionId: collection.id,
          valuesByMode: Object.fromEntries(collection.modes.map((m) => [m.modeId, null])),
          setValueForMode(mode, value) {
            this.valuesByMode[mode] = value;
          },
        };
        variables.push(variable);
        return variable;
      },
      createVariableAlias: (variable) => ({ type: "VARIABLE_ALIAS", id: variable.id }),
      setBoundVariableForPaint: (paint, field, variable) => ({
        ...paint,
        boundVariables: { [field]: { type: "VARIABLE_ALIAS", id: variable.id } },
      }),
    },
    root: { findAllWithCriteria: () => [...sets] },
    currentPage: createNode("PAGE"),
    createComponent: () => createNode("COMPONENT"),
    createText: () => createNode("TEXT"),
    loadFontAsync: async () => {},
    loadAllPagesAsync: async () => {},
    combineAsVariants(nodes) {
      const set = createNode("COMPONENT_SET");
      set.children = nodes;
      sets.push(set);
      return set;
    },
    showUI: () => {},
    ui: { postMessage: (message) => posted.push(message) },
  };
  vm.runInNewContext(code, { figma, __html__: "" });

  const send = async (message) => {
    await figma.ui.onmessage(message);
    return posted.at(-1);
  };
  const variable = (collection, name) =>
    variables.find((v) => v.name === name && v.variableCollectionId === collections.find((c) => c.name === collection).id);
  const set = (title) => sets.find((s) => s.name === title);
  const node = (title, name) => set(title).children.find((n) => n.name === name);
  return {
    sets,
    collections,
    variable,
    set,
    node,
    import: (options = {}) => send({ type: "import", kit: toKit(tokens), ...options }),
    export: () => send({ type: "export" }),
    duplicate(title, from, name) {
      const copy = (source) => {
        const target = createNode(source.type);
        for (const key of Object.keys(source)) {
          if (typeof source[key] !== "function" && key !== "children") target[key] = structuredClone(source[key]);
        }
        target.children = source.children.map(copy);
        return target;
      };
      const clone = copy(node(title, from));
      clone.name = name;
      set(title).children.push(clone);
      return clone;
    },
  };
}

const merged = (message) => mergeFigma(tokens, { "component.json": JSON.parse(message.content) });
const solid = (r, g, b) => [{ type: "SOLID", color: { r: r / 255, g: g / 255, b: b / 255 }, opacity: 1 }];

async function imported(options) {
  const figma = setup(options);
  const result = await figma.import();
  assert.equal(result.type, "done", result.message);
  return figma;
}

test("import membuat variable dan tiga component set tersambung variable", async () => {
  const figma = setup();
  const result = await figma.import();
  assert.equal(result.type, "done", result.message);
  assert.deepEqual([...result.warnings], []);
  const { button, badge, alert } = tokens.component;
  const count = (title) => figma.set(title).children.length;
  assert.equal(count("Button"), Object.keys(button.variant).length * Object.keys(button.size).length);
  assert.equal(count("Badge"), Object.keys(badge.variant).length);
  assert.equal(count("Alert"), Object.keys(alert.variant).length);
  const primary = figma.node("Button", "variant=primary, size=md");
  assert.equal(primary.fills[0].boundVariables.color.id, figma.variable("component", "button/variant/primary/bg").id);
  assert.equal(primary.boundVariables.height.id, figma.variable("component", "button/size/md/height").id);
  assert.equal(primary.height, 40);
  assert.equal(figma.node("Alert", "variant=danger").strokes[0].opacity, 0.3);
});

test("export tanpa perubahan tidak mengubah tokens.json", async () => {
  const result = await (await imported()).export();
  assert.equal(result.type, "file", result.message);
  assert.deepEqual([...result.warnings], []);
  assert.deepEqual(merged(result), tokens);
});

test("duplikasi komponen menjadi varian baru", async () => {
  const figma = await imported();
  const soft = figma.duplicate("Button", "variant=primary, size=md", "variant=soft, size=md");
  const info = figma.variable("theme", "color/info-subtle");
  soft.fills = [{ ...solid(0, 0, 0)[0], boundVariables: { color: { type: "VARIABLE_ALIAS", id: info.id } } }];
  soft.children[0].fills = solid(7, 89, 133);
  figma.duplicate("Alert", "variant=info", "variant=note");
  const result = merged(await figma.export());
  assert.deepEqual(result.component.button.variant.soft, {
    bg: { $value: "{color.info-subtle}", $type: "color" },
    fg: { $value: "#075985", $type: "color" },
  });
  // border color-mix yang tidak diubah ikut disalin apa adanya
  assert.equal(result.component.alert.variant.note.border.$value, tokens.component.alert.variant.info.border.$value);
  assert.deepEqual(result.component.button.size, tokens.component.button.size);
  assert.match(buildTokens(result).ts, /"soft"/);
});

test("perubahan di layer hanya mengubah token terkait", async () => {
  const figma = await imported();
  figma.node("Badge", "variant=neutral").fills = solid(17, 34, 51);
  const primary = figma.node("Button", "variant=primary, size=md");
  delete primary.boundVariables.height;
  primary.height = 44;
  const ghost = figma.node("Button", "variant=ghost, size=md");
  ghost.strokes = solid(255, 0, 0);
  ghost.strokeWeight = 2;
  figma.node("Button", "variant=outline, size=md").strokes = [];

  const message = await figma.export();
  const expected = structuredClone(tokens);
  expected.component.badge.variant.neutral.bg.$value = "#112233";
  expected.component.button.size.md.height.$value = "44px";
  expected.component.button.variant.ghost.border = { $value: "#ff0000", $type: "color" };
  expected.component.button.variant.ghost["border-width"] = { $value: "2px", $type: "dimension" };
  expected.component.button.variant.outline["border-width"].$value = "0px";
  assert.deepEqual(merged(message), expected);
  // ukuran dan warna yang tidak seragam antar komponen dilaporkan, bukan diam-diam diabaikan
  assert.ok(message.warnings.some((w) => w.includes("ukuran berbeda")));
  assert.ok(message.warnings.some((w) => w.includes("warna berbeda")));
});

test("nama varian tidak valid ditolak", async () => {
  const figma = await imported();
  figma.duplicate("Badge", "variant=info", "variant=Soft Blue");
  const result = await figma.export();
  assert.equal(result.type, "error");
  assert.match(result.message, /huruf kecil/);
});

test("import ulang tidak menimpa pekerjaan UI/UX kecuali diminta", async () => {
  const figma = await imported();
  const radius = figma.variable("primitive", "radius/md");
  const mode = figma.collections.find((c) => c.name === "primitive").modes[0].modeId;
  radius.setValueForMode(mode, 20);
  const again = await figma.import();
  assert.equal(radius.valuesByMode[mode], 20);
  assert.equal(figma.sets.length, 3);
  assert.equal(again.warnings.filter((w) => w.includes("sudah ada")).length, 3);
  await figma.import({ overwrite: true });
  assert.equal(radius.valuesByMode[mode], 6);
});

test("paket Figma dengan satu mode tetap bisa import", async () => {
  const figma = setup({ maxModes: 1 });
  const result = await figma.import();
  assert.equal(result.type, "done", result.message);
  assert.ok(result.warnings.some((w) => w.includes("Mode dark")));
  assert.equal(figma.sets.length, 3);
});

test("export sebelum import dan file yang salah memberi pesan jelas", async () => {
  const figma = setup();
  assert.match((await figma.export()).message, /Jalankan Import/);
  assert.match((await figma.import({ kit: {} })).message, /kit\.json/);
});

test("kode plugin menghindari sintaks yang tidak didukung sandbox Figma", () => {
  const stripped = code.replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(stripped, /\?\.[a-zA-Z_[(]|\?\?|\{\s*\.\.\./);
});

test("layout statis plugin masih sama dengan kelas komponen", () => {
  assert.match(read("src/components/Button/Button.tsx"), /gap-2 font-medium/);
  assert.match(read("src/components/Badge/Badge.tsx"), /px-2\.5 py-0\.5 text-xs font-medium/);
  assert.match(read("src/components/Alert/Alert.tsx"), /px-4 py-3 text-sm/);
});
