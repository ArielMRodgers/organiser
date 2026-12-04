const $ = s => document.querySelector(s);
const LS_KEY = 'organiser-data-v1';
const FS = 'showOpenFilePicker' in window;
const PICK = [{description:'Organiser data', accept:{'application/json':['.json']}}];

const DEFAULT_COLORS = [
  {id:'black',  name:'Black',  hex:'#1a1a1a'},
  {id:'white',  name:'White',  hex:'#ffffff'},
  {id:'yellow', name:'Yellow', hex:'#f2c200'},
  {id:'green',  name:'Green',  hex:'#2e9e55'},
  {id:'red',    name:'Red',    hex:'#d64040'},
  {id:'blue',   name:'Blue',   hex:'#2f6fd6'}
];
let data = {app:'organiser', version:1, title:'Organiser', items:[], colors:DEFAULT_COLORS.map(c => ({...c})), tagColors:{}};
let sel = new Set(), matchAll = true, query = '', sortBy = 'az';
let fileHandle = null, saveTimer = null, editing = null, pendingImport = null;

/* ---------- small helpers ---------- */
function h(tag, props = {}, ...kids){
  const e = document.createElement(tag);
  for (const [k,v] of Object.entries(props)){
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()){
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(kid));
  }
  return e;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const key = t => t.toLowerCase();
const fmtBytes = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';

function hex2(n){ return Math.max(0, Math.min(255, n | 0)).toString(16).padStart(2, '0'); }
function rgbToHex(r, g, b){ return '#' + hex2(r) + hex2(g) + hex2(b); }
function parseHex(str){
  let t = String(str).trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(t)) t = t.split('').map(c => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(t)) return null;
  return [parseInt(t.slice(0, 2), 16), parseInt(t.slice(2, 4), 16), parseInt(t.slice(4, 6), 16)];
}
function contrast(hex){
  const c = parseHex(hex) || [0, 0, 0];
  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) > 150 ? '#111111' : '#ffffff';
}
const isBuiltIn = id => DEFAULT_COLORS.some(d => d.id === id);
const colorById = id => data.colors.find(c => c.id === id);
function chipStyle(k){
  const c = colorById(data.tagColors[k]);
  return c ? '--c:' + c.hex + ';--ct:' + contrast(c.hex) : null;
}
function tagChip(name, o = {}){
  const st = chipStyle(key(name));
  return h('button', {class:'chip' + (st ? ' coloured' : '') + (o.on ? ' on' : ''), style:st, type:'button', title:o.title, onclick:o.onclick}, name + (o.suffix || ''));
}
function colorOrder(k){ const i = data.colors.findIndex(c => c.id === data.tagColors[k]); return i < 0 ? 999 : i; }
function sortTagsByColour(tags){
  return [...tags].sort((a, b) => colorOrder(key(a)) - colorOrder(key(b)) || a.localeCompare(b, undefined, {sensitivity:'base'}));
}
function normColors(o){
  const obj = o && !Array.isArray(o);
  const colors = DEFAULT_COLORS.map(c => ({...c}));
  (obj && Array.isArray(o.colors) ? o.colors : []).forEach(c => {
    const rgb = c && typeof c.id === 'string' && parseHex(c.hex);
    if (!rgb || colors.some(x => x.id === c.id)) return;
    colors.push({id:c.id, name:String(c.name || 'Colour'), hex:rgbToHex(...rgb)});
  });
  const tagColors = {}, tc = obj && o.tagColors && typeof o.tagColors === 'object' ? o.tagColors : {};
  Object.keys(tc).forEach(k => { if (colors.some(c => c.id === tc[k])) tagColors[k.toLowerCase()] = tc[k]; });
  return {colors, tagColors};
}

function normalize(o){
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
      return {id:String(x.id || uid()), title:String(x.title || 'Untitled'), notes:String(x.notes || ''),
              tags, images:(Array.isArray(x.images) ? x.images.filter(s => typeof s === 'string' && s.startsWith('data:image/')) : []),
              created:x.created || Date.now(), updated:x.updated || Date.now()};
    })
  };
}
function parse(text){ try { return normalize(JSON.parse(text)); } catch(e){ return null; } }

/* ---------- browser storage (automatic backup copy) ---------- */
let backupTimer;
function lsSave(){
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => { idbSet('data', data).catch(() => {}); }, 200);
}
async function backupLoad(){
  try { const d = await idbGet('data'); const n = d && normalize(d); if (n) return n; } catch(e){}
  try { const s = localStorage.getItem(LS_KEY); return s ? parse(s) : null; } catch(e){ return null; }
}

let dbp;
function idb(){
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('organiser', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  }));
}
async function idbGet(k){
  const db = await idb();
  return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
async function idbSet(k, v){
  const db = await idb();
  return new Promise((res, rej) => { const q = db.transaction('kv','readwrite').objectStore('kv').put(v, k); q.onsuccess = () => res(); q.onerror = () => rej(q.error); });
}

/* ---------- saving ---------- */
function setStatus(kind, text, reconnect){
  $('#dot').className = 'dot ' + (kind || '');
  $('#statusText').textContent = text;
  $('#reconnect').hidden = !reconnect;
}
function idleStatus(){
  if (fileHandle) setStatus('ok', 'Saved to ' + fileHandle.name);
  else if (FS) setStatus('warn', 'Not linked to a file. Open or create a data file to save to disk.');
  else setStatus('warn', 'Saved in this browser only. Use Export to keep a copy.');
}
function changed(){
  lsSave(); render();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeFile, 400);
}
async function writeFile(){
  if (!fileHandle) return;
  try {
    const w = await fileHandle.createWritable();
    await w.write(JSON.stringify(data, null, 2));
    await w.close();
    setStatus('ok', 'Saved to ' + fileHandle.name);
  } catch(e){
    setStatus('warn', 'Could not save to ' + fileHandle.name + '. Reconnect the file.', true);
  }
}
async function loadFromHandle(){
  const text = await (await fileHandle.getFile()).text();
  if (text.trim()){
    const incoming = parse(text);
    if (!incoming){ setStatus('warn', fileHandle.name + ' is not valid organiser data.'); return; }
    data = incoming; lsSave(); render();
    setStatus('ok', 'Saved to ' + fileHandle.name);
  } else {
    await writeFile();
  }
}
async function restoreHandle(){
  if (!FS) return;
  try {
    const hd = await idbGet('handle');
    if (!hd) return;
    fileHandle = hd;
    if (await hd.queryPermission({mode:'readwrite'}) === 'granted') await loadFromHandle();
    else setStatus('warn', 'Reconnect to keep saving to ' + hd.name, true);
  } catch(e){}
}
$('#reconnect').onclick = async () => {
  try {
    if (await fileHandle.requestPermission({mode:'readwrite'}) === 'granted') await loadFromHandle();
  } catch(e){ setStatus('warn', 'Could not reconnect. Try Open data file.'); }
};
$('#openFile').onclick = async () => {
  try {
    const [hd] = await showOpenFilePicker({types:PICK});
    const text = await (await hd.getFile()).text();
    let incoming = null;
    if (text.trim()){
      incoming = parse(text);
      if (!incoming){ alert('That file is not valid organiser data.'); return; }
      if (data.items.length && !confirm('Replace the items currently in the app with the contents of ' + hd.name + '?')) return;
    }
    fileHandle = hd;
    try { await idbSet('handle', hd); } catch(e){}
    if (incoming){ data = incoming; lsSave(); render(); setStatus('ok', 'Saved to ' + hd.name); }
    else await writeFile();
  } catch(e){ if (e.name !== 'AbortError') alert('Could not open that file: ' + e.message); }
};
$('#newFile').onclick = async () => {
  try {
    const hd = await showSaveFilePicker({suggestedName:'organiser-data.json', types:PICK});
    fileHandle = hd;
    try { await idbSet('handle', hd); } catch(e){}
    await writeFile();
  } catch(e){ if (e.name !== 'AbortError') alert('Could not create that file: ' + e.message); }
};

/* ---------- export / import ---------- */
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
  const a = h('a', {href:URL.createObjectURL(blob), download:'organiser-data.json'});
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const incoming = parse(await f.text());
  if (!incoming){ alert('That file is not valid organiser data.'); return; }
  pendingImport = incoming;
  $('#importMsg').textContent = incoming.items.length + ' items found in ' + f.name + '. Merge adds them to what you have (newer edits win). Replace swaps everything.';
  $('#importDlg').showModal();
};
$('#impCancel').onclick = () => { pendingImport = null; $('#importDlg').close(); };
$('#impReplace').onclick = () => { data = pendingImport; pendingImport = null; $('#importDlg').close(); sel.clear(); changed(); };
$('#impMerge').onclick = () => {
  const map = new Map(data.items.map(i => [i.id, i]));
  pendingImport.items.forEach(i => { const cur = map.get(i.id); if (!cur || i.updated > cur.updated) map.set(i.id, i); });
  data.items = [...map.values()];
  pendingImport.colors.forEach(c => { if (!colorById(c.id)) data.colors.push(c); });
  Object.entries(pendingImport.tagColors).forEach(([k, id]) => { if (!data.tagColors[k]) data.tagColors[k] = id; });
  pendingImport = null; $('#importDlg').close(); changed();
};

/* ---------- tags ---------- */
function tagList(){
  const m = new Map();
  data.items.forEach(it => it.tags.forEach(t => {
    const k = key(t);
    if (!m.has(k)) m.set(k, {key:k, name:t, count:0});
    m.get(k).count++;
  }));
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric:true, sensitivity:'base'}));
}
function toggle(k){ sel.has(k) ? sel.delete(k) : sel.add(k); render(); }

/* ---------- rendering ---------- */
function visible(){
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const ks = [...sel];
  const r = data.items.filter(it => {
    const have = it.tags.map(key);
    if (ks.length && !(matchAll ? ks.every(k => have.includes(k)) : ks.some(k => have.includes(k)))) return false;
    if (words.length){
      const hay = (it.title + ' ' + it.notes + ' ' + it.tags.join(' ')).toLowerCase();
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  });
  if (sortBy === 'az') r.sort((a, b) => a.title.localeCompare(b.title, undefined, {numeric:true, sensitivity:'base'}));
  else if (sortBy === 'new') r.sort((a, b) => b.updated - a.updated);
  else r.sort((a, b) => a.created - b.created);
  return r;
}
function render(){
  const tags = tagList();
  const valid = new Set(tags.map(t => t.key));
  [...sel].forEach(k => { if (!valid.has(k)) sel.delete(k); });
  const names = Object.fromEntries(tags.map(t => [t.key, t.name]));

  document.title = data.title;
  $('#title').textContent = data.title;
  $('#catCount').textContent = sel.size ? ' (' + sel.size + ' selected)' : '';

  const box = $('#tagList'); box.replaceChildren();
  if (!tags.length) box.append(h('p', {class:'hint'}, 'Tags you add to items will appear here.'));
  const groups = [
    ...data.colors.map(c => ({color:c, tags:tags.filter(t => data.tagColors[t.key] === c.id)})),
    {color:null, tags:tags.filter(t => !colorById(data.tagColors[t.key]))}
  ].filter(g => g.tags.length);
  groups.forEach(g => {
    box.append(h('div', {class:'tagbox'}, g.tags.map(t => {
      const st = chipStyle(t.key);
      return h('button', {class:'tag' + (st ? ' coloured' : '') + (sel.has(t.key) ? ' on' : ''), style:st, type:'button', 'aria-pressed':String(sel.has(t.key)), onclick:() => toggle(t.key)},
        t.name, h('span', {class:'n'}, t.count));
    })));
  });

  const f = $('#filters');
  f.hidden = !sel.size; f.replaceChildren();
  if (sel.size){
    f.append('Showing items with');
    if (sel.size > 1){
      const s = h('select', {'aria-label':'Match mode', onchange:e => { matchAll = e.target.value === 'all'; render(); }},
        h('option', {value:'all'}, 'all of'), h('option', {value:'any'}, 'any of'));
      s.value = matchAll ? 'all' : 'any';
      f.append(s);
    }
    [...sel].forEach(k => f.append(tagChip(names[k], {on:true, title:'Remove filter', suffix:' ×', onclick:() => toggle(k)})));
    f.append(h('button', {class:'btn small', type:'button', onclick:() => { sel.clear(); render(); }}, 'Clear filters'));
  }

  const items = visible();
  const picBytes = data.items.reduce((n, i) => n + i.images.reduce((m, s) => m + s.length, 0), 0);
  $('#count').textContent = data.items.length
    ? items.length + (items.length === 1 ? ' item' : ' items') + (items.length !== data.items.length ? ' of ' + data.items.length : '') + (picBytes ? '. Pictures take up about ' + fmtBytes(picBytes) + '.' : '')
    : '';
  for (const id of [...galCache.keys()]) if (!data.items.some(i => i.id === id)) galCache.delete(id);
  const list = $('#list'); list.replaceChildren();
  if (!data.items.length){
    list.append(h('div', {class:'empty'}, 'Nothing here yet. Choose Add item to create your first one.'));
  } else if (!items.length){
    list.append(h('div', {class:'empty'}, 'No items match these filters. Clear a filter or change the search.'));
  }
  items.forEach(it => list.append(
    h('article', {class:'card'},
      h('h3', {}, it.title, h('button', {class:'btn small', type:'button', onclick:() => openEdit(it)}, 'Edit')),
      gallery(it),
      it.notes ? h('div', {class:'notes'}, it.notes) : null,
      h('div', {class:'chips'}, sortTagsByColour(it.tags).map(t => tagChip(t, {on:sel.has(key(t)), onclick:() => toggle(key(t))}))))));
}

/* ---------- pictures ---------- */
const IMG_MAX_BYTES = 150 * 1024;
function viaImg(file){
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { URL.revokeObjectURL(u); res(im); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('decode')); };
    im.src = u;
  });
}
function loadBitmap(file){
  return window.createImageBitmap ? createImageBitmap(file).catch(() => viaImg(file)) : viaImg(file);
}
const toBlob = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function shrink(file){
  const bmp = await loadBitmap(file);
  const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight;
  let scale = Math.min(1, 1600 / Math.max(w0, h0)), blob = null;
  for (let pass = 0; pass < 8; pass++){
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * scale));
    c.height = Math.max(1, Math.round(h0 * scale));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    for (let q = 0.85; q >= 0.44; q -= 0.1){
      blob = await toBlob(c, q);
      if (blob && blob.size <= IMG_MAX_BYTES){ if (bmp.close) bmp.close(); return blobToDataUrl(blob); }
    }
    scale *= 0.8;
  }
  if (bmp.close) bmp.close();
  if (!blob) throw new Error('encode');
  return blobToDataUrl(blob);
}

const galCache = new Map();
function gallery(it){
  if (!it.images.length) return null;
  const sig = it.images.map(s => s.length + s.slice(-16)).join('|');
  const hit = galCache.get(it.id);
  if (hit && hit.sig === sig) return hit.node;
  const node = h('div', {class:'gallery', role:'list', 'aria-label':'Pictures'},
    it.images.map((src, i) => h('button', {class:'thumb', type:'button', role:'listitem', 'aria-label':'Open picture ' + (i + 1) + ' of ' + it.images.length, onclick:() => openLightbox(it.id, i)},
      h('img', {src, alt:it.title + ', picture ' + (i + 1), decoding:'async', loading:'lazy'}))));
  galCache.set(it.id, {sig, node});
  return node;
}

let lb = {id:null, i:0};
function lbShow(){
  const it = data.items.find(x => x.id === lb.id);
  if (!it || !it.images.length){ $('#lightbox').close(); return; }
  lb.i = (lb.i + it.images.length) % it.images.length;
  $('#lbImg').src = it.images[lb.i];
  $('#lbImg').alt = it.title + ', picture ' + (lb.i + 1);
  $('#lbCount').textContent = it.title + (it.images.length > 1 ? ' (' + (lb.i + 1) + ' of ' + it.images.length + ')' : '');
  $('#lbPrev').hidden = $('#lbNext').hidden = it.images.length < 2;
}
function openLightbox(id, i){ lb = {id, i}; $('#lightbox').showModal(); lbShow(); }
$('#lbPrev').onclick = () => { lb.i--; lbShow(); };
$('#lbNext').onclick = () => { lb.i++; lbShow(); };
$('#lbClose').onclick = () => $('#lightbox').close();
$('#lightbox').addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft'){ lb.i--; lbShow(); }
  else if (e.key === 'ArrowRight'){ lb.i++; lbShow(); }
});
let swipeX = null;
$('#lbStage').addEventListener('touchstart', e => { swipeX = e.touches[0].clientX; }, {passive:true});
$('#lbStage').addEventListener('touchend', e => {
  if (swipeX == null) return;
  const dx = e.changedTouches[0].clientX - swipeX; swipeX = null;
  if (Math.abs(dx) > 50){ lb.i += dx < 0 ? 1 : -1; lbShow(); }
});
$('#lbStage').addEventListener('click', e => { if (e.target === e.currentTarget) $('#lightbox').close(); });

function renderEditPics(){
  const c = $('#editPics'); c.replaceChildren();
  editing.images.forEach((src, i) => c.append(
    h('div', {class:'ethumb'},
      h('img', {src, alt:'Picture ' + (i + 1)}),
      h('button', {class:'rm', type:'button', 'aria-label':'Remove picture ' + (i + 1), onclick:() => { editing.images.splice(i, 1); renderEditPics(); }}, '\u00d7'))));
  const n = editing.images.length;
  $('#picMsg').textContent = n ? n + (n === 1 ? ' picture, about ' : ' pictures, about ') + fmtBytes(editing.images.reduce((a, s) => a + s.length, 0)) + ' in the data file.' : '';
}
$('#addPics').onclick = () => $('#picFile').click();
$('#picFile').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length || !editing) return;
  const ed = editing; ed.busy = true;
  const failed = [];
  for (let i = 0; i < files.length; i++){
    if (ed === editing) $('#picMsg').textContent = 'Shrinking picture ' + (i + 1) + ' of ' + files.length + '...';
    try { ed.images.push(await shrink(files[i])); if (ed === editing) renderEditPics(); }
    catch(err){ failed.push(files[i].name); }
  }
  ed.busy = false;
  if (ed === editing){
    renderEditPics();
    if (failed.length) $('#picMsg').textContent = 'Could not read ' + failed.join(', ') + '. ' + $('#picMsg').textContent;
  }
};

/* ---------- add / edit ---------- */
function renderEditTags(){
  const c = $('#editTags'); c.replaceChildren();
  editing.tags.forEach((t, i) => c.append(
    tagChip(t, {title:'Remove tag', suffix:' ×', onclick:() => { editing.tags.splice(i, 1); renderEditTags(); }})));
}
function addTagsFromInput(){
  const raw = $('#fTag').value;
  $('#fTag').value = '';
  const known = Object.fromEntries(tagList().map(t => [t.key, t.name]));
  raw.split(',').map(s => s.trim()).filter(Boolean).forEach(t => {
    if (!editing.tags.some(e => key(e) === key(t))) editing.tags.push(known[key(t)] || t);
  });
  renderEditTags();
}
function openEdit(item, presetTags){
  editing = {id:item ? item.id : null, tags:item ? [...item.tags] : [...(presetTags || [])], images:item ? [...item.images] : [], busy:false};
  $('#editHead').textContent = item ? 'Edit item' : 'New item';
  $('#fTitle').value = item ? item.title : '';
  $('#fNotes').value = item ? item.notes : '';
  $('#fTag').value = '';
  $('#delBtn').hidden = !item;
  $('#againBtn').hidden = !!item;
  $('#tagSuggest').replaceChildren(...tagList().map(t => h('option', {value:t.name})));
  renderEditTags();
  renderEditPics();
  if (!$('#editDlg').open) $('#editDlg').showModal();
  $('#fTitle').focus();
}
function saveEdit(again){
  if (editing.busy){ $('#picMsg').textContent = 'Still shrinking pictures. Save again in a moment.'; return; }
  addTagsFromInput();
  if (!$('#editForm').reportValidity()) return;
  const now = Date.now();
  const title = $('#fTitle').value.trim(), notes = $('#fNotes').value, tags = [...editing.tags], images = [...editing.images];
  if (editing.id){
    Object.assign(data.items.find(i => i.id === editing.id), {title, notes, tags, images, updated:now});
  } else {
    data.items.push({id:uid(), title, notes, tags, images, created:now, updated:now});
  }
  changed();
  if (again) openEdit(null, tags); else $('#editDlg').close();
}
$('#addBtn').onclick = () => { const names = Object.fromEntries(tagList().map(t => [t.key, t.name])); openEdit(null, [...sel].map(k => names[k])); };
$('#editForm').onsubmit = e => { e.preventDefault(); saveEdit(false); };
$('#againBtn').onclick = () => saveEdit(true);
$('#cancelBtn').onclick = () => $('#editDlg').close();
$('#delBtn').onclick = () => {
  if (!confirm('Delete this item? This cannot be undone.')) return;
  data.items = data.items.filter(i => i.id !== editing.id);
  changed(); $('#editDlg').close();
};
$('#fTag').addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ','){ e.preventDefault(); addTagsFromInput(); }
  else if (e.key === 'Backspace' && !$('#fTag').value && editing.tags.length){ editing.tags.pop(); renderEditTags(); }
});
$('#fTag').addEventListener('change', addTagsFromInput);

/* ---------- manage tags ---------- */
function setTagColor(k, id){
  if (id) data.tagColors[k] = id; else delete data.tagColors[k];
  changed(); renderTagMgr();
}
function removeColor(c){
  const n = Object.values(data.tagColors).filter(id => id === c.id).length;
  if (!confirm('Remove the colour "' + c.name + '"?' + (n ? ' ' + n + ' tag(s) will go back to having no colour.' : ''))) return;
  Object.keys(data.tagColors).forEach(k => { if (data.tagColors[k] === c.id) delete data.tagColors[k]; });
  data.colors = data.colors.filter(x => x.id !== c.id);
  changed(); renderTagMgr();
}
function renderColorList(){
  const box = $('#colorList'); box.replaceChildren();
  data.colors.forEach(c => box.append(
    h('span', {class:'cname'}, h('span', {class:'sw', style:'--c:' + c.hex}), c.name,
      isBuiltIn(c.id) ? null : h('button', {class:'rmc', type:'button', title:'Remove colour', 'aria-label':'Remove colour ' + c.name, onclick:() => removeColor(c)}, '\u00d7'))));
}
function renderTagMgr(){
  renderColorList();
  const box = $('#tagMgr'); box.replaceChildren();
  const tags = tagList();
  if (!tags.length) box.append(h('p', {class:'hint'}, 'No tags yet.'));
  tags.forEach(t => {
    const cur = data.tagColors[t.key];
    box.append(
      h('div', {class:'tagrow'},
        h('div', {class:'trline'},
          h('span', {}, t.name + ' (' + t.count + ')'),
          h('span', {class:'row'},
            h('button', {class:'btn small', type:'button', onclick:() => renameTag(t)}, 'Rename'),
            h('button', {class:'btn small danger', type:'button', onclick:() => deleteTag(t)}, 'Delete'))),
        h('div', {class:'swatches', role:'group', 'aria-label':'Colour for ' + t.name},
          h('button', {class:'swbtn' + (colorById(cur) ? '' : ' cur'), type:'button', title:'No colour', 'aria-label':'No colour', 'aria-pressed':String(!colorById(cur)), onclick:() => setTagColor(t.key, null)}, '\u2205'),
          data.colors.map(c => h('button', {class:'swbtn' + (cur === c.id ? ' cur' : ''), style:'--c:' + c.hex, type:'button', title:c.name, 'aria-label':c.name, 'aria-pressed':String(cur === c.id), onclick:() => setTagColor(t.key, c.id)})),
          h('button', {class:'swbtn', type:'button', title:'New colour for this tag', 'aria-label':'New colour for ' + t.name, onclick:() => openColourPicker(c => setTagColor(t.key, c.id))}, '+'))));
  });
}
function renameTag(t){
  const to = (prompt('Rename tag "' + t.name + '" to:', t.name) || '').trim();
  if (!to || to === t.name) return;
  const known = tagList().find(x => x.key === key(to) && x.key !== t.key);
  const final = known ? known.name : to;
  data.items.forEach(it => {
    if (!it.tags.some(x => key(x) === t.key)) return;
    const out = [];
    it.tags.forEach(x => { const v = key(x) === t.key ? final : x; if (!out.some(o => key(o) === key(v))) out.push(v); });
    it.tags = out; it.updated = Date.now();
  });
  sel.delete(t.key);
  const oldColor = data.tagColors[t.key];
  delete data.tagColors[t.key];
  if (oldColor && !data.tagColors[key(final)]) data.tagColors[key(final)] = oldColor;
  changed(); renderTagMgr();
}
function deleteTag(t){
  if (!confirm('Remove the tag "' + t.name + '" from ' + t.count + ' item(s)? The items stay.')) return;
  data.items.forEach(it => { const n = it.tags.filter(x => key(x) !== t.key); if (n.length !== it.tags.length){ it.tags = n; it.updated = Date.now(); } });
  delete data.tagColors[t.key];
  changed(); renderTagMgr();
}
$('#manageTags').onclick = () => { renderTagMgr(); $('#tagsDlg').showModal(); };
$('#newColor').onclick = () => openColourPicker(null);

/* ---------- colour picker ---------- */
const PALETTE = [
  '#000000','#3a3a3a','#6b6b6b','#9e9e9e','#c8c8c8','#e6e6e6','#ffffff','#8b5a2b',
  '#7f1d1d','#b91c1c','#ef4444','#f97316','#f59e0b','#facc15','#fde68a','#fb7185',
  '#14532d','#15803d','#22c55e','#84cc16','#0d9488','#2dd4bf','#a7f3d0','#bef264',
  '#1e3a8a','#1d4ed8','#3b82f6','#0ea5e9','#7dd3fc','#6d28d9','#a855f7','#d8b4fe',
  '#9d174d','#db2777','#f472b6','#fbcfe8','#78350f','#a16207','#d4a373','#ffe4c4'
];
let cp = {r:128, g:128, b:128, done:null};
function cpSync(from){
  const hex = rgbToHex(cp.r, cp.g, cp.b);
  [['R','r'], ['G','g'], ['B','b']].forEach(([L, c]) => {
    if (from !== 'range') $('#cp' + L).value = cp[c];
    if (from !== 'num') $('#cp' + L + 'n').value = cp[c];
  });
  if (from !== 'hex') $('#cpHex').value = hex;
  $('#cpHex').setCustomValidity('');
  $('#cpSwatch').style.background = hex;
  $('#cpChip').setAttribute('style', '--c:' + hex + ';--ct:' + contrast(hex));
}
function cpSet(rgb, from){ cp.r = rgb[0]; cp.g = rgb[1]; cp.b = rgb[2]; cpSync(from); }
function openColourPicker(done){
  cp.done = done;
  const custom = data.colors.filter(c => !isBuiltIn(c.id)).length;
  $('#cpName').value = 'Colour ' + (custom + 1);
  const pal = $('#cpPalette'); pal.replaceChildren();
  PALETTE.forEach(hex => pal.append(h('button', {type:'button', style:'--c:' + hex, title:hex, 'aria-label':'Use ' + hex, onclick:() => cpSet(parseHex(hex))})));
  cpSet([47, 111, 214]);
  $('#colorDlg').showModal();
  $('#cpName').select();
}
[['R','r'], ['G','g'], ['B','b']].forEach(([L, c]) => {
  $('#cp' + L).addEventListener('input', e => { cp[c] = +e.target.value; cpSync('range'); });
  $('#cp' + L + 'n').addEventListener('input', e => {
    const v = Math.max(0, Math.min(255, Math.round(+e.target.value || 0)));
    cp[c] = v; cpSync('num');
  });
});
$('#cpHex').addEventListener('input', e => { const rgb = parseHex(e.target.value); if (rgb) cpSet(rgb, 'hex'); });
$('#cpCancel').onclick = () => $('#colorDlg').close();
$('#colorForm').onsubmit = e => {
  e.preventDefault();
  const rgb = parseHex($('#cpHex').value);
  if (!rgb){ $('#cpHex').setCustomValidity('Enter a hex colour such as #2f6fd6'); $('#cpHex').reportValidity(); return; }
  if (!$('#colorForm').reportValidity()) return;
  const col = {id:'c_' + uid(), name:$('#cpName').value.trim(), hex:rgbToHex(...rgb)};
  data.colors.push(col);
  changed(); renderTagMgr();
  $('#colorDlg').close();
  if (cp.done) cp.done(col);
};
$('#tagsDone').onclick = () => $('#tagsDlg').close();

/* ---------- misc controls ---------- */
$('#search').oninput = e => { query = e.target.value; render(); };
$('#sort').onchange = e => { sortBy = e.target.value; render(); };
$('#catToggle').onclick = () => $('#side').classList.toggle('open');
$('#title').onclick = () => {
  const t = (prompt('Name for this organiser:', data.title) || '').trim();
  if (t){ data.title = t; changed(); }
};

/* ---------- start ---------- */
if (FS){ $('#openFile').hidden = false; $('#newFile').hidden = false; }
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch(e){}
(async () => {
  data = (await backupLoad()) || data;
  render();
  idleStatus();
  await restoreHandle();
})();
