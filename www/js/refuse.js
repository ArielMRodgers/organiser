// People whose share offers are declined without asking, each until a set time. Keyed by device key (fingerprint),
// so renaming doesn't get round it.
const PERIODS = {hour:1, month:1, year:1};

export function refuseUntil(period, now){
  if (!PERIODS[period]) throw new Error('Unknown period: ' + period);
  if (period === 'hour') return now + 3600e3;
  const d = new Date(now), day = d.getDate();
  // Calendar months: 31 Jan plus a month is the last day of February, not early March.
  d.setDate(1);
  if (period === 'month') d.setMonth(d.getMonth() + 1); else d.setFullYear(d.getFullYear() + 1);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

export const activeRefusals = (list, now) => (Array.isArray(list) ? list : [])
  .filter(r => r && typeof r.fp === 'string' && typeof r.until === 'number' && r.until > now);

export const isRefused = (list, fp, now) => activeRefusals(list, now).some(r => r.fp === fp);

export const addRefusal = (list, fp, label, period, now) =>
  [...activeRefusals(list, now).filter(r => r.fp !== fp), {fp, label:String(label), until:refuseUntil(period, now)}];

export const removeRefusal = (list, fp) => (Array.isArray(list) ? list : []).filter(r => r && r.fp !== fp);
