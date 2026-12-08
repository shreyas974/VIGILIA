/** Pure presentation functions. No probabilistic safety claims or external side effects. */
export function verdict(expected, usual) {
  if (!Number.isFinite(expected) || expected < 0 || !Number.isFinite(usual) || usual <= 0) return 'Comparison unavailable';
  const ratio = expected / usual;
  return ratio > 1.25 ? 'Busier than usual' : ratio < 0.75 ? 'Quieter than usual' : 'About usual';
}
export function colour(relative) {
  if (!Number.isFinite(relative)) return "rgb(234,242,244)";
  const x = Math.min(3, Math.max(1 / 3, relative));
  const a = x < 1 ? [43,125,140] : [234,242,244];
  const b = x < 1 ? [234,242,244] : [217,146,46];
  const t = x < 1 ? (x - 1/3) / (2/3) : (x - 1)/2;
  return `rgb(${a.map((v,i) => Math.round(v + (b[i]-v)*t)).join(',')})`;
}
export function diallerPreview(decision, countryCode, humanConfirmed) {
  if (!humanConfirmed || !decision.actions.some(a => a.kind === 'open_emergency_dialler')) return null;
  return countryCode === 'IN' ? '112' : countryCode === 'US' ? '911' : null;
}
export function number(value, digits=2) { return Number.isFinite(value) ? value.toLocaleString(undefined,{maximumFractionDigits:digits}) : 'Not available'; }
export function date(value, zone='America/Los_Angeles') {
  if (!value) return 'Not available';
  try {const instant=new Date(value);if(!Number.isFinite(instant.getTime()))return 'Not available';return new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(instant);}catch{return 'Not available';}
}
