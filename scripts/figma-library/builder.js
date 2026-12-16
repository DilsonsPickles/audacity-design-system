// Runs inside Figma (use_figma / Plugin API) with DATA prepended by emit.py.
// Create and update are one path: everything is found by name and patched in place, so component
// ids, and the instances placed from them, survive a refresh. Nothing is ever deleted: variants
// that are no longer in the code come back in `stale` for a person to decide on.
// Stop before touching the file if any item was garbled on the way (emit.py wrote the sums)
const garbled = [...DATA.vars, ...DATA.icons, ...DATA.sets].filter((x, i) => { let t = 0, k = 0; for (const c of JSON.stringify(x)) t += (k++ % 97 + 1) * (c < ' ' || c > '~' ? 63 : c.charCodeAt(0)); return t % 99991 !== DATA.sums[i]; });
if (garbled.length) throw new Error('Garbled: ' + garbled.map(x => x.name || x[0]).join(', '));
const pageOf = name => { const p = figma.root.children.find(p => p.name === name) || figma.createPage(); p.name = name; return p; };
await figma.setCurrentPageAsync(pageOf('Components'));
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

//#sets (a script that only carries icons stops here)
// Components that can be nested, by name, from both library pages
const LIB = ['Application', 'Composites', 'Components'];
for (const n of LIB) { const p = figma.root.children.find(p => p.name === n); if (p) await p.loadAsync(); }
const library = n => LIB.flatMap(q => (figma.root.children.find(p => p.name === q) || { children: [] }).children).find(c => c.name === n && /^COMPONENT/.test(c.type));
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

// Parts captured from the app (types in capitals): exact places, with auto layout only where the capture found it holds
const tint = c => typeof c === 'number' ? paint(c) : c.length === 2 ? paint(c[0]).map(p => ({ ...p, opacity: c[1] })) : paint(c);
const glyph = (inst, c) => { const g = inst.children[0]; if (g.strokes.length) g.strokes = tint(c); if (g.fills.length) g.fills = tint(c); };
const artwork = n => { let k = 0; const svg = n.svg.replace(/@(\d+)/g, (_, i) => { const c = n.sc[i]; return typeof c === 'number' ? '#fbe' + c.toString(16).padStart(3, '0') : c; });
  const f = figma.createNodeFromSvg(svg); f.clipsContent = true; f.findAll(v => 'fills' in v).forEach(v => { v.constraints && (v.constraints = { horizontal: 'SCALE', vertical: 'SCALE' });
    for (const key of ['fills', 'strokes']) if (Array.isArray(v[key]) && v[key].length) v[key] = v[key].map(p => { if (p.type !== 'SOLID') return p; const h = [p.color.r, p.color.g, p.color.b].map(x => Math.round(x * 255)); return h[0] === 251 && h[1] >> 4 === 14 ? { ...paint((h[1] & 15) * 256 + h[2])[0], opacity: p.opacity } : p; }); }); return f; };
const KIND = { F: 'FRAME', T: 'TEXT', I: 'INSTANCE', C: 'INSTANCE' };
const box = (n, node) => { node.layoutMode = 'NONE'; node.resize(Math.max(n.w, .01), Math.max(n.h, .01)); const L = n.L;
  if (L) { node.layoutMode = L.d === 'V' ? 'VERTICAL' : 'HORIZONTAL'; node.primaryAxisSizingMode = node.counterAxisSizingMode = 'FIXED'; node.strokesIncludedInLayout = false; node.itemSpacing = L.g || 0; node.itemReverseZIndex = !!L.rz;
    [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft] = L.p || [0, 0, 0, 0]; node.primaryAxisAlignItems = L.j || 'MIN'; node.counterAxisAlignItems = L.a || 'CENTER'; }
  node.clipsContent = !!n.cl; put(node, 'fills', n.bg == null ? [] : tint(n.bg)); put(node, 'strokes', n.bc == null ? [] : tint(n.bc));
  if (n.bc != null) { const b = Array.isArray(n.bs) ? n.bs : [n.bs, n.bs, n.bs, n.bs]; node.strokeAlign = 'INSIDE'; [node.strokeTopWeight, node.strokeRightWeight, node.strokeBottomWeight, node.strokeLeftWeight] = b; }
  const r = Array.isArray(n.r) ? n.r : [n.r || 0, n.r || 0, n.r || 0, n.r || 0]; [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius] = r; node.opacity = n.op || 1;
  node.effects = (n.sh || []).map(([c, x, y, b, s, i]) => { const p = tint(c)[0], e = { type: i ? 'INNER_SHADOW' : 'DROP_SHADOW', color: { ...p.color, a: p.opacity ?? 1 }, offset: { x, y }, radius: b, spread: s, visible: true, blendMode: 'NORMAL' }; return p.boundVariables && p.boundVariables.color ? figma.variables.setBoundVariableForEffect(e, 'color', vars[typeof c === 'number' ? c : c[0]]) : e; }); };
const free = async (n, node) => { const want = n.k || []; node.name = node.type === 'COMPONENT' ? node.name : n.n || 'Group'; box(n, node);
  for (let i = 0; i < want.length; i++) { const k = want[i]; let c = node.children[i]; const held = n.L && !k.abs;
    if (c && (k.t === 'S' || c.type !== KIND[k.t])) { for (const x of node.children.slice(i)) x.remove(); c = null; } const fresh = !c;
    if (k.t === 'F') { if (fresh) node.appendChild(c = figma.createFrame()); await free(k, c); }
    else if (k.t === 'S') { node.appendChild(c = artwork(k)); c.name = 'Artwork'; }
    else if (k.t === 'T') { if (fresh) { node.appendChild(c = figma.createText()); c.name = 'Label'; } await c.setTextStyleIdAsync(textStyle(k.z, k.b || 400)); if (!(c.componentPropertyReferences || {}).characters) c.characters = k.s; put(c, 'fills', tint(k.c)); if (k.wr) { c.textAutoResize = 'HEIGHT'; c.resize(k.w, c.height); } }
    else if (k.t === 'I') { const ic = icons['Icon/' + k.i]; if (!ic) throw new Error('Missing icon ' + k.i); if (fresh) { node.appendChild(c = ic.createInstance()); c.name = 'Icon'; } else c.swapComponent(ic); const z = k.w || 16; c.resize(z, z); glyph(c, k.c); }
    else { const m = variant(k.set, k.v); if (fresh) node.appendChild(c = m.createInstance()); else if ((await c.getMainComponentAsync()).id !== m.id) c.swapComponent(m); c.name = k.set;
      if (k.p) { const ks = Object.keys(c.componentProperties); c.setProperties(Object.fromEntries(k.p.map(([a, b]) => { const q = ks.find(x => x.split('#')[0] === a); if (!q) throw new Error(k.set + ' has no ' + a); return [q, a === 'Icon' ? icons['Icon/' + b].id : b]; }))); }
      if (Math.abs(c.width - k.w) > .6 || Math.abs(c.height - k.h) > .6) c.resize(k.w, k.h);
      for (const [a, col] of k.o || []) { const x = a ? c.findOne(x => x.name === a) : c; if (x) a && x.type === 'INSTANCE' ? glyph(x, col) : x.fills = tint(col); } }
    if (n.L) c.layoutPositioning = held ? 'AUTO' : 'ABSOLUTE';
    if (held) { const p = n.L.p || [0, 0, 0, 0], V = n.L.d === 'V', solid = k.t === 'F' || k.t === 'C', only = want.filter(q => !q.abs).length === 1; // a child that fills its box goes on filling it
      if (k.gr && !V || solid && (V || only) && Math.abs(k.w - n.w + p[1] + p[3]) < .6) c.layoutSizingHorizontal = 'FILL'; if (solid && (k.gr && V || (!V || only) && Math.abs(k.h - n.h + p[0] + p[2]) < .6)) c.layoutSizingVertical = 'FILL'; }
    else { c.x = k.x || 0; c.y = (k.y || 0) - (k.t === 'T' ? c.height / 2 : 0); const W = n.w, w = c.width, x = c.x, art = k.t === 'S' && W < 600;
      c.constraints = { horizontal: art ? 'SCALE' : Math.abs(w - W) < 2 && k.t === 'F' ? 'STRETCH' : w > 40 && k.t === 'F' && x < 12 && W - x - w < 12 ? 'STRETCH' : W - x - w < 24 && x > W / 2 ? 'MAX' : 'MIN', vertical: art ? 'SCALE' : k.t === 'F' && (Math.abs(c.height - n.h) < 2 || c.height > n.h / 2 && n.h - c.y - c.height < 2) ? 'STRETCH' : 'MIN' }; } }
  for (const x of node.children.slice(want.length)) x.remove(); };

// Component sets
const pages = new Set();
for (const s of DATA.sets) { const page = pageOf(s.page || 'Components'); await page.loadAsync(); pages.add(page);
  const axes = Object.keys(s.axes), vals = Object.values(s.axes), combos = vals.reduce((a, v) => a.flatMap(x => v.map(y => [...x, y])), [[]]);
  let set = page.children.find(n => n.type === 'COMPONENT_SET' && n.name === s.name); const old = {}; if (set) for (const c of set.children) old[c.name] = c;
  // No axes = a plain component. One that gains its first axes becomes the first variant, and keeps its id
  const alone = !axes.length, nameOf = c => axes.map((a, i) => a + '=' + c[i]).join(', ') || s.name;
  const single = page.children.find(n => n.type === 'COMPONENT' && n.name === s.name); if (single && !set) { single.name = nameOf(combos[0]); old[single.name] = single; }
  const comps = [], ids = new Set();
  for (const c of combos) { const T = { kids: [] };
    for (const [p, v] of Object.entries(s.P || {})) { let val = v; if (v && v.m) { const k = v.a.map(i => c[i]).join('|'); val = k in v.m ? v.m[k] : v.d; }
      const q = p.split('.'), prop = q.pop(); let n = T; for (const i of q) n = n.kids[i] = n.kids[i] || { kids: [] }; if (val !== null) n[prop] = val; }
    if (s.T || T.t === 'F') { const A = s.T || T, tidy = n => { if (n.kids) { n.k = n.kids.filter(k => k && k.t); delete n.kids; } (n.k || []).forEach(tidy); }; tidy(A);
      const name = nameOf(c); let comp = old[name]; if (!comp) { comp = figma.createComponent(); comp.name = name; (set || page).appendChild(comp); } await free(A, comp); comps.push(comp); ids.add(comp.id); continue; }
    const clean = n => { n.kids = n.kids.filter(k => k && k.t); n.kids.forEach(clean); }; clean(T);
    const name = nameOf(c); let comp = old[name];
    if (comp) { if (!fits(T, comp)) { for (const x of [...comp.children]) x.remove(); report.rebuilt.push(s.name + ': ' + name); } }
    else { comp = figma.createComponent(); comp.name = name; (set || page).appendChild(comp); if (set) report.created.push(s.name + ': ' + name); }
    layout(T, comp); await fill(T, comp); if (s.hug) { comp.layoutSizingHorizontal = 'HUG'; comp.minWidth = T.minW || null; }
    if (s.hugV) comp.layoutSizingVertical = 'HUG'; if (s.clip) comp.clipsContent = true;
    comps.push(comp); ids.add(comp.id); }
  const fresh = !set; if (fresh) { set = alone ? comps[0] : figma.combineAsVariants(comps, page); set.name = s.name; } else report.stale.push(...set.children.filter(c => !ids.has(c.id)).map(c => s.name + ': ' + c.name));
  report[fresh && !single ? 'created' : 'updated'].push(s.name);
  set.description = `Generated from ${s.src ? `<${s.src}> in @audacity-ui/components` : 'the running sandbox app'} at commit ${DATA.commit}. Change the code and regenerate rather than editing here.`;

  // Instance properties: made once, then re-attached to any layer that was rebuilt
  const defs = set.componentPropertyDefinitions, prop = (n, type, d) => Object.keys(defs).find(k => k.split('#')[0] === n && defs[k].type === type) || set.addComponentProperty(n, type, d);
  const link = (node, key, k) => { const r = node.componentPropertyReferences || {}; if (r[key] !== k) node.componentPropertyReferences = { ...r, [key]: k }; };
  const E = s.expose, icon = c => c.findOne(n => n.type === 'INSTANCE' && n.name === 'Icon'), own = n => { for (let p = n.parent; p.type !== 'COMPONENT'; p = p.parent) if (p.type === 'INSTANCE') return false; return true; }, label = c => c.findOne(n => n.type === 'TEXT' && own(n));
  if (E.iconToggle) { const k = prop(E.iconToggle, 'BOOLEAN', false); comps.forEach(c => link(icon(c), 'visible', k)); }
  if (E.icon) { const k = prop(E.icon, 'INSTANCE_SWAP', (await icon(comps[0]).getMainComponentAsync()).id); comps.forEach(c => link(icon(c), 'mainComponent', k)); }
  if (E.text) { const k = prop(E.text, 'TEXT', label(comps[0]).characters); comps.forEach(c => link(label(c), 'characters', k)); }
  if (E.text2) { const two = c => c.findAll(n => n.type === 'TEXT' && own(n))[1], some = comps.filter(two); if (some.length) { const k = prop(E.text2, 'TEXT', two(some[0]).characters); some.filter(c => two(c).characters === two(some[0]).characters).forEach(c => link(two(c), 'characters', k)); } }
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
for (const page of pages) { let Y = 80; for (const set of page.children.filter(n => /^COMPONENT/.test(n.type) && n.x === 80).sort((a, b) => a.y - b.y)) {
  const h = page.children.find(n => n.type === 'TEXT' && n.characters === set.name); if (h) { h.y = Y; Y += 32; } set.y = Y; Y += set.height + 56; } }
return report;
