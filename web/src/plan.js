/** Private planning only. No timers, tracking, communication or server writes. */
export const PLAN_KEY = 'vigilia-private-plan-v1';
export function validatePlan(input) {
  const errors = {};
  const clean = {};
  for (const [key, max] of [['origin',160],['destination',160],['note',240]]) {
    const value = typeof input[key] === 'string' ? input[key].trim() : '';
    if (value.length > max) errors[key] = `Use at most ${max} characters.`;
    if (key !== 'note' && !value) errors[key] = 'Enter a place or landmark.';
    clean[key] = value;
  }
  const departure = typeof input.departure === 'string' ? input.departure : '';
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(departure);
  const date = new Date(departure);
  if (!match || !Number.isFinite(date.getTime()) ||
      date.getFullYear() !== Number(match[1]) || date.getMonth()+1 !== Number(match[2]) ||
      date.getDate() !== Number(match[3]) || date.getHours() !== Number(match[4]) ||
      date.getMinutes() !== Number(match[5])) errors.departure = 'Choose a valid local date and time.';
  clean.departure = departure;
  return {ok:Object.keys(errors).length===0, errors, plan:clean};
}
export function planText(plan) {
  return `My check-in plan\nFrom: ${plan.origin}\nTo: ${plan.destination}\nDeparture: ${plan.departure.replace('T',' ')} (device local time)\n${plan.note ? 'Note: '+plan.note+'\n' : ''}Please agree on a check-in directly with me. VIGILIA is not tracking this journey or sending reminders.`;
}
export function loadPlan(storage) {
  try {
    const raw=storage.getItem(PLAN_KEY);
    if(!raw) return {status:'empty'};
    if(raw.length>5000) return {status:'invalid'};
    const record=JSON.parse(raw);
    if(record.version!==1) return {status:'invalid'};
    const result=validatePlan(record.plan || {});
    return result.ok ? {status:'saved',plan:result.plan} : {status:'invalid'};
  } catch { return {status:'unavailable'}; }
}
export function savePlan(storage,plan) {
  const result=validatePlan(plan);
  if(!result.ok) return false;
  try {storage.setItem(PLAN_KEY,JSON.stringify({version:1,plan:result.plan}));return true;}catch{return false;}
}
export function deletePlan(storage) {
  try{storage.removeItem(PLAN_KEY);return true;}catch{return false;}
}
