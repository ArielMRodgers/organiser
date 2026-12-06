import { key, mergeData } from './data.js';
import { titleKey, liveItems } from './titles.js';
import { addToPile } from './review.js';

export function tagColourMap(data){
  const out = {};
  Object.entries(data.tagColors).forEach(([k, id]) => {
    const c = data.colors.find(x => x.id === id);
    if (c) out[k] = {name:c.name, hex:c.hex};
  });
  return out;
}

export async function importInto(data, incoming, mode, fileName){
  const pile = data.items.filter(i => i.review === true);
  if (mode === 'replace') return {data:{...incoming, items:[...incoming.items, ...pile]}, toReview:0};
  const live = liveItems(data);
  const clashes = incoming.items.filter(i => i.review !== true && live.some(l => l.id !== i.id && titleKey(l.title) === titleKey(i.title)));
  const merged = mergeData(data, {...incoming, items:incoming.items.filter(i => !clashes.includes(i))});
  const r = clashes.length ? await addToPile(merged, clashes, {from:'File: ' + fileName, colors:tagColourMap(incoming)}) : {added:0, replaced:0};
  return {data:merged, toReview:r.added + r.replaced};
}

export function importForReview(data, incoming, fileName){
  return addToPile(data, liveItems(incoming), {from:'File: ' + fileName, colors:tagColourMap(incoming)});
}

export function taggedItems(data, sel, matchAll){
  const ks = [...sel];
  return liveItems(data).filter(it => {
    if (!ks.length) return true;
    const have = it.tags.map(key);
    return matchAll ? ks.every(k => have.includes(k)) : ks.some(k => have.includes(k));
  });
}

export function selectionBackup(data, ids){
  const items = liveItems(data).filter(i => ids.has(i.id));
  const used = new Set(items.flatMap(i => i.tags.map(key)));
  const tagColors = Object.fromEntries(Object.entries(data.tagColors).filter(([k]) => used.has(k)));
  return {app:'organiser', version:1, title:data.title, items, colors:data.colors, tagColors};
}
