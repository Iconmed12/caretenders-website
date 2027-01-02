// Extract values, not formulas or embedded objects, from an OOXML workbook.
function xmlText(v) {
  return String(v||'').replace(/&#(x[0-9a-f]+|[0-9]+);|&(amp|lt|gt|quot|apos);/gi,(m,num,name)=>{
    if(num){const code=num[0].toLowerCase()==='x'?parseInt(num.slice(1),16):Number(num);return code>=0&&code<=0x10ffff?String.fromCodePoint(code):'';}
    return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[name.toLowerCase()]||m;
  });
}
function textNodes(xml){return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m=>xmlText(m[1])).join('');}
function sheetRows(xml,strings) {
  let result=[];
  for(const row of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)){
    const cells=[];
    for(const c of row[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
      const ref=(c[1].match(/\br="([^"]+)"/)||[])[1]||'';
      const type=(c[1].match(/\bt="([^"]+)"/)||[])[1]||'';
      const raw=(String(c[2]||'').match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)||[])[1]||'';
      const v=type==='s'?strings[Number(raw)]||'':type==='inlineStr'?textNodes(c[2]||''):xmlText(raw);
      if(v.trim())cells.push((ref?ref+': ':'')+v);
    }
    if(cells.length)result.push(cells.join(' | '));
  }
  return result.join('\n');
}
async function xlsxText(buffer){
  const zip=await require('jszip').loadAsync(buffer);
  const files=Object.values(zip.files).filter(f=>!f.dir);
  if(files.length>3000||files.reduce((n,f)=>n+(f._data?.uncompressedSize||0),0)>30*1024*1024)throw Error('Workbook is too large; split it into smaller sheets.');
  const shared=zip.file('xl/sharedStrings.xml');
  const strings=shared?[...(await shared.async('string')).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m=>textNodes(m[1])):[];
  const sheets=Object.keys(zip.files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  if(!sheets.length)throw Error('No readable worksheets found.');
  let output=[];
  for(const name of sheets)output.push(name+'\n'+sheetRows(await zip.file(name).async('string'),strings));
  return output.join('\n\n');
}
module.exports={xlsxText,sheetRows};
