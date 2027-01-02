// Word layout only. Preserve the stored buyer question and generated answer text.
const {Document,Packer,Paragraph,TextRun,Footer,PageNumber,AlignmentType,BorderStyle,ShadingType,HeadingLevel}=require('docx');
const {placeholderParts,wordCount}=require('./_bid-quality');
const C={navy:'0B1929',teal:'0099AA',ink:'172B3A',muted:'536575',line:'D9E2E8',light:'F1F5F7',red:'C00000',green:'15803D'};
const FONT='Arial';
function run(text,opts={}){return new TextRun({text:String(text??''),font:FONT,size:22,color:C.ink,...opts});}
function p(text,opts={}){
 const {size=22,color=C.ink,bold=false,after=120,before=0,...rest}=opts;
 return new Paragraph({children:[run(text,{size,color,bold})],spacing:{before,after,line:276},...rest});
}
function label(text){return p(text,{size:20,color:C.navy,bold:true,before:160,after:80,keepNext:true});}
function splitQuestion(text){
 const lines=String(text||'').replace(/\r\n?/g,'\n').split('\n');
 const sections={question:[],support:[],guidance:[]};let key='question';
 for(const line of lines){
  if(/^\s*(?:supporting documents to upload|required supporting documents|documents to attach|attachments required)\s*:?\s*$/i.test(line))key='support';
  else if(/^\s*buyer guidance\s*:/i.test(line))key='guidance';
  sections[key].push(line);
 }
 return Object.fromEntries(Object.entries(sections).map(([k,v])=>[k,v.join('\n').trim()]));
}
function buyerParagraphs(text,{size=21,color=C.ink}={}){
 return String(text||'').split('\n').filter(line=>line.trim()).map(line=>p(line,{size,color,after:100}));
}
function questionTitle(parts,q,index){
 const ref=String(q.ref||'').trim();
 const lines=parts.question.split('\n');
 const first=lines[0]?.trim()||'';
 // A short standalone opening title followed by a blank line may be used
 // as the heading. Otherwise keep the full exact text under Question.
 if(ref&&lines.length>2&&!lines[1].trim()&&first.length<=130&&first.length>0&&!/[.?!:]$/.test(first)&&!/^(?:explain|describe|provide|detail|outline|how|what|demonstrate|please|set out|using|confirm|give)\b/i.test(first)){
  if(first===ref||first.startsWith(ref+' '))return {title:first,question:lines.slice(2).join('\n')};
  return {title:ref+' | '+first,question:lines.slice(2).join('\n')};
 }
 return {title:ref||'Question '+(index+1),question:parts.question};
}
function lotText(q,tender,lotName){
 const lots=Array.isArray(tender.lots)?tender.lots:[];
 if(Array.isArray(q.lotRefs)&&q.lotRefs.length){
  return q.lotRefs.map(ref=>{
   const l=lots.find(x=>String(x.ref)===String(ref));
   return l?(l.ref?'Lot '+l.ref+' - ':'')+l.name:'Lot '+ref;
  }).join('; ');
 }
 if(lots.length&&Array.isArray(q.lotRefs)&&!q.lotRefs.length)return 'All lots';
 return lotName?'Selected lot: '+lotName:'';
}
function answerLines(answer){
 const output=[];
 for(const line of String(answer||'').replace(/\r\n?/g,'\n').split('\n')){
  // Long unbroken model paragraphs are easier to review when split at existing
  // sentence boundaries. Preserve every word, punctuation mark and placeholder.
  if(wordCount(line)<150){output.push(line);continue;}
  const sentences=line.split(/(?<=[.!?])\s+(?=[A-Z])/);
  let section='';
  for(const sentence of sentences){
   if(section&&wordCount(section)>=90){output.push(section);section='';}
   section+=(section?' ':'')+sentence;
  }
  if(section)output.push(section);
 }
 return output;
}
function formatAnswer(answer){
 const lines=answerLines(answer);
 const result=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];if(!line.trim())continue;
  // Existing headings remain verbatim. Styling never changes the answer.
  const trimmed=line.trim();
  const heading=trimmed.length<=90&&trimmed.split(/\s+/).length<=12&&!/[.!?,;]$/.test(trimmed)&&!/^\[|^[●•*-]/.test(trimmed)&&lines.slice(i+1).some(l=>l.trim())&&(/^[A-Z]/.test(trimmed))&&(i===0||!lines[i-1].trim()||trimmed.endsWith(':'));
  const children=placeholderParts(line).map(part=>run(part.text,{bold:heading||part.flag,color:part.flag?C.red:heading?C.navy:C.ink}));
  result.push(new Paragraph({children,spacing:{before:heading?130:0,after:heading?80:150,line:276},keepNext:heading,widowControl:true}));
 }
 return result;
}
async function buildBidDocument({tender,clientName,lotName,responses,questions,attachmentNotes=[],auditNotes=[]}){
 if(!responses.length)throw Error('No quality questions available');
 const children=[];
 children.push(p('Cana Bids',{size:34,bold:true,color:C.navy,after:240,border:{bottom:{style:BorderStyle.SINGLE,size:12,color:C.teal,space:12}}}));
 children.push(p('DRAFT TENDER RESPONSES',{size:22,bold:true,color:C.teal,before:600,after:140}));
 children.push(p(tender.title||'Tender response',{size:46,bold:true,color:C.navy,after:240}));
 for(const [key,value] of [['Buyer',tender.org||tender.buyer],['Organisation',clientName],['Selected lot',lotName],['Questions',responses.length]]){
  if(value!==undefined&&value!==null&&String(value))children.push(new Paragraph({children:[run(key+': ',{bold:true,color:C.muted}),run(value)],spacing:{after:150,line:276}}));
 }
 children.push(p('Review before submission',{size:26,bold:true,color:C.navy,before:640,after:100}));
 children.push(p('This is a draft. Review every answer against the official buyer documents and your company records. Complete or verify the information marked in red before submission. Supporting documents and any outstanding checks are listed at the end.',{size:22,color:C.muted,after:200}));
 const items=responses.map((r,i)=>{
  const q=questions[i]||{};
  const parts=splitQuestion(q.question||q.text||r.question);
  return {r,q,parts,...questionTitle(parts,q,i)};
 });
 // Common buyer guidance is reproduced exactly once, and its original scope
 // is listed. Non-identical guidance is kept separately, never merged.
 const guidance=new Map();
 items.forEach(item=>{if(item.parts.guidance){
  const refs=guidance.get(item.parts.guidance)||[];refs.push(item.q.ref||item.title);guidance.set(item.parts.guidance,refs);
 }});
 const common=[...guidance].filter(([,refs])=>refs.length>1);
 if(common.length){
  children.push(p('Buyer guidance',{size:34,bold:true,color:C.navy,pageBreakBefore:true,after:200,keepNext:true}));
  common.forEach(([text,refs],i)=>{
   children.push(label('Guidance '+(i+1)+' | Applies to '+refs.join(', ')));
   children.push(...buyerParagraphs(text,{size:20,color:C.muted}));
  });
 }
 items.forEach(({r,q,parts,title,question},i)=>{
  children.push(p(title,{size:28,bold:true,color:'FFFFFF',pageBreakBefore:true,after:180,keepNext:true,shading:{type:ShadingType.CLEAR,fill:C.navy,color:C.navy},indent:{left:120,right:120},spacing:{before:120,after:180,line:340}}));
  const meta=[];
  if(q.scoring!==undefined&&String(q.scoring).trim())meta.push('Weighting / scoring: '+q.scoring);
  if(q.wordLimit||q.word_limit)meta.push('Word limit: '+(q.wordLimit||q.word_limit));
  else if(r.wordLimit)meta.push('Writing target: '+r.wordLimit+' words (check buyer limit)');
  const lot=lotText(q,tender,lotName);if(lot)meta.push('Applicable lots: '+lot);
  if(meta.length){
   for(const line of meta)children.push(p(line,{size:20,color:C.muted,bold:true,after:80,keepNext:true}));
  }
  children.push(label('Question'));
  children.push(...buyerParagraphs(question));
  if(parts.support){
   const [supportHeading,...supportLines]=parts.support.split('\n');
   children.push(label(supportHeading));
   // Keep the original buyer wording and bullets, including naming instructions.
   children.push(...buyerParagraphs(supportLines.join('\n'),{size:20,color:C.muted}));
  }
  if(parts.guidance){
   const sharedIndex=common.findIndex(([text])=>text===parts.guidance);
   if(sharedIndex>=0)children.push(p('Buyer guidance: see Guidance '+(sharedIndex+1)+' at the front of this document.',{size:19,color:C.muted,after:100}));
   else{const [heading,...lines]=parts.guidance.split('\n');children.push(label(heading));children.push(...buyerParagraphs(lines.join('\n'),{size:20,color:C.muted}));}
  }
  children.push(p('Supplier response',{size:28,bold:true,color:C.navy,before:240,after:100,keepNext:true,border:{top:{style:BorderStyle.SINGLE,size:6,color:C.teal,space:8}}}));
  if(typeof r.wordCount==='number'){
   const count=wordCount(r.answer),over=r.wordLimit&&count>r.wordLimit;
   const limit=r.wordLimit?' / '+r.wordLimit+' words':' words';
   children.push(p('Word count: '+count+limit+(over?' | Over limit, shorten before submitting':''),{size:19,bold:true,color:over?C.red:C.green,after:180,keepNext:true}));
  }
  children.push(...formatAnswer(r.answer));
 });
 if(attachmentNotes.length){
  children.push(p('Supporting documents checklist',{size:32,bold:true,color:C.navy,pageBreakBefore:true,after:160,keepNext:true}));
  children.push(p('Prepare the following buyer-requested files from your own records. Check the official portal for exact filenames, format and all other requirements.',{color:C.muted}));
  for(const note of attachmentNotes)children.push(p(note,{bullet:{level:0},after:120}));
 }
 if(auditNotes.length){
  children.push(p('Checks before submission',{size:32,bold:true,color:C.navy,pageBreakBefore:true,after:160,keepNext:true}));
  children.push(p('These checks are not part of your bid answers. Resolve them before submitting.',{color:C.muted}));
  for(const note of [...new Set(auditNotes)])children.push(p(note,{color:C.red,after:120}));
 }
 const footer=new Footer({children:[new Paragraph({children:[run('Confidential | Cana Bids  •  ',{size:18,color:C.muted}),new TextRun({children:['Page ',PageNumber.CURRENT],font:FONT,size:18,color:C.muted})],alignment:AlignmentType.RIGHT,border:{top:{style:BorderStyle.SINGLE,size:4,color:C.line,space:8}},spacing:{before:140,after:0}})]});
 const doc=new Document({styles:{default:{document:{run:{font:FONT,size:22,color:C.ink},paragraph:{spacing:{line:276,after:120}}}}},sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1040,right:1080,bottom:1040,left:1080,footer:440}}},footers:{default:footer},children}]});
 return Packer.toBuffer(doc);
}
module.exports={buildBidDocument,splitQuestion,formatAnswer,lotText,answerLines};
