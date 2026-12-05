import { backfillEditedBy } from './data.js';

const KEY = 'organiser-settings';

export function loadSettings(store = localStorage){
  try {
    const s = JSON.parse(store.getItem(KEY));
    return {name: s && typeof s.name === 'string' ? s.name : '', backfilled: !!(s && s.backfilled)};
  } catch(e){ return {name: '', backfilled: false}; }
}

export function saveSettings(s, store = localStorage){
  store.setItem(KEY, JSON.stringify({name: String(s.name || ''), backfilled: !!s.backfilled}));
}

// The first non-empty name fills in notes that have none; later saves never touch other notes.
export function saveName(data, name, store = localStorage){
  const s = loadSettings(store);
  const fill = !!name && !s.backfilled;
  const count = fill ? backfillEditedBy(data, name) : 0;
  saveSettings({name, backfilled: s.backfilled || fill}, store);
  return count;
}
