export function formatDate(ms){
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
}

export function splitParagraphs(text){
  const clean = parts => parts.map(s => s.trim()).filter(Boolean);
  const blocks = clean(String(text || '').split(/\n[ \t]*\n/));
  return blocks.length === 1 && blocks[0].includes('\n') ? clean(blocks[0].split('\n')) : blocks;
}
