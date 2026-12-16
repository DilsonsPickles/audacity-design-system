// Every colour token becomes rgb(251, 224 + high byte, low byte): a colour nobody uses, light enough that code
// which asks "is this theme light?" still says yes.
// @ts-nocheck
export * from '@real-tokens';
import { lightTheme as L, darkTheme as D } from '@real-tokens';
const isCol = v => typeof v === 'string' && /^(#|rgb|transparent)/.test(v);
const tokens = []; const get = (o, p) => p.reduce((x, k) => x?.[k], o);
const mark = (o, p = []) => Object.fromEntries(Object.entries(o).map(([k, v]) => { const q = [...p, k];
  if (v && typeof v === 'object' && !Array.isArray(v)) return [k, mark(v, q)]; if (!isCol(v)) return [k, v];
  const i = tokens.length; tokens.push({ name: q.join('/'), light: v, dark: get(D, q) }); return [k, '#fb' + (224 + (i >> 8)).toString(16) + (i & 255).toString(16).padStart(2, '0')]; }));
const marked = mark(L); window.__tokens = tokens;
export const lightTheme = localStorage.getItem('figma-mark') ? marked : L;
