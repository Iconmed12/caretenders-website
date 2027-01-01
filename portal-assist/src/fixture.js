'use strict';
const {fields}=require('./questionnaire');
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
function fixture(values={}) {
 const groups=[...new Set(fields.map(f=>f.section))];
 const controls=groups.map(group=>'<section class="panel"><h2>'+esc(group)+'</h2>'+fields.filter(f=>f.section===group).map(f=>{
   const val=values[f.id]||'',marker=f.required?' <span class="required">*</span>':'';
   let control;
   if(f.type==='textarea')control='<textarea id="'+f.id+'" rows="4">'+esc(val)+'</textarea>';
   else if(f.type==='select')control='<select id="'+f.id+'"><option value="">Choose an option</option>'+f.options.map(o=>'<option'+(o===val?' selected':'')+'>'+esc(o)+'</option>').join('')+'</select>';
   else if(f.type==='checkbox')control='<input id="'+f.id+'" type="checkbox"'+(val?' checked':'')+'>';
   else control='<input id="'+f.id+'" type="'+f.type+'"'+(f.type==='text'?' value="'+esc(val)+'"':'')+'>';
   return '<div class="field" data-question="'+f.id+'" data-section="'+esc(f.section)+'" data-required="'+f.required+'" data-type="'+f.type+'"><label for="'+f.id+'">'+esc(f.label)+marker+'</label>'+control+'</div>';
 }).join('')+'</section>').join('');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Procurement test portal</title><style>*{box-sizing:border-box}body{margin:0;background:#f5f7fa;font:14px Arial,sans-serif;color:#18283d}header{background:#16344e;color:white;padding:16px 22px;display:flex;justify-content:space-between}header b{font-size:16px}main{max-width:850px;margin:24px auto;padding:0 20px}h1{font-size:23px;margin:0 0 8px}p{color:#526477;font-size:13px;margin:0 0 22px}.panel{background:white;border:1px solid #d9e1e8;border-radius:7px;padding:18px;margin:12px 0}h2{font-size:15px;margin:0 0 16px}.field{display:grid;grid-template-columns:1fr;gap:7px;margin:14px 0}.field label{font-weight:600;font-size:13px}.required{color:#a83333}input:not([type=checkbox]),select,textarea{width:100%;padding:9px;border:1px solid #b9c7d4;border-radius:4px;color:#18283d;background:#fff;font:inherit}input[type=checkbox]{width:18px;height:18px;accent-color:#087d80}.warn{padding:12px;background:#fdf5dc;border:1px solid #efdca4;border-radius:5px;font-size:12px;color:#6f5110}.draft{color:#087d80;font-size:12px;font-weight:bold}</style></head><body><header><b>Procurement test portal</b><span>Sandbox only</span></header><main><h1>Supplier questionnaire</h1><p><span class="draft">Draft</span> · Sample procurement exercise · No real supplier information</p>'+controls+'<p class="warn">No submission mechanism exists in this sandbox. Declarations and uploads require human review.</p></main></body></html>';
}
module.exports={fixture};
