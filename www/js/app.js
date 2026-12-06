import {DEFAULT_COLORS, uid, key, rgbToHex, parseHex, parse, editColour, moveColour, clearLibrary} from './data.js';
import {formatDate, splitParagraphs, splitBlocks} from './text.js';
import {loadSettings, saveName} from './settings.js';
import {createSaver} from './storage.js';
import {titleError, findDuplicateTitles, liveItems} from './titles.js';
import {importInto, importForReview, selectionBackup, taggedItems} from './transfer.js';
import {matchFor, planApproveAll, approve, approveAll, renamePileTag, addToPile} from './review.js';
import {tagColourMap, cleanIncoming} from './transfer.js';
import {rankMatches} from './search.js';
import {TUTORIAL, tutorialDue, markTutorialSeen, restartTutorial} from './tutorial.js';
import {activeRefusals, isRefused, addRefusal, removeRefusal} from './refuse.js';
import {deviceIdentity} from './share/crypto.js';
import {createShareSession} from './share/session.js';
import {APP_VERSION} from './version.js';
import {initPlatform} from './platform.js';
import {THEME_PALETTE, themeVars, contrast as contrastRatio, loadTheme, saveTheme} from './theme.js';
const $ = s => document.querySelector(s);
// The back button closes the dialog opened last, whatever its place in the page.
for (const fn of ['show', 'showModal']){
  const orig = HTMLDialogElement.prototype[fn];
  HTMLDialogElement.prototype[fn] = function(){ this.dataset.openedAt = performance.now(); return orig.call(this); };
}
applyTheme(loadTheme());
const platform = await initPlatform();

let data = {app:'organiser', version:1, title:'Organiser', items:[], colors:DEFAULT_COLORS.map(c => ({...c})), tagColors:{}};
let sel = new Set(), matchAll = true, query = '', sortBy = 'az';
let editing = null, pendingImport = null;

// Load before any handler is wired: an edit made against the empty default would otherwise be saved over the real library.
let loaded = null, loadError = null;
try { loaded = await platform.store.load(); } catch(e){ loadError = e; }
let firstRun = !loaded && !loadError;
if (loaded) data = loaded.data;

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
const fmtBytes = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';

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

// Electron has no window.prompt(), so all platforms use this dialog.
function askText(label, value){
  const dlg = $('#textDlg'), input = $('#textInput');
  $('#textLabel').textContent = label;
  input.value = value;
  dlg.returnValue = '';
  dlg.showModal();
  input.select();
  return new Promise(res => dlg.addEventListener('close', () => res(dlg.returnValue === 'ok' ? input.value.trim() : null), {once:true}));
}
$('#textCancel').onclick = () => $('#textDlg').close('cancel');

/* ---------- saving ---------- */
const saver = createSaver(platform.store);
function setStatus(kind, text, why){
  $('#dot').className = 'dot ' + (kind || '');
  $('#dot').title = text;
  $('#dot').setAttribute('aria-label', text);
  document.body.classList.toggle('unsaved', !!why);
  $('#unsaved').hidden = !why;
  $('#unsavedWhy').textContent = why || '';
  if (!why) $('#unsavedWhy').hidden = true;
}
$('#unsavedBtn').onclick = () => { $('#unsavedWhy').hidden = !$('#unsavedWhy').hidden; };
saver.onStatus((state, err) => {
  if (state === 'saved') setStatus('ok', 'All changes saved');
  else if (state === 'error') setStatus('bad', 'Changes not saved', "Couldn't save: " + (err && err.message || 'unknown error') + '. It tries again on your next change.');
});
// The header stays at the top while the notes scroll; the PC's tags panel sits just below it, whatever its height.
new ResizeObserver(() => document.documentElement.style.setProperty('--headh', $('header').offsetHeight + 'px')).observe($('header'));

function changed(){
  // Never overwrite a library that exists but could not be read.
  if (!loadError) saver.schedule(data);
  render();
}
platform.onPause(() => saver.flush());

/* ---------- export / import ---------- */
let toastTimer = null;
function notify(text, action){
  clearTimeout(toastTimer);
  $('#toastText').textContent = text;
  $('#toastAct').hidden = !action;
  if (action){ $('#toastAct').textContent = action.label; $('#toastAct').onclick = () => { $('#toast').hidden = true; action.run(); }; }
  $('#toast').hidden = false;
  if (!action) toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 5000);
}
$('#toastClose').onclick = () => { $('#toast').hidden = true; };

let importMode = 'library', importName = '';
const notes = n => n + (n === 1 ? ' note' : ' notes');
const pickImport = m => { importMode = m; $('#ioDlg').close(); $('#importFile').click(); };
$('#menuIo').onclick = () => { $('#menuDlg').close(); $('#ioDlg').showModal(); };
$('#ioCancel').onclick = () => $('#ioDlg').close();
$('#ioImport').onclick = () => pickImport('library');
$('#ioReview').onclick = () => pickImport('review');
$('#ioExport').onclick = () => {
  $('#ioDlg').close();
  if (mode === 'share'){ notify('Stop sharing first.'); return; }
  setMode('export');
};
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const incoming = parse(await f.text());
  if (!incoming){ alert('That file is not valid organiser data.'); return; }
  importName = f.name;
  if (importMode === 'review'){
    const r = await importForReview(data, incoming, f.name);
    changed();
    notify(notes(r.added + r.replaced) + ' added to Notes to review' + (r.identical ? '. Skipped ' + notes(r.identical) + ' you already have.' : '.'));
    return;
  }
  pendingImport = incoming;
  $('#importMsg').textContent = incoming.items.length + ' items found in ' + f.name + '. Merge adds them to what you have (newer edits win). Replace swaps everything.';
  $('#importDlg').showModal();
};
$('#impCancel').onclick = () => { pendingImport = null; $('#importDlg').close(); };
async function finishImport(mode){
  const r = await importInto(data, pendingImport, mode, importName);
  data = r.data; pendingImport = null; $('#importDlg').close();
  if (mode === 'replace') sel.clear();
  changed(); showDuplicates();
  if (r.toReview) notify(notes(r.toReview) + ' with titles you already use went to Notes to review.');
}
$('#impReplace').onclick = () => finishImport('replace');
$('#impMerge').onclick = () => finishImport('merge');

/* ---------- export mode ---------- */
let mode = null, picked = new Set();
function setMode(m){
  mode = m;
  if (m === 'export') picked = new Set();
  $('#exportBar').hidden = m !== 'export';
  render();
}
$('#exportAll').onclick = () => { liveItems(data).forEach(i => picked.add(i.id)); render(); };
$('#exportCancel').onclick = () => setMode(null);
$('#exportSave').onclick = () => {
  if (!picked.size){ notify('Pick some notes first.'); return; }
  platform.exportBackup(selectionBackup(data, picked)).then(() => setMode(null), e => alert('Could not export: ' + e.message));
};
function renderModeBits(){
  if (mode === 'share'){
    // Whatever the list shows (tags and Filter together), so no filter means the whole library.
    const n = shownItems().length, ready = anyNominated();
    $('#shareAll').textContent = 'Share all ' + n + (n === 1 ? ' result' : ' results');
    $('#shareAll').disabled = !ready || !n;
    $('#shareAllHint').textContent = ready ? '' : 'Pick someone above to share with';
    $('#sideActs').replaceChildren();
  } else if (mode === 'export'){
    $('#exportCount').textContent = picked.size + (picked.size === 1 ? ' note selected' : ' notes selected');
    const showing = taggedItems(data, sel, matchAll);
    $('#sideActs').replaceChildren(h('button', {class:'btn small', type:'button', onclick:() => { showing.forEach(i => picked.add(i.id)); render(); }}, 'Add all showing (' + showing.length + ')'));
  } else $('#sideActs').replaceChildren();
}

/* ---------- tags ---------- */
function tagList(){
  const m = new Map();
  liveItems(data).forEach(it => it.tags.forEach(t => {
    const k = key(t);
    if (!m.has(k)) m.set(k, {key:k, name:t, count:0});
    m.get(k).count++;
  }));
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric:true, sensitivity:'base'}));
}
function toggle(k){ sel.has(k) ? sel.delete(k) : sel.add(k); render(); }

/* ---------- rendering ---------- */
const shownItems = () => { const g = ranked(); return [...g.strong, ...g.weak]; };
function ranked(){
  const r = taggedItems(data, sel, matchAll);
  if (sortBy === 'az') r.sort((a, b) => a.title.localeCompare(b.title, undefined, {numeric:true, sensitivity:'base'}));
  else if (sortBy === 'new') r.sort((a, b) => b.updated - a.updated);
  else r.sort((a, b) => a.created - b.created);
  return rankMatches(r, query);
}
function render(){
  const tags = tagList();
  const valid = new Set(tags.map(t => t.key));
  [...sel].forEach(k => { if (!valid.has(k)) sel.delete(k); });
  const names = Object.fromEntries(tags.map(t => [t.key, t.name]));

  document.title = data.title;
  $('#title').textContent = data.title;
  $('#catCount').textContent = sel.size ? '(' + sel.size + ')' : '';

  const box = $('#tagList'); box.replaceChildren();
  if (!tags.length) box.append(h('p', {class:'hint'}, 'Tags you add to items will appear here.'));
  const colourGroups = [
    ...data.colors.map(c => ({color:c, tags:tags.filter(t => data.tagColors[t.key] === c.id)})),
    {color:null, tags:tags.filter(t => !colorById(data.tagColors[t.key]))}
  ].filter(g => g.tags.length);
  colourGroups.forEach(g => {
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

  const groups = ranked(), items = [...groups.strong, ...groups.weak];
  const live = liveItems(data);
  $('#count').textContent = query || sel.size ? items.length + ' of ' + live.length + (live.length === 1 ? ' item' : ' items') : '';
  renderModeBits();
  renderReviewCount();
  for (const id of [...galCache.keys()]) if (!data.items.some(i => i.id === id)) galCache.delete(id);
  const list = $('#list'); list.replaceChildren();
  if (!live.length){
    list.append(firstRun
      ? h('div', {class:'empty'}, h('p', {}, 'Welcome. Bring in your existing notes to get started.'),
          h('button', {class:'btn primary', type:'button', onclick:() => $('#importFile').click()}, 'Import existing data'))
      : h('div', {class:'empty'}, 'Nothing here yet. Choose Add item to create your first one.'));
  } else if (!items.length){
    list.append(h('div', {class:'empty'}, 'No items match these filters. Clear a filter or change the search.'));
  }
  const firstWeak = groups.strong.length ? groups.weak[0] : null;
  items.forEach(it => list.append(
    it === firstWeak ? h('div', {class:'divider', role:'separator'}, 'Other matches') : '',
    h('article', {class:'card'},
      h('h3', {}, h('span', {class:'ttl', onclick:() => openRead(it)}, it.title),
        mode === 'share' && anyNominated() ? h('button', {class:'pick shareit', type:'button', 'aria-label':'Send this note', title:'Send this note',
          onclick:() => sendNotes([it])}, '\u2197') : null,
        mode === 'export' ? h('button', {class:'pick', type:'button', 'aria-pressed':String(picked.has(it.id)), 'aria-label':'Include in export', title:'Include in export',
          onclick:() => { picked.has(it.id) ? picked.delete(it.id) : picked.add(it.id); render(); }}, picked.has(it.id) ? '\u2713' : '+') : null,
        h('button', {class:'pencil', type:'button', 'aria-label':'Edit', title:'Edit', onclick:() => openEdit(it)}, pencil())),
      it.tags.length ? h('div', {class:'chips thin'}, sortTagsByColour(it.tags).map(t => tagChip(t, {on:sel.has(key(t)), onclick:() => toggle(key(t))}))) : null,
      gallery(it),
      it.notes.trim() ? h('div', {class:'notes', onclick:() => openRead(it)}, splitBlocks(it.notes).map(p => h('p', {}, p))) : null,
      h('div', {class:'edited'}, editedLine(it)))));
}

function editedLine(it){
  return 'Last edited ' + (it.editedBy ? 'by ' + it.editedBy + ' · ' : '') + formatDate(it.updated);
}
function pencil(){
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '1em'); svg.setAttribute('height', '1em'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M4 20h4L19 9l-4-4L4 16v4z M14 6l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>';
  return svg;
}
let rd = {it:null, i:0, paras:[]};
function openRead(it, reviewing){
  rd = {it, i:0, paras:splitParagraphs(it.notes)};
  $('#readNav').hidden = !!reviewing;
  $('#reviewBar').hidden = $('#reviewInfo').hidden = !reviewing;
  $('#readTitle').textContent = it.title;
  $('#readPics').replaceChildren(...it.images.map((src, i) =>
    h('button', {class:'thumb', type:'button', 'aria-label':'Open picture ' + (i + 1), onclick:() => openLightbox(it.id, i)}, h('img', {src, alt:it.title + ', picture ' + (i + 1)}))));
  $('#readPics').hidden = !it.images.length;
  $('#readText').replaceChildren(...(rd.paras.length
    ? rd.paras.map((p, i) => h('p', {onclick:() => readGo(i)}, p))
    : [h('p', {class:'hint'}, 'No text in this note.')]));
  if (!$('#readDlg').open) $('#readDlg').showModal();
  readGo(0, true);
  if (reviewing) renderReviewBar(it); else awake('read', true);
}
function readGo(i, instant){
  const n = rd.paras.length;
  rd.i = Math.max(0, Math.min(n - 1, i));
  [...$('#readText').children].forEach((p, k) => p.classList.toggle('cur', n > 0 && k === rd.i));
  $('#readPrev').disabled = rd.i <= 0;
  $('#readNext').disabled = rd.i >= n - 1;
  $('#readPos').textContent = n ? (rd.i + 1) + ' of ' + n : '';
  const cur = $('#readText').children[rd.i];
  // The first paragraph scrolls to the top so the pictures above it stay in view.
  if (rd.i === 0) $('#readBody').scrollTo({top:0, behavior:instant ? 'auto' : 'smooth'});
  else if (cur) cur.scrollIntoView({block:'center', behavior:'smooth'});
}
$('#readPrev').onclick = () => readGo(rd.i - 1);
$('#readNext').onclick = () => readGo(rd.i + 1);
$('#readClose').onclick = () => $('#readDlg').close();
$('#readDlg').addEventListener('close', () => awake('read', false));
$('#readDlg').addEventListener('keydown', e => {
  if (e.key === 'ArrowRight' || e.key === 'PageDown'){ e.preventDefault(); readGo(rd.i + 1); }
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp'){ e.preventDefault(); readGo(rd.i - 1); }
});
let readSwipe = null;
$('#readDlg').addEventListener('touchstart', e => { readSwipe = [e.touches[0].clientX, e.touches[0].clientY]; }, {passive:true});
$('#readDlg').addEventListener('touchend', e => {
  if (!readSwipe) return;
  const dx = e.changedTouches[0].clientX - readSwipe[0], dy = e.changedTouches[0].clientY - readSwipe[1];
  readSwipe = null;
  // Only clearly sideways swipes step, so scrolling a long paragraph never skips.
  if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) readGo(rd.i + (dx < 0 ? 1 : -1));
});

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
if (platform.desktop) $('#takePhoto').hidden = true;
$('#takePhoto').onclick = () => $('#camFile').click();
$('#picFile').onchange = $('#camFile').onchange = async e => {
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
  $('#titleErr').hidden = true;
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
  const own = editing.id && data.items.find(i => i.id === editing.id);
  // A note under review may share a title on purpose; that is settled when it is approved.
  const clash = own && own.review ? null : titleError(data.items, $('#fTitle').value, editing.id || null);
  $('#titleErr').textContent = clash || '';
  $('#titleErr').hidden = !clash;
  if (clash){ $('#fTitle').focus(); return; }
  const now = Date.now();
  const title = $('#fTitle').value.trim(), notes = $('#fNotes').value, tags = [...editing.tags], images = [...editing.images];
  const name = loadSettings().name.trim();
  let item;
  if (editing.id){
    item = Object.assign(data.items.find(i => i.id === editing.id), {title, notes, tags, images, updated:now});
  } else {
    item = {id:uid(), title, notes, tags, images, created:now, updated:now};
    data.items.push(item);
  }
  if (name) item.editedBy = name; else delete item.editedBy;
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
    h('span', {class:'cname'},
      h('button', {class:'cedit', type:'button', title:'Change or move ' + c.name, 'aria-label':'Change or move colour ' + c.name, onclick:() => openColourPicker(null, c)},
        h('span', {class:'sw', style:'--c:' + c.hex}), c.name),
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
async function renameTag(t){
  const to = await askText('Rename tag "' + t.name + '" to:', t.name);
  if (!to || to === t.name) return;
  const known = tagList().find(x => x.key === key(to) && x.key !== t.key);
  const final = known ? known.name : to;
  liveItems(data).forEach(it => {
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
  liveItems(data).forEach(it => { const n = it.tags.filter(x => key(x) !== t.key); if (n.length !== it.tags.length){ it.tags = n; it.updated = Date.now(); } });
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
let cp = {r:128, g:128, b:128, done:null, edit:null};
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
function cpPlace(){
  const i = data.colors.findIndex(c => c.id === cp.edit);
  $('#cpPlace').textContent = (i + 1) + ' of ' + data.colors.length;
  $('#cpEarlier').disabled = i <= 0;
  $('#cpLater').disabled = i >= data.colors.length - 1;
}
// editing: an existing colour to change in place (every tag using it follows); otherwise a new colour is added.
function openColourPicker(done, editing){
  cp.done = done;
  cp.edit = editing ? editing.id : null;
  $('#cpTitle').textContent = editing ? 'Change colour' : 'New colour';
  $('#cpSave').textContent = editing ? 'Save' : 'Add colour';
  $('#cpMove').hidden = !editing;
  const custom = data.colors.filter(c => !isBuiltIn(c.id)).length;
  $('#cpName').value = editing ? editing.name : 'Colour ' + (custom + 1);
  const pal = $('#cpPalette'); pal.replaceChildren();
  PALETTE.forEach(hex => pal.append(h('button', {type:'button', style:'--c:' + hex, title:hex, 'aria-label':'Use ' + hex, onclick:() => cpSet(parseHex(hex))})));
  cpSet(editing ? parseHex(editing.hex) : [47, 111, 214]);
  if (editing) cpPlace();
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
// Moving takes effect at once, so the tag list behind the picker can be watched re-ordering.
const cpMoveBy = by => { moveColour(data, cp.edit, by); changed(); renderTagMgr(); cpPlace(); };
$('#cpEarlier').onclick = () => cpMoveBy(-1);
$('#cpLater').onclick = () => cpMoveBy(1);
$('#colorForm').onsubmit = e => {
  e.preventDefault();
  const rgb = parseHex($('#cpHex').value);
  if (!rgb){ $('#cpHex').setCustomValidity('Enter a hex colour such as #2f6fd6'); $('#cpHex').reportValidity(); return; }
  if (!$('#colorForm').reportValidity()) return;
  if (cp.edit){
    editColour(data, cp.edit, {name:$('#cpName').value, hex:rgbToHex(...rgb)});
    changed(); renderTagMgr();
    $('#colorDlg').close();
    return;
  }
  const col = {id:'c_' + uid(), name:$('#cpName').value.trim(), hex:rgbToHex(...rgb)};
  data.colors.push(col);
  changed(); renderTagMgr();
  $('#colorDlg').close();
  if (cp.done) cp.done(col);
};
$('#tagsDone').onclick = () => $('#tagsDlg').close();

/* ---------- misc controls ---------- */
$('#search').oninput = e => { query = e.target.value; render(); };
$('#catToggle').onclick = () => $('#side').classList.add('open');
$('#sideDone').onclick = () => $('#side').classList.remove('open');
$('#title').onclick = async () => {
  const t = await askText('Name for this organiser:', data.title);
  if (t){ data.title = t; changed(); }
};

/* ---------- menu and settings ---------- */
$('#menuBtn').onclick = () => {
  const r = $('#menuBtn').getBoundingClientRect(), d = $('#menuDlg');
  d.style.top = (r.bottom + 6) + 'px';
  d.style.left = 'auto';
  d.style.right = Math.max(8, innerWidth - r.right) + 'px';
  document.querySelectorAll('#sortItems button').forEach(b => b.setAttribute('aria-checked', b.dataset.sort === sortBy));
  d.showModal();
};
$('#menuDlg').addEventListener('click', e => { if (e.target === e.currentTarget) $('#menuDlg').close(); });
$('#sortItems').onclick = e => {
  const b = e.target.closest('button[data-sort]');
  if (!b) return;
  sortBy = b.dataset.sort;
  $('#menuDlg').close();
  render();
};
$('#menuSettings').onclick = () => { $('#menuDlg').close(); openSettings(); };
function openSettings(){
  $('#setHint').hidden = true;
  $('#setName').value = loadSettings().name;
  const live = liveItems(data), picBytes = live.reduce((n, i) => n + i.images.reduce((m, s) => m + s.length, 0), 0);
  $('#setPics').textContent = live.length + (live.length === 1 ? ' note' : ' notes') + (picBytes ? '. Pictures take up about ' + fmtBytes(picBytes) + '.' : '.');
  $('#settingsDlg').showModal();
}
$('#setCancel').onclick = () => $('#settingsDlg').close();

function showDuplicates(){
  const groups = findDuplicateTitles(data.items), box = $('#dupNotice');
  box.hidden = !groups.length;
  if (!groups.length) return;
  box.replaceChildren(h('strong', {}, 'Notes with the same title:'),
    ...groups.map(g => h('div', {}, g.map(t => '"' + t + '"').join(' / '))),
    h('p', {class:'hint'}, 'Titles must be unique now. Rename these when you can.'),
    h('button', {class:'btn small', type:'button', onclick:() => { box.hidden = true; }}, 'Dismiss'));
}

/* ---------- review ---------- */
const pile = () => data.items.filter(i => i.review === true);
function renderReviewCount(){
  const n = pile().length;
  $('#menuReview').hidden = !n;
  $('#menuReview').textContent = 'Notes to review (' + n + ')';
  $('#menuBadge').hidden = !n;
  $('#menuBadge').textContent = n;
}
function colourNotice(cols, from){
  if (!cols.length) return;
  const seen = [...new Map(cols.map(c => [c.hex, c])).values()];
  notify('New colour' + (seen.length > 1 ? 's' : '') + ' added: ' + seen.map(c => c.name).join(', ') + (from ? ' (from ' + from + ')' : ''),
    {label:'Manage tags', run:() => { renderTagMgr(); $('#tagsDlg').showModal(); }});
}
function renderReviewList(){
  const list = $('#reviewList'), items = pile();
  if (!items.length){ $('#reviewDlg').close(); return; }
  list.replaceChildren(...items.map(p => {
    const m = matchFor(data, p), first = splitBlocks(p.notes)[0] || '';
    return h('article', {class:'card reviewcard', onclick:() => openRead(p, true)},
      h('h3', {}, h('span', {class:'ttl'}, p.title)),
      p.tags.length ? h('div', {class:'chips thin'}, p.tags.map(t => tagChip(t, {}))) : null,
      first ? h('div', {class:'notes'}, h('p', {}, first)) : null,
      m.target ? h('p', {class:'matchline'}, 'You already have a note called "' + m.target.title + '"') : null,
      h('div', {class:'edited'}, 'From ' + (p.from || 'unknown') + ' \u00b7 ' + formatDate(p.updated)));
  }));
}
function openReview(){
  renderReviewList();
  if (pile().length) $('#reviewDlg').showModal();
}
function afterApprove(res, from){
  $('#readDlg').close();
  changed();
  renderReviewCount();
  colourNotice(res.newColours, from);
  renderReviewList();
}
function renderReviewBar(p){
  const m = matchFor(data, p), name = loadSettings().name.trim();
  const isNew = t => !liveItems(data).some(i => i.tags.some(x => key(x) === key(t))) && !data.tagColors[key(t)];
  const info = [h('div', {class:'chips thin'}, p.tags.map(t => tagChip(t + (isNew(t) ? ' (new)' : ''),
    {title:isNew(t) ? 'Rename this new tag' : '', onclick:isNew(t) ? () => renameNewTag(p, t) : null})))];
  info.push(h('p', {class:'hint'}, 'From ' + (p.from || 'unknown')));
  if (m.target){
    info.push(h('p', {class:'matchline'}, 'You already have a note called "' + m.target.title + '"'));
    if (m.newer) info.push(h('p', {class:'matchline warn'}, 'Yours is newer (edited ' + formatDate(m.target.updated) + ')'));
    if (m.clash) info.push(h('p', {class:'matchline warn'}, 'It also has the same title as "' + m.clash.title + '". Rename it first, or edit its title.'));
    info.push(h('button', {class:'btn small', type:'button', onclick:() => openMine(m.target)}, 'View mine'));
  }
  $('#reviewInfo').replaceChildren(...info);
  const act = (label, cls, run) => h('button', {class:'btn ' + cls, type:'button', onclick:run}, label);
  const del = act('Delete', 'danger', () => { data.items.splice(data.items.indexOf(p), 1); afterApprove({newColours:[]}); });
  const ed = act('Edit', '', () => {
    openEdit(p);
    $('#editDlg').addEventListener('close', () => { if (data.items.includes(p)) openRead(p, true); else afterApprove({newColours:[]}); }, {once:true});
  });
  const run = opts => { try { afterApprove(approve(data, p, {editorName:name, edited:false, ...opts}), p.from); } catch(e){ notify(e.message); } };
  const rename = act('Rename', '', async () => { const t = await askText('New title for this note:', p.title); if (t) run({mode:'rename', newTitle:t}); });
  const buttons = m.target
    ? [del, ed, rename, act('Replace mine', 'primary', () => m.clash ? notify('Rename it first: it also matches "' + m.clash.title + '".') : run({mode:'replace'}))]
    : [del, ed, act('Approve', 'primary', () => run({mode:'new'}))];
  $('#reviewBar').replaceChildren(...buttons);
}
async function renameNewTag(p, t){
  const to = await askText('Rename the tag "' + t + '" to:', t);
  if (!to || to === t) return;
  const others = pile().some(o => o !== p && o.tags.some(x => key(x) === key(t)));
  const all = others && confirm('Rename "' + t + '" on all notes to review? Cancel renames it on this note only.');
  renamePileTag(data, p, t, to, all);
  changed();
  openRead(p, true);
}
function openMine(it){
  $('#mineTitle').textContent = it.title;
  $('#mineText').replaceChildren(...(splitBlocks(it.notes).map(t => h('p', {}, t))));
  $('#mineDlg').showModal();
}
$('#mineClose').onclick = () => $('#mineDlg').close();
let tutPage = 0;
function showTutorial(i){
  tutPage = i;
  const p = TUTORIAL[i], last = i === TUTORIAL.length - 1;
  $('#tutStep').textContent = (i + 1) + ' of ' + TUTORIAL.length;
  $('#tutTitle').textContent = p.title;
  $('#tutText').textContent = p.text;
  $('#tutPrev').disabled = !i;
  $('#tutNext').textContent = last ? 'Done' : 'Next';
  if (!$('#tutDlg').open) $('#tutDlg').showModal();
}
const endTutorial = () => { markTutorialSeen(); $('#tutDlg').close(); };
$('#tutPrev').onclick = () => showTutorial(Math.max(0, tutPage - 1));
$('#tutNext').onclick = () => tutPage < TUTORIAL.length - 1 ? showTutorial(tutPage + 1) : endTutorial();
$('#tutSkip').onclick = endTutorial;
// However it closes (Skip, Done, Escape, the phone's back button) it counts as seen.
$('#tutDlg').addEventListener('close', () => markTutorialSeen());
$('#menuClear').onclick = () => {
  $('#menuDlg').close();
  const notesN = liveItems(data).length, pileN = data.items.length - notesN;
  $('#clearMsg').textContent = 'This removes all ' + notes(notesN) + (pileN ? ' and ' + notes(pileN) + ' waiting for review' : '') +
    ', and the tag colours. The library keeps its name.';
  $('#clearDlg').showModal();
};
$('#clearNo').onclick = () => $('#clearDlg').close();
$('#clearExport').onclick = () => platform.exportBackup(data).catch(e => alert('Could not export: ' + e.message));
// Goes through the normal save, so the previous library becomes library.bak.json; Undo restores it while the app is open.
$('#clearYes').onclick = () => {
  const before = data, wasFirst = firstRun;
  $('#clearDlg').close();
  data = clearLibrary(data);
  firstRun = true; sel.clear();
  changed();
  notify('Library cleared.', {label:'Undo', run:() => { data = before; firstRun = wasFirst; changed(); }});
};
$('#menuShareApp').onclick = async () => {
  $('#menuDlg').close();
  try {
    const r = await platform.shareLink(APP_LINK_TEXT, RELEASES);
    if (r === 'copied') notify('Link copied. Paste it into an email or message.');
  } catch(e){ notify('Could not share the link: ' + e.message); }
};
$('#menuTutorial').onclick = () => { $('#menuDlg').close(); restartTutorial(); showTutorial(0); };
if (tutorialDue()) showTutorial(0);

$('#menuReview').onclick = () => { $('#menuDlg').close(); openReview(); };
$('#reviewClose').onclick = () => $('#reviewDlg').close();
$('#reviewDelAll').onclick = () => {
  if (!confirm('Delete all ' + pile().length + ' notes waiting for review? This cannot be undone.')) return;
  data.items = data.items.filter(i => i.review !== true);
  changed(); renderReviewCount(); $('#reviewDlg').close();
};
$('#reviewAll').onclick = () => {
  const plan = planApproveAll(data);
  if (plan.stop){ alert(plan.stop); return; }
  if (!plan.overwrites.length){ doApproveAll(); return; }
  $('#overList').replaceChildren(...plan.overwrites.map(o => h('li', {}, o.title + (o.newer ? ' (yours is newer)' : ''))));
  $('#overDlg').showModal();
};
function doApproveAll(){
  const res = approveAll(data, loadSettings().name.trim());
  $('#overDlg').close();
  afterApprove(res);
}
$('#overCancel').onclick = () => $('#overDlg').close();
$('#overGo').onclick = doApproveAll;

/* ---------- keeping the screen on ---------- */
const awakeFor = new Set();
// Read and sharing both keep the screen on; it may only sleep once neither needs it.
function awake(reason, on){
  const before = awakeFor.size > 0;
  on ? awakeFor.add(reason) : awakeFor.delete(reason);
  if ((awakeFor.size > 0) !== before) platform.keepAwake(awakeFor.size > 0);
}

/* ---------- sharing ---------- */
const RELEASES = 'https://github.com/ArielMRodgers/organiser/releases';
const APP_LINK_TEXT = 'Organiser: a notes app for Android and Windows that shares notes with people nearby. Download it here:';
const LINK_TEXT = {'nearby-wifi':'Nearby (Wi-Fi)', nearby:'Nearby (Bluetooth)', lan:'Wi-Fi', ble:'Bluetooth'};
let session = null, offerQueue = [];
const REFUSED_KEY = 'organiser-refused', INVISIBLE_KEY = 'organiser-invisible';
const loadRefused = () => { try { return JSON.parse(localStorage.getItem(REFUSED_KEY)) || []; } catch { return []; } };
const saveRefused = list => localStorage.setItem(REFUSED_KEY, JSON.stringify(activeRefusals(list, Date.now())));
const bars = new Map();
const anyNominated = () => !!session && session.people().some(p => p.nominated && !p.blocked);
const fmtTime = s => s < 60 ? Math.max(1, Math.round(s)) + ' s' : Math.round(s / 60) + ' min';
$('#shareBtn').hidden = !platform.share;
$('#shareBtn').onclick = async () => {
  if (mode === 'share'){
    // Scrolled away: bring the panel back into view rather than hiding it.
    const p = $('#sharePanel');
    if (!p.hidden && p.getBoundingClientRect().bottom <= $('header').offsetHeight) scrollTo({top:0, behavior:'smooth'});
    else p.hidden = !p.hidden;
    updateShareUp();
    return;
  }
  if (mode === 'export'){ notify('Finish or cancel the export first.'); return; }
  const name = loadSettings().name.trim();
  if (!name){ openSettings(); $('#setHint').hidden = false; return; }
  try {
    await platform.share.prepare();
    if (!session){
      const identity = await deviceIdentity(platform.identityStore);
      session = createShareSession({transport:platform.share, identity, name, appVersion:APP_VERSION, platform:platform.kind,
        liveItems:() => liveItems(data), isRefused:fp => isRefused(loadRefused(), fp, Date.now()), onEvent:onShareEvent});
      await session.setVisible(localStorage.getItem(INVISIBLE_KEY) !== '1');
    }
    await session.start();
  } catch(e){ notify('Could not start sharing: ' + e.message); return; }
  mode = 'share';
  document.body.classList.add('sharing');
  awake('share', true);
  $('#shareBtn').setAttribute('aria-pressed', 'true');
  $('#sharePanel').hidden = false;
  renderSharePanel();
  render();
};
async function stopShare(){
  if (mode !== 'share') return;
  mode = null;
  document.body.classList.remove('sharing');
  awake('share', false);
  $('#shareBtn').setAttribute('aria-pressed', 'false');
  $('#sharePanel').hidden = true;
  updateShareUp();
  await session.stopSharing();
  render();
}
$('#shareStop').onclick = stopShare;
// The phone reports when a link starts or fails after Share was pressed, so the panel says why nobody shows up.
if (platform.share) platform.share.on('links', () => { if (mode === 'share') renderSharePanel(); });
// On the phone, leaving the app ends sharing; transfers already running carry on.
if (platform.kind === 'android') platform.onPause(stopShare);
async function renderSharePanel(){
  if (!session) return;
  $('#shareMe').textContent = 'You appear as ' + session.me();
  const libBytes = new TextEncoder().encode(JSON.stringify(liveItems(data))).length;
  const people = session.people();
  $('#sharePeople').replaceChildren(...(people.length ? people.map(p => {
    const status = p.blocked ? "Can't share: update needed" : p.needsUpdate === 'them' ? 'Needs update' : p.needsUpdate === 'me' ? 'Has a newer version' : '';
    return h('div', {class:'person' + (p.nominated ? ' on' : ''), role:'listitem'},
      h('button', {class:'pname', type:'button', 'aria-pressed':String(p.nominated), disabled:p.blocked, onclick:() => { session.nominate(p.fp, !p.nominated); renderSharePanel(); render(); }},
        h('strong', {}, p.name + ' ' + p.code), status ? h('span', {class:'hint'}, ' \u00b7 ' + status) : null),
      h('div', {class:'plinks'}, p.links.map(l => {
        const k = l.link === 'nearby' && l.wifi ? 'nearby-wifi' : l.link;
        const active = p.chosen || (p.best === 'nearby-wifi' ? 'nearby' : p.best);
        return h('button', {class:'chip' + (l.link === active ? ' on' : ''), type:'button', 'aria-pressed':String(l.link === active), onclick:() => { session.chooseLink(p.fp, l.link); renderSharePanel(); }}, LINK_TEXT[k] || k);
      }), h('span', {class:'hint'}, 'Whole library about ' + fmtTime(session.estimate(p.fp, libBytes)))));
  }) : [h('p', {class:'hint'}, 'Looking for people nearby with Share on\u2026')]));
  $('#shareHidden').checked = !session.visible();
  const refused = activeRefusals(loadRefused(), Date.now());
  $('#shareRefused').replaceChildren(...refused.map(r => h('div', {class:'refused'},
    h('span', {class:'hint'}, 'Refused: ' + r.label + ' until ' + new Date(r.until).toLocaleString([], {dateStyle:'short', timeStyle:'short'})),
    h('button', {class:'btn small', type:'button', onclick:() => { saveRefused(removeRefusal(loadRefused(), r.fp)); renderSharePanel(); }}, 'Undo'))));
  updateShareUp();
  const links = await platform.share.links();
  const off = Object.entries(links).filter(([, v]) => !v.ok).map(([k, v]) => LINK_TEXT[k] + ': ' + v.reason);
  $('#shareLinks').textContent = off.length ? 'Unavailable: ' + off.join('. ') : '';
}
$('#shareAll').onclick = () => sendNotes(shownItems());
$('#shareHidden').onchange = async e => {
  const hidden = e.target.checked;
  localStorage.setItem(INVISIBLE_KEY, hidden ? '1' : '0');
  if (hidden) notify('PC Bluetooth sharing will not work when invisible.');
  await session.setVisible(!hidden);
  renderSharePanel();
};
// The panel scrolls away with the notes; while it's out of sight an arrow under the header points back up to it.
function updateShareUp(){
  const p = $('#sharePanel');
  $('#shareUp').hidden = mode !== 'share' || p.hidden || p.getBoundingClientRect().bottom > $('header').offsetHeight;
}
addEventListener('scroll', updateShareUp, {passive:true});
$('#shareUp').onclick = () => scrollTo({top:0, behavior:'smooth'});

function sendNotes(items){
  if (!items.length){ notify('Nothing to send.'); return; }
  session.send(items, tagColourMap(data));
}
function bar(id, text, frac){
  let el = bars.get(id);
  if (!el){
    el = h('div', {class:'pbar'}, h('span', {class:'ptext'}), h('div', {class:'ptrack'}, h('div', {class:'pfill'})));
    bars.set(id, el); $('#progressStack').append(el);
  }
  el.querySelector('.ptext').textContent = text;
  el.querySelector('.pfill').style.width = Math.round((frac || 0) * 100) + '%';
}
function endBar(id, text){
  bar(id, text, 1);
  setTimeout(() => { const el = bars.get(id); if (el){ el.remove(); bars.delete(id); } }, 4000);
}
function finishedText(e){
  const name = who(e.fp), out = e.direction === 'out';
  if (e.declined) return name + ' declined';
  if (e.stopped) return 'Stopped: ' + e.received + ' of ' + e.total + (out ? ' sent to ' : ' received from ') + name;
  const already = e.identical ? ' (' + e.identical + ' already there)' : '';
  if (!e.total) return (out ? 'Nothing new to send to ' : 'Nothing new from ') + name + already;
  return (out ? 'Sent ' + e.received + ' of ' + e.total + ' to ' + name : 'Received ' + notes(e.received) + ' from ' + name + '. See Notes to review') + already;
}
const who = fp => { const p = session.people().find(x => x.fp === fp); return p ? p.name + ' ' + p.code : 'them'; };
function nextOffer(){
  if ($('#acceptDlg').open || !offerQueue.length) return;
  const e = offerQueue[0];
  const same = !e.identical ? ''
    : e.identical === e.count ? (e.count === 1 ? ' You already have it (identical), so nothing will be added.' : ' You already have all of them (identical), so nothing will be added.')
    : ' ' + e.identical + ' of them you already have (identical) and won\'t be added.';
  $('#acceptMsg').textContent = e.from + ' wants to send you ' + notes(e.count) + ' (' + fmtBytes(e.bytes) + ').' + same;
  $('#acceptDlg').showModal();
}
const answerOffer = yes => { const e = offerQueue.shift(); $('#acceptDlg').close(); session.respond(e.transferId, yes); nextOffer(); };
$('#acceptYes').onclick = () => answerOffer(true);
$('#acceptNo').onclick = () => answerOffer(false);
$('#acceptDlg').addEventListener('cancel', e => e.preventDefault());
// Refusing turns away this person (by device key, so a new name doesn't help) and anything else they have waiting.
$('#acceptRefuse').onclick = () => {
  $('#refuseMsg').textContent = 'Are you sure you want to refuse ' + offerQueue[0].from + ' for:';
  $('#acceptDlg').close();
  $('#refuseDlg').showModal();
};
$('#refuseCancel').onclick = () => { $('#refuseDlg').close(); nextOffer(); };
// Closed any way but a choice (Cancel, Escape, back): the offer is still waiting, so ask again.
$('#refuseDlg').addEventListener('close', () => nextOffer());
$('#refuseDlg .stack').addEventListener('click', e => {
  const period = e.target.dataset && e.target.dataset.period;
  if (!period) return;
  const {fp, from} = offerQueue[0];
  saveRefused(addRefusal(loadRefused(), fp, from, period, Date.now()));
  $('#refuseDlg').close();
  offerQueue.filter(o => o.fp === fp).forEach(o => session.respond(o.transferId, false));
  offerQueue = offerQueue.filter(o => o.fp !== fp);
  renderSharePanel();
  nextOffer();
});
async function onShareEvent(e){
  if (e.type === 'people'){ renderSharePanel(); render(); }
  else if (e.type === 'offer'){ offerQueue.push(e); nextOffer(); }
  else if (e.type === 'waiting') bar(e.transferId, 'Waiting for ' + e.to + '\u2026', 0);
  else if (e.type === 'progress')
    bar(e.transferId, (e.direction === 'out' ? 'Sending to ' : 'Receiving from ') + who(e.fp) + ' \u00b7 ' + fmtTime(e.secondsLeft) + ' left', e.done / Math.max(1, e.total));
  else if (e.type === 'received'){
    const c = cleanIncoming(e.items, e.colors);
    await addToPile(data, c.items, {from:e.from, colors:c.colors});
    changed();
  }
  else if (e.type === 'finished') endBar(e.transferId, finishedText(e));
  else if (e.type === 'update'){
    if (e.canSendApk && confirm(who(e.fp) + ' has a newer version (' + e.version + '). Get it now?')) session.requestUpdate(e.fp);
    else if (!e.canSendApk) notify('A newer version (' + e.version + ') is available.', {label:'Download page', run:() => window.open(RELEASES, '_blank')});
  }
  else if (e.type === 'apk') platform.share.installApk(e.bytes).catch(err => notify('Could not install: ' + err.message));
}

/* ---------- colours ---------- */
function applyTheme(t){
  const root = document.documentElement.style;
  for (const k of Object.keys(themeVars({bg:'#000000', panel:'#000000', ink:'#000000', accent:'#000000'}))) root.removeProperty(k);
  if (t) for (const [k, v] of Object.entries(themeVars(t))) root.setProperty(k, v);
}
// With no saved colours the strip starts from whatever is showing, which may be the automatic dark set.
const shownTheme = () => {
  const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim().toLowerCase();
  return {bg:v('--bg'), panel:v('--panel'), ink:v('--ink'), accent:v('--accent')};
};
let theme = null, themeKey = 'bg';
function setThemeColour(c){
  theme = {...theme, [themeKey]:c};
  saveTheme(theme);
  applyTheme(theme);
  renderColours();
}
function renderColours(){
  document.querySelectorAll('#coloursDlg .cwhich button').forEach(b => {
    b.setAttribute('aria-checked', b.dataset.k === themeKey);
    b.querySelector('.sw').style.background = theme[b.dataset.k];
  });
  const cur = theme[themeKey];
  document.querySelectorAll('#thPalette button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === cur));
  const [r, g, b] = [1, 3, 5].map(i => parseInt(cur.slice(i, i + 2), 16));
  $('#thR').value = r; $('#thG').value = g; $('#thB').value = b;
  $('#thWarn').hidden = contrastRatio(theme.ink, theme.panel) >= 4.5 && contrastRatio(theme.ink, theme.bg) >= 4.5;
}
$('#thPalette').replaceChildren(...THEME_PALETTE.map(c => h('button', {type:'button', 'data-c':c, style:'--c:' + c, 'aria-label':c, onclick:() => setThemeColour(c)})));
$('#coloursDlg .cwhich').onclick = e => { const b = e.target.closest('button[data-k]'); if (b){ themeKey = b.dataset.k; renderColours(); } };
$('#thCustom').oninput = () => setThemeColour(rgbToHex(+$('#thR').value, +$('#thG').value, +$('#thB').value));
$('#thCustomBtn').onclick = () => { const c = $('#thCustom'); c.hidden = !c.hidden; $('#thCustomBtn').setAttribute('aria-expanded', !c.hidden); };
$('#thReset').onclick = () => { saveTheme(null); applyTheme(null); theme = shownTheme(); renderColours(); };
$('#thDone').onclick = () => $('#coloursDlg').close();
$('#menuColours').onclick = () => {
  $('#menuDlg').close();
  theme = loadTheme() || shownTheme();
  renderColours();
  $('#coloursDlg').show();
};
$('#settingsForm').onsubmit = e => {
  e.preventDefault();
  const name = $('#setName').value.trim();
  $('#settingsDlg').close();
  if (saveName(data, name)) changed();
};

/* ---------- start ---------- */
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch(e){}
platform.onBack(async () => {
  const open = [...document.querySelectorAll('dialog[open]')].sort((a, b) => (+a.dataset.openedAt || 0) - (+b.dataset.openedAt || 0));
  if (open.length) open[open.length - 1].close();
  else if ($('#side').classList.contains('open')) $('#side').classList.remove('open');
  else if (!$('#sharePanel').hidden){ $('#sharePanel').hidden = true; updateShareUp(); }
  else { await saver.flush(); platform.exit(); }
});

render();
showDuplicates();
if (loadError) setStatus('bad', 'Changes not saved', "Couldn't open your library (" + loadError.message + "). Changes won't be saved. Close and reopen the app.");
else if (!loaded) setStatus('', 'Nothing saved yet');
else setStatus('ok', loaded.source === 'main' ? 'All changes saved' : 'Opened from backup copy');
