import { uid, key } from './data.js';
import { titleKey, titleError, liveItems } from './titles.js';

const pileOf = data => data.items.filter(i => i.review === true);

export async function noteHash(item){
  const body = JSON.stringify([titleKey(item.title), item.notes, item.tags.map(t => t.toLowerCase()).sort(), item.images]);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function addToPile(data, incoming, {from, colors = {}}){
  const live = new Set(await Promise.all(liveItems(data).map(noteHash)));
  const out = {added:0, replaced:0, identical:0};
  for (const it of incoming){
    if (live.has(await noteHash(it))){ out.identical++; continue; }
    const tagColors = Object.fromEntries(it.tags.map(t => [key(t), colors[key(t)]]).filter(([, c]) => c));
    const entry = {id:uid(), title:it.title, notes:it.notes, tags:[...it.tags], images:[...it.images], created:it.created || Date.now(),
      updated:Date.now(), review:true, from, srcId:it.id, sentUpdated:it.updated};
    if (it.editedBy) entry.editedBy = it.editedBy;
    if (Object.keys(tagColors).length) entry.reviewTagColors = tagColors;
    // A resend of a note still waiting from the same person supersedes the waiting copy, even if it was edited.
    const prev = pileOf(data).find(p => p.srcId === it.id && p.from === from);
    if (prev){ Object.keys(prev).forEach(k => delete prev[k]); Object.assign(prev, entry, {id:prev.id}); out.replaced++; }
    else { data.items.push(entry); out.added++; }
  }
  return out;
}

export function matchFor(data, item){
  const live = liveItems(data);
  const byId = item.srcId ? live.find(i => i.id === item.srcId) || null : null;
  const byTitle = live.find(i => titleKey(i.title) === titleKey(item.title)) || null;
  const target = byId || byTitle;
  return {target, clash:byId && byTitle && byTitle !== byId ? byTitle : null, newer:!!target && target.updated > (item.sentUpdated || 0)};
}

export function planApproveAll(data){
  const pile = pileOf(data), seen = new Map();
  for (const p of pile){
    const k = titleKey(p.title);
    if (seen.has(k)) return {overwrites:[], stop:`Two notes to review are both called '${seen.get(k)}'. Review them one at a time.`};
    seen.set(k, p.title);
  }
  const overwrites = [], bySrc = new Map(), byTarget = new Map();
  // Two versions of one note would overwrite each other one after the other, losing the first without asking.
  const same = (a, b) => ({overwrites:[], stop:`'${a}' and '${b}' are versions of the same note. Review them one at a time.`});
  for (const p of pile){
    const m = matchFor(data, p);
    if (m.clash) return {overwrites:[], stop:`'${p.title}' matches one of your notes by origin and another by title. Review it on its own.`};
    if (p.srcId){ if (bySrc.has(p.srcId)) return same(bySrc.get(p.srcId), p.title); bySrc.set(p.srcId, p.title); }
    if (m.target){
      if (byTarget.has(m.target)) return same(byTarget.get(m.target), p.title);
      byTarget.set(m.target, p.title);
      overwrites.push({title:m.target.title, newer:m.newer});
    }
  }
  return {overwrites, stop:null};
}

function applyColours(data, item){
  const knownTags = new Set(liveItems(data).filter(i => i !== item).flatMap(i => i.tags.map(key)));
  const newColours = [];
  item.tags.forEach(t => {
    const k = key(t), c = item.reviewTagColors && item.reviewTagColors[k];
    if (knownTags.has(k) || data.tagColors[k] || !c) return;
    let col = data.colors.find(x => x.hex === c.hex);
    if (!col){
      col = {id:'c_' + uid(), name:c.name, hex:c.hex};
      data.colors.push(col);
      newColours.push(col);
    }
    data.tagColors[k] = col.id;
  });
  return newColours;
}

function finish(item, editorName, edited){
  delete item.review; delete item.reviewTagColors; delete item.srcId;
  if (edited) item.editedBy = editorName;
}

export function approve(data, item, {mode, newTitle, editorName, edited}){
  const m = matchFor(data, item);
  if (mode === 'replace'){
    if (!m.target) throw new Error('Nothing to replace');
    const newColours = applyColours(data, item);
    const t = m.target;
    Object.assign(t, {title:item.title, notes:item.notes, tags:item.tags, images:item.images, updated:item.updated, from:item.from});
    if (item.sentUpdated !== undefined) t.sentUpdated = item.sentUpdated;
    if (edited) t.editedBy = editorName;
    else if (item.editedBy) t.editedBy = item.editedBy;
    else delete t.editedBy;
    data.items.splice(data.items.indexOf(item), 1);
    return {newColours};
  }
  if (mode === 'rename'){
    const err = titleError(data.items, newTitle, null);
    if (err) throw new Error(err);
    item.title = newTitle.trim();
  }
  const ids = new Set(liveItems(data).map(i => i.id));
  item.id = item.srcId && !ids.has(item.srcId) ? item.srcId : (ids.has(item.id) ? uid() : item.id);
  const newColours = applyColours(data, item);
  finish(item, editorName, edited);
  return {newColours};
}

export function approveAll(data, editorName){
  const newColours = [];
  for (const p of pileOf(data)){
    const r = approve(data, p, {mode:matchFor(data, p).target ? 'replace' : 'new', editorName, edited:false});
    newColours.push(...r.newColours);
  }
  return {newColours};
}

export function renamePileTag(data, item, oldName, newName, all){
  const from = key(oldName), to = key(newName);
  const known = liveItems(data).some(i => i.tags.some(t => key(t) === to));
  for (const p of all ? pileOf(data) : [item]){
    if (!p.tags.some(t => key(t) === from)) continue;
    const out = [];
    p.tags.forEach(t => { const v = key(t) === from ? newName : t; if (!out.some(o => key(o) === key(v))) out.push(v); });
    p.tags = out;
    if (p.reviewTagColors && p.reviewTagColors[from]){
      // Merging into a tag the library already has means that tag's own colour wins.
      if (!known && !p.reviewTagColors[to]) p.reviewTagColors[to] = p.reviewTagColors[from];
      delete p.reviewTagColors[from];
    }
  }
}
