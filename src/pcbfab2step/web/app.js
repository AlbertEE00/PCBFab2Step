// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Albert van Zyl
//
// The PCBFab2Step GUI. Its whole state is a command line: inputs, output and
// option values go to the back end, which answers with the command line,
// what it finds and the scene to show. Nothing here exports anything by
// itself: the Export buttons run the command line that is shown.

import { Viewer } from "pcbfab2step/viewer";
import { mountChrome } from "pcbfab2step/viewer-ui";

const KEY = new URLSearchParams(location.search).get("t") || "";
const CHEVRON = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4.5 2.5L8 6l-3.5 3.5"/></svg>';
const FORMATS = ["dxf", "svg", "step", "glb", "gltf", "obj", "fbx", "stl", "ply", "3mf"];
const MODEL_FORMATS = ["step", "glb", "gltf", "obj", "fbx", "stl", "ply", "3mf"];
const FORMAT_LABEL = { step: "STEP", glb: "GLB", gltf: "glTF", obj: "OBJ", fbx: "FBX", stl: "STL", ply: "PLY", "3mf": "3MF", dxf: "DXF", svg: "SVG" };
const KIND_SWITCH = { mask: "mask", silk: "silk", finish: "finish", paste: "paste", components: "components" };
const canonName = (x) => String(x).trim().toLowerCase().replace(/[\s_\-]+/g, "");

// ---------------------------------------------------------------------------
// helpers

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === "html") el.innerHTML = v;
    else if (k === "class") el.className = v;
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c);
  return el;
}

async function api(path, body) {
  const url = `${path}${path.includes("?") ? "&" : "?"}t=${encodeURIComponent(KEY)}`;
  const res = await fetch(url, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(j.error || res.statusText);
  return j;
}

const rgb = (c) => (c ? `rgb(${c.map((v) => Math.round(v * 255)).join(",")})` : "transparent");
const base = (p) => (p || "").split(/[\\/]/).filter(Boolean).pop() || p;
const dir = (p) => { const i = Math.max((p || "").lastIndexOf("/"), (p || "").lastIndexOf("\\")); return i > 0 ? p.slice(0, i) : ""; };
function thick(mm) {
  if (!mm) return "";
  return mm < 1 ? `${+(mm * 1000).toFixed(mm * 1000 < 10 ? 1 : 0)} µm` : `${+mm.toFixed(3)} mm`;
}

// ---------------------------------------------------------------------------
// state

const S = { inputs: [], output: "", values: {}, layer: null, exact: false };
let M = null;          // the option model
let ST = null;         // the last state from the back end
let inApp = false;     // a pywebview window (native dialogs, dropped paths)
let windows = true;

function request(extra = {}) {
  const spec = S.layer ? `${S.layer.target}:${S.layer.fmt}` : null;
  return { inputs: S.inputs, output: S.output || null, values: S.values, export: spec, ...extra };
}

// ---------------------------------------------------------------------------
// layout

// panel widths: the handles between the panels resize them (kept in the GUI's preferences)
const WIDTH = { side: 340, layers: 312 };
const width = { ...WIDTH };
function applyWidths() {
  const max = Math.max(280, window.innerWidth * 0.45);
  for (const k of Object.keys(width)) width[k] = Math.round(Math.min(max, Math.max(220, width[k])));
  document.body.style.setProperty("--side-w", `${width.side}px`);
  document.body.style.setProperty("--layers-w", `${width.layers}px`);
}
function saveWidths() { api("api/prefs", { panels: width }).catch(() => {}); }
function splitter(cls, which, label) {
  const el = h("div", { class: `split ${cls}`, role: "separator", "aria-orientation": "vertical", "aria-label": label, tabindex: "0",
    title: "Drag to resize, double-click for the default width" });
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add("drag");
    document.body.classList.add("resizing");
    const x0 = e.clientX, w0 = width[which];
    const move = (ev) => { width[which] = which === "side" ? w0 + (ev.clientX - x0) : w0 - (ev.clientX - x0); applyWidths(); };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.classList.remove("drag");
      document.body.classList.remove("resizing");
      saveWidths();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  });
  el.addEventListener("dblclick", () => { width[which] = WIDTH[which]; applyWidths(); saveWidths(); });
  el.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 64 : 16, grow = which === "side" ? 1 : -1;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      width[which] += (e.key === "ArrowRight" ? step : -step) * grow;
      applyWidths();
      saveWidths();
    }
  });
  return el;
}
window.addEventListener("resize", applyWidths);
applyWidths();

document.body.append(
  h("aside", { class: "side", "aria-label": "Inputs and options" }),
  splitter("s1", "side", "Resize the inputs and options"),
  h("main", { class: "viewport", id: "viewer" }),
  splitter("s2", "layers", "Resize the layers"),
  h("aside", { class: "layers", "aria-label": "Layers" }),
  h("footer", { class: "cmd" }),
);
const side = document.querySelector(".side");
const vp = document.getElementById("viewer");
const layersEl = document.querySelector(".layers");
const cmdEl = document.querySelector(".cmd");

const viewer = new Viewer(vp);
const chrome = mountChrome(vp, viewer);
window.pcbViewer = viewer;

const emptyEl = h("div", { class: "empty" });
const statusEl = h("span", { class: "status", role: "status" });
const previewBtn = h("button", { class: "tb", "aria-pressed": "true", title: "Meshes from the 2D regions: quick" }, "Preview");
const exactBtn = h("button", { class: "tb", "aria-pressed": "false", title: "Build the STEP's own solids and show those (slower)" }, "Exact");
const modebar = h("div", { class: "modebar" }, statusEl, h("div", { class: "seg" }, previewBtn, exactBtn));
const layerTitle = h("span");
const backBtn = h("button", { class: "btn small primary" }, "Back to the model");
const layerbar = h("div", { class: "layerbar", hidden: true }, layerTitle, backBtn);
vp.append(emptyEl, modebar, layerbar);

previewBtn.addEventListener("click", () => { if (S.exact) { S.exact = false; syncMode(); requestScene(); } });
let exactFor = null;            // the settings the exact view was asked for: a change goes back to the preview
exactBtn.addEventListener("click", () => { if (!S.exact) { S.exact = true; exactFor = ST && ST.geometry; syncMode(); requestScene(); } });
backBtn.addEventListener("click", () => setLayer(null));

function syncMode() {
  previewBtn.setAttribute("aria-pressed", String(!S.exact));
  exactBtn.setAttribute("aria-pressed", String(S.exact));
  previewBtn.disabled = exactBtn.disabled = !!S.layer;
  layerbar.hidden = !S.layer;
  layerTitle.textContent = "Layer view";
}

function setStatus(text, busy = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("busy", busy);
}

function showEmpty(title, text, isError = false) {
  emptyEl.hidden = !title;
  vp.classList.toggle("blank", !!title && !viewer.manifest);
  emptyEl.replaceChildren();
  if (title) emptyEl.append(h("div", {}, h("b", {}, title), h("div", { class: isError ? "err" : "" }, text)));
}

// ---------------------------------------------------------------------------
// left: inputs

const inputsEl = h("section", { class: "block", "aria-label": "Inputs" });
const outputEl = h("section", { class: "block", "aria-label": "Output" });
const groupsEl = h("section", { class: "groups", "aria-label": "Options" });

async function pick(mode, path = "", types = []) {
  if (!inApp) return [];
  try {
    return (await api("api/pick", { mode, path, types })).paths || [];
  } catch (e) {
    setStatus(e.message);
    return [];
  }
}

function setInputs(paths, add = false) {
  const list = add ? [...S.inputs] : [];
  for (const p of paths) if (p && !list.includes(p)) list.push(p);
  if (!add) { S.output = ""; S.layer = null; S.exact = false; syncMode(); }
  S.inputs = list;
  renderInputs();
  changed();
}

const FAB_TYPES = ["Fab data (*.tgz;*.tar;*.zip;*.gz;*.cvg;*.xml;*.DRR;*.step;*.stp)", "All files (*.*)"];

function renderInputs() {
  inputsEl.replaceChildren(h("h2", {}, "Inputs"));
  if (!S.inputs.length) {
    inputsEl.append(h("div", { class: "drop big", "data-drop": "replace" },
      h("h3", {}, "Drop the fab outputs here"),
      h("p", {}, "A folder, an ODB++ job or archive, or an IPC-2581 file. NC drill output and the ECAD's STEP are found next to them."),
      inApp ? h("div", { class: "row" },
        h("button", { class: "btn primary", on: { click: async () => setInputs(await pick("folder")) } }, "Choose folder"),
        h("button", { class: "btn", on: { click: async () => setInputs(await pick("file", "", FAB_TYPES)) } }, "Choose file")) : null),
      addPathRow());
    return;
  }
  const src = ST && ST.sources;
  const rows = [];
  const row = (k, path, extra) => rows.push(h("div", { class: "src" }, h("span", { class: "k" }, k),
    h("div", { class: "v", title: path || "" }, path ? [h("div", { class: "file" }, base(path)), h("div", { class: "dir" }, h("bdi", {}, dir(path)))] : extra), h("span")));
  const slot = (k, text, mode, types) => rows.push(h("div", { class: "src" }, h("span", { class: "k" }, k),
    h("div", { class: "v" }, h("div", { class: "slot", "data-drop": "add" }, h("span", {}, text),
      inApp ? h("button", { class: "btn small", on: { click: async () => setInputs(await pick(mode, S.inputs[0] || "", types), true) } }, "Choose") : null)), h("span")));
  if (src && src.primary) {
    const label = { odb: "ODB++", ipc: "IPC-2581" }[src.primary];
    row(label, src.path);
    if (src.primary === "odb") {
      if (src.ipc_hints) row("IPC-2581", src.ipc_hints);
      else slot("IPC-2581", "Optional: counterhole types", "file", ["IPC-2581 (*.cvg;*.xml)"]);
    }
    if (src.odb_types) row("ODB++", src.odb_types);
    if (src.drill && src.drill.length) for (const d of src.drill) row("NC drill", d);
    else slot("NC drill", "Not found: drop its folder here", "folder");
    if (src.step) row("STEP", src.step);
    else slot("STEP", "Not found: the ECAD's STEP adds the components", "file", ["STEP (*.step;*.stp)"]);
    if (src.gerber) rows.push(h("div", { class: "src" }, h("span", { class: "k" }, "Gerber"), h("div", { class: "v muted" }, `${src.gerber} file(s), not read yet`), h("span")));
    rows.push(h("div", { class: "src" }, h("span", { class: "k" }, "Settings"),
      h("div", { class: "v", title: src.config || "" }, src.config ? [h("div", { class: "file" }, base(src.config)), h("div", { class: "dir" }, h("bdi", {}, dir(src.config)))] : h("span", { class: "missing" }, "No config.toml: the defaults")), h("span")));
  }
  inputsEl.append(...rows);
  const given = h("div", { class: "src" }, h("span", { class: "k" }, "Given"),
    h("div", { class: "v" }, ...S.inputs.map((p, i) => h("div", { class: "file", title: p, style: "display:flex;gap:6px;align-items:center" },
      h("span", { style: "overflow:hidden;text-overflow:ellipsis" }, base(p)),
      h("button", { class: "btn quiet small", title: `Remove ${p}`, "aria-label": `Remove ${p}`, on: { click: () => { S.inputs.splice(i, 1); if (!S.inputs.length) setInputs([]); else { renderInputs(); changed(); } } } }, "×")))), h("span"));
  inputsEl.append(given);
  if (src && src.notes && src.notes.length) inputsEl.append(h("ul", { class: "notes" }, ...src.notes.map((n) => h("li", {}, n))));
  if (ST && ST.warnings && ST.warnings.length) inputsEl.append(h("ul", { class: "notes" }, ...ST.warnings.filter((w) => !(src && src.notes || []).includes(w)).map((n) => h("li", {}, n))));
  inputsEl.append(addPathRow(true));
  if (inApp) inputsEl.append(h("div", { class: "row", style: "display:flex;gap:6px;margin-top:8px" },
    h("button", { class: "btn small", on: { click: async () => setInputs(await pick("folder", S.inputs[0] || "")) } }, "Another board"),
    h("button", { class: "btn small", on: { click: async () => setInputs(await pick("file", S.inputs[0] || "", FAB_TYPES), true) } }, "Add a file")));
}

function addPathRow(add = false) {
  const inp = h("input", { type: "text", placeholder: add ? "Add a path: paste it, press Enter" : "Or paste a path, press Enter", "aria-label": "Path" });
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && inp.value.trim()) setInputs([inp.value.trim().replace(/^"|"$/g, "")], add);
  });
  return h("div", { class: "addpath" }, inp);
}

function modelFormat() {
  return S.values.format || (ST && ST.format) || "step";
}

function setModelFormat(f) {
  if (f === "step") delete S.values.format; else S.values.format = f;
  if (S.output) S.output = S.output.replace(/\.[A-Za-z0-9]+$/, "") + "." + f;
  changed();
}

function renderOutput() {
  const fmt = modelFormat();
  const inp = h("input", { type: "text", value: S.output, placeholder: (ST && ST.output) || `PCBFab2Step/<board>.${fmt} in the folder`, "aria-label": "Output file" });
  inp.addEventListener("change", () => { S.output = inp.value.trim().replace(/^"|"$/g, ""); changed(); });
  const sel = h("select", { "aria-label": "Model format", title: "STEP, or the model as a mesh file (--format)", style: "width:auto" },
    ...MODEL_FORMATS.map((f) => h("option", { value: f, selected: f === fmt }, FORMAT_LABEL[f])));
  sel.addEventListener("change", () => setModelFormat(sel.value));
  outputEl.replaceChildren(h("h2", {}, "Model file"), h("div", { class: "out" }, sel, inp,
    inApp ? h("button", { class: "btn", on: { click: async () => {
      const f = modelFormat();
      const got = await pick("save", S.output || (ST && ST.output) || "", [`${FORMAT_LABEL[f]} (*.${f})`]);
      if (got.length) { S.output = got[0]; inp.value = got[0]; changed(); }
    } } }, "Browse") : null));
  inp.title = "Where the model goes (-o)";
}

// ---------------------------------------------------------------------------
// left: options (built once; sync() writes values into them)

const controls = new Map();     // option id -> {row, get, set, setPlaceholder}

function setValue(id, v) {
  if (v === undefined || v === null || v === "") delete S.values[id];
  else S.values[id] = v;
  syncOptions();
  changed();
}

function control(o) {
  const tip = `${o.help}\n${o.flag}`;
  const reset = h("button", { class: "reset", title: "Back to the default", "aria-label": `Reset ${o.label}`, html: "&times;" });
  reset.addEventListener("click", () => setValue(o.id, null));
  let el, get, set, ph = () => {};
  const commit = () => setValue(o.id, get());
  if (o.type === "choice" || o.type === "tristate") {
    const names = o.type === "tristate" ? { true: "Yes", false: "No" } : {};
    el = h("select", { "aria-label": o.label }, h("option", { value: "" }, `Default`), ...o.choices.map((c) => h("option", { value: c }, names[c] || c)));
    get = () => el.value;
    set = (v) => (el.value = v == null ? "" : String(v));
    ph = (eff) => (el.options[0].textContent = eff ? `Default (${eff})` : `Default (${o.default || "fab data"})`);
    el.addEventListener("change", commit);
  } else if (o.type === "check") {
    const box = h("input", { type: "checkbox", "aria-label": o.label });
    el = h("div", { class: "check" }, h("label", { class: "switch" }, box, h("i")));
    let dflt = false;
    get = () => box.checked;
    set = (v) => (box.checked = v == null ? dflt : !!v);
    ph = (eff) => { dflt = eff === "on" || (eff === "" && o.default === "on"); };
    box.addEventListener("change", commit);
  } else if (o.type === "color") {
    const sel = h("select", { "aria-label": o.label }, h("option", { value: "" }, "Default"), ...M.colors.map((c) => h("option", { value: c }, c)), h("option", { value: "#custom" }, "Custom"));
    const pickIn = h("input", { type: "color", "aria-label": `${o.label}: custom` });
    const sw = h("span", { class: "sw" }, pickIn);
    el = h("div", { class: "colorpick" }, sw, sel);
    get = () => (sel.value === "#custom" ? pickIn.value : sel.value);
    set = (v) => {
      if (v && String(v).startsWith("#")) {
        if (![...sel.options].some((x) => x.value === v)) sel.value = "#custom";
        pickIn.value = v;
      } else sel.value = v || "";
    };
    ph = (eff) => (sel.options[0].textContent = `Default (${eff || o.default})`);
    sel.addEventListener("change", () => { if (sel.value === "#custom") pickIn.click(); else commit(); });
    pickIn.addEventListener("change", () => { sel.value = "#custom"; commit(); });
    el._swatch = sw;
  } else if (o.type === "lines") {
    el = h("textarea", { rows: 2, "aria-label": o.label, placeholder: o.flag });
    get = () => el.value.trim();
    set = (v) => (el.value = v || "");
    el.addEventListener("change", commit);
  } else if (o.type === "counterhole") {
    const typ = h("select", { "aria-label": `${o.label}: type` }, h("option", { value: "" }, "Type"), h("option", { value: "bore" }, "bore"), h("option", { value: "sink" }, "sink"));
    const ang = h("input", { type: "text", placeholder: "angle °", "aria-label": `${o.label}: angle` });
    const dep = h("input", { type: "text", placeholder: "depth", "aria-label": `${o.label}: depth` });
    el = h("div", { class: "chole" }, typ, ang, dep);
    get = () => [typ.value && `type=${typ.value}`, ang.value.trim() && `angle=${ang.value.trim()}`, dep.value.trim() && `depth=${dep.value.trim()}`].filter(Boolean).join(",");
    set = (v) => {
      const f = Object.fromEntries(String(v || "").split(/[,;\s]+/).filter(Boolean).map((t) => t.includes("=") ? t.split("=") : ["type", t]));
      typ.value = (f.type || "").replace(/^counter/, "").replace("bore", "bore").replace("sink", "sink");
      ang.value = f.angle || "";
      dep.value = f.depth || "";
    };
    for (const x of [typ, ang, dep]) x.addEventListener("change", commit);
  } else {
    el = h("input", { type: "text", "aria-label": o.label });
    get = () => el.value.trim();
    set = (v) => (el.value = v == null ? "" : String(v));
    ph = (eff) => (el.placeholder = eff || o.default || "");
    el.addEventListener("change", commit);
    if (o.type === "path" && inApp) {
      const b = h("button", { class: "btn small", on: { click: async () => { const got = await pick("file", el.value); if (got.length) setValue(o.id, got[0]); } } }, "Browse");
      el = h("div", { class: "out" }, el, b);
    }
  }
  const wide = o.type === "lines" || o.type === "counterhole";
  const row = h("div", { class: `opt${wide ? " wide" : ""}`, "data-id": o.id, title: tip }, h("label", {}, o.label), el, reset);
  if (wide) row.insertBefore(reset, row.children[1]);
  controls.set(o.id, { row, get, set, ph, el, o });
  return row;
}

const groupEls = [];

function buildGroups() {
  groupsEl.replaceChildren(h("div", { class: "block", style: "border:0;padding-bottom:0" }, h("h2", {}, "Options")));
  for (const g of M.groups) {
    const body = h("div", { class: "gbody" }, ...(g.id === "components" ? [compSides] : g.id === "bodies" ? [bodiesTable] : []),
      ...g.options.map(control));
    const count = h("span", { class: "count" });
    const open = h("button", { class: "open", "aria-expanded": "false", html: CHEVRON });
    open.append(h("span", {}, g.title), count);
    const head = h("div", { class: "ghead" }, open);
    let box = null;
    if (g.switch) {
      box = h("input", { type: "checkbox", "aria-label": g.title });
      head.append(h("label", { class: "switch", title: `${g.switch.help}\n${g.switch.flag}` }, box, h("i")));
      box.addEventListener("change", () => {
        const sw = g.switch;
        if (sw.id === "sanitize") {
          // off: --sanitize none; on: the level picked, else the defaults' level, else exposed
          const prev = S.values.sanitize;
          if (!box.checked) setValue("sanitize", "none");
          else if (prev && prev !== "none") setValue("sanitize", prev);
          else {
            delete S.values.sanitize;
            syncOptions();
            refreshState().then(() => { if (ST && ST.switches && !ST.switches.sanitize) setValue("sanitize", "exposed"); });
          }
        } else {
          const kill = new Set(sideNames(sw.id));
          setHideList(hideList().filter((x) => !kill.has(canonName(x))));
          setValue(sw.id, box.checked);
          applyHidden();
        }
      });
    }
    const el = h("div", { class: "group" }, head, body);
    open.addEventListener("click", () => {
      el.classList.toggle("expanded");
      open.setAttribute("aria-expanded", String(el.classList.contains("expanded")));
    });
    if (!g.options.length && g.id !== "components") open.querySelector("svg").style.visibility = "hidden";
    groupsEl.append(el);
    groupEls.push({ g, el, count, box });
  }
}

function syncOptions() {
  const eff = (ST && ST.effective) || {};
  for (const [id, c] of controls) {
    c.ph(eff[id]);
    if (document.activeElement && c.row.contains(document.activeElement) && c.o.type !== "choice") {
      /* leave a field being typed in */
    } else c.set(S.values[id]);
    c.row.classList.toggle("set", id in S.values);
    if (c.el._swatch) {
      const v = S.values[id] || eff[id];
      c.el._swatch.style.background = v && v !== "auto" ? (String(v).startsWith("#") ? v : cssColor(v)) : "transparent";
    }
  }
  for (const { g, el, count, box } of groupEls) {
    const ids = new Set(g.options.map((o) => o.id));
    if (g.switch) ids.add(g.switch.id);
    const n = [...ids].filter((id) => id in S.values).length;
    count.textContent = n ? String(n) : "";
    if (box) {
      const sw = g.switch;
      const on = sw.id === "sanitize" ? (S.values.sanitize ? S.values.sanitize !== "none" : !!(ST && ST.switches && ST.switches.sanitize))
        : (sw.id in S.values ? !!S.values[sw.id] : ST && ST.switches && sw.id in ST.switches ? ST.switches[sw.id] : sw.default);
      box.checked = on;
      el.classList.toggle("off", !on);
    }
  }
}

let NAMED = {};
function cssColor(name) {
  return NAMED[name] || "transparent";
}

// ---------------------------------------------------------------------------
// right: the stackup column

let stackRows = [];
let selected = null;           // generic name of the expanded layer row
const fmtOf = {};              // generic -> chosen format

function setLayer(layer) {
  S.layer = layer;
  if (layer) S.exact = false;
  syncMode();
  renderLayers();
  changed();
}

const ROW_COLOR = { copper: "copper", mask: "mask", silk: "silk", paste: "paste", dielectric: "dielectric", outline: "dielectric", finish: "finish" };

// bodies left out of the model: the kind switches on the left and --hide names (one side, one layer)
let hideAtRequest = new Set();
function hideList() {
  return String(S.values.hide_bodies || "").split(/[,\n]+/).map((x) => x.trim()).filter(Boolean);
}
function setHideList(list) {
  const seen = new Set(), out = [];
  for (const x of list) { const c = canonName(x); if (c && !seen.has(c)) { seen.add(c); out.push(x); } }
  if (out.length) S.values.hide_bodies = out.join(","); else delete S.values.hide_bodies;
}
function hiddenNow() {          // what the command line hides now: ours, and what config.toml hides
  const set = new Set(hideList().map(canonName));
  for (const n of (ST && ST.hide_names) || []) if (!hideAtRequest.has(n)) set.add(n);
  return set;
}
function switchOn(sw) {
  return sw in S.values ? !!S.values[sw] : !!(ST && ST.switches && ST.switches[sw]);
}
function setSwitch(sw, on) {
  const g = M.groups.find((x) => x.switch && x.switch.id === sw);
  const fromConfig = ST && ST.origins && ST.origins[sw] && !String(ST.origins[sw]).startsWith("--");
  if (g && on === g.switch.default && !fromConfig) delete S.values[sw]; else S.values[sw] = on;
}
function rowShown(r) {
  const sw = KIND_SWITCH[r.kind];
  if (sw && !switchOn(sw)) return false;
  return !hiddenNow().has(canonName(r.hide));
}
function sideNames(sw) {
  return stackRows.filter((r) => KIND_SWITCH[r.kind] === sw && r.hide).map((r) => canonName(r.hide));
}
function toggleRow(r, on) {
  const sw = KIND_SWITCH[r.kind];
  let list = hideList().filter((x) => canonName(x) !== canonName(r.hide));
  const sib = sw ? stackRows.find((x) => x !== r && x.kind === r.kind && x.hide) : null;
  if (on) {
    if (sw && !switchOn(sw)) {              // the kind was off: on, with the other side still left out
      setSwitch(sw, true);
      if (sib) list.push(sib.hide);
    }
  } else if (sw && (!sib || !rowShown(sib))) {   // both sides off: the kind's switch
    setSwitch(sw, false);
    if (sib) list = list.filter((x) => canonName(x) !== canonName(sib.hide));
  } else list.push(r.hide);
  setHideList(list);
  applyHidden();
  syncOptions();
  renderLayers();
  changed();
}
function applyHidden() {
  if (S.layer) return;
  viewer.setHiddenNames([...hiddenNow()]);
  const kinds = [];
  if (!switchOn("paste")) kinds.push("paste");
  if (!switchOn("components")) kinds.push("component");
  viewer.setHiddenKinds(kinds);
  chrome.refresh();
}

// bodies written as meshes into the STEP (--mesh): names as for --hide
const KIND_WORDS = { mask: ["mask", "solder", "soldermask"], silk: ["silk", "silkscreen", "overlay"], copper: ["copper"],
  finish: ["finish"], paste: ["paste"], components: ["components", "component", "parts"], dielectric: ["dielectric"] };
function meshList() {
  return String(S.values.mesh_bodies || "").split(/[,\n]+/).map((x) => x.trim()).filter(Boolean);
}
function setMeshList(list) {
  const seen = new Set(), out = [];
  for (const x of list) { const c = canonName(x); if (c && !seen.has(c)) { seen.add(c); out.push(x); } }
  if (out.length) S.values.mesh_bodies = out.join(","); else delete S.values.mesh_bodies;
}
function coveredBy(b) {               // the --mesh words that name body b
  const w = new Set(["all", canonName(b.name)]);
  for (const k of KIND_WORDS[b.kind] || []) w.add(canonName(k));
  return w;
}
function meshOn(b) {
  const want = new Set(meshList().map(canonName));
  return [...coveredBy(b)].some((w) => want.has(w));
}
function setMesh(b, on) {
  let list = meshList();
  if (on) list.push(b.name);
  else {
    const cover = coveredBy(b);
    const wide = list.filter((x) => cover.has(canonName(x)) && canonName(x) !== canonName(b.name));
    list = list.filter((x) => !cover.has(canonName(x)));
    // a word that named this body and others (silk, all): the others stay meshes by name
    for (const w of wide) for (const o of bodyList()) if (o.name !== b.name && coveredBy(o).has(canonName(w))) list.push(o.name);
  }
  setMeshList(list);
  syncOptions();
  renderLayers();
  changed();
}
function bodyList() {                // every body the model has, top to bottom, by its --hide name
  const out = [], seen = new Set();
  for (const r of stackRows) {
    if (!r.hide || seen.has(canonName(r.hide))) continue;
    seen.add(canonName(r.hide));
    out.push({ name: r.hide, kind: r.kind, sub: r.name !== r.hide ? r.name : "", row: r });
  }
  const kinds = new Set(((viewer.manifest && viewer.manifest.parts) || []).map((p) => p.kind));
  for (const k of ["plating", "fill", "plug", "cap"]) if (kinds.has(k) && !seen.has(k)) out.push({ name: k, kind: k, sub: "holes", row: null });
  return out;
}
function meshChip(r) {
  if (!r.hide) return h("span");
  const b = { name: r.hide, kind: r.kind };
  const on = meshOn(b);
  const el = h("button", { class: "mx", "aria-pressed": String(on), title: on ? `${r.hide} goes into the STEP as a mesh: click for exact solids` : `Exact solids in the STEP: click to write ${r.hide} as a triangle mesh (AP242)` }, "mesh");
  el.addEventListener("click", (e) => { e.stopPropagation(); setMesh(b, !on); });
  return el;
}
function bodyShown(b) {
  return b.row ? rowShown(b.row) : !hiddenNow().has(canonName(b.name));
}
function setBodyShown(b, on) {
  if (b.row) return toggleRow(b.row, on);
  let list = hideList().filter((x) => canonName(x) !== canonName(b.name));
  if (!on) list.push(b.name);
  setHideList(list);
  applyHidden();
  syncOptions();
  renderLayers();
  changed();
}

// the Components group: each side on its own; the Bodies group: a table of every body
const compSides = h("div");
const bodiesTable = h("div");
function renderBodyControls() {
  const comps = stackRows.filter((r) => r.kind === "components");
  if (!comps.length) compSides.replaceChildren(h("div", { class: "note" }, "No ECAD STEP found: the components come from it."));
  else compSides.replaceChildren(...comps.map((r) => {
    const box = h("input", { type: "checkbox", checked: rowShown(r), "aria-label": `${r.hide} in the model` });
    box.addEventListener("change", () => toggleRow(r, box.checked));
    return h("label", { class: "subsw", title: `--hide ${r.hide}` }, h("span", {}, r.side === "top" ? "Top side" : "Bottom side"),
      h("span", { class: "switch" }, box, h("i")));
  }));
  const bodies = bodyList();
  if (!bodies.length) { bodiesTable.replaceChildren(h("div", { class: "note" }, "The bodies show here once the board is read.")); return; }
  const rows = bodies.map((b) => {
    const shown = bodyShown(b);
    const inc = h("input", { type: "checkbox", checked: shown, "aria-label": `${b.name} in the model` });
    inc.addEventListener("change", () => setBodyShown(b, inc.checked));
    const mesh = h("input", { type: "checkbox", checked: meshOn(b), "aria-label": `${b.name} as a mesh` });
    mesh.addEventListener("change", () => setMesh(b, mesh.checked));
    return h("tr", { class: shown ? "" : "left" }, h("td", { title: b.sub ? `${b.name} (${b.sub})` : b.name }, h("b", {}, b.name), b.sub ? h("span", {}, b.sub) : null),
      h("td", {}, inc), h("td", { title: "Write it into the STEP as a triangle mesh (AP242)" }, mesh));
  });
  bodiesTable.replaceChildren(h("table", { class: "bodies-t" },
    h("thead", {}, h("tr", {}, h("th", {}, "Body"), h("th", {}, "In model"), h("th", {}, "Mesh"))), h("tbody", {}, ...rows)));
}

function renderLayers() {
  renderBodyControls();
  const xopts = buildExportOptions();
  const list = h("ul", { class: "stack" });
  const live = (ST && ST.colors) || {};
  for (const r0 of stackRows) {
    const r = live[ROW_COLOR[r0.kind]] ? { ...r0, color: live[ROW_COLOR[r0.kind]] } : r0;
    const shown = !r.hide || rowShown(r);
    const box = r.hide ? h("input", { type: "checkbox", class: "inc", checked: shown, title: shown ? `In the model: click to leave ${r.hide} out (--hide ${r.hide})` : `Left out: click to put ${r.hide} back`, "aria-label": `${r.hide} in the model` }) : h("span");
    if (r.hide) {
      box.addEventListener("click", (e) => e.stopPropagation());
      box.addEventListener("change", () => toggleRow(r0, box.checked));
    }
    if (r.kind === "dielectric") {
      const t = r.t || 0;
      const px = Math.max(6, Math.min(30, Math.round(5 + 9 * Math.log10(Math.max(t * 1000, 5) / 5))));
      list.append(h("li", { class: `diel${shown ? "" : " out"}`, title: `${r.name} ${r.material || ""} ${thick(t)}` }, box,
        h("span", { class: "band", style: `background:${rgb(r.color)};height:${px}px` }),
        h("span", { class: "nm", style: `line-height:${Math.max(px - 2, 8)}px;height:${px}px;overflow:hidden` }, px >= 14 ? [h("b", {}, r.name), h("span", {}, r.material || "")] : null),
        h("span", { class: "th" }, px >= 14 ? thick(t) : ""), meshChip(r)));
      continue;
    }
    const g = r.generic;
    const isSel = selected === g;
    const viewing = S.layer && S.layer.target === g;
    const canExport = r.export !== false;
    const li = h("li", {
      class: `layer ${r.kind}${r.kind === "outline" ? " outline" : ""}${r.data || r.kind === "finish" ? "" : " nodata"}${viewing || isSel ? " sel" : ""}${shown ? "" : " out"}`,
      tabindex: "0", role: "button", "aria-expanded": String(isSel),
      title: r.kind === "finish" ? `${g}: ${r.material}${r.data ? "" : ", not in the fab data (finish.type)"}${r.t ? "" : ", colours the copper"}` : r.data ? `${g} (${r.name})` : `${g}: no data in this layer`,
    },
      box,
      h("span", { class: "band", style: `background:${rgb(r.color)}` }),
      h("span", { class: "nm" }, h("b", {}, g), r.name && r.name !== g ? h("span", {}, r.name) : null),
      h("span", { class: "th" }, r.kind === "components" ? "" : r.kind === "finish" ? (r.t ? `${r.material} ${thick(r.t)}` : r.material) : r.data ? thick(r.t) : "empty"),
      meshChip(r));
    const toggle = () => { if (!canExport) return; selected = isSel ? null : g; renderLayers(); };
    li.addEventListener("click", (e) => { if (!e.target.closest(".acts")) toggle(); });
    li.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === li) { e.preventDefault(); toggle(); } });
    if (isSel && canExport) {
      const fmts = r.formats || FORMATS;
      const fmt = fmtOf[g] && fmts.includes(fmtOf[g]) ? fmtOf[g] : (S.layer && S.layer.target === g ? S.layer.fmt : r.kind === "stencil" || r.kind === "components" ? "step" : "svg");
      fmtOf[g] = fmt;
      const sel = h("select", { "aria-label": `Format of ${g}`, class: "fmt" }, ...fmts.map((f) => h("option", { value: f, selected: f === fmt }, FORMAT_LABEL[f] || f)));
      sel.addEventListener("click", (e) => e.stopPropagation());
      sel.addEventListener("change", () => { fmtOf[g] = sel.value; if (S.layer && S.layer.target === g) setLayer({ target: g, fmt: sel.value }); else renderLayers(); });
      const view = h("button", { class: "btn small", disabled: !r.data, on: { click: () => setLayer({ target: g, fmt }) } }, viewing ? "Viewing" : "View");
      const exp = h("button", { class: "btn small", disabled: !r.data, on: { click: () => runCommand(`${g}:${fmt}`) } }, "Export");
      li.append(h("div", { class: "acts" }, sel, h("span", { class: "grow" }), view, exp));
    }
    list.append(li);
  }
  layersEl.replaceChildren(
    h("header", {}, h("h2", {}, "Layers"), h("p", {}, "Top to bottom. The box puts a layer in the model or leaves it out; pick a layer to view or export it on its own.")),
    xopts, list);
}

let xoptsOpen = false;
function buildExportOptions() {
  const rows = M.export.map((o) => { const r = control(o); return r; });
  const open = h("button", { class: "open", html: CHEVRON, "aria-expanded": String(xoptsOpen) });
  open.append(h("span", {}, "Export settings"));
  const n = M.export.filter((o) => o.id in S.values).length;
  if (n) open.append(h("span", { class: "count", style: "min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--gold);color:var(--gold-ink);font-size:11px;font-weight:600;display:grid;place-items:center" }, String(n)));
  const el = h("div", { class: `xopts${xoptsOpen ? " expanded" : ""}` }, open, h("div", { class: "xbody" }, ...rows));
  open.addEventListener("click", () => { xoptsOpen = !xoptsOpen; el.classList.toggle("expanded", xoptsOpen); open.setAttribute("aria-expanded", String(xoptsOpen)); });
  setTimeout(syncOptions);
  return el;
}

// ---------------------------------------------------------------------------
// bottom: the command line, running it

const cmdCode = h("code");
const cmdErr = h("div", { class: "cmderr err", role: "alert" });
const copyBtn = h("button", { class: "btn" }, "Copy");
const defBtn = h("button", { class: "btn quiet", "aria-expanded": "false", title: "Program defaults: save these settings as the defaults, or load defaults" }, "Defaults");
const defPop = h("div", { class: "defpop", hidden: true, role: "dialog", "aria-label": "Program defaults" });
let defInfo = null;
const logBtn = h("button", { class: "btn quiet", "aria-pressed": "false" }, "Log");
const runBtn = h("button", { class: "btn primary" }, "Export STEP");
const logEl = h("div", { class: "log", "aria-live": "polite" });
const doneEl = h("div", { class: "done" });
cmdEl.append(cmdErr, logEl, doneEl, h("div", { class: "cmdrow" },
  h("div", { class: "cmdline", title: "The command line of these settings: the Export button runs it" }, h("span", { class: "ps" }, windows ? ">" : "$"), cmdCode),
  h("div", { class: "defwrap" }, defBtn, defPop), copyBtn, logBtn, runBtn));

// Program defaults: the settings every run starts from, one file for the GUI and one for the
// command line (pcbfab2step defaults). Saving writes what the GUI shows now; loading starts over from a file.
function defaultsNow() { return S.values.defaults || "gui"; }
async function defaultsCall(body) {
  const r = await api("api/defaults", { values: S.values, ...body });
  if (r.error) throw new Error(r.error);
  if (r.info) defInfo = r.info;
  return r;
}
function renderDefaults(msg = "") {
  const info = defInfo || {};
  const useSel = (prof) => {
    const other = prof === "gui" ? "cli" : "gui";
    const sel = h("select", { "aria-label": `${prof} defaults file` },
      h("option", { value: prof }, "its own file"), h("option", { value: other }, prof === "gui" ? "the command line's file" : "the GUI's file"));
    sel.value = (info[prof] && info[prof].use) || prof;
    sel.addEventListener("change", async () => {
      try { await defaultsCall({ action: "use", profile: prof, use: sel.value }); renderDefaults(`${prof === "gui" ? "The GUI" : "The command line"} now uses ${sel.value === prof ? "its own" : "the other"} file.`); refreshState(); }
      catch (e) { renderDefaults(e.message); }
    });
    return sel;
  };
  const fileIn = h("input", { type: "text", placeholder: "a .toml file", value: defPop.dataset.file || "", spellcheck: "false" });
  fileIn.addEventListener("input", () => (defPop.dataset.file = fileIn.value));
  const act = (label, fn, title) => {
    const b = h("button", { class: "btn", title }, label);
    b.addEventListener("click", async () => {
      try { renderDefaults(await fn()); } catch (e) { renderDefaults(e.message); }
    });
    return b;
  };
  const filePath = async (mode) => {
    let p = fileIn.value.trim();
    if (!p && inApp) p = ((await pick(mode, "", ["Settings (*.toml)"])) || [])[0] || "";
    if (!p) throw new Error("Give a file: type its path, or Browse.");
    defPop.dataset.file = p;
    return p;
  };
  const browse = h("button", { class: "btn quiet" }, "Browse");
  browse.addEventListener("click", async () => {
    const p = ((await pick("file", fileIn.value, ["Settings (*.toml)"])) || [])[0];
    if (p) { defPop.dataset.file = p; renderDefaults(); }
  });
  const using = defaultsNow();
  const keep = () => { for (const k of Object.keys(S.values)) if (k !== "defaults") delete S.values[k]; };
  defPop.replaceChildren(
    h("h3", {}, "Program defaults"),
    h("p", { class: "note" }, `These settings start from ${using === "gui" ? "the GUI's defaults" : using === "cli" ? "the command line's defaults" : using === "none" ? "the built-in defaults" : using}. Saving writes what the GUI shows now.`),
    h("div", { class: "defgrid" },
      h("span", {}, "GUI"), h("code", { title: info.gui ? info.gui.path : "" }, info.gui ? info.gui.path : ""), useSel("gui"),
      h("span", {}, "Command line"), h("code", { title: info.cli ? info.cli.path : "" }, info.cli ? info.cli.path : ""), useSel("cli")),
    h("div", { class: "defrow" }, h("b", {}, "Save as"),
      act("GUI defaults", async () => {
        const r = await defaultsCall({ action: "save", target: "gui" });
        if (using === "gui") keep();                 // they are the defaults now
        delete S.values.defaults; syncOptions(); refreshState();
        return `Saved: ${r.path}`;
      }, "These settings become what the GUI starts with"),
      act("command line defaults", async () => `Saved: ${(await defaultsCall({ action: "save", target: "cli" })).path}`,
        "These settings become what pcbfab2step starts with on the command line"),
      act("file", async () => `Saved: ${(await defaultsCall({ action: "save", target: "file", path: await filePath("save") })).path}`,
        "Write these settings to a .toml file (load it later, or pass it as --defaults FILE)")),
    h("div", { class: "defrow" }, h("b", {}, "Load"),
      act("GUI defaults", async () => { await defaultsCall({ action: "load", target: "gui" }); S.values = {}; syncOptions(); renderLayers(); refreshState(); return "Back to the GUI's defaults: your changes are cleared."; },
        "Start over from the GUI's defaults file"),
      act("command line defaults", async () => { await defaultsCall({ action: "load", target: "cli" }); S.values = { defaults: "cli" }; syncOptions(); renderLayers(); refreshState(); return "Now on the command line's defaults (--defaults cli)."; },
        "Start over from the command line's defaults file"),
      act("file", async () => { const r = await defaultsCall({ action: "load", target: "file", path: await filePath("file") }); S.values = r.values; syncOptions(); renderLayers(); refreshState(); return `Now on ${r.path} (--defaults FILE).`; },
        "Start over from a .toml settings file")),
    h("div", { class: "deffile" }, fileIn, browse),
    ...(msg ? [h("p", { class: "note" }, msg)] : []));
}
defBtn.addEventListener("click", async () => {
  const open = defPop.hidden;
  defPop.hidden = !open;
  defBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    try { defInfo = await api("api/defaults"); } catch (e) { /* shown below */ }
    renderDefaults();
  }
});
document.addEventListener("click", (e) => {
  if (!defPop.hidden && !defPop.contains(e.target) && e.target !== defBtn) { defPop.hidden = true; defBtn.setAttribute("aria-expanded", "false"); }
});

copyBtn.addEventListener("click", async () => {
  const text = cmdCode.textContent;
  try { await navigator.clipboard.writeText(text); } catch {
    const t = h("textarea", {}, text); document.body.append(t); t.select(); document.execCommand("copy"); t.remove();
  }
  copyBtn.textContent = "Copied";
  setTimeout(() => (copyBtn.textContent = "Copy"), 1200);
});
logBtn.addEventListener("click", () => { const on = !logEl.classList.contains("open"); logEl.classList.toggle("open", on); logBtn.setAttribute("aria-pressed", String(on)); });
runBtn.addEventListener("click", () => runCommand(S.layer ? `${S.layer.target}:${S.layer.fmt}` : null));

function renderCmd() {
  cmdCode.textContent = ST ? ST.command : "pcbfab2step";
  cmdErr.textContent = ST && ST.error && S.inputs.length ? ST.error : "";
  runBtn.textContent = S.layer ? `Export ${S.layer.target}.${S.layer.fmt}` : `Export ${FORMAT_LABEL[modelFormat()] || "STEP"}`;
  runBtn.disabled = !ST || !!ST.error || running;
}

let running = false;
function logLine(line) {
  const cls = /^WARNING/.test(line) ? "w" : /^ERROR/.test(line) ? "e" : /^Wrote |^Done /.test(line) ? "ok" : "";
  logEl.append(h("div", { class: cls }, line));
  logEl.scrollTop = logEl.scrollHeight;
}

async function runCommand(spec) {
  if (running || !ST || ST.error) return;
  running = true;
  renderCmd();
  logEl.replaceChildren();
  doneEl.replaceChildren();
  logEl.classList.add("open");
  logBtn.setAttribute("aria-pressed", "true");
  setStatus(spec ? `Exporting ${spec}` : "Writing the STEP model", true);
  try {
    const r = await api("api/run", request({ export: spec }));
    let n = 0;
    for (;;) {
      await new Promise((ok) => setTimeout(ok, 350));
      const st = await api(`api/run?id=${r.id}&since=${n}`);
      st.lines.forEach(logLine);
      n = st.n;
      if (st.done) {
        setStatus(st.ok ? `Done in ${st.seconds} s` : "The command failed: see the log");
        for (const p of st.outputs) {
          doneEl.append(h("span", { class: "muted" }, "Wrote"), h("span", {}, p));
          if (inApp) doneEl.append(h("button", { class: "btn small", on: { click: () => api("api/open", { path: p }) } }, "Show in folder"));
        }
        break;
      }
    }
  } catch (e) {
    logLine(`ERROR: ${e.message}`);
    setStatus("The command failed: see the log");
  } finally {
    running = false;
    renderCmd();
  }
}

// ---------------------------------------------------------------------------
// talking to the back end

let stateTimer = 0, stateSeq = 0;
function changed() {
  clearTimeout(stateTimer);
  stateTimer = setTimeout(refreshState, 90);
}

async function refreshState() {
  const seq = ++stateSeq;
  let st;
  const asked = new Set(hideList().map(canonName));
  try {
    st = await api("api/state", request());
  } catch (e) {
    st = { error: e.message, command: "pcbfab2step" };
  }
  if (seq !== stateSeq) return;
  ST = st;
  hideAtRequest = asked;
  renderInputs();
  renderOutput();
  syncOptions();
  renderCmd();
  if (!S.inputs.length) {
    showEmpty("No board yet", "Drop the fab outputs on the window, or choose a folder on the left.");
    setStatus("");
    return;
  }
  if (st.error) {
    showEmpty("Nothing to show", st.error, true);
    setStatus("");
    return;
  }
  if (S.exact && st.geometry !== exactFor) { S.exact = false; syncMode(); }
  if (!S.layer) {                       // instant: colours and what the settings leave out
    for (const [k, c] of Object.entries(st.colors || {})) viewer.setKindColor(k, c);
    viewer.setHiddenKinds(st.hidden || []);
    viewer.setHiddenNames(st.hide_names || []);
    chrome.refresh();
  }
  if (stackRows.length) renderLayers();
  if (sceneKey() !== shownKey) requestScene();
}

function sceneKey() {
  return JSON.stringify([ST && ST.geometry, S.layer, S.layer ? false : S.exact, S.layer ? [S.values.invert, S.values.outline, S.values.aperture_offset, S.values.stencil_thickness] : null]);
}

let shownKey = null, sceneBusy = false, sceneAgain = false, shownLayer = undefined;

async function requestScene() {
  if (sceneBusy) { sceneAgain = true; return; }
  if (!ST || ST.error || !S.inputs.length) return;
  sceneBusy = true;
  const key = sceneKey();
  const exact = S.exact && !S.layer;
  const spec = S.layer ? `${S.layer.target}:${S.layer.fmt}` : null;
  if (!viewer.manifest) showEmpty("Reading the fab data", "The first view takes a few seconds; changes after that are quicker.");
  setStatus(exact ? "Building the exact solids" : spec ? `Making ${spec}` : "Updating the view", true);
  try {
    const res = await api("api/scene", request({ spec, exact }));
    const buf = await (await fetch(`api/blob?id=${res.id}&t=${encodeURIComponent(KEY)}`)).arrayBuffer();
    const sameThing = shownLayer !== undefined && JSON.stringify(shownLayer) === JSON.stringify(S.layer);
    viewer.load(res.manifest, buf, sameThing);
    shownLayer = S.layer ? { ...S.layer } : null;
    if (!S.layer && ST) {
      for (const [k, c] of Object.entries(ST.colors || {})) viewer.setKindColor(k, c);
      viewer.setHiddenKinds(ST.hidden || []);
      viewer.setHiddenNames([...hiddenNow()]);
    }
    chrome.refresh();
    showEmpty(null);
    if (res.stack && res.stack.length && (!S.layer || !stackRows.length)) stackRows = res.stack;
    renderLayers();
    shownKey = key;
    const warn = (res.messages || []).filter((m) => /^WARNING/.test(m)).length;
    setStatus(`${res.cached ? "Shown" : exact ? "Exact solids" : "Updated"} in ${res.seconds} s${warn ? `, ${warn} warning${warn > 1 ? "s" : ""} in the log` : ""}`);
    if (res.messages && res.messages.length && !running) { logEl.replaceChildren(); res.messages.forEach(logLine); }
  } catch (e) {
    setStatus("");
    showEmpty("Could not make the view", e.message, true);
    shownKey = key;
  } finally {
    sceneBusy = false;
    if (sceneAgain || sceneKey() !== shownKey) { sceneAgain = false; requestScene(); }
  }
}

// ---------------------------------------------------------------------------
// files dropped on the window

let dropZone = "replace";
document.addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
document.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  const z = e.target.closest && e.target.closest("[data-drop]");
  dropZone = z ? z.dataset.drop : "replace";
  if (!inApp) setStatus("In the browser a dropped file has no path: paste the path instead.");
});

window.pcbApp = {
  dropped(paths) { setInputs(paths, dropZone === "add" && S.inputs.length > 0); },
};

// ---------------------------------------------------------------------------
// start

(async function start() {
  const init = await api("api/init");
  const panels = (init.prefs && init.prefs.panels) || {};
  for (const k of Object.keys(WIDTH)) if (typeof panels[k] === "number") width[k] = panels[k];
  applyWidths();
  M = init.model;
  inApp = init.window;
  windows = init.windows;
  cmdEl.querySelector(".ps").textContent = windows ? ">" : "$";
  NAMED = M.color_hex || {};
  side.append(h("div", { class: "brand" }, h("b", {}, "PCBFab2Step"), h("span", {}, init.version)), inputsEl, outputEl, groupsEl);
  buildGroups();
  const st = init.start || {};
  S.inputs = st.inputs || [];
  S.output = st.output || "";
  S.values = st.values || {};
  if (st.export) {
    const [target, fmt] = st.export.split(":");
    S.layer = { target, fmt: (fmt || "svg").split(",")[0] };
  }
  syncMode();
  renderInputs();
  renderOutput();
  renderLayers();
  renderCmd();
  await refreshState();
})();
