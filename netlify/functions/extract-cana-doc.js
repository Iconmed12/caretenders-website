const { requireAdmin } = require('./_admin-auth');
const { xlsxText } = require('./_xlsx-text');
exports.handler = async event=>{
  const cors={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS'};
  const reply=(statusCode,body)=>({statusCode,headers:cors,body:JSON.stringify(body)});
  if(event.httpMethod==='OPTIONS')return reply(200,{});
  const denied=await requireAdmin(event,'extract-cana-doc',cors);if(denied)return denied;
  try{
    const {fileBase64,fileName='',fileType=''}=JSON.parse(event.body||'{}');
    if(typeof fileBase64!=='string'||!fileBase64)return reply(400,{error:'No file provided'});
    if(fileBase64.length>5500000)return reply(400,{error:'File is too large; split it into smaller documents.'});
    const buffer=Buffer.from(fileBase64,'base64'),name=String(fileName).toLowerCase();
    let result='';
    if(name.endsWith('.xlsx')||fileType==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')result=await xlsxText(buffer);
    else if(name.endsWith('.pdf')||fileType==='application/pdf')result=(await require('pdf-parse')(buffer)).text||'';
    else if(name.endsWith('.docx')||fileType==='application/vnd.openxmlformats-officedocument.wordprocessingml.document')result=(await require('mammoth').extractRawText({buffer})).value||'';
    else if(/\.(txt|csv)$/.test(name)||['text/plain','text/csv'].includes(fileType)){
      result=buffer.toString('utf8');if(result.includes('\u0000')||result.includes('\uFFFD')||/^PK\x03\x04/.test(result))throw Error('Not a valid UTF-8 text file.');
    } else return reply(400,{error:'Use PDF, DOCX, XLSX, CSV or TXT. Convert older Word documents to DOCX first.'});
    const extractedText=result.replace(/\r\n?/g,'\n').replace(/\n{3,}/g,'\n\n').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g,' ').trim();
    if(extractedText.length<20)return reply(400,{error:'No readable text. For scanned PDFs, use OCR first.'});
    if(extractedText.length>160000)return reply(400,{error:'Document exceeds the 160,000-character extraction limit. Split it into sections; no text was silently truncated.'});
    return reply(200,{text:extractedText,length:extractedText.length,fileName});
  }catch(err){return reply(400,{error:'Could not read document: '+err.message});}
};
