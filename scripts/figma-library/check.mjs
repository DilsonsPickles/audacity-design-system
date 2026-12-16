// Runs the generated scripts against a small stand-in for Figma's API, to catch mistakes before they
// cost a round trip: node check.mjs out/figma/01.js out/figma/02.js ...
import fs from 'fs';
let id = 1; const nodes = {};
class N {
  constructor(type) { Object.assign(this, { type, id: '9:' + id++, name: type, _k: [], x: 0, y: 0, _w: 100, _h: 100, _f: [], strokes: [], opacity: 1, parent: null, layoutMode: 'NONE', _refs: {} }); nodes[this.id] = this; if (type === 'TEXT') { this.characters = ''; this._h = 16; } }
  get children() { if (this.type === 'TEXT') throw Error('no children on TEXT'); return [...this._k]; }
  get width() { return this._w; } get height() { return this._h; }
  get fills() { return this._f; } set fills(v) { if (!Array.isArray(v)) throw Error('fills'); v.forEach(p => { if (p.type === 'SOLID') for (const c of 'rgb') if (!(p.color[c] >= 0 && p.color[c] <= 1)) throw Error('bad colour ' + JSON.stringify(p)); }); this._f = v; }
  get absoluteTransform() { return [[1, 0, this.x], [0, 1, this.y]]; }
  resize(w, h) { if (!(w >= .01 && h >= .01)) throw Error(`resize ${this.name} ${w} ${h}`); this._w = w; this._h = h; }
  appendChild(c) { if (!c) throw Error('append'); if (this.type === 'INSTANCE') throw Error('append to instance'); c.remove(); c.parent = this; nodes[c.id] = c; this._k.push(c); }
  remove() { if (this.parent) this.parent._k = this.parent._k.filter(k => k !== this); this.parent = null; }
  findAll(f = () => true) { const o = []; const w = n => n._k.forEach(k => { if (f(k)) o.push(k); w(k); }); w(this); return o; }
  findOne(f) { return this.findAll(f)[0] || null; }
  findAllWithCriteria({ types }) { return this.findAll(n => types.includes(n.type)); }
  async loadAsync() {} async setTextStyleIdAsync() {}
  async getMainComponentAsync() { return this.main; }
  swapComponent(c) { this.main = c; this._fill(); }
  _fill() { this._k = []; const cp = (s, p) => s._k.forEach(k => { const n = new N(k.type); Object.assign(n, { name: k.name, _w: k._w, _h: k._h, _f: k._f, strokes: k.strokes, characters: k.characters, main: k.main, _over: k._over, _refs: k._refs, x: k.x, y: k.y }); n.parent = p; p._k.push(n); cp(k, n); }); cp(this.main, this); }
  createInstance() { const n = new N('INSTANCE'); n.main = this; n._w = this._w; n._h = this._h; n._fill(); return n; }
  createSlot() { const n = new N('SLOT'); this.appendChild(n); return n; }
  _own() { const m = this.type === 'INSTANCE' ? this.main : this; return m.parent && m.parent.type === 'COMPONENT_SET' ? m.parent : m; }
  get componentPropertyDefinitions() { if (this.type === 'COMPONENT' && this.parent?.type === 'COMPONENT_SET') throw Error('defs on a variant'); return this._defs ||= {}; }
  addComponentProperty(n, type, d) { if (d === undefined) throw Error('prop default ' + n); const k = `${n}#${id++}:0`; this.componentPropertyDefinitions[k] = { type, defaultValue: d }; return k; }
  get componentProperties() { return Object.fromEntries(Object.keys(this._own().componentPropertyDefinitions).map(k => [k, {}])); }
  setProperties(o) { for (const k in o) if (!(k in this._own().componentPropertyDefinitions)) throw Error('no property ' + k + ' on ' + this.main.name); }
  get componentPropertyReferences() { return this._refs; } set componentPropertyReferences(v) { this._refs = v; }
  set layoutSizingHorizontal(v) { this._ls(v); } set layoutSizingVertical(v) { this._ls(v); }
  _ls(v) { const al = this.parent && this.parent.layoutMode !== 'NONE'; if (v === 'FILL' && (!al || this.layoutPositioning === 'ABSOLUTE')) throw Error('FILL outside auto layout: ' + this.name); if (v === 'HUG' && this.layoutMode === 'NONE' && !(this.type === 'TEXT' && al)) throw Error('HUG: ' + this.name); }
  set layoutPositioning(v) { if (v === 'ABSOLUTE' && this.parent?.layoutMode === 'NONE') throw Error('ABSOLUTE outside auto layout'); this._lp = v; } get layoutPositioning() { return this._lp || 'AUTO'; }
}
const vars = {}; const col = { id: 'c', name: 'Theme', modes: [{ name: 'Light', modeId: 'l' }, { name: 'Dark', modeId: 'd' }], variableIds: [] }; const styles = [];
const root = new N('DOCUMENT'); for (const n of ['Read me', 'Icons', 'Components', 'Composites']) { const p = new N('PAGE'); p.name = n; root.appendChild(p); }
globalThis.figma = { root, mixed: Symbol(), async setCurrentPageAsync() {}, async loadFontAsync() {},
  createPage() { const p = new N('PAGE'); root.appendChild(p); return p; }, createFrame: () => new N('FRAME'), createText: () => new N('TEXT'), createRectangle: () => new N('RECTANGLE'), createComponent: () => new N('COMPONENT'),
  createNodeFromSvg(s) { const f = new N('FRAME'); f._w = +s.match(/width="([\d.]+)/)[1]; f._h = +s.match(/height="([\d.]+)/)[1]; for (const m of s.matchAll(/<(path|rect|circle|line|ellipse|polyline)\b([^>]*)/g)) { const v = new N('VECTOR'); v.vectorPaths = [{ data: m[2] }]; v._f = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 }, opacity: 1 }]; f.appendChild(v); } return f; },
  flatten(a, p) { const v = a[0]; a.slice(1).forEach(x => x.remove()); return v; },
  combineAsVariants(a, p) { const s = new N('COMPONENT_SET'); p.appendChild(s); a.forEach(c => s.appendChild(c)); return s; },
  async getLocalTextStylesAsync() { return styles; }, createTextStyle() { const s = { id: 's' + id++ }; styles.push(s); return s; },
  variables: { async getLocalVariableCollectionsAsync() { return [col]; }, async getVariableByIdAsync(i) { return vars[i]; }, createVariable(name) { const v = { id: 'v' + id++, name, setVariableCodeSyntax() {}, setValueForMode(m, x) { for (const k of 'rgba') if (!(x[k] >= 0 && x[k] <= 1)) throw Error('bad value ' + name); } }; vars[v.id] = v; col.variableIds.push(v.id); return v; },
    setBoundVariableForPaint: (p, f, v) => { if (!v) throw Error('no variable'); return { ...p, boundVariables: { color: { id: v.id } } }; }, setBoundVariableForEffect: (e, f, v) => { if (!v) throw Error('no variable'); return { ...e }; } } };
const A = Object.getPrototypeOf(async function () {}).constructor;
const args = process.argv.slice(2);
for (const f of args) { const src = fs.readFileSync(f, 'utf8'); let r;
  try { r = await new A(src)(); } catch (e) { const at = +(/:4:(\d+)\)/.exec(e.stack) || [])[1]; console.log(f, 'FAILED', e.message, at ? src.slice(src.indexOf('\n') + 1).slice(at - 120, at + 60) : ''); process.exit(1); }
  console.log(f, 'created', r.created.filter(x => !x.includes('/') || /^(Icon|Screen|Ghost)/.test(x)).length, 'updated', r.updated.length, 'rebuilt', r.rebuilt.length, 'stale', r.stale.length); }
console.log('ok', Object.keys(nodes).length, 'nodes');
