export function formatDate(ms){
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
}

const clean = parts => parts.map(s => s.trim()).filter(Boolean);

export function splitBlocks(text){
  return clean(String(text || '').split(/\n[ \t]*\n/));
}

export function splitParagraphs(text){
  const blocks = splitBlocks(text);
  return blocks.length === 1 && blocks[0].includes('\n') ? clean(blocks[0].split('\n')) : blocks;
}
