// The first-open pages. Bump VERSION when the pages change and every device sees them once more.
const KEY = 'organiser-tutorial', VERSION = 1;

export const TUTORIAL = [
  {title:'Add notes', text:'Tap + to add a note: a title, text, tags and pictures. Tap a title to read it full screen, and the pencil to edit.'},
  {title:'Organise', text:'Tags group your notes. Open Tags and pick some to show only those notes, or type in Filter to search.'},
  {title:'Share', text:'To share over Wi-Fi or Bluetooth, tap Share and pick someone nearby. Share all results sends what’s on screen. Notes you receive wait in Notes to review.'}
];

// If storage can't be read, skip the tutorial rather than show it on every open.
export function tutorialDue(store = localStorage){
  try { return Number(store.getItem(KEY)) !== VERSION; } catch { return false; }
}
export function markTutorialSeen(store = localStorage){
  try { store.setItem(KEY, String(VERSION)); } catch {}
}
export function restartTutorial(store = localStorage){
  try { store.removeItem(KEY); } catch {}
}
