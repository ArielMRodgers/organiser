const KEY = 'organiser-settings';

export function loadSettings(store = localStorage){
  try {
    const s = JSON.parse(store.getItem(KEY));
    return {name: s && typeof s.name === 'string' ? s.name : ''};
  } catch(e){ return {name: ''}; }
}

export function saveSettings(s, store = localStorage){
  store.setItem(KEY, JSON.stringify({name: String(s.name || '')}));
}
