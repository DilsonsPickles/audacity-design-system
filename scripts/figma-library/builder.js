// Runs inside Figma (use_figma / Plugin API) with DATA prepended by emit.py.
// Create and update are one path: everything is found by name and patched in place, so component
// ids, and the instances placed from them, survive a refresh. Nothing is ever deleted: variants
// that are no longer in the code come back in `stale` for a person to decide on.
const page = figma.root.children.find(p => p.name === DATA.page) || figma.createPage(); page.name = DATA.page;
await figma.setCurrentPageAsync(page);
for (const style of ['Regular', 'Medium', 'Semi Bold', 'Bold']) await figma.loadFontAsync({ family: 'Inter', style });
figma.skipInvisibleInstanceChildren = false; // or an icon hidden by its "Show icon" property cannot be patched
const report = { created: [], updated: [], rebuilt: [], stale: [] };

// Variables
const hex = h => { if (h === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const m = h[0] === '#' ? h.slice(1).match(/../g).map((x, i) => parseInt(x, 16) / 255) : h.match(/[\d.]+/g).map((x, i) => i < 3 ? x / 255 : +x);
  return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
let col = (await figma.variables.getLocalVariableCollectionsAsync()).find(c => c.name === 'Theme');
if (!col) { col = figma.variables.createVariableCollection('Theme'); col.renameMode(col.modes[0].modeId, 'Light'); col.addMode('Dark'); }
const mode = n => col.modes.find(m => m.name === n).modeId;
const have = {}; for (const id of col.variableIds) { const v = await figma.variables.getVariableByIdAsync(id); have[v.name] = v; }
const vars = DATA.vars.map(([n, l, d]) => { let v = have[n];
  if (!v) { v = figma.variables.createVariable(n, col, 'COLOR'); report.created.push(n);
    v.scopes = n.startsWith('border') ? ['STROKE_COLOR'] : n.startsWith('foreground/text') ? ['TEXT_FILL'] : n.startsWith('foreground') ? ['SHAPE_FILL'] : ['FRAME_FILL', 'SHAPE_FILL'];
    v.setVariableCodeSyntax('WEB', 'theme.' + n.split('/').join('.')); }
  v.setValueForMode(mode('Light'), hex(l)); v.setValueForMode(mode('Dark'), hex(d)); return v; });
const solid = (r, g, b, opacity = 1) => ({ type: 'SOLID', color: { r, g, b }, opacity });
// The fallback colour must be the real one: Figma draws the fallback when a layer is re-bound to the variable it already has
const paint = c => { if (c == null) return []; if (Array.isArray(c)) return [solid(c[0] / 255, c[1] / 255, c[2] / 255, c[3])];
  const l = hex(DATA.vars[c][1]); return [figma.variables.setBoundVariableForPaint(solid(l.r, l.g, l.b), 'color', vars[c])]; };
const bound = p => p.map(x => (x.boundVariables && x.boundVariables.color ? x.boundVariables.color.id : JSON.stringify(x.color) + x.opacity)).join();
const put = (node, key, p) => { if (bound(node[key]) !== bound(p)) node[key] = p; };

// Icons (looked up on the Icons page; the ones sent in DATA.icons are created or redrawn)
const iconPage = figma.root.children.find(p => p.name === 'Icons'); if (!iconPage) throw new Error('No Icons page'); await iconPage.loadAsync();
const icons = {}; for (const c of iconPage.children) if (c.type === 'COMPONENT') icons[c.name] = c;
for (const [n, body] of DATA.icons) { const name = 'Icon/' + n;
  const f = figma.createNodeFromSvg(`<svg width="16" height="16" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">${body}</svg>`);
  const parts = f.findAllWithCriteria({ types: ['VECTOR'] }), g = parts.length > 1 ? figma.flatten(parts, f) : parts[0];
  const x = g.absoluteTransform[0][2] - f.absoluteTransform[0][2], y = g.absoluteTransform[1][2] - f.absoluteTransform[1][2];
  let c = icons[name];
  if (c) { const old = c.children[0]; if (JSON.stringify(old.vectorPaths) !== JSON.stringify(g.vectorPaths)) { old.vectorPaths = g.vectorPaths; old.x = x; old.y = y; report.updated.push(name); } }
  else { c = figma.createComponent(); c.name = name; c.resize(16, 16); c.fills = []; iconPage.appendChild(c); const i = Object.keys(icons).length; c.x = 80 + (i % 12) * 48; c.y = 80 + Math.floor(i / 12) * 48;
    c.appendChild(g); g.x = x; g.y = y; g.name = 'Glyph'; g.constraints = { horizontal: 'SCALE', vertical: 'SCALE' };
    if (g.fills.length) g.fills = paint(DATA.iconVar); if (g.strokes.length) g.strokes = paint(DATA.iconVar);
    c.description = `Icon name="${n}" in @audacity-ui/components`; icons[name] = c; report.created.push(name); }
  f.remove(); }

// Components that can be nested, by name, from both library pages
for (const n of ['Components', 'Composites']) { const p = figma.root.children.find(p => p.name === n); if (p) await p.loadAsync(); }
const library = n => ['Composites', 'Components'].flatMap(q => (figma.root.children.find(p => p.name === q) || { children: [] }).children).find(c => c.name === n && /^COMPONENT/.test(c.type));
const variant = (set, v) => { const s = library(set), c = s && (s.type === 'COMPONENT' ? s : s.children.find(c => c.name === v)); if (!c) throw new Error('Missing ' + set + ': ' + v); return c; };

// Text styles
const styles = {}; for (const s of await figma.getLocalTextStylesAsync()) styles[s.name] = s;
const weight = w => w >= 700 ? 'Bold' : w >= 600 ? 'Semi Bold' : w >= 500 ? 'Medium' : 'Regular';
const textStyle = (size, wt) => { const name = 'Body/' + size + (wt > 400 ? ' ' + weight(wt) : '');
  if (!styles[name]) { const t = figma.createTextStyle(); t.name = name; t.fontName = { family: 'Inter', style: weight(wt) }; t.fontSize = size; t.lineHeight = { unit: 'PIXELS', value: Math.ceil((size + 2) / 4) * 4 }; styles[name] = t; }
  return styles[name].id; };

// Nodes
const layout = (n, node) => { node.layoutMode = n.dir === 'V' ? 'VERTICAL' : 'HORIZONTAL'; node.minWidth = null; node.resize(n.w, n.h);
  node.primaryAxisSizingMode = 'FIXED'; node.counterAxisSizingMode = 'FIXED'; node.clipsContent = false;
  node.strokesIncludedInLayout = false; // extract.py already adds the border to the padding
  node.counterAxisAlignItems = /start$/.test(n.al) ? 'MIN' : /end$/.test(n.al) ? 'MAX' : 'CENTER';
  node.primaryAxisAlignItems = { center: 'CENTER', 'space-between': 'SPACE_BETWEEN', 'flex-end': 'MAX' }[n.ju] || 'MIN';
  node.itemSpacing = n.gap || 0; [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft] = n.pad || [0, 0, 0, 0];
  put(node, 'fills', paint(n.bg)); put(node, 'strokes', n.bw ? paint(n.bc) : []); if (n.bw) { node.strokeWeight = n.bw; node.strokeAlign = 'INSIDE'; }
  if (n.bs) [node.strokeTopWeight, node.strokeRightWeight, node.strokeBottomWeight, node.strokeLeftWeight] = n.bs;
  if (n.sh) node.effects = [{ type: 'DROP_SHADOW', color: { r: n.sh[0] / 255, g: n.sh[1] / 255, b: n.sh[2] / 255, a: n.sh[3] }, offset: { x: n.sh[4], y: n.sh[5] }, radius: n.sh[6], spread: n.sh[7], visible: true, blendMode: 'NORMAL' }];
  node.cornerRadius = n.r || 0; node.opacity = n.op || 1; };
// What a spec node's children should be, focus overlays included
const wanted = n => [...n.kids,
  ...(n.halo ? [{ t: 'o', n: 'Focus halo', p: paint(n.halo[0]), w: n.halo[1], al: 'OUTSIDE' }] : []),
  ...(n.ring ? [{ t: 'o', n: 'Focus ring / outer', p: [solid(0, 0, 0)], w: 1, al: 'OUTSIDE' }, { t: 'o', n: 'Focus ring / inner', p: [solid(1, 1, 1)], w: 1, al: 'INSIDE' }] : [])];
const TYPE = { t: 'TEXT', i: 'INSTANCE', f: 'FRAME', o: 'RECTANGLE', c: 'INSTANCE' };
const fits = (n, node) => { const w = wanted(n); return w.length === node.children.length && w.every((k, i) => node.children[i].type === (k.slot ? 'SLOT' : TYPE[k.t]) && (k.t !== 'f' || k.slot || fits(k, node.children[i]))); };
const fill = async (n, node) => { const w = wanted(n);
  for (let i = 0; i < w.length; i++) { const k = w[i]; let c = node.children[i]; const fresh = !c;
    if (k.t === 't') { if (fresh) { c = figma.createText(); c.name = 'Label'; node.appendChild(c); } await c.setTextStyleIdAsync(textStyle(k.size, k.wt || 400));
      if (!(c.componentPropertyReferences || {}).characters) c.characters = k.s; put(c, 'fills', paint(k.c)); c.layoutSizingHorizontal = k.grow ? 'FILL' : 'HUG'; c.opacity = k.op || 1; }
    else if (k.t === 'c') { const m = variant(k.set, k.v); if (fresh) { c = m.createInstance(); node.appendChild(c); } else if ((await c.getMainComponentAsync()).id !== m.id) c.swapComponent(m);
      c.name = k.n; c.isExposedInstance = true; if (k.grow) c.layoutSizingHorizontal = 'FILL';
      if (fresh && k.p) { const ks = Object.keys(c.componentProperties); c.setProperties(Object.fromEntries(k.p.map(([a, b]) => [ks.find(x => x.split('#')[0] === a), b]))); } }
    // A slot is the open area of a component. The 16px gap and 96px minimum are for Figma; the code leaves both to the content
    else if (k.slot) { if (fresh) c = node.createSlot(); c.name = k.slot; layout({ ...k, dir: 'V', gap: 16, al: 'flex-start' }, c); c.layoutSizingHorizontal = 'FILL'; c.layoutSizingVertical = 'HUG'; c.minHeight = 96; }
    else if (k.t === 'i') { const ic = icons['Icon/' + k.i]; if (!ic) throw new Error('Missing icon ' + k.i);
      if (fresh) { c = ic.createInstance(); c.name = 'Icon'; node.appendChild(c); } else if (!(c.componentPropertyReferences || {}).mainComponent && (await c.getMainComponentAsync()).id !== ic.id) c.swapComponent(ic);
      c.resize(k.size, k.size); const g = c.children[0]; if (g.strokes.length) put(g, 'strokes', paint(k.c)); if (g.fills.length) put(g, 'fills', paint(k.c)); }
    else if (k.t === 'f') { if (fresh) { c = figma.createFrame(); node.appendChild(c); } c.name = k.n || 'Frame'; layout(k, c); await fill(k, c);
      if (k.abs) { c.layoutPositioning = 'ABSOLUTE'; c.constraints = { horizontal: 'MIN', vertical: 'MIN' }; c.x = 0; c.y = k.abs[0]; c.resize(node.width, k.h); c.constraints = { horizontal: 'STRETCH', vertical: 'MIN' }; }
      else { c.layoutSizingHorizontal = k.grow ? 'FILL' : k.hx ? 'HUG' : 'FIXED'; if (k.hy) c.layoutSizingVertical = 'HUG'; } }
    else { if (fresh) { c = figma.createRectangle(); node.appendChild(c); c.layoutPositioning = 'ABSOLUTE'; } c.name = k.n; c.fills = []; put(c, 'strokes', k.p); c.strokeWeight = k.w; c.strokeAlign = k.al; c.cornerRadius = n.r || 0;
      c.constraints = { horizontal: 'MIN', vertical: 'MIN' }; c.x = 0; c.y = 0; c.resize(node.width, node.height); c.constraints = { horizontal: 'STRETCH', vertical: 'STRETCH' }; } } };

// Component sets
for (const s of DATA.sets) {
  const axes = Object.keys(s.axes), vals = Object.values(s.axes), combos = vals.reduce((a, v) => a.flatMap(x => v.map(y => [...x, y])), [[]]);
  let set = page.children.find(n => n.type === 'COMPONENT_SET' && n.name === s.name); const old = {}; if (set) for (const c of set.children) old[c.name] = c;
  // No axes = a plain component. One that gains its first axes becomes the first variant, and keeps its id
  const alone = !axes.length, nameOf = c => axes.map((a, i) => a + '=' + c[i]).join(', ') || s.name;
  const single = page.children.find(n => n.type === 'COMPONENT' && n.name === s.name); if (single && !set) { single.name = nameOf(combos[0]); old[single.name] = single; }
  const comps = [], ids = new Set();
  for (const c of combos) { const T = { kids: [] };
    for (const [p, v] of Object.entries(s.P)) { let val = v; if (v && typeof v === 'object' && !Array.isArray(v)) { const k = v.a.map(i => c[i]).join('|'); val = k in v.m ? v.m[k] : v.d; }
      const q = p.split('.'), prop = q.pop(); let n = T; for (const i of q) n = n.kids[i] = n.kids[i] || { kids: [] }; if (val !== null) n[prop] = val; }
    const clean = n => { n.kids = n.kids.filter(k => k && k.t); n.kids.forEach(clean); }; clean(T);
    const name = nameOf(c); let comp = old[name];
    if (comp) { if (!fits(T, comp)) { for (const x of [...comp.children]) x.remove(); report.rebuilt.push(s.name + ': ' + name); } }
    else { comp = figma.createComponent(); comp.name = name; (set || page).appendChild(comp); if (set) report.created.push(s.name + ': ' + name); }
    layout(T, comp); await fill(T, comp); if (s.hug) { comp.layoutSizingHorizontal = 'HUG'; comp.minWidth = T.minW || null; }
    if (s.hugV) comp.layoutSizingVertical = 'HUG'; if (s.clip) comp.clipsContent = true;
    comps.push(comp); ids.add(comp.id); }
  const fresh = !set; if (fresh) { set = alone ? comps[0] : figma.combineAsVariants(comps, page); set.name = s.name; } else report.stale.push(...set.children.filter(c => !ids.has(c.id)).map(c => s.name + ': ' + c.name));
  report[fresh && !single ? 'created' : 'updated'].push(s.name);
  set.description = `Generated from <${s.src}> in @audacity-ui/components at commit ${DATA.commit}. Change the code and regenerate rather than editing here.`;

  // Instance properties: made once, then re-attached to any layer that was rebuilt
  const defs = set.componentPropertyDefinitions, prop = (n, type, d) => Object.keys(defs).find(k => k.split('#')[0] === n && defs[k].type === type) || set.addComponentProperty(n, type, d);
  const link = (node, key, k) => { const r = node.componentPropertyReferences || {}; if (r[key] !== k) node.componentPropertyReferences = { ...r, [key]: k }; };
  const E = s.expose, icon = c => c.findOne(n => n.type === 'INSTANCE' && n.name === 'Icon'), own = n => { for (let p = n.parent; p.type !== 'COMPONENT'; p = p.parent) if (p.type === 'INSTANCE') return false; return true; }, label = c => c.findOne(n => n.type === 'TEXT' && own(n));
  if (E.iconToggle) { const k = prop(E.iconToggle, 'BOOLEAN', false); comps.forEach(c => link(icon(c), 'visible', k)); }
  if (E.icon) { const k = prop(E.icon, 'INSTANCE_SWAP', (await icon(comps[0]).getMainComponentAsync()).id); comps.forEach(c => link(icon(c), 'mainComponent', k)); }
  if (E.text) { const k = prop(E.text, 'TEXT', label(comps[0]).characters); comps.forEach(c => link(label(c), 'characters', k)); }
  if (E.texts) for (const [n, d] of Object.entries(E.texts)) { const k = prop(n, 'TEXT', d); comps.forEach(c => { const t = label(c); if (t.characters === d) link(t, 'characters', k); }); }

  // Grid: one column per value of the last axis. Stale variants go in a last row of their own
  if (alone) set.x = 80;
  const cols = alone ? 1 : vals[vals.length - 1].length, cw = Math.ceil(Math.max(...comps.map(c => c.width)) / 8) * 8; let y = 24;
  if (!alone) { set.layoutMode = 'NONE'; const rest = set.children.filter(c => !ids.has(c.id)), all = [...comps, ...rest];
  for (let r = 0; r * cols < all.length; r++) { let h = 0; all.slice(r * cols, (r + 1) * cols).forEach((c, i) => { c.x = 24 + i * (cw + 24); c.y = y; h = Math.max(h, c.height); }); y += h + 16; }
  set.resize(24 + cols * (cw + 24), y + 8); put(set, 'fills', paint(DATA.backdrop)); set.cornerRadius = 8; set.strokes = []; }
  if (fresh && single) set.x = 80, set.y = page.children.find(n => n.type === 'TEXT' && n.characters === s.name).y + 32;
  else if (fresh) { const b = page.children.filter(n => n !== set).reduce((m, n) => Math.max(m, n.y + n.height), 24);
    const h = figma.createText(); h.fontName = { family: 'Inter', style: 'Semi Bold' }; h.fontSize = 16; h.characters = s.name; h.x = 80; h.y = b + 56; page.appendChild(h); set.x = 80; set.y = h.y + 32; } }

// Restack, so a set that grew does not sit on the one below it
let Y = 80; for (const set of page.children.filter(n => /^COMPONENT/.test(n.type) && n.x === 80).sort((a, b) => a.y - b.y)) {
  const h = page.children.find(n => n.type === 'TEXT' && n.characters === set.name); if (h) { h.y = Y; Y += 32; } set.y = Y; Y += set.height + 56; }
return report;
