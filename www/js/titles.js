export const titleKey = t => String(t).trim().toLowerCase();

export const liveItems = data => data.items.filter(i => i.review !== true);

export function titleError(items, title, selfId){
  const k = titleKey(title);
  const self = selfId ? items.find(i => i.id === selfId) : null;
  // A note that already shared its title before titles became unique may still be saved, as long as the title isn't changed.
  if (self && titleKey(self.title) === k) return null;
  const other = items.find(i => i.review !== true && i.id !== selfId && titleKey(i.title) === k);
  return other ? `A note called '${other.title}' already exists` : null;
}

export function findDuplicateTitles(items){
  const groups = new Map();
  items.forEach(i => {
    if (i.review === true) return;
    const k = titleKey(i.title);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i.title);
  });
  return [...groups.values()].filter(g => g.length > 1);
}
