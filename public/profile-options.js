/* Company-profile form controls. Keep the existing text-valued database fields
 * compatible with the tender generator and shared-company profile API. */
(function(root){
'use strict';
const cities={
 'England':'Bath|Birmingham|Bradford|Brighton & Hove|Bristol|Cambridge|Canterbury|Carlisle|Chelmsford|Chester|Chichester|Colchester|Coventry|Derby|Doncaster|Durham|Ely|Exeter|Gloucester|Hereford|Kingston upon Hull|Lancaster|Leeds|Leicester|Lichfield|Lincoln|Liverpool|London|Manchester|Milton Keynes|Newcastle upon Tyne|Norwich|Nottingham|Oxford|Peterborough|Plymouth|Portsmouth|Preston|Ripon|Salford|Salisbury|Sheffield|Southampton|Southend-on-Sea|St Albans|Stoke-on-Trent|Sunderland|Truro|Wakefield|Wells|Westminster|Winchester|Wolverhampton|Worcester|York',
 'Northern Ireland':'Armagh|Bangor|Belfast|Lisburn|Londonderry|Newry',
 'Scotland':'Aberdeen|Dundee|Dunfermline|Edinburgh|Glasgow|Inverness|Perth|Stirling',
 'Wales':'Bangor|Cardiff|Newport|St Asaph|St Davids|Swansea|Wrexham'
};
const counties={
 'England':'Bedfordshire|Berkshire|Bristol|Buckinghamshire|Cambridgeshire|Cheshire|City of London|Cornwall|County Durham|Cumbria|Derbyshire|Devon|Dorset|East Riding of Yorkshire|East Sussex|Essex|Gloucestershire|Greater London|Greater Manchester|Hampshire|Herefordshire|Hertfordshire|Isle of Wight|Kent|Lancashire|Leicestershire|Lincolnshire|Merseyside|Norfolk|North Yorkshire|Northamptonshire|Northumberland|Nottinghamshire|Oxfordshire|Rutland|Shropshire|Somerset|South Yorkshire|Staffordshire|Suffolk|Surrey|Tyne and Wear|Warwickshire|West Midlands|West Sussex|West Yorkshire|Wiltshire|Worcestershire',
 'Northern Ireland':'Antrim|Armagh|Down|Fermanagh|Londonderry|Tyrone|Antrim and Newtownabbey|Ards and North Down|Armagh City, Banbridge and Craigavon|Belfast|Causeway Coast and Glens|Derry City and Strabane|Fermanagh and Omagh|Lisburn and Castlereagh|Mid and East Antrim|Mid Ulster|Newry, Mourne and Down',
 'Scotland':'Aberdeen City|Aberdeenshire|Angus|Argyll and Bute|City of Edinburgh|Clackmannanshire|Dumfries and Galloway|Dundee City|East Ayrshire|East Dunbartonshire|East Lothian|East Renfrewshire|Falkirk|Fife|Glasgow City|Highland|Inverclyde|Midlothian|Moray|Na h-Eileanan Siar|North Ayrshire|North Lanarkshire|Orkney Islands|Perth and Kinross|Renfrewshire|Scottish Borders|Shetland Islands|South Ayrshire|South Lanarkshire|Stirling|West Dunbartonshire|West Lothian',
 'Wales':'Blaenau Gwent|Bridgend|Caerphilly|Cardiff|Carmarthenshire|Ceredigion|Conwy|Denbighshire|Flintshire|Gwynedd|Isle of Anglesey|Merthyr Tydfil|Monmouthshire|Neath Port Talbot|Newport|Pembrokeshire|Powys|Rhondda Cynon Taf|Swansea|Torfaen|Vale of Glamorgan|Wrexham'
};
const towns='Aylesbury|Basildon|Basingstoke|Bedford|Blackburn|Blackpool|Bolton|Bournemouth|Bracknell|Burnley|Burton upon Trent|Cheltenham|Chesterfield|Crawley|Crewe|Dartford|Dudley|Eastbourne|Gateshead|Gillingham|Grimsby|Guildford|Halifax|Harrogate|Hastings|Hemel Hempstead|High Wycombe|Huddersfield|Ipswich|Kettering|Luton|Maidstone|Middlesbrough|Northampton|Oldham|Poole|Reading|Redditch|Rochdale|Rotherham|Slough|Solihull|Southport|Stevenage|Stockport|Swindon|Telford|Walsall|Warrington|Watford|Wigan|Worthing'.split('|');
const london='Barking and Dagenham|Barnet|Bexley|Brent|Bromley|Camden|Croydon|Ealing|Enfield|Greenwich|Hackney|Hammersmith and Fulham|Haringey|Harrow|Havering|Hillingdon|Hounslow|Islington|Kensington and Chelsea|Kingston upon Thames|Lambeth|Lewisham|Merton|Newham|Redbridge|Richmond upon Thames|Southwark|Sutton|Tower Hamlets|Waltham Forest|Wandsworth|Westminster'.split('|');
const broad=['United Kingdom','England','Scotland','Wales','Northern Ireland','East Midlands','East of England','London','North East England','North West England','South East England','South West England','West Midlands','Yorkshire and the Humber'];
const regulated=['Personal care','Accommodation for persons who require nursing or personal care','Accommodation for persons who require treatment for substance misuse','Treatment of disease, disorder or injury','Assessment or medical treatment for people detained under the Mental Health Act 1983','Surgical procedures','Diagnostic and screening procedures','Management of supply of blood and blood-derived products','Transport services, triage and medical advice provided remotely','Maternity and midwifery services','Termination of pregnancies','Services in slimming clinics','Nursing care','Family planning services'];
const care=['Domiciliary care','Home support','Supported living','Residential care','Nursing care homes','Live-in care','Respite care','Community support','Day services','Complex care','Reablement','Palliative / end-of-life care','Dementia care','Learning disabilities support','Autism support','Mental health support','Children and young people’s services','Physical disabilities support','Personal care'];
const services={
 'Care & Support':care,
 'Healthcare / Clinical':care.concat(['Clinical staffing','Community nursing','Primary care','Mental health services','Occupational therapy','Physiotherapy','Diagnostic services','Patient transport']),
 'Finance & Accounting':['Bookkeeping','Payroll','Audit and assurance','Tax services','Management accounting','Financial consultancy','Financial reporting'],
 'IT & Digital':['Software development','IT support','Cybersecurity','Cloud services','Digital transformation','Data analytics','Web development','Managed IT services'],
 'Facilities & Maintenance':['Facilities management','Property maintenance','Planned maintenance','Reactive repairs','Electrical maintenance','Mechanical maintenance','Grounds maintenance','Security services'],
 'Recruitment & Staffing':['Temporary staffing','Permanent recruitment','Agency staffing','Managed staffing services','Executive search','Workforce management'],
 'Construction':['General construction','Civil engineering','Building refurbishment','Electrical works','Mechanical works','Roofing','Plumbing','Project management'],
 'Professional Services':['Business consultancy','Project management','Legal services','HR consultancy','Compliance consultancy','Research and analysis','Training and development'],
 'Cleaning':['Commercial cleaning','Domestic cleaning','Deep cleaning','Healthcare cleaning','Window cleaning','Specialist cleaning','Waste management'],
 'Transport & Logistics':['Passenger transport','Courier services','Freight and logistics','Warehousing','Fleet management','Accessible transport','School transport'],
 'Education & Training':['Vocational training','Apprenticeships','Professional development','Online learning','Further education','Special educational needs support'],
 'Other':['Consultancy','Managed services','Training','Supply of goods','Support services']
};
const bands=['0–10','11–30','31–50','51–100','101–150','151–200','201–250','251–300','301–349','350+'];
const splitGroups=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,v.split('|')]));
const cityGroups=splitGroups(cities),countyGroups=splitGroups(counties);
const unique=a=>[...new Set(a.filter(Boolean))];
const allCities=unique(Object.values(cityGroups).flat().concat(towns));
const allCounties=unique(Object.values(countyGroups).flat());
const normal=s=>String(s||'').trim().toLowerCase().replace(/[–—]/g,'-');
const match=(text,options)=>options.find(o=>normal(o)===normal(text));
const postcodeRE=/\b(?:GIR\s*0AA|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})$/i;
function parseAddress(raw){
 const result={line1:'',line2:'',town:'',county:'',country:'',postcode:''};
 let s=String(raw||'').trim();if(!s)return result;
 const structured=s.split('\n');
 if(structured.length===6){const keys=['line1','line2','town','county','country','postcode'];return Object.fromEntries(keys.map((k,i)=>[k,structured[i].trim()]));}
 // UK postcode extraction; preserve the raw value unless the user edits it.
 const pc=s.match(postcodeRE);if(pc){result.postcode=pc[0].toUpperCase().replace(/\s+/g,'').replace(/(.{3})$/,' $1').trim();s=s.slice(0,pc.index).replace(/[,\s]+$/,'');}
 let parts=s.split(/\n|,/).map(x=>x.trim()).filter(Boolean);
 const last=()=>parts.at(-1)||'';
 const country=match(last(),Object.keys(cityGroups).concat(['United Kingdom','UK']));
 if(country){result.country=country==='UK'?'United Kingdom':country;parts.pop();}
 const county=match(last(),allCounties);if(county&&parts.length>2){result.county=county;parts.pop();}
 const town=match(last(),allCities);if(town&&parts.length>1){result.town=town;parts.pop();}
 else if(parts.length>=2){result.town=parts.pop();}
 result.line1=parts.shift()||'';result.line2=parts.join(', ');
 return result;
}
function formatAddress(p){const fields=[p.line1,p.line2,p.town,p.county,p.country,p.postcode].map(v=>String(v||'').trim().replace(/[\r\n]+/g,' '));return fields.some(Boolean)?fields.join('\n'):'';}
function staffBand(s){const v=String(s??'').trim();if(!v)return '';const known=match(v,bands);if(known)return known;if(!/^\d+$/.test(v))return v;const n=Number(v),i=[10,30,50,100,150,200,250,300,349].findIndex(x=>n<=x);return bands[i===-1?9:i];}
// Split known comma-containing labels first, otherwise retain legacy entries
// verbatim until a person changes them. New selections use semicolons.
function parseSelections(raw,options){
 let s=String(raw||'').trim();if(!s)return [];
 if(s.includes(';')||s.includes('\n'))return unique(s.split(/[;\n]+/).map(x=>x.trim()).filter(Boolean).map(x=>match(x,options)||x));
 const known=options.slice().sort((a,b)=>b.length-a.length);
 const out=[];while(s){const found=known.find(x=>normal(s).startsWith(normal(x))&&(s.length===x.length||/^\s*,/.test(s.slice(x.length))));
 if(found){out.push(found);s=s.slice(found.length).replace(/^\s*,\s*/,'').trim();}
 else {const i=s.indexOf(',');if(i<0){out.push(s);break;}out.push(s.slice(0,i).trim());s=s.slice(i+1).trim();}}
 return unique(out);
}
function serialiseSelections(a){return unique(a.map(x=>x.trim())).join('; ');}
function init(doc){
 if(!doc)return null;
 const el=id=>doc.getElementById(id);
 const emit=id=>el(id).dispatchEvent(new Event('input',{bubbles:true}));
 const make=(tag,props={})=>Object.assign(doc.createElement(tag),props);
 const addOptions=(d,items)=>{d.replaceChildren();unique(items).sort((a,b)=>a.localeCompare(b,'en-GB')).forEach(x=>d.append(make('option',{value:x})));};
 const ids={line1:'f-address-line1',line2:'f-address-line2',town:'f-address-town',county:'f-address-county',country:'f-address-country',postcode:'f-address-postcode'};
 let addressDirty=false,originalAddress='',originalStaff='';
 const syncSuggestions=()=>{const c=el(ids.country).value;addOptions(el('uk-towns'),cityGroups[c]?cityGroups[c].concat(c==='England'?towns:[]):allCities);addOptions(el('uk-counties'),(countyGroups[c]||allCounties).concat(c==='England'||!countyGroups[c]?broad.slice(5):[]));};
 function loadAddress(raw){originalAddress=String(raw||'');addressDirty=false;const p=parseAddress(raw);for(const k in ids)el(ids[k]).value=p[k];syncSuggestions();el('f-address').value=originalAddress;el('address-legacy').hidden=!originalAddress;}
 function syncAddress(){addressDirty=true;const p={};for(const k in ids)p[k]=el(ids[k]).value;if(p.postcode)p.postcode=p.postcode.toUpperCase();el('f-address').value=formatAddress(p);el('address-legacy').hidden=true;emit('f-address');}
 for(const k in ids){el(ids[k]).addEventListener('input',()=>{if(k==='country')syncSuggestions();syncAddress();});}
 el(ids.postcode).addEventListener('blur',()=>{const s=el(ids.postcode).value.trim().toUpperCase().replace(/\s+/g,'');if(s.length>=5&&postcodeRE.test(s)){const formatted=s.replace(/(.{3})$/,' $1');if(el(ids.postcode).value!==formatted){el(ids.postcode).value=formatted;syncAddress();}}});
 function lockAddress(raw){loadAddress(raw);Object.values(ids).forEach(id=>{el(id).disabled=true;el(id).classList.add('locked-field');});}
 function loadStaff(raw){originalStaff=String(raw||'');const sel=el('f-staff-band');sel.replaceChildren(make('option',{value:'',textContent:'Select staff range'}));bands.forEach(x=>sel.append(make('option',{value:x,textContent:x+' staff'})));const v=staffBand(raw);if(v&&!bands.includes(v))sel.append(make('option',{value:v,textContent:v+' (previously saved)'}));sel.value=v;el('f-staff').value=originalStaff;}
 el('f-staff-band').addEventListener('change',()=>{el('f-staff').value=el('f-staff-band').value;emit('f-staff');});
 const groupState={};
 function checkGroup(id,container,options,raw,legacyLabel){
  const previous=groupState[id];const state={options,selected:previous?previous.selected:parseSelections(raw,options),raw:previous?previous.raw:String(raw||''),dirty:previous?previous.dirty:false,legacyLabel};
  groupState[id]=state;const box=el(container);box.replaceChildren();
  unique(options.concat(state.selected)).forEach(value=>{
   const label=make('label',{className:'profile-choice'}),check=make('input',{type:'checkbox',checked:state.selected.includes(value),value});
   const title=make('span',{textContent:value});if(!options.includes(value)&&legacyLabel)title.append(make('small',{textContent:' · previously entered'}));
   label.append(check,title);box.append(label);
   check.addEventListener('change',()=>{state.dirty=true;state.selected=check.checked?unique(state.selected.concat(value)):state.selected.filter(x=>x!==value);el(id).value=serialiseSelections(state.selected);emit(id);});
  });
  el(id).value=state.dirty?serialiseSelections(state.selected):state.raw;
 }
 const sectorOptions=()=>services[el('f-sector').value]||care;
 function loadChecks(p){delete groupState['f-regulated'];delete groupState['f-services'];checkGroup('f-regulated','regulated-options',regulated,p.regulated_activities,true);checkGroup('f-services','services-options',sectorOptions(),p.services,true);}
 function addService(){const inp=el('service-custom'),v=inp.value.trim();if(!v)return;const state=groupState['f-services'];state.selected=unique(state.selected.concat(match(v,sectorOptions().concat(state.selected))||v));state.dirty=true;inp.value='';checkGroup('f-services','services-options',sectorOptions(),'');emit('f-services');}
 el('service-add').addEventListener('click',addService);
 el('service-custom').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addService();}});
 function sectorChanged(){if(groupState['f-services'])checkGroup('f-services','services-options',sectorOptions(),'');}
 let regions=[],rawRegions='',regionsDirty=false;
 const areaChoices=unique(broad.concat(allCounties,allCities,london));
 const regionSelect=el('region-select');const regionGroups=[['UK-wide and regions',broad],...Object.entries(countyGroups).map(([k,v])=>[k+' counties / areas',v]),['Cities and towns',allCities],['London boroughs',london]];
 const used=new Set();for(const [name,items] of regionGroups){const group=make('optgroup',{label:name});unique(items).sort((a,b)=>a.localeCompare(b,'en-GB')).forEach(x=>{if(!used.has(x)){used.add(x);group.append(make('option',{value:x,textContent:x}));}});if(group.children.length)regionSelect.append(group);}
 function renderRegions(){const box=el('region-chips');box.replaceChildren();regions.forEach(value=>{const chip=make('span',{className:'region-chip'}),label=make('span',{textContent:value}),remove=make('button',{type:'button',textContent:'×'});remove.setAttribute('aria-label','Remove '+value);remove.addEventListener('click',()=>{regions=regions.filter(x=>x!==value);regionsDirty=true;renderRegions();emit('f-regions');});chip.append(label,remove);box.append(chip);});el('f-regions').value=regionsDirty?serialiseSelections(regions):rawRegions;}
 function loadRegions(raw){rawRegions=String(raw||'');regionsDirty=false;regions=parseSelections(raw,areaChoices);renderRegions();}
 function addRegion(value){const v=String(value||'').trim();if(!v)return;regions=unique(regions.concat(match(v,areaChoices)||v));regionsDirty=true;renderRegions();emit('f-regions');}
 regionSelect.addEventListener('change',()=>{addRegion(regionSelect.value);regionSelect.value='';});
 el('region-add').addEventListener('click',()=>{addRegion(el('region-custom').value);el('region-custom').value='';});
 el('region-custom').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();el('region-add').click();}});
 function load(p={}){loadAddress(p.registered_address);loadStaff(p.total_staff);loadChecks(p);loadRegions(p.regions);}
 function completeAddress(){const v=el('f-address').value.trim();return !!v&&(!addressDirty||['line1','town','country','postcode'].every(k=>el(ids[k]).value.trim())&&postcodeRE.test(el(ids.postcode).value.trim()));}
 function validateAddress(){if(Object.values(ids).every(id=>el(id).disabled)||!addressDirty||!el('f-address').value.trim())return '';return completeAddress()?'':'Enter the street address, town/city, country and a valid UK postcode.';}
 load();return {load,lockAddress,sectorChanged,completeAddress,validateAddress};
}
const api={init,parseAddress,formatAddress,staffBand,parseSelections,serialiseSelections,cities:cityGroups,counties:countyGroups,regulated,bands};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CanaProfileOptions=api;
})(typeof window!=='undefined'?window:globalThis);
