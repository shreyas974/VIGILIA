import {validatePlan,planText,loadPlan,savePlan,deletePlan} from './plan.js';
export function renderJourney(main) {
  document.title='Private check-in plan · VIGILIA';
  main.innerHTML=`<div class="intro"><div><h1>Make your check-in plan.</h1><p>Write it here. Agree on it directly with someone you trust.</p></div></div>
  <p class="notice">This is a planning tool. No journey tracking, timer, reminder or message delivery is active.</p>
  <div class="plan-layout"><form id="journey-form" novalidate>
  <fieldset><legend>Where and when</legend>
  <label for="origin">Starting place or landmark</label><input id="origin" name="origin" maxlength="160" autocomplete="off" required aria-describedby="origin-error"><p id="origin-error" class="field-error"></p>
  <label for="destination">Destination</label><input id="destination" name="destination" maxlength="160" autocomplete="off" required aria-describedby="destination-error"><p id="destination-error" class="field-error"></p>
  <label for="departure">Departure · this device's local time</label><input id="departure" name="departure" type="datetime-local" required aria-describedby="departure-error"><p id="departure-error" class="field-error"></p>
  <label for="note">Your check-in agreement (optional)</label><textarea id="note" name="note" maxlength="240" rows="3" placeholder="For example: I will message when I arrive. We will agree what to do if I do not." aria-describedby="note-error"></textarea><p id="note-error" class="field-error"></p>
  </fieldset><label class="check-row"><input id="remember-plan" type="checkbox">Save this plan on this device when I select Review plan</label>
  <p class="muted">Off by default. Saved notes are not encrypted and can be read by someone using this browser. Do not save sensitive details on a shared device.</p>
  <div class="toolbar"><button class="primary" type="submit">Review plan</button><button id="clear-journey" type="button">Clear and delete plan</button></div>
  <p id="plan-status" role="status"></p></form>
  <section class="plan-preview" aria-label="Plan preview"><h2 id="preview-heading" tabindex="-1">Your plan, ready to use</h2><p id="preview-empty">Complete the form to prepare a message you can send yourself.</p><div id="review-content" hidden><textarea id="plan-message" readonly rows="9" aria-label="Prepared check-in message"></textarea><div class="toolbar"><button id="copy-plan" type="button">Copy message</button><button id="download-plan" type="button">Download text</button></div><p id="handoff-status" role="status"></p><p>Copying or downloading does not send anything. Confirm the arrangement with your chosen contact.</p></div>
  <details><summary>Before you leave</summary><ul><li>Agree when you will check in and how to reach each other.</li><li>Check that your phone has sufficient charge and connectivity.</li><li>Use your normal emergency service for an emergency; this page cannot request help.</li></ul></details></section></div>`;
  const $=id=>document.getElementById(id);
  const fields=['origin','destination','departure','note'];
  const storage={getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v),removeItem:k=>localStorage.removeItem(k)};
  const restored=loadPlan(storage);
  if(restored.status==='saved'){for(const key of fields)$(key).value=restored.plan[key];$('remember-plan').checked=true;$('plan-status').textContent='Saved plan restored. Review the date before using it.';}
  else if(restored.status!=='empty')$('plan-status').textContent='Saved data could not be read. You can still make a plan without saving.';
  let message='';let deletionFailed=false;
  const invalidate=()=>{$('plan-status').textContent='Changes are not saved yet. Review the plan to update it.'+(deletionFailed?' A saved copy may remain: deletion has not succeeded.':'');message='';$('review-content').hidden=true;$('preview-empty').hidden=false;$('preview-empty').textContent='Review your changes to update the message.';};
  for(const key of fields)$(key).addEventListener('input',invalidate);
  $('remember-plan').onchange=()=>{if(!$('remember-plan').checked){deletionFailed=!deletePlan(storage);$('plan-status').textContent=deletionFailed?'Could not delete the saved copy. Clear this site’s data in browser settings.':'Saved copy deleted. Current form stays in this tab.';}else{$('plan-status').textContent='Saving is selected. Choose Review plan to save the current entries.'+(deletionFailed?' A previous saved copy may still remain.':'');}};
  $('journey-form').onsubmit=event=>{
    event.preventDefault();const input=Object.fromEntries(fields.map(key=>[key,$(key).value]));const result=validatePlan(input);
    for(const key of fields){$(key+'-error').textContent=result.errors[key]||'';$(key).setAttribute('aria-invalid',String(Boolean(result.errors[key])));}
    if(!result.ok){$(Object.keys(result.errors)[0]).focus();$('plan-status').textContent='Correct the marked fields. Your entries are preserved.'+(deletionFailed?' A saved copy may remain: deletion has not succeeded.':'');return;}
    message=planText(result.plan);$('plan-message').value=message;$('review-content').hidden=false;$('preview-empty').hidden=true;$('handoff-status').textContent='';
    const saved=$('remember-plan').checked;
    if(saved){const success=savePlan(storage,result.plan);if(success)deletionFailed=false;$('plan-status').textContent=success?'Saved only in this browser. No message has been sent.':'Saving failed. The current plan is in this tab; an earlier saved copy may remain.';}
    else{deletionFailed=!deletePlan(storage);$('plan-status').textContent=deletionFailed?'Plan ready, but a saved copy may remain because deletion failed. Clear site data in browser settings. No message has been sent.':'Ready in this tab only. Saved copy removed; no message has been sent.';}
    $('preview-heading').focus();$('preview-heading').scrollIntoView({block:'start'});
    if(new Date(result.plan.departure).getTime()<Date.now())$('plan-status').textContent+=' The departure time is in the past; check it before sharing.';
  };
  $('copy-plan').onclick=async()=>{try{await navigator.clipboard.writeText(message);$('handoff-status').textContent='Copied. Paste it into your chosen communication app yourself.';}catch{$('plan-message').focus();$('plan-message').select();$('handoff-status').textContent='Clipboard access is unavailable. Select and copy the text above.';}};
  $('download-plan').onclick=()=>{const url=URL.createObjectURL(new Blob([message],{type:'text/plain;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='vigilia-check-in-plan.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('handoff-status').textContent='Download requested. The file contains your plan; store or delete it carefully.';};
  $('clear-journey').onclick=()=>{const deleted=deletePlan(storage);deletionFailed=!deleted;$('journey-form').reset();for(const key of fields){$(key+'-error').textContent='';$(key).removeAttribute('aria-invalid');}invalidate();$('plan-message').value='';$('plan-status').textContent=deleted?'Plan cleared and saved copy deleted. Downloaded files are not deleted.':'Form cleared. Saved-copy deletion failed; clear site data in browser settings.';};
}
