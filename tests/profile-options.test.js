'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const o=require('../public/profile-options');
test('official cities include all four UK countries and 76 city entries',()=>{
 assert.equal(Object.values(o.cities).flat().length,76);assert.ok(o.cities.England.includes('Milton Keynes'));assert.ok(o.cities.Scotland.includes('Edinburgh'));assert.ok(o.cities.Wales.includes('Cardiff'));assert.ok(o.cities['Northern Ireland'].includes('Belfast'));
 assert.equal(o.counties.England.length,48);assert.equal(o.counties.Scotland.length,32);assert.equal(o.counties.Wales.length,22);assert.ok(o.counties.England.includes('Buckinghamshire'));
});
test('address legacy parse and structured roundtrip preserve optional fields',()=>{
 const p=o.parseAddress('123 High Street, Heelands, Milton Keynes, England, MK13 7LD');
 assert.deepEqual(p,{line1:'123 High Street',line2:'Heelands',town:'Milton Keynes',county:'',country:'England',postcode:'MK13 7LD'});
 p.county='Buckinghamshire';assert.deepEqual(o.parseAddress(o.formatAddress(p)),p);
 p.line2='';p.county='Armagh City, Banbridge and Craigavon';assert.deepEqual(o.parseAddress(o.formatAddress(p)),p);
 assert.equal(o.parseAddress('8 High Street, Bristol, England, BS1 1AA').town,'Bristol');
});
test('staff bands have no gaps or overlaps and include 350+',()=>{
 for(const [n,b] of [[0,'0–10'],[10,'0–10'],[11,'11–30'],[30,'11–30'],[31,'31–50'],[50,'31–50'],[100,'51–100'],[101,'101–150'],[349,'301–349'],[350,'350+'],[1000,'350+']])assert.equal(o.staffBand(n),b);
 assert.equal(o.staffBand('27 permanent and agency'),'27 permanent and agency');
});
test('known comma-containing regulated activity preserved; custom values survive',()=>{
 const picked=o.parseSelections('Personal care, treatment of disease, disorder or injury, Nursing care',o.regulated);
 assert.deepEqual(picked,['Personal care','Treatment of disease, disorder or injury','Nursing care']);
 assert.deepEqual(o.parseSelections(o.serialiseSelections(picked.concat(['Legacy custom activity'])),o.regulated),picked.concat(['Legacy custom activity']));
 assert.equal(o.regulated.length,14);
});
function fixture(){
 class Element{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.value='';this.listeners={};this.classList={add(){}};this.hidden=false;this.disabled=false;}
  append(...x){this.children.push(...x);}
  replaceChildren(...x){this.children=x;}
  addEventListener(k,f){(this.listeners[k]??=[]).push(f);}
  dispatchEvent(e){for(const f of this.listeners[e.type]||[])f(e);}
  setAttribute(k,v){this[k]=v;}
  click(){this.dispatchEvent(new Event('click'));}
 }
 const nodes=new Map();
 const get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)};
 const doc={getElementById:get,createElement:tag=>new Element(tag)};
 const set=(id,value,event='input')=>{get(id).value=value;get(id).dispatchEvent(new Event(event));};
 return {get,set,doc};
}
test('saved selections survive, multi-choice input and team lock update existing text fields',()=>{
 const f=fixture();const a=o.init(f.doc);
 const p={registered_address:'8 High Street, Milton Keynes, England, MK9 1AA',total_staff:'30',services:'Domiciliary care, home support, supported living,',regulated_activities:'Personal care, Treatment of disease, disorder or injury',regions:'Milton Keynes,'};
 f.set('f-sector','Care & Support');a.load(p);
 for(const [id,value] of [['f-address',p.registered_address],['f-staff','30'],['f-services',p.services],['f-regulated',p.regulated_activities],['f-regions',p.regions]])assert.equal(f.get(id).value,value);
 const checkbox=(id,v)=>f.get(id).children.find(l=>l.children[0].value===v).children[0];
 const check=(id,v)=>{let c=checkbox(id,v);c.checked=true;c.dispatchEvent(new Event('change'));};
 check('regulated-options','Nursing care');check('services-options','Dementia care');
 f.set('f-staff-band','350+','change');f.set('region-select','Buckinghamshire','change');f.set('region-select','Northamptonshire','change');
 f.set('service-custom','Custom service');f.get('service-add').click();f.set('f-sector','IT & Digital');a.sectorChanged();check('services-options','Software development');
 f.set('f-address-county','Buckinghamshire');
 assert.equal(a.validateAddress(),'');assert.ok(f.get('f-address').value.includes('Buckinghamshire'));assert.equal(f.get('f-staff').value,'350+');assert.ok(f.get('f-regulated').value.includes('Nursing care'));assert.ok(f.get('f-services').value.includes('Custom service'));assert.ok(f.get('f-services').value.includes('Software development'));assert.ok(f.get('f-regions').value.includes('Northamptonshire'));
 a.lockAddress('50 Main Street, London, England, SW1A 1AA');assert.ok(f.get('f-address-town').disabled);assert.equal(f.get('f-address-town').value,'London');assert.equal(a.validateAddress(),'');
});
