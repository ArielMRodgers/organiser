// Filter matching. One word: notes containing it. Several words: any note with at least one of them, best first:
// the exact phrase in the title, the phrase anywhere, all the words apart, then notes with only some of the words
// (more of them first). The caller sorts first; each group keeps that order.
const flat = s => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

export function rankMatches(items, query){
  const words = flat(query).split(' ').filter(Boolean);
  // Fields are kept apart so a phrase can't be made from the end of one tag and the start of the next.
  const hay = it => [it.title, it.notes, ...it.tags].map(flat).join('\u0000');
  if (words.length < 2) return {strong:words.length ? items.filter(it => hay(it).includes(words[0])) : [...items], weak:[]};
  const phrase = words.join(' ');
  const groups = [[], [], []], partial = [];
  items.forEach((it, i) => {
    const text = hay(it), hits = words.filter(w => text.includes(w)).length;
    if (!hits) return;
    if (flat(it.title).includes(phrase)) groups[0].push(it);
    else if (text.includes(phrase)) groups[1].push(it);
    else if (hits === words.length) groups[2].push(it);
    else partial.push({it, hits, i});
  });
  partial.sort((a, b) => b.hits - a.hits || a.i - b.i);
  return {strong:groups.flat(), weak:partial.map(p => p.it)};
}
