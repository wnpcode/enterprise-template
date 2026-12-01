// Plugin Figma: kit.json -> variables + komponen Button/Badge/Alert, dan komponen -> component.json.
// Tanpa build: hindari `?.`, `??`, dan object spread karena sandbox plugin Figma tidak selalu mendukungnya.

const NAME = /^[a-z][a-z0-9-]*$/;
const TYPES = { color: "COLOR", dimension: "FLOAT", string: "STRING" };
const FONTS = { medium: { family: "Inter", style: "Medium" }, regular: { family: "Inter", style: "Regular" } };

// Layout statis meniru kelas di Button.tsx, Badge.tsx, dan Alert.tsx; yang bertoken disambungkan ke variable.
const COMPONENTS = {
  button: { title: "Button", base: { variant: "primary", size: "md" }, borderWidth: 0 },
  badge: { title: "Badge", base: { variant: "neutral" }, borderWidth: 0 },
  alert: { title: "Alert", base: { variant: "info" }, borderWidth: 1 },
};

const leavesOf = (node, path) =>
  Object.keys(node)
    .filter((key) => key.charAt(0) !== "$")
    .reduce((all, key) => all.concat("$value" in node[key] ? [[path.concat(key), node[key]]] : leavesOf(node[key], path.concat(key))), []);

const round = (number) => Math.round(number * 1000) / 1000;
const rgbaKey = (color, alpha) => [color.r, color.g, color.b, alpha].map(round).join(",");
const hexOf = (color) => "#" + [color.r, color.g, color.b].map((c) => ("0" + Math.round(c * 255).toString(16)).slice(-2)).join("");
const colorToken = (color, alpha) => ({
  $type: "color",
  $value: { colorSpace: "srgb", components: [color.r, color.g, color.b], alpha: round(alpha), hex: hexOf(color) },
});
const pixelToken = (value) => ({ $type: "dimension", $value: { value: round(value), unit: "px" } });

async function readVariables() {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const variables = await figma.variables.getLocalVariablesAsync();
  const byId = new Map(variables.map((v) => [v.id, v]));
  const collectionOf = (variable) => collections.find((c) => c.id === variable.variableCollectionId);
  const find = (collectionName, name) =>
    variables.find((v) => v.name === name && collectionOf(v) && collectionOf(v).name === collectionName);
  const valueOf = (variable) => variable.valuesByMode[collectionOf(variable).modes[0].modeId];
  const isAlias = (value) => typeof value === "object" && value !== null && value.type === "VARIABLE_ALIAS";
  const resolve = (variable) => {
    let value = valueOf(variable);
    for (let depth = 0; isAlias(value) && depth < 20; depth++) value = valueOf(byId.get(value.id));
    return value;
  };
  return { collections, variables, byId, collectionOf, find, valueOf, isAlias, resolve };
}

/* ---------- Import ---------- */

async function importVariables(files, overwrite, warnings) {
  const store = await readVariables();
  const plan = [
    { name: "primitive", modes: [["value", files["primitive.json"]]] },
    {
      name: "theme",
      modes: [
        ["light", files["theme.light.json"]],
        ["dark", files["theme.dark.json"]],
      ],
    },
    { name: "component", modes: [["value", files["component.json"]]] },
  ];
  const writes = [];
  const known = new Map(store.variables.map((v) => [store.collectionOf(v).name + "/" + v.name, v]));

  // tahap 1: buat semua variable dulu supaya alias bisa menunjuk ke mana saja
  for (const entry of plan) {
    let collection = store.collections.find((c) => c.name === entry.name);
    const isNew = !collection;
    if (isNew) collection = figma.variables.createVariableCollection(entry.name);
    for (let index = 0; index < entry.modes.length; index++) {
      const [mode, json] = entry.modes[index];
      let modeId;
      let newMode = false;
      const found = collection.modes.find((m) => m.name === mode);
      if (found) modeId = found.modeId;
      else if (index === 0) {
        modeId = collection.modes[0].modeId;
        if (isNew) collection.renameMode(modeId, mode);
      } else {
        try {
          modeId = collection.addMode(mode);
          newMode = true;
        } catch (error) {
          warnings.push("Mode " + mode + " tidak dibuat (paket Figma membatasi jumlah mode): " + error.message);
          continue;
        }
      }
      for (const [path, token] of leavesOf(json, [])) {
        const name = path.join("/");
        const key = entry.name + "/" + name;
        let variable = known.get(key);
        const created = !variable;
        if (created) {
          variable = figma.variables.createVariable(name, collection, TYPES[token.$type]);
          known.set(key, variable);
        }
        // variable yang sudah ada adalah pekerjaan UI/UX: jangan ditimpa tanpa diminta
        const fresh = overwrite || newMode || created || writes.some((w) => w.variable === variable && w.created);
        if (fresh) writes.push({ variable, created, modeId, token, collection: entry.name, key });
      }
    }
  }

  // tahap 2: isi nilai
  for (const write of writes) {
    const data = write.token.$extensions && write.token.$extensions["com.figma.aliasData"];
    const inline = typeof write.token.$value === "string" && /^\{([^{}]+)\}$/.exec(write.token.$value);
    let value = write.token.$value;
    if (data || inline) {
      const target = data
        ? data.targetVariableSetName + "/" + data.targetVariableName
        : write.collection + "/" + inline[1].split(".").join("/");
      if (!known.has(target)) throw new Error(write.key + ": variable tujuan " + target + " tidak ada di kit");
      value = figma.variables.createVariableAlias(known.get(target));
    } else if (write.token.$type === "color") {
      const [r, g, b] = value.components;
      value = { r, g, b, a: value.alpha };
    } else if (write.token.$type === "dimension") value = value.value;
    try {
      write.variable.setValueForMode(write.modeId, value);
    } catch (error) {
      warnings.push(write.key + " tidak diisi: " + error.message);
    }
  }
  return writes.filter((w) => w.created).length;
}

// color-mix(...) tersimpan sebagai string; digambar sebagai warna target dengan opacity
function paintFor(store, variable, warnings) {
  const value = store.resolve(variable);
  if (variable.resolvedType === "COLOR") {
    /** @type {SolidPaint} */
    const paint = { type: "SOLID", color: { r: value.r, g: value.g, b: value.b }, opacity: value.a === undefined ? 1 : value.a };
    return { paint: figma.variables.setBoundVariableForPaint(paint, "color", variable) };
  }
  const mix = /^color-mix\(in \w+, \{([^{}]+)\} ([\d.]+)%, transparent\)$/.exec(String(value));
  const name = mix && mix[1].split(".").join("/");
  const target = name && (store.find("theme", name) || store.find("primitive", name));
  if (!target) {
    warnings.push(variable.name + ": warna tidak bisa digambar di Figma (" + value + ")");
    return null;
  }
  const color = store.resolve(target);
  const opacity = Number(mix[2]) / 100;
  /** @type {SolidPaint} */
  const paint = { type: "SOLID", color: { r: color.r, g: color.g, b: color.b }, opacity };
  return { paint, snapshot: { rgba: rgbaKey(color, opacity), name: variable.name } };
}

function createText(font, characters, size, lineHeight) {
  const text = figma.createText();
  text.fontName = font;
  text.characters = characters;
  text.fontSize = size;
  text.lineHeight = { value: lineHeight, unit: "PIXELS" };
  return text;
}

function createVariant(store, key, options, warnings) {
  const get = (path) => store.find("component", key + "/" + path);
  const prefix = "variant/" + options.variant + "/";
  const number = (variable) => Number(store.resolve(variable));
  const node = figma.createComponent();
  node.name = options.size ? "variant=" + options.variant + ", size=" + options.size : "variant=" + options.variant;
  const snapshot = {};
  const paint = (target, field, prop, slot) => {
    const variable = get(prefix + prop);
    const result = variable && paintFor(store, variable, warnings);
    target[field] = result ? [result.paint] : [];
    if (result && result.snapshot) snapshot[slot] = result.snapshot;
  };

  const labels =
    key === "alert"
      ? [createText(FONTS.medium, options.variant, 14, 20), createText(FONTS.regular, "Kuota penyimpanan tersisa 5%.", 14, 20)]
      : key === "badge"
        ? [createText(FONTS.medium, options.variant, 12, 16)]
        : [createText(FONTS.medium, "Button", 14, 20)];

  node.layoutMode = key === "alert" ? "VERTICAL" : "HORIZONTAL";
  node.primaryAxisAlignItems = key === "alert" ? "MIN" : "CENTER";
  node.counterAxisAlignItems = key === "alert" ? "MIN" : "CENTER";
  node.itemSpacing = key === "alert" ? 4 : 8;
  const padding = key === "alert" ? [16, 12] : key === "badge" ? [10, 2] : [16, 0];
  node.paddingLeft = node.paddingRight = padding[0];
  node.paddingTop = node.paddingBottom = padding[1];
  for (const label of labels) {
    node.appendChild(label);
    paint(label, "fills", "fg", "text");
  }

  paint(node, "fills", "bg", "fill");
  paint(node, "strokes", "border", "stroke");
  node.strokeAlign = "INSIDE";
  const borderWidth = get(prefix + "border-width");
  node.strokeWeight = borderWidth ? number(borderWidth) : COMPONENTS[key].borderWidth;
  if (borderWidth) node.setBoundVariable("strokeWeight", borderWidth);

  const radius = get("radius");
  /** @type {("topLeftRadius" | "topRightRadius" | "bottomLeftRadius" | "bottomRightRadius")[]} */
  const corners = ["topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius"];
  for (const corner of corners) {
    node[corner] = number(radius);
    node.setBoundVariable(corner, radius);
  }

  if (key === "button") {
    const size = (prop) => get("size/" + options.size + "/" + prop);
    node.resize(100, number(size("height")));
    node.primaryAxisSizingMode = "AUTO";
    node.counterAxisSizingMode = "FIXED";
    node.setBoundVariable("height", size("height"));
    node.paddingLeft = node.paddingRight = number(size("padding-x"));
    node.setBoundVariable("paddingLeft", size("padding-x"));
    node.setBoundVariable("paddingRight", size("padding-x"));
    labels[0].fontSize = number(size("font-size"));
    labels[0].lineHeight = { value: number(size("line-height")), unit: "PIXELS" };
    labels[0].setBoundVariable("fontSize", size("font-size"));
    labels[0].setBoundVariable("lineHeight", size("line-height"));
  } else if (key === "badge") {
    node.primaryAxisSizingMode = "AUTO";
    node.counterAxisSizingMode = "AUTO";
  } else {
    node.resize(360, 80);
    node.primaryAxisSizingMode = "AUTO";
    node.counterAxisSizingMode = "FIXED";
    for (const label of labels) {
      label.layoutAlign = "STRETCH";
      label.textAutoResize = "HEIGHT";
    }
  }
  node.setPluginData("snapshot", JSON.stringify(snapshot));
  return node;
}

async function findSets() {
  await figma.loadAllPagesAsync();
  return figma.root.findAllWithCriteria({ types: ["COMPONENT_SET"] }).filter((set) => set.getPluginData("ds"));
}

async function importKit(kit, overwrite) {
  const files = kit && kit.files;
  const needed = ["primitive.json", "theme.light.json", "theme.dark.json", "component.json"];
  if (!files || needed.some((name) => !files[name])) throw new Error("Bukan file kit.json yang dikenali");
  const warnings = [];
  const created = await importVariables(files, overwrite, warnings);
  const store = await readVariables();
  await figma.loadFontAsync(FONTS.medium);
  await figma.loadFontAsync(FONTS.regular);

  const existing = (await findSets()).map((set) => set.getPluginData("ds"));
  const made = [];
  let top = 0;
  for (const key of Object.keys(COMPONENTS)) {
    const title = COMPONENTS[key].title;
    if (existing.indexOf(key) !== -1) {
      warnings.push("Component set " + title + " sudah ada, dilewati");
      continue;
    }
    const spec = files["component.json"][key];
    const sizes = spec.size ? Object.keys(spec.size) : [null];
    const nodes = [];
    Object.keys(spec.variant).forEach((variant, row) => {
      sizes.forEach((size, column) => {
        const node = createVariant(store, key, { variant, size }, warnings);
        node.x = column * (key === "alert" ? 400 : 160);
        node.y = top + row * (key === "alert" ? 100 : 72);
        nodes.push(node);
      });
    });
    const set = figma.combineAsVariants(nodes, figma.currentPage);
    set.name = title;
    set.setPluginData("ds", key);
    top += Object.keys(spec.variant).length * (key === "alert" ? 100 : 72) + 80;
    made.push(title);
  }
  return {
    message: created + " variable baru. Komponen dibuat: " + (made.join(", ") || "tidak ada"),
    warnings,
  };
}

/* ---------- Export ---------- */

function variableToken(store, variable) {
  let value = store.valueOf(variable);
  // token komponen tidak boleh merujuk token komponen lain: ikuti sampai theme/primitive atau nilai mentah
  for (let depth = 0; store.isAlias(value) && depth < 20; depth++) {
    const target = store.byId.get(value.id);
    if (store.collectionOf(target).name !== "component") return aliasToken(store, target);
    value = store.valueOf(target);
  }
  if (variable.resolvedType === "COLOR") return colorToken(value, value.a === undefined ? 1 : value.a);
  if (variable.resolvedType === "FLOAT") return pixelToken(value);
  return { $type: "string", $value: String(value) };
}

function aliasToken(store, target) {
  const type = Object.keys(TYPES).find((key) => TYPES[key] === target.resolvedType);
  const value = store.resolve(target);
  const literal =
    type === "color"
      ? colorToken(value, value.a === undefined ? 1 : value.a)
      : type === "dimension"
        ? pixelToken(value)
        : { $type: "string", $value: String(value) };
  literal.$extensions = {
    "com.figma.aliasData": { targetVariableName: target.name, targetVariableSetName: store.collectionOf(target).name },
  };
  return literal;
}

const boundToken = (store, alias) => {
  const target = store.byId.get(alias.id);
  if (!target) throw new Error("Ada layer yang tersambung ke variable dari library lain; pakai variable lokal");
  return store.collectionOf(target).name === "component" ? variableToken(store, target) : aliasToken(store, target);
};

const visiblePaint = (paints) => (Array.isArray(paints) ? paints.find((p) => p.visible !== false) : undefined);

function paintToken(store, node, paints, slot, snapshot, warnings) {
  const paint = visiblePaint(paints);
  if (!paint) return colorToken({ r: 0, g: 0, b: 0 }, 0);
  if (paint.type !== "SOLID") throw new Error(node.name + ": hanya warna solid yang bisa diekspor");
  const opacity = paint.opacity === undefined ? 1 : paint.opacity;
  if (paint.boundVariables && paint.boundVariables.color) {
    const target = store.byId.get(paint.boundVariables.color.id);
    if (target && opacity < 1 && store.resolve(target).a === 1) {
      warnings.push(node.name + ": opacity layer diabaikan, atur transparansi di variable");
    }
    return boundToken(store, paint.boundVariables.color);
  }
  const drawn = snapshot[slot];
  if (drawn && drawn.rgba === rgbaKey(paint.color, opacity)) {
    const source = store.find("component", drawn.name);
    if (source) return variableToken(store, source);
  }
  return colorToken(paint.color, opacity);
}

const firstAlias = (bound) => (Array.isArray(bound) ? bound[0] : bound);

function numberToken(store, node, field, value) {
  const alias = node.boundVariables && firstAlias(node.boundVariables[field]);
  if (alias) return boundToken(store, alias);
  if (typeof value !== "number") throw new Error(node.name + ": nilai " + field + " campuran, samakan dulu");
  return pixelToken(value);
}

const textsOf = (node) => node.children.filter((child) => child.type === "TEXT");

function variantProps(store, key, node, base, warnings) {
  const snapshot = JSON.parse(node.getPluginData("snapshot") || "{}");
  const texts = textsOf(node);
  if (!texts.length) throw new Error(node.name + ": layer teks tidak ditemukan");
  const props = {
    bg: paintToken(store, node, node.fills, "fill", snapshot, warnings),
    fg: paintToken(store, node, texts[0].fills, "text", snapshot, warnings),
  };
  const fg = JSON.stringify(props.fg);
  if (texts.some((text) => JSON.stringify(paintToken(store, node, text.fills, "text", snapshot, warnings)) !== fg)) {
    warnings.push(node.name + ": warna teks berbeda-beda, yang diekspor warna teks pertama");
  }
  if (visiblePaint(node.strokes)) {
    props.border = paintToken(store, node, node.strokes, "stroke", snapshot, warnings);
    const weight = typeof node.strokeWeight === "number" ? node.strokeWeight : node.strokeTopWeight;
    const bound = node.boundVariables && (node.boundVariables.strokeWeight || node.boundVariables.strokeTopWeight);
    if (bound) props["border-width"] = boundToken(store, firstAlias(bound));
    else if ("border-width" in base || weight !== COMPONENTS[key].borderWidth) props["border-width"] = pixelToken(weight);
  } else if (base.border || base["border-width"]) {
    props["border-width"] = pixelToken(0);
  }
  return props;
}

function parseVariant(node, key) {
  const props = {};
  for (const part of node.name.split(",")) {
    const [name, value] = part.split("=").map((text) => (text || "").trim());
    props[name] = value;
  }
  for (const axis of Object.keys(COMPONENTS[key].base)) {
    if (!NAME.test(props[axis] || "")) {
      throw new Error(
        COMPONENTS[key].title + ' "' + node.name + '": ' + axis + " harus huruf kecil, angka, atau tanda hubung, diawali huruf",
      );
    }
  }
  return props;
}

async function exportComponents() {
  const warnings = [];
  const store = await readVariables();
  const variables = store.variables.filter((v) => store.collectionOf(v).name === "component");
  if (!variables.length) throw new Error("Collection component belum ada. Jalankan Import dulu.");
  const tree = {};
  const place = (path, token) => {
    let node = tree;
    for (const part of path.slice(0, -1)) node = node[part] || (node[part] = {});
    node[path[path.length - 1]] = token;
  };
  const read = (path) => path.reduce((node, part) => (node ? node[part] : undefined), tree);
  // dasar: semua variable komponen (mencakup hover, bayangan, dan varian tanpa gambar)
  for (const variable of variables) place(variable.name.split("/"), variableToken(store, variable));

  const sets = await findSets();
  for (const key of Object.keys(COMPONENTS)) {
    const { title, base } = COMPONENTS[key];
    const matches = sets.filter((set) => set.getPluginData("ds") === key);
    if (!matches.length) {
      warnings.push(title + ": component set tidak ditemukan, hanya variable yang diekspor");
      continue;
    }
    if (matches.length > 1) throw new Error("Ada lebih dari satu component set " + title + ". Sisakan satu.");
    const nodes = matches[0].children.map((node) => ({ node, props: parseVariant(node, key) }));
    const ids = nodes.map(({ props }) => props.variant + "/" + (props.size || ""));
    const twice = ids.find((id, index) => ids.indexOf(id) !== index);
    if (twice) throw new Error(title + ": kombinasi " + twice + " muncul dua kali");

    // satu nilai token diwakili satu komponen: warna dari ukuran default, ukuran dari varian default
    const pick = (axis, value, other) => {
      const group = nodes.filter(({ props }) => props[axis] === value);
      return { chosen: group.find(({ props }) => !other || props[other] === base[other]) || group[0], group };
    };
    const compare = (group, chosen, build, label) => {
      const expected = JSON.stringify(build(chosen.node));
      for (const item of group) {
        if (JSON.stringify(build(item.node)) !== expected) {
          warnings.push(title + " " + item.node.name + ": " + label + " berbeda dari " + chosen.node.name + ", diabaikan");
        }
      }
    };

    for (const variant of Array.from(new Set(nodes.map(({ props }) => props.variant)))) {
      const { chosen, group } = pick("variant", variant, base.size ? "size" : null);
      const previous = read([key, "variant", variant]) || {};
      const build = (node) => variantProps(store, key, node, previous, []);
      const props = variantProps(store, key, chosen.node, previous, warnings);
      compare(group, chosen, build, "warna");
      for (const prop of Object.keys(props)) place([key, "variant", variant, prop], props[prop]);
    }

    if (base.size) {
      for (const size of Array.from(new Set(nodes.map(({ props }) => props.size)))) {
        const { chosen, group } = pick("size", size, "variant");
        const build = (node) => {
          const text = textsOf(node)[0];
          const line = text.lineHeight;
          const result = {
            height: numberToken(store, node, "height", node.height),
            "padding-x": numberToken(store, node, "paddingLeft", node.paddingLeft),
            "font-size": numberToken(store, text, "fontSize", text.fontSize),
          };
          if (text.boundVariables && text.boundVariables.lineHeight) {
            result["line-height"] = numberToken(store, text, "lineHeight");
          } else if (line.unit === "PIXELS") result["line-height"] = pixelToken(line.value);
          else if (line.unit === "PERCENT") result["line-height"] = pixelToken((text.fontSize * line.value) / 100);
          return result;
        };
        const props = build(chosen.node);
        if (!props["line-height"] && !read([key, "size", size, "line-height"])) {
          throw new Error(title + " " + chosen.node.name + ": atur line height teks dalam px");
        }
        compare(group, chosen, build, "ukuran");
        for (const prop of Object.keys(props)) place([key, "size", size, prop], props[prop]);
      }
    }

    const { chosen } = pick("variant", base.variant, base.size ? "size" : null);
    if (chosen) {
      const radius = (node) => numberToken(store, node, "topLeftRadius", node.topLeftRadius);
      place([key, "radius"], radius(chosen.node));
      compare(nodes, chosen, radius, "radius");
    }
  }
  return { name: "component.json", content: JSON.stringify(tree, null, 2) + "\n", warnings };
}

figma.showUI(__html__, { width: 360, height: 420, themeColors: true });
figma.ui.onmessage = async (message) => {
  try {
    if (message.type === "import") {
      figma.ui.postMessage(Object.assign({ type: "done" }, await importKit(message.kit, message.overwrite)));
    } else if (message.type === "export") {
      figma.ui.postMessage(Object.assign({ type: "file" }, await exportComponents()));
    }
  } catch (error) {
    figma.ui.postMessage({ type: "error", message: error.message });
  }
};
