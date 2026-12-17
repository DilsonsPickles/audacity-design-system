// Injected into the page. Records canvas drawing, and turns any part of the DOM into a plain tree for emit.py.
(() => {
  // Canvas: keep what was drawn since the last full clear
  const P = CanvasRenderingContext2D.prototype, ops = new WeakMap(), of = c => { if (!ops.has(c)) ops.set(c, []); return ops.get(c); };
  for (const k of ['width', 'height']) { const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, k); Object.defineProperty(HTMLCanvasElement.prototype, k, { ...d, set(v) { ops.set(this, []); d.set.call(this, v); } }); }
  const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { f.call(this, a); return o.apply(this, a); }; };
  const at = (c, x, y) => { const m = c.getTransform(); return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; };
  wrap('clearRect', function ([x, y, w, h]) { if (w >= this.canvas.width * .9 / (devicePixelRatio || 1)) ops.set(this.canvas, []); });
  wrap('fillRect', function ([x, y, w, h]) { const [a, b] = at(this, x, y); of(this.canvas).push({ k: 'r', x: a, y: b, w, h, c: this.fillStyle }); });
  wrap('fillText', function ([t, x, y]) { const [a, b] = at(this, x, y); of(this.canvas).push({ k: 't', t, x: a, y: b, c: this.fillStyle, f: this.font, b: this.textBaseline, a: this.textAlign }); });
  wrap('beginPath', function () { this.__p = []; });
  for (const [n, l] of [['moveTo', 'M'], ['lineTo', 'L']]) wrap(n, function ([x, y]) { (this.__p = this.__p || []).push(l, ...at(this, x, y)); });
  wrap('arcTo', function ([x1, y1, x2, y2, r]) { const p = this.__p = this.__p || [], m = this.getTransform(), k = Math.hypot(m.a, m.b) || 1, [a, b] = at(this, x1, y1), [c, d] = at(this, x2, y2), [u, v] = p.slice(-2), t = (x, y) => { const l = Math.hypot(x - a, y - b) || 1, q = Math.min(r * k, l) / l; return [a + (x - a) * q, b + (y - b) * q]; }; p.push('L', ...t(u, v), 'Q', a, b, ...t(c, d)); }); // square corners only, which is all the app draws
  wrap('closePath', function () { (this.__p || []).push('Z'); });
  wrap('stroke', function () { of(this.canvas).push({ k: 's', p: [...(this.__p || [])], c: this.strokeStyle, w: this.lineWidth }); });
  wrap('fill', function () { of(this.canvas).push({ k: 'f', p: [...(this.__p || [])], c: this.fillStyle }); });

  const px = v => parseFloat(v) || 0, R = v => Math.round(v * 10) / 10, near = (a, b, t = .7) => Math.abs(a - b) <= t;
  const probe = document.createElement('canvas').getContext('2d');
  const rgba = c => { if (!c || c === 'none') return null; let m = c.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?/); if (m) m = [m[1] * 255, m[2] * 255, m[3] * 255, m[4] ?? 1].map(Number).map((v, i) => i < 3 ? Math.round(v) : v);
    else if (/^rgb/.test(c)) m = c.match(/[\d.]+/g).map(Number); else { if (typeof c !== 'string') return null; probe.fillStyle = '#000'; probe.fillStyle = c; const h = probe.fillStyle; m = h[0] === '#' ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : h.match(/[\d.]+/g).map(Number); }
    if (m[3] === undefined) m[3] = 1; return m[3] < .004 ? null : m; };
  const css = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

  function canvas(el, r, view) { const o = ops.get(el) || [], k = r.width / (el.width || 1), T = [], groups = new Map(); // order kept by colour
    const g = key => { if (!groups.has(key)) groups.set(key, []); return groups.get(key); };
    for (const q of o) { const c = rgba(q.c); if (!c) continue;
      if (q.k === 'r') g('F' + JSON.stringify(c)).push(q); else if (q.k === 't') { const s = q.f.match(/(\d+(?:\.\d+)?)px/); const m = (probe.font = q.f, probe.measureText(q.t).width), x = q.a === 'center' ? q.x - m / 2 : q.a === 'right' || q.a === 'end' ? q.x - m : q.x, z = +s[1];
        T.push({ t: 'T', s: q.t, x: R(x), y: R(q.b === 'middle' ? q.y : q.b === 'top' ? q.y + z * .6 : q.y - z * .36), size: z, wt: /bold|[6-9]00/.test(q.f) ? 600 : 400, c }); }
      else if (q.k === 's') g('S' + q.w + JSON.stringify(c)).push(q); else g('P' + JSON.stringify(c)).push(q); }
    const body = [], cols = [];
    for (const [key, qs] of groups) { const c = rgba('rgb(' + JSON.parse(key.slice(key.indexOf('['))).join() + ')') , a = c[3] < 1 ? ` opacity="${R(c[3] * 100) / 100}"` : '';
      if (key[0] === 'F') { const thin = qs.filter(q => q.w <= 1.01);
        if (thin.length > 60) { const step = 2, top = [], bot = []; for (let x = 0; x < el.width; x += step) { const s = thin.filter(q => q.x >= x && q.x < x + step); if (!s.length) continue; top.push([x, Math.min(...s.map(q => q.y))]); bot.unshift([x, Math.max(...s.map(q => q.y + q.h))]); }
          const n = v => Math.round(v); top.push([el.width, top[top.length - 1][1]]); bot.unshift([el.width, bot[0][1]]); let [X, Y] = top[0].map(n), d = `M${X} ${Y}`; for (const [x, y] of [...top.slice(1), ...bot]) { d += `l${n(x) - X} ${n(y) - Y}`; X = n(x); Y = n(y); } body.push(`<path d="${d}Z" fill="${css(c)}"${a}/>`); }
        for (const q of thin.length > 60 ? qs.filter(q => q.w > 1.01) : qs) if (q.w && q.h) body.push(`<rect x="${R(q.x)}" y="${R(q.y)}" width="${R(q.w)}" height="${R(q.h)}" fill="${css(c)}"${a}/>`); }
      else { const w = key[0] === 'S' ? qs[0].w : 0, d = qs.map(q => { let s = ''; for (const v of q.p) s += typeof v === 'number' ? (/[MLQZ]$/.test(s) ? '' : ' ') + R(v) : v; return s; }).join(''); if (d) body.push(`<path d="${d}" ${w ? `fill="none" stroke="${css(c)}" stroke-width="${R(w)}"` : `fill="${css(c)}"`}${a}/>`); } }
    const W = R(Math.min(r.width, view ? view.width : 1e9)), H = R(r.height);
    return { t: 'F', n: 'Drawing', w: W, h: H, clip: 1, kids: [{ t: 'S', n: 'Artwork', x: 0, y: 0, w: W, h: H, svg: `<svg width="${W}" height="${H}" viewBox="0 0 ${R(W / k)} ${R(H / k)}" xmlns="http://www.w3.org/2000/svg">${body.join('')}</svg>` }, ...T] }; }

  function svg(el, r, view) { const c = el.cloneNode(true), a = [el, ...el.querySelectorAll('*')], b = [c, ...c.querySelectorAll('*')];
    const scale = r.width / ((el.viewBox.baseVal && el.viewBox.baseVal.width) || r.width);
    a.forEach((e, i) => { const s = getComputedStyle(e), t = b[i]; for (const k of ['class', 'style', 'aria-hidden', 'data-name', 'focusable']) t.removeAttribute(k);
      if (!/^(svg|g|defs|clipPath|linearGradient|stop)$/i.test(e.tagName)) { const f = rgba(s.fill), q = rgba(s.stroke); const z = e.getBoundingClientRect(); if (view && (z.x > view.right || z.right < view.x || z.y > view.bottom)) { t.remove(); return; }
        t.setAttribute('fill', f ? css(f) : 'none'); if (f && f[3] < 1) t.setAttribute('fill-opacity', R(f[3] * 100) / 100); if (q && px(s.strokeWidth)) { t.setAttribute('stroke', css(q)); t.setAttribute('stroke-width', px(s.strokeWidth)); if (q[3] < 1) t.setAttribute('stroke-opacity', R(q[3] * 100) / 100); } else t.removeAttribute('stroke');
        if (+s.opacity < 1) t.setAttribute('opacity', s.opacity); } });
    const w = Math.min(r.width, view ? view.right - r.x : 1e9), h = Math.min(r.height, view ? view.bottom - r.y : 1e9), vb = el.viewBox.baseVal;
    c.setAttribute('width', R(w)); c.setAttribute('height', R(h)); if (w < r.width - 1 || h < r.height - 1 || !vb || !vb.width) c.setAttribute('viewBox', `0 0 ${R(w / scale)} ${R(h / scale)}`); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return { t: 'S', n: 'Graphic', w: R(w), h: R(h), svg: c.outerHTML.replace(/\s+/g, ' ').replace(/> </g, '><') }; }

  // Auto layout only where the real positions agree with it; anything else keeps its exact place
  function auto(el, s, r, kids) { kids = kids.filter(k => k.n !== 'window buttons'); if (!kids.length || kids.some(k => k.abs)) return; /* the macOS buttons float over the title bar's row */ kids = kids.map(k => k.t === 'T' ? { ...k, y: k.y - k.h / 2 } : k); /* text is kept by its middle */ const H = !s.flexDirection.startsWith('column'), flex = s.display.includes('flex');
    const [a, l, b, m] = H ? ['x', 'w', 'y', 'h'] : ['y', 'h', 'x', 'w'], W = H ? r.width : r.height, C = H ? r.height : r.width, e = kids[kids.length - 1];
    const mid = kids.every(k => near(k[b] + k[m] / 2, C / 2, 1.1)), start = kids.every(k => near(k[b], kids[0][b])); if (!mid && !start || kids.some(k => k.t === 'S' && k.w > 64)) return;
    const gaps = kids.slice(1).map((k, i) => k[a] - kids[i][a] - kids[i][l]), even = gaps.every(g => near(g, gaps[0], 1)), p0 = kids[0][a], p1 = W - e[a] - e[l]; if (p0 < -.7 || p1 < -.7 || gaps.some(g => g < -.7)) return;
    if (!flex && !(kids.length === 1 && mid && near(p0, p1, 1.5))) return;
    const c0 = mid ? 0 : R(kids[0][b]), L = { d: H ? 'H' : 'V', g: 0, p: [0, 0, 0, 0], a: mid ? 'CENTER' : 'MIN' }; const set = (x, y) => { L.p = H ? [c0, R(y), 0, R(x)] : [R(x), 0, R(y), c0]; };
    if (kids.length > 1 && !even) { if (kids.length !== 2) return; L.j = 'SPACE_BETWEEN'; set(p0, p1); return L; }
    if (kids.length === 2 && gaps[0] > 24 && near(p1, px(H ? s.paddingRight : s.paddingBottom), 1.5) && !kids.some(k => k.grow)) { L.j = 'SPACE_BETWEEN'; set(p0, p1); return L; }
    L.g = R(Math.max(0, gaps[0] || 0)); if (near(p0, p1, 1.5) && (kids.length === 1 || s.justifyContent === 'center') && !kids.some(k => k.grow)) { L.j = 'CENTER'; set(0, 0); }
    else if (s.justifyContent === 'flex-end') { L.j = 'MAX'; set(0, p1); } else set(p0, kids.some(k => k.grow) ? p1 : 0); return L; }

  window.capture = (sel, { view, rules = [], index = 0 } = {}) => { const top = typeof sel === 'string' ? document.querySelectorAll(sel)[index] : sel; if (!top) return null; const fr = top.getBoundingClientRect(); const V = view ? new DOMRect(...view) : fr;
    const unsupported = new Set();
    const walk = (el, pr, root) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < .01) return null; if (s.display === 'contents') return [...el.children].flatMap(k => walk(k, pr) || []);
      const r = el.getBoundingClientRect(); if (!root && (r.x >= V.right || r.right <= V.x || r.y >= V.bottom || r.bottom <= V.y)) return null;
      const abs = /absolute|fixed/.test(s.position) ? 1 : 0, pos = { x: R(r.x - pr.x), y: R(r.y - pr.y) };
      if (!root) for (const q of rules) if (el.matches(q.sel) && !(q.not && el.matches(q.not))) { const z = { t: 'C', n: q.n || q.set, set: q.set, v: typeof q.v === 'function' ? q.v(el) : q.v, w: R(r.width), h: R(r.height), ...pos, abs, grow: px(s.flexGrow) > 0 ? 1 : 0, p: q.p ? q.p(el) : null, o: q.o ? q.o(el, rgba) : null, z: s.zIndex === 'auto' ? 0 : +s.zIndex };
        const lines = q.own ? [] : ['::before', '::after'].flatMap(k => { const b = getComputedStyle(el, k), c = b.content !== 'none' && b.position === 'absolute' && b.display !== 'none' && rgba(b.backgroundColor); if (!c || +b.opacity === 0 || !px(b.width) || !px(b.height)) return [];
          const mv = b.transform === 'none' ? { e: 0, f: 0 } : new DOMMatrix(b.transform); return [{ t: 'F', n: 'Line', x: R(px(b.left) + mv.e), y: R(px(b.top) + mv.f), w: R(px(b.width)), h: R(px(b.height)), bg: c, abs: 1, kids: [] }]; });
        if (!lines.length) return z; // a divider or focus line that the app hangs on this element
        return { t: 'F', n: 'With line', ...pos, w: z.w, h: z.h, abs, grow: z.grow, z: z.z, bg: null, bc: null, bs: null, r: null, op: 1, clip: 0, sh: null, kids: [{ ...z, x: 0, y: 0 }, ...lines] }; }
      if (el.tagName === 'CANVAS') return { ...canvas(el, r, V), ...pos, abs }; if (el.tagName.toLowerCase() === 'svg') return { ...svg(el, r, V), ...pos, abs };
      const x1 = Math.max(r.x, root ? r.x : V.x), y1 = Math.max(r.y, root ? r.y : V.y), box = { x: R(x1 - pr.x), y: R(y1 - pr.y), w: R(Math.min(r.right, V.right) - x1), h: R(Math.min(r.bottom, V.bottom) - y1) }, me = new DOMRect(x1, y1, box.w, box.h);
      const bg = rgba(s.backgroundColor), sides = ['Top', 'Right', 'Bottom', 'Left'].map(k => s['border' + k + 'Style'] === 'none' ? 0 : px(s['border' + k + 'Width'])), bcs = ['Top', 'Right', 'Bottom', 'Left'].map(k => rgba(s['border' + k + 'Color'])), bi = sides.findIndex((w, i) => w && bcs[i]);
      const rad = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(k => { const v = s['border' + k + 'Radius']; return Math.min(v.endsWith('%') ? 1e3 : px(v), Math.min(r.width, r.height) / 2); });
      const conic = s.backgroundImage.match(/^conic-gradient\((.*)\)$/); let ring = null;
      if (conic) { const from = +(conic[1].match(/from ([\d.]+)deg/) || [0, 0])[1], stops = [...conic[1].matchAll(/(rgba?\([^)]*\)|color\([^)]*\)) ([\d.]+)deg(?: ([\d.]+)deg)?/g)].map(m => [rgba(m[1]), +m[2], m[3] === undefined ? null : +m[3]]); const q = box.w / 2, pt = a => { const t = (from + a - 90) * Math.PI / 180; return R(q + q * Math.cos(t)) + ' ' + R(q + q * Math.sin(t)); }; const d = [];
        for (let i = 0; i < stops.length; i++) { const a0 = stops[i][1], a1 = stops[i][2] ?? (stops[i + 1] && String(stops[i + 1][0]) === String(stops[i][0]) ? stops[i + 1][1] : a0); if (stops[i][0] && a1 - a0 > .5) d.push(`<path d="M${R(q)} ${R(q)}L${pt(a0)}A${R(q)} ${R(q)} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(Math.min(a1, a0 + 359.9))}Z" fill="${css(stops[i][0])}"/>`); }
        if (d.length) ring = { t: 'S', n: 'Gauge', x: 0, y: 0, w: box.w, h: box.h, abs: 1, svg: `<svg width="${box.w}" height="${box.h}" viewBox="0 0 ${box.w} ${box.h}" xmlns="http://www.w3.org/2000/svg">${d.join('')}</svg>` }; }
      if (s.backgroundImage !== 'none' && !ring) unsupported.add('background-image on ' + el.className);
      const shadow = [...s.boxShadow.matchAll(/(rgba?\([^)]*\)|color\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px( inset)?/g)].map(m => [rgba(m[1]), +m[2], +m[3], +m[4], +m[5], m[6] ? 1 : 0]).filter(q => q[0] && (q[1] || q[2] || q[3] || q[4]));
      const kids = []; const pseudo = q => { const z = getComputedStyle(el, q); if (z.content === 'none' || z.content === 'normal' || z.position !== 'absolute' || z.display === 'none') return; const c = rgba(z.backgroundColor), w = px(z.width), h = px(z.height); if (!c || !w || !h || +z.opacity === 0) return; const mv = z.transform === 'none' ? { e: 0, f: 0 } : new DOMMatrix(z.transform), x = px(z.left) + sides[3] + mv.e, y = px(z.top) + sides[0] + mv.f; kids.push({ t: 'F', n: 'Line', x: R(x), y: R(y), w: R(Math.min(w, box.w)), h: R(h), bg: c, abs: 1, kids: [] }); };
      if (ring) kids.push(ring);
      pseudo('::before');
      for (const n of el.childNodes) { if (n.nodeType === 1) { const k = walk(n, me); if (k) kids.push(...(Array.isArray(k) ? k : [k])); } else if (n.nodeType === 3 && n.data.trim()) { const g = document.createRange(); g.selectNodeContents(n); const z = g.getBoundingClientRect(); if (!z.width || z.x > V.right) continue; const t = n.data.trim().replace(/\s+/g, ' '), c = rgba(s.color); if (!c) continue;
          if (/^[-]$/.test(t)) kids.push({ t: 'I', cp: t.codePointAt(0), size: px(s.fontSize), x: R(z.x + z.width / 2 - me.x - px(s.fontSize) / 2), y: R(z.y + z.height / 2 - me.y - px(s.fontSize) / 2), w: px(s.fontSize), h: px(s.fontSize), c });
          else { const lh = px(s.lineHeight) || px(s.fontSize) * 1.2, lines = Math.max(1, Math.round(z.height / lh)); kids.push({ t: 'T', s: s.textTransform === 'uppercase' ? t.toUpperCase() : t, x: R(z.x - me.x), y: R(z.y + z.height / 2 - me.y), w: R(z.width), h: R(Math.min(z.height, lh * lines)), size: px(s.fontSize), wt: +s.fontWeight, c, ...(lines > 1 ? { wrap: 1 } : {}) }); } } }
      if (el.tagName === 'INPUT' && /text|search|number/.test(el.type) && (el.value || el.placeholder)) { const c = rgba(el.value ? s.color : getComputedStyle(el, '::placeholder').color); kids.push({ t: 'T', s: el.value || el.placeholder, x: R(px(s.paddingLeft) + sides[3]), y: R(r.height / 2), w: r.width / 2, h: 16, size: px(s.fontSize), wt: +s.fontWeight, c }); }
      pseudo('::after');
      const painted = bg || bi >= 0 || shadow.length; const grow = px(s.flexGrow) > 0 ? 1 : 0;
      if (!root && !painted) { if (!kids.length) return null; if (kids.length === 1 && +s.opacity === 1) { const k = kids[0]; if (near(k.w, box.w, 1) && near(k.h, box.h, 1) && near(k.x, 0, 1)) return { ...k, z: Math.max(k.z || 0, s.zIndex === 'auto' ? 0 : +s.zIndex), x: box.x, y: k.t === 'T' ? R(box.y + k.y) : box.y, abs, grow }; } }
      const L = auto(el, s, me, kids); if (L && kids.length === 2) { const top = n => Math.max(n.z || 0, ...(n.kids || []).map(top)); if (top(kids[0]) > top(kids[1])) L.rz = 1; } // the first child is painted over the second
      return { t: 'F', n: (el.getAttribute('aria-label') || (el.className || el.tagName).toString().split(' ').filter(c => c && !c.includes('--'))[0] || 'Frame').replace(/__|-/g, ' ').slice(0, 40), ...box, abs, grow, z: s.zIndex === 'auto' ? 0 : +s.zIndex, bg, bc: bi >= 0 ? bcs[bi] : null, bs: bi >= 0 ? sides : null, r: rad.some(v => v) ? (new Set(rad).size > 1 ? rad.map(R) : R(rad[0])) : null, op: +s.opacity, clip: /hidden|clip|auto|scroll/.test(s.overflowX) ? 1 : 0, sh: shadow.length ? shadow : null, L, kids }; };
    const t = walk(top, new DOMRect(fr.x, fr.y, 0, 0), true); t.x = t.y = 0; const order = n => { if (!n.kids) return; if (!n.L) n.kids = n.kids.map((k, i) => [k, i]).sort((a, b) => (a[0].z || 0) - (b[0].z || 0) || a[1] - b[1]).map(k => k[0]); n.kids.forEach(order); delete n.z; }; order(t); t.unsupported = [...unsupported]; return t; };
})();
