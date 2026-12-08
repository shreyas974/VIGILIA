import test from 'node:test';
import assert from 'node:assert/strict';
import {renderJourney} from '../src/journey.js';

test('failed deletion cannot be overwritten by an in-tab-only success message',()=>{
 const oldDocument=globalThis.document, oldStorage=globalThis.localStorage;
 const elements=new Map();
 const element=id=>{if(!elements.has(id))elements.set(id,{value:'',checked:false,hidden:false,textContent:'',listeners:{},addEventListener(kind,fn){this.listeners[kind]=fn},setAttribute(){},removeAttribute(){},focus(){this.focused=true},scrollIntoView(){},reset(){}});return elements.get(id)};
 globalThis.document={getElementById:element,title:''};
 globalThis.localStorage={getItem(){return null},setItem(){},removeItem(){throw Error('denied')}};
 try{
  renderJourney({innerHTML:''});
  for(const [id,value] of Object.entries({origin:'A',destination:'B',departure:'2027-01-12T18:30',note:''}))element(id).value=value;
  element('remember-plan').checked=false;
  element('remember-plan').onchange();
  assert.match(element('plan-status').textContent,/Could not delete/);
  element('origin').listeners.input();
  assert.match(element('plan-status').textContent,/saved copy may remain/);
  element('origin').value='';
  element('journey-form').onsubmit({preventDefault(){}});
  assert.match(element('plan-status').textContent,/saved copy may remain/);
  element('origin').value='A';
  element('journey-form').onsubmit({preventDefault(){}});
  assert.match(element('plan-status').textContent,/deletion failed/);
  assert.doesNotMatch(element('plan-status').textContent,/in this tab only/);
  assert.equal(element('preview-heading').focused,true);
  element('remember-plan').checked=true;
  element('remember-plan').onchange();
  assert.match(element('plan-status').textContent,/Choose Review plan/);
 }finally{globalThis.document=oldDocument;if(oldStorage===undefined)delete globalThis.localStorage;else globalThis.localStorage=oldStorage;}
});
