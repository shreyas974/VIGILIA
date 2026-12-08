import test from 'node:test';
import assert from 'node:assert/strict';
import { verdict, colour, diallerPreview } from '../src/ui-model.js';
test('forecast comparison has exact boundaries and no invented zero-denominator verdict',()=>{
 assert.equal(verdict(4.5,3.5),'Busier than usual');
 assert.equal(verdict(1.25,1),'About usual');
 assert.equal(verdict(.75,1),'About usual');
 assert.equal(verdict(.74,1),'Quieter than usual');
 assert.equal(verdict(0,0),'Comparison unavailable');
 assert.equal(verdict(NaN,1),'Comparison unavailable');
});
test('map scale is capped',()=>{
 assert.equal(colour(100),colour(3));assert.equal(colour(0),colour(1/3));
 assert.equal(colour(1),'rgb(234,242,244)');
});
test('simulator dialler preview requires explicit confirmation and known jurisdiction',()=>{
 const d={actions:[{kind:'open_emergency_dialler',detail:'112'}]};
 assert.equal(diallerPreview(d,'US',false),null);
 assert.equal(diallerPreview(d,'US',true),'911');
 assert.equal(diallerPreview(d,'IN',true),'112');
 assert.equal(diallerPreview(d,'XX',true),null);
});
