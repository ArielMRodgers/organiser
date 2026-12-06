export const DEFAULT_COLORS = [
  {id:'black',  name:'Black',  hex:'#1a1a1a'},
  {id:'white',  name:'Off-white', hex:'#f2efe8'},
  {id:'yellow', name:'Yellow', hex:'#f2c200'},
  {id:'green',  name:'Green',  hex:'#2e9e55'},
  {id:'red',    name:'Red',    hex:'#d64040'},
  {id:'blue',   name:'Blue',   hex:'#2f6fd6'}
];
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const key = t => t.toLowerCase();
function hex2(n){ return Math.max(0, Math.min(255, n | 0)).toString(16).padStart(2, '0'); }
export function rgbToHex(r, g, b){ return '#' + hex2(r) + hex2(g) + hex2(b); }
export function parseHex(str){
  let t = String(str).trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(t)) t = t.split('').map(c => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(t)) return null;
  return [parseInt(t.slice(0, 2), 16), parseInt(t.slice(2, 4), 16), parseInt(t.slice(4, 6), 16)];
}
function normColors(o){
  const obj = o && !Array.isArray(o);
  // The saved list's order and any edits to built-in colours are kept; a built-in missing from it comes back at the end.
  const colors = [];
  (obj && Array.isArray(o.colors) ? o.colors : []).forEach(c => {
    const rgb = c && typeof c.id === 'string' && parseHex(c.hex);
    if (!rgb || colors.some(x => x.id === c.id)) return;
    const col = {id:c.id, name:String(c.name || 'Colour'), hex:rgbToHex(...rgb)};
    // Pure white was the old built-in default and hard on the eyes; it couldn't be chosen by hand before 2.1.0.
    if (col.id === 'white' && col.hex === '#ffffff') Object.assign(col, DEFAULT_COLORS.find(d => d.id === 'white'));
    colors.push(col);
  });
  DEFAULT_COLORS.forEach(d => { if (!colors.some(c => c.id === d.id)) colors.push({...d}); });
  const tagColors = {}, tc = obj && o.tagColors && typeof o.tagColors === 'object' ? o.tagColors : {};
  Object.keys(tc).forEach(k => { if (colors.some(c => c.id === tc[k])) tagColors[k.toLowerCase()] = tc[k]; });
  return {colors, tagColors};
}

export function normalize(o){
  const arr = Array.isArray(o) ? o : (o && o.items);
  if (!Array.isArray(arr)) return null;
  const pal = normColors(o);
  return {
    app:'organiser', version:1,
    title: (o && !Array.isArray(o) && o.title) || 'Organiser',
    colors: pal.colors, tagColors: pal.tagColors,
    items: arr.map(x => {
      const seen = new Set(), tags = [];
      (Array.isArray(x.tags) ? x.tags : []).forEach(t => {
        t = String(t).trim();
        if (t && !seen.has(key(t))){ seen.add(key(t)); tags.push(t); }
      });
      const item = {id:String(x.id || uid()), title:String(x.title || 'Untitled'), notes:String(x.notes || ''),
              tags, images:(Array.isArray(x.images) ? x.images.filter(s => typeof s === 'string' && s.startsWith('data:image/')) : []),
              created:x.created || Date.now(), updated:x.updated || Date.now()};
      if (typeof x.editedBy === 'string' && x.editedBy.trim()) item.editedBy = x.editedBy.trim();
      if (x.review === true) item.review = true;
      if (typeof x.from === 'string' && x.from.trim()) item.from = x.from.trim();
      if (Number.isFinite(x.sentUpdated)) item.sentUpdated = x.sentUpdated;
      if (typeof x.srcId === 'string' && x.srcId) item.srcId = x.srcId;
      const rtc = x.reviewTagColors && typeof x.reviewTagColors === 'object' ? Object.entries(x.reviewTagColors)
        .filter(([, c]) => c && parseHex(c.hex)).map(([k, c]) => [key(k), {name:String(c.name || 'Colour'), hex:rgbToHex(...parseHex(c.hex))}]) : [];
      if (rtc.length) item.reviewTagColors = Object.fromEntries(rtc);
      return item;
    })
  };
}
export function editColour(data, id, {name, hex}){
  const rgb = parseHex(hex), c = data.colors.find(x => x.id === id);
  if (!rgb) throw new Error('Enter a hex colour such as #2f6fd6');
  if (!c) throw new Error('That colour no longer exists');
  c.name = String(name || '').trim() || c.name;
  c.hex = rgbToHex(...rgb);
}
export function moveColour(data, id, by){
  const i = data.colors.findIndex(c => c.id === id);
  const j = Math.max(0, Math.min(data.colors.length - 1, i + by));
  if (i < 0 || i === j) return;
  const [c] = data.colors.splice(i, 1);
  data.colors.splice(j, 0, c);
}
export function parse(text){ try { return normalize(JSON.parse(text)); } catch(e){ return null; } }

export function mergeData(current, incoming){
  const map = new Map(current.items.map(i => [i.id, i]));
  incoming.items.forEach(i => { const cur = map.get(i.id); if (!cur || i.updated > cur.updated) map.set(i.id, i); });
  const colors = [...current.colors];
  incoming.colors.forEach(c => { if (!colors.some(x => x.id === c.id)) colors.push(c); });
  const tagColors = {...current.tagColors};
  Object.entries(incoming.tagColors).forEach(([k, id]) => { if (!tagColors[k]) tagColors[k] = id; });
  return {...current, items:[...map.values()], colors, tagColors};
}

export function backfillEditedBy(data, name){
  let n = 0;
  data.items.forEach(it => { if (!it.editedBy && it.review !== true){ it.editedBy = name; n++; } });
  return n;
}

// A fresh, empty copy that keeps only the library's name. The old object is left alone, so Undo can put it back.
export function clearLibrary(data){
  return {app:'organiser', version:1, title:data.title, colors:DEFAULT_COLORS.map(c => ({...c})), tagColors:{}, items:[]};
}
