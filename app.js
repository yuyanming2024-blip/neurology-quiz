'use strict';
const $=(s,p=document)=>p.querySelector(s);
const $$=(s,p=document)=>Array.from(p.querySelectorAll(s));
const DAY=86400000;
function h(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));}
function short(text,n=88){let v=String(text||'').replace(/\s+/g,' ').trim();return v.length>n?v.slice(0,n)+'…':v;}
function dateText(t){return t?new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'尚未保存';}
function dayKey(t=Date.now()){const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function shuffle(a){const s=a.slice();for(let i=s.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[s[i],s[j]]=[s[j],s[i]];}return s;}
function hashText(s){let v=2166136261;for(let i=0;i<s.length;i++){v^=s.charCodeAt(i);v=Math.imul(v,16777619);}return(v>>>0).toString(36);}
function safeLocalGet(k){try{return localStorage.getItem(k);}catch{return null;}}
function safeLocalSet(k,v){try{localStorage.setItem(k,v);return true;}catch(e){app.storageAlert='本地备份写入失败。请立即导出学习进度备份。';return false;}}
function tryJSON(s){try{return JSON.parse(s);}catch{return null;}}
function textData(s){return s instanceof ArrayBuffer?s:undefined;}
function notify(text){const node=$('#toast');node.textContent=text;node.classList.add('show');clearTimeout(notify.t);notify.t=setTimeout(()=>node.classList.remove('show'),app.view==='quiz'?1900:3200);}
function setBusy(text){const banner=$('#busyBanner');if(banner){banner.textContent=text||'';banner.classList.toggle('hidden',!text);}}
function bufferDownload(filename,content,mime='application/json;charset=utf-8'){const u=URL.createObjectURL(new Blob([content],{type:mime}));let a=document.createElement('a');a.href=u;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000);}
function readFileAsText(file){return file.text();}
function getSelectedBank(){return app.banks.get(app.meta.selected)||app.banks.values().next().value;}
function ensureProgress(sid){if(!app.progress.has(sid))app.progress.set(sid,{id:sid,items:{},activity:{},updatedAt:0});return app.progress.get(sid);}
function getRec(sid,qid){return ensureProgress(sid).items[qid]||{};}
function activeSession(){return app.sessions.get(app.meta.selected)||null;}
function openDB(){
 return new Promise(resolve=>{
  if(!('indexedDB' in window))return resolve(null);
  let r;
  try{r=indexedDB.open(IDB_NAME,1);}catch{return resolve(null);}
  r.onupgradeneeded=()=>{
    const db=r.result;
    for(const name of ['banks','progress','sessions','meta'])if(!db.objectStoreNames.contains(name))db.createObjectStore(name,{keyPath:'id'});
  };
  r.onsuccess=()=>resolve(r.result);
  r.onerror=()=>resolve(null);
  r.onblocked=()=>resolve(null);
 });
}
function idbGetAll(store){
 if(!app.db)return Promise.resolve([]);
 return new Promise((resolve,reject)=>{
  const tx=app.db.transaction(store,'readonly'),req=tx.objectStore(store).getAll();
  req.onsuccess=()=>resolve(req.result||[]);
  req.onerror=()=>reject(req.error);
 });
}
function idbWrite(itemsByStore){
 if(!app.db)return Promise.resolve(false);
 return new Promise((resolve,reject)=>{
  const names=Object.keys(itemsByStore);
  let tx;try{tx=app.db.transaction(names,'readwrite');}catch(e){return reject(e);}
  tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  for(const name of names)for(const item of itemsByStore[name])tx.objectStore(name).put(item);
 });
}
function saveMeta(){
 app.meta.updatedAt=Date.now();
 safeLocalSet(META_KEY,JSON.stringify(app.meta));
 if(app.db)app.saving=app.saving.then(()=>idbWrite({meta:[{id:'main',value:structuredClone(app.meta)}]}))
   .catch(e=>{app.storageAlert='保存偏好设置时遇到错误：'+e.message;});
}
function rescueSnapshot(sid){
 const p=ensureProgress(sid);
 const s=app.sessions.get(sid)||null;
 return{updatedAt:Date.now(),progress:p,session:s};
}
function immediateMirror(sid){
 const p=ensureProgress(sid);p.updatedAt=Date.now();
 const s=app.sessions.get(sid);
 if(s)s.updatedAt=p.updatedAt;
 safeLocalSet(RESCUE_PREFIX+sid,JSON.stringify(rescueSnapshot(sid)));
 app.savedAt=p.updatedAt;updateSavePill();
}
function saveSubject(sid){
 immediateMirror(sid);
 if(app.db){
  const p=structuredClone(ensureProgress(sid)),s=app.sessions.get(sid);
  const values={progress:[p]};
  if(s)values.sessions=[structuredClone(s)];
  app.saving=app.saving.then(()=>idbWrite(values)).catch(e=>{
   app.storageAlert='数据库写入失败：'+e.message+'。请导出学习进度备份。';
   updateSavePill('⚠ 保存异常，请备份');
  });
 }
}
function normalizedBankSignature(b){
 const normal=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
 const fingerprints=b.questions.map(q=>{
  const ans=q.options?.length?q.options.filter(o=>String(q.answer||'').includes(o.key)).map(o=>normal(o.text)).sort().join(','):normal(q.answer);
  return importItemKey(q)+'⇒'+ans;
 });
 return hashText(fingerprints.sort().join('|'));
}
async function installBank(raw){
 const b=normalizeBank(raw,raw?.name);
 if(!b||!b.questions.length)throw Error('题库结构无法识别，或没有有效题目。');
 const old=app.banks.get(b.id);
 if(old?.id===SITE.id || (SITE.key==='gp'&&['gp-theory','gp-practice'].includes(b.id)))return {status:'existing',id:SITE.id,name:SITE.name,count:b.questions.length};
 // 相同科目及同样的题目不会被重复导入；旧有作答进度完全保留。
 const duplicate=[...app.banks.values()].find(existing=>
  courseName(existing)===courseName(b)&&existing.questions.length===b.questions.length&&
  normalizedBankSignature(existing)===normalizedBankSignature(b));
 if(duplicate)return{status:'existing',id:duplicate.id,name:duplicate.name,count:duplicate.questions.length};
 if(old){
  const ok=confirm(`题库「${b.name}」已有 ${old.questions.length} 题，新文件含 ${b.questions.length} 题。替换题目？已做题记录仍会按题目 ID 保留。`);
  if(!ok)return{status:'existing',id:old.id,name:old.name,count:old.questions.length};
 }
 if(app.db)await idbWrite({banks:[structuredClone(b)]});
 else {
  if(!safeLocalSet(STORE+'bank:'+b.id,JSON.stringify(b)))app.storageAlert='此浏览器不允许持久化新题库；本次导入仅在当前页面有效，请改用固定的 HTTPS 网址或导出题库备份。';
 }
 app.banks.set(b.id,b); indexBanks();
 if(app.meta.hiddenSeedIds?.includes(b.id)){app.meta.hiddenSeedIds=app.meta.hiddenSeedIds.filter(x=>x!==b.id);saveMeta();}
 ensureProgress(b.id);
 return{status:old?'updated':'added',id:b.id,name:b.name,count:b.questions.length};
}
function cleanQuestion(raw,sid,index){
 if(!raw||typeof raw!=='object')return null;
 let stem=String(raw.stem??raw.question??raw.title??'').trim();
 if(!stem)return null;
 let options=Array.isArray(raw.options)?raw.options.map((x,i)=>{
  if(typeof x==='string')return{key:String.fromCharCode(65+i),text:x};
  return{key:String(x?.key??x?.value??String.fromCharCode(65+i)).trim().toUpperCase(),text:String(x?.text??x?.label??'').trim()};
 }).filter(x=>x.text):[];
 const ans=String(raw.answer??raw.correct??(Array.isArray(raw.correctValues)?raw.correctValues.join(''):'')).trim();
 const normalizedKey=ans.toUpperCase().replace(/[，、,\s]/g,'');
 const keyed=!!options.length&&/^[A-H]+$/.test(normalizedKey)&&[...normalizedKey].every(c=>options.some(x=>x.key===c));
 let type=keyed?(normalizedKey.length>1?'multi':'single'):(options.length?'unkeyed':'free');
 if(raw.type==='free'&&!options.length)type='free';
 return{
  answerConflict:!!raw.answerConflict,id:String(raw.id??`${sid}-q${String(index+1).padStart(4,'0')}`),
  number:Number(raw.number)||index+1,stem,
  options,answer:keyed?normalizedKey:ans,
  explanation:String(raw.explanation??raw.analysis??raw.explain??'').trim(),
  type,source:String(raw.source??'').trim(),
  section:String(raw.section??raw.group??'').trim(),
  chapter:String(raw.chapter??'').trim(),
  examType:String(raw.examType??'').trim(),
  originalNumber:raw.originalNumber??raw.number??index+1
 };
}
function normalizeBank(raw,fallback){
 if(!raw||typeof raw!=='object'||!Array.isArray(raw.questions))return null;
 const name=String(raw.name??raw.subject??fallback??'未命名题库').trim().slice(0,90)||'未命名题库';
 const suggested=String(raw.id??'').trim();
 const unique=suggested||'import-'+hashText(name+'#'+raw.questions.length+'#'+String(raw.questions[0]?.stem??raw.questions[0]?.question??'').slice(0,100));
 const id=unique.replace(/[^\w\u3400-\u9fff.:-]/g,'-').slice(0,130);
 const questions=raw.questions.map((q,i)=>cleanQuestion(q,id,i)).filter(Boolean);
 if(!questions.length)return null;
 const used=new Set();
 for(let i=0;i<questions.length;i++){
  let id0=questions[i].id; if(Object.hasOwn(Object.prototype,id0)||!id0)questions[i].id=id0='item-'+i;
  while(used.has(id0)){id0=id0+'-dup-'+i;questions[i].id=id0;}
  used.add(id0);
 }
 return{id,name,course:String(raw.course||'').trim(),description:String(raw.description||'').slice(0,400),questions,
         importedAt:raw.importedAt||Date.now(),schema:'quiz-hub-bank-v1'};
}
function groupLegacyQuestions(arr){
 const groups=new Map();
 for(const q of arr){
  const s=String(q?.source||'导入的题库');
  if(!groups.has(s))groups.set(s,[]);
  groups.get(s).push(q);
 }
 const idMap={'上篇':'tcm-upper','中篇':'tcm-middle','下篇':'tcm-lower'};
 return[...groups.entries()].map(([name,qs])=>({
  id:idMap[name]||'import-'+hashText(name+'#'+qs.length+'#'+String(qs[0]?.stem||'')),
  name:['上篇','中篇','下篇'].includes(name)?'中医综合 · '+name:name,
  questions:qs
 }));
}
function normalizeInputJSON(payload,fallback){
 if(!payload)return[];
 if(Array.isArray(payload)){
  if(!payload.length)return[];
  if(payload.every(x=>x&&typeof x==='object'&&'stem' in x)&&payload.some(x=>x.source))return groupLegacyQuestions(payload).map(x=>normalizeBank(x,x.name)).filter(Boolean);
  return[normalizeBank({name:fallback,questions:payload},fallback)].filter(Boolean);
 }
 if(payload.format==='QUIZ_HUB_BACKUP_V2')return[];
 if(payload.format==='TCM_STUDY_PROGRESS_V1')return[];
 if(Array.isArray(payload.questions))return[normalizeBank(payload,fallback)].filter(Boolean);
 if(Array.isArray(payload.subjects))return payload.subjects.flatMap(x=>normalizeInputJSON(x,x.name||fallback));
 if(Array.isArray(payload.banks))return payload.banks.flatMap(x=>normalizeInputJSON(x,x.name||fallback));
 return[];
}
function parseParagraphs(lines,baseName){
 let current=null,mode='',out=[];
 function finish(){
  if(!current)return;
  const ans=current.answer.trim().replace(/[，、,\s]/g,'').toUpperCase();
  const allOpt=current.options.map(x=>x.key);
  const isKey=current.options.length&&/^[A-H]+$/.test(ans)&&[...ans].every(k=>allOpt.includes(k));
  current.type=isKey?(ans.length>1?'multi':'single'):(current.options.length?'unkeyed':'free');
  if(isKey)current.answer=ans;
  out.push(current);current=null;
 }
 for(let text of lines){
  text=String(text||'').trim();
  if(!text||/^-{10,}$/.test(text))continue;
  const question=text.match(/^(\d{1,5})\s*[.．、]\s*([\s\S]+)$/);
  if(question){
    finish();current={number:Number(question[1]),stem:question[2].trim(),options:[],answer:'',explanation:''};
    mode='stem';continue;
  }
  if(!current)continue;
  const option=text.match(/^([A-H])\s*[.．、:：)]\s*([\s\S]*)$/);
  if(option&&['stem','option'].includes(mode)){
    current.options.push({key:option[1],text:option[2].trim()});mode='option';continue;
  }
  const answer=text.match(/^答案\s*[:：]\s*([\s\S]*)$/);
  if(answer){current.answer=answer[1].trim();mode='answer';continue;}
  const expl=text.match(/^解析\s*[:：]\s*([\s\S]*)$/);
  if(expl){current.explanation=expl[1].trim();mode='explanation';continue;}
  if(mode==='stem')current.stem+=' '+text;
  else if(mode==='option'&&current.options.length)current.options.at(-1).text+=' '+text;
  else if(mode==='answer')current.answer+=' '+text;
  else if(mode==='explanation')current.explanation+=' '+text;
 }
 finish();
 const name=baseName.replace(/\.(docx|txt|md)$/i,'').trim();
 return normalizeBank({name,questions:out},name);
}
async function parseDocxFile(content,filename){
 const z=await JSZip.loadAsync(content);
 const part=z.file('word/document.xml');
 if(!part)throw Error('DOCX 缺少 word/document.xml。');
 const xml=await part.async('string');
 const d=new DOMParser().parseFromString(xml,'application/xml');
 if(d.querySelector('parsererror'))throw Error('Word XML 内容无法解析。');
 const uri='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const pNodes=Array.from(d.getElementsByTagNameNS(uri,'p'));
 const ps=pNodes.map(p=>{
   // Word 软换行会拆开 w:t。拼接文本保持原词句，段落边界用于识别题号/选项/答案。
   const ts=Array.from(p.getElementsByTagNameNS(uri,'t'));
   return ts.map(n=>n.textContent).join('').trim();
 }).filter(Boolean);
 const bank=parseParagraphs(ps,filename.split('/').pop());
 if(!bank||!bank.questions.length)throw Error('未发现带题号的题目段落（例如 1.题干）。');
 const gradeable=bank.questions.filter(q=>q.type==='single'||q.type==='multi').length;
 if(!gradeable&&bank.questions.every(q=>q.type==='unkeyed')){
  throw Error('识别到选项，但未识别逐题答案。请导入原始带“答案:”标记的 DOCX，或题库 JSON。');
 }
 return[bank];
}
function parseHtmlQuestionBank(htmlText,filename){
 const matched=htmlText.match(/<script[^>]*\bid=["'](?:questionData|seedBanks)["'][^>]*>([\s\S]*?)<\/script>/i);
 if(!matched)return[];
 const data=tryJSON(matched[1]);
 return normalizeInputJSON(data,filename.replace(/\.html?$/i,''));
}
async function parseTextBank(fileText,filename){
 const lines=fileText.split(/\r?\n/);
 const q=parseParagraphs(lines,filename.split('/').pop());
 if(!q||q.questions.length===0)throw Error('TXT 中未检测到题目编号。');
 return[q];
}

function importedZipCourse(zipName,path){
 const parts=path.split('/').filter(Boolean);
 const top=parts[0]||zipName.replace(/\.zip$/i,'');
 let name=top;
 const paren=top.match(/[（(]([^）)]+)[）)]?/);
 if(paren&&paren[1].length>=2&&paren[1].length<=30)name=paren[1];
 else if(/^(全部|合集|汇总|文档|文件|资料)(题库)?$/i.test(top)&&parts.length>2)name=parts[1];
 name=name.replace(/\.分章节版.*$/,'').replace(/\.zip$/i,'').replace(/[（(]$/,'').trim();
 return name||zipName.replace(/\.zip$/i,'')||'导入题库';
}
function inferWordChapter(sourcePath){
 const parts=sourcePath.split('/').filter(Boolean);
 const type=parts.at(-2)||'其他题型';
 const raw=parts.at(-3)||'未分章';
 if(parts.some(t=>/汇总/.test(t)))return{section:'汇总补充',chapter:type+' · 汇总独有题',examType:type,isSummary:true};
 if(raw==='十、朊粒病')return{section:'十、朊粒病',chapter:'朊粒病',examType:type,isSummary:false};
 const numeric=raw.match(/^(\d{1,2})(.+)$/);
 if(numeric){
  const section=String(Number(numeric[1])).padStart(2,'0')+' · '+numeric[2].trim();
  return{section,chapter:numeric[2].trim(),examType:type,isSummary:false};
 }
 const m=raw.match(/^[（(]([^）)]+)[）)](.*)$/);
 if(m){
  const s=m[1].trim().replace(/^([一二三四五六七八九十]+)[、，\s]?(.*)$/,'$1、$2');
  const name=m[2].trim().replace(/^(\d+)(\D)/,'$1 · $2');
  return{section:s||'其他专题',chapter:name||raw,examType:type,isSummary:false};
 }
 return{section:'其他专题',chapter:raw,examType:type,isSummary:false};
}
function importItemKey(q){
 const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
 const optionKey=(q.options||[]).map(o=>normalize(o.text)).sort().join('|');
 return normalize(q.stem)+'||'+optionKey;
}
function importAnswerKey(q){
 const clean=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
 if(['single','multi'].includes(q.type)){
   return (q.options||[]).filter(o=>q.answer.includes(o.key)).map(o=>clean(o.text)).sort().join('|');
 }
 return clean(q.answer);
}
function mergeWordChapters(chunks,title){
 const ordered=chunks.sort((a,b)=>Number(a.meta.isSummary)-Number(b.meta.isSummary));
 const bySubject=new Map();
 for(const chunk of ordered){
  const title=chunk.course;
  if(!bySubject.has(title))bySubject.set(title,new Map());
  const store=bySubject.get(title);
  for(const q0 of chunk.questions){
   const q={...q0,section:chunk.meta.section,chapter:chunk.meta.chapter,
     examType:chunk.meta.examType,source:chunk.path,originalNumber:q0.number};
   const key=importItemKey(q)+'||'+importAnswerKey(q);
   const dup=store.get(key);
   if(dup){
     if(!dup.explanation&&q.explanation)dup.explanation=q.explanation;
     continue;
   }
   q.id='word-'+hashText(key)+'-'+hashText([...key].reverse().join(''));
   store.set(key,q);
  }
 }
 const combined=[];
 for(const [course,map] of bySubject){
  const q=[...map.values()];
  q.sort((a,b)=>a.section.localeCompare(b.section,'zh-CN')||
                    a.chapter.localeCompare(b.chapter,'zh-CN')||
                    a.examType.localeCompare(b.examType,'zh-CN')||a.originalNumber-b.originalNumber);
  q.forEach((x,i)=>x.number=i+1);
  combined.push(normalizeBank({
   id:'zip-'+hashText(course+'|'+q.length+'|'+importItemKey(q[0])),
   name:course+' · 综合去重版',
   course:course,
   description:'按压缩包中的 Word 章节结构自动合并、去重、分组。',
   questions:q
  },course));
 }
 return combined.filter(Boolean);
}
async function parseZipBuffer(input,filename,depth=0){
 if(depth>2)throw Error('嵌套 ZIP 层数过多。');
 const zip=await JSZip.loadAsync(input);
 const files=Object.values(zip.files).filter(f=>!f.dir&&!f.name.startsWith('__MACOSX/')&&!f.name.includes('/.'));
 if(files.length>1800)throw Error('ZIP 内文件数超过 1800，请拆分导入。');
 const sizeTotal=files.reduce((n,f)=>n+(f._data?.uncompressedSize||0),0);
 if(sizeTotal>250*1024*1024)throw Error('ZIP 解压后总体积过大，已停止以保护浏览器。');
 const isType=(file,regex)=>regex.test(file.name);
 const result=[],errors=[];
 const parseItem=async(f,kind)=>{
  try{
   if((f._data?.uncompressedSize||0)>32*1024*1024)throw Error('单个文件解压超过 32 MB 限额');
   if(kind==='json'){
    const data=tryJSON(await f.async('string'));
    if(!data)throw Error('不是有效 JSON');
    result.push(...normalizeInputJSON(data,f.name.split('/').pop().replace(/\.json$/i,'')));
   }
   if(kind==='zip'){
    const nested=await parseZipBuffer(await f.async('uint8array'),f.name,depth+1);
    result.push(...nested.banks);errors.push(...nested.errors);
   }
   if(kind==='html')result.push(...parseHtmlQuestionBank(await f.async('string'),f.name));
  }catch(e){errors.push('• '+f.name+'：'+e.message);}
 };
 const jsons=files.filter(f=>isType(f,/\.json$/i));
 const nested=files.filter(f=>isType(f,/\.zip$/i));
 const htmls=files.filter(f=>isType(f,/\.html?$/i));
 const docs=files.filter(f=>isType(f,/\.docx$/i));
 const txts=files.filter(f=>isType(f,/\.(txt|md)$/i));
 for(const f of jsons)await parseItem(f,'json');
 for(const f of nested)await parseItem(f,'zip');
 if(!result.length)for(const f of htmls)await parseItem(f,'html');
 // 对含大量 Word 的章节版 ZIP：只读取 Word，跳过同名 TXT/Excel 副本；
 // 合并成一套主科目 → 分类 → 章节，而非把每个 A1.docx 注册为新题库。
 if(!result.length&&docs.length){
  const parts=[];
  const order=docs.slice().sort((a,b)=>{
    const summary=x=>/汇总/.test(x.name)?1:0;
    return summary(a)-summary(b)||a.name.localeCompare(b.name,'zh-CN');
  });
  for(let i=0;i<order.length;i++){
   const f=order[i];
   try{
    if((f._data?.uncompressedSize||0)>32*1024*1024)throw Error('单个 Word 超过 32 MB 限额');
    const b=(await parseDocxFile(await f.async('uint8array'),f.name))[0];
    const course=importedZipCourse(filename,f.name);
    const meta=inferWordChapter(f.name);
    parts.push({course,meta,path:f.name,questions:b.questions});
   }catch(e){errors.push('• '+f.name+'：'+e.message);}
   if(i%12===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(parts.length)result.push(...mergeWordChapters(parts,filename));
 }
 if(!result.length&&!docs.length){
  for(const f of txts){
   try{
    result.push(...await parseTextBank(await f.async('string'),f.name));
   }catch(e){errors.push('• '+f.name+'：'+e.message);}
  }
 }
 if(!result.length&&!errors.length)errors.push('ZIP 中未找到可识别的 JSON、Word 或旧版题库 HTML。');
 return{banks:result,errors,scanned:files.length};
}
async function parseExternalFile(file){
 const name=file.name.toLowerCase();
 if(file.size>140*1024*1024)throw Error('文件超过 140 MB 上限。');
 if(name.endsWith('.zip'))return parseZipBuffer(file,file.name,0);
 if(name.endsWith('.docx'))return{banks:await parseDocxFile(file,file.name),errors:[],scanned:1};
 if(name.endsWith('.json')){
  const v=tryJSON(await file.text());
  if(v?.format==='QUIZ_HUB_BACKUP_V2'){await restoreBackup(v);return{banks:[],errors:['已恢复完整学习备份。'],scanned:1};}
  if(v?.format==='TCM_STUDY_PROGRESS_V1'){await restoreLegacyProgress(v);return{banks:[],errors:['已导入中医题库旧版学习记录。'],scanned:1};}
  const banks=normalizeInputJSON(v,file.name.replace(/\.json$/i,''));
  return{banks,errors:[],scanned:1};
 }
 if(name.endsWith('.html')||name.endsWith('.htm'))return{banks:parseHtmlQuestionBank(await file.text(),file.name),errors:[],scanned:1};
 if(name.endsWith('.txt')||name.endsWith('.md'))return{banks:await parseTextBank(await file.text(),file.name),errors:[],scanned:1};
 throw Error('目前支持 ZIP、DOCX、JSON、TXT、MD 和原题库 HTML；暂不直接解析 PDF。');
}
async function processFiles(files){
 const selected=Array.from(files||[]);
 if(!selected.length)return;
 let found=[],issues=[],totalFiles=0;
 setBusy('正在扫描 '+selected.length+' 个文件，检查题目与答案…');
 try{
  for(const file of selected){
   try{
    const rs=await parseExternalFile(file);
    totalFiles+=rs.scanned||0;
    found.push(...(rs.banks||[]));
    issues.push(...(rs.errors||[]));
   }catch(e){issues.push('• '+file.name+'：'+e.message);}
  }
  const unique=new Map();
  for(const b of found)unique.set(b.id,b);
  let newCount=0,updated=0,failed=0;
  const installed=[];
  for(const b of unique.values()){
    try{
      const info=await installBank(b);
      installed.push(info);
      if(info.status==='added')newCount++;else updated++;
    }catch(e){failed++;issues.push('• '+b.name+'：保存失败 - '+e.message);}
  }
  if(installed.length){
   app.meta.selected=installed[0].id;
   saveMeta();
  }
  const s=installed.map(b=>(b.status==='existing'?'＝ ':'✓ ')+b.name+' · '+b.count+' 题').join('\n');
  app.importReport=`本次扫描：${selected.length} 个上传文件，压缩包中识别 ${totalFiles} 个项目\n新增科目：${newCount}　更新/已存在：${updated}　失败：${failed}\n\n${s||'没有识别到新题库。'}${issues.length?'\n\n注意事项：\n'+issues.join('\n'):''}`;
  app.resultIndex=null;changeView('import');
  notify(installed.length?`已加载 ${installed.length} 科，共 ${installed.reduce((s,b)=>s+b.count,0)} 题。`:'扫描完成，请查看导入结果。');
 }finally{setBusy('');}
}
function setupDnD(){
 const overlay=$('#dropOverlay');
 window.addEventListener('dragenter',e=>{
  if(e.dataTransfer?.types&&Array.from(e.dataTransfer.types).includes('Files')){e.preventDefault();overlay.classList.add('active');}
 });
 window.addEventListener('dragover',e=>{if(e.dataTransfer?.types&&Array.from(e.dataTransfer.types).includes('Files'))e.preventDefault();});
 window.addEventListener('dragleave',e=>{if(!e.relatedTarget||!document.documentElement.contains(e.relatedTarget))overlay.classList.remove('active');});
 window.addEventListener('drop',e=>{
  if(e.dataTransfer?.files?.length){e.preventDefault();overlay.classList.remove('active');if($('dialog[open]'))return;processFiles(e.dataTransfer.files);}
 });
 $('#filePicker').addEventListener('change',e=>{const files=Array.from(e.target.files);e.target.value='';processFiles(files);});
 $('#backupPicker').addEventListener('change',async e=>{
  const f=e.target.files?.[0];e.target.value='';if(!f)return;
  try{const data=tryJSON(await f.text());if(data?.format==='QUIZ_HUB_BACKUP_V2')await restoreBackup(data);
  else if(data?.format==='TCM_STUDY_PROGRESS_V1')await restoreLegacyProgress(data);
  else throw Error('备份文件格式不受支持');render();
  }catch(err){notify('导入失败：'+err.message);}
 });
}

function percent(n,t){return t?Math.min(100,Math.round(100*n/t)):0;}
function pill(text,variant=''){return `<span class="badge ${variant}">${h(text)}</span>`;}
function statBox(label,num,remark=''){return `<div class="panel stat"><div class="label">${h(label)}</div><div class="num">${h(num)}</div><div class="remark">${h(remark)}</div></div>`;}
const compact = matchMedia('(max-width: 760px)');
const drawer = $('#drawer');
const sidebar = $('#sidebar');
$('#mobileMenuButton').insertAdjacentHTML('afterend','<button class="btn small leaveFocus" data-act="leave-focus">退出专注</button>');
$('.brand',sidebar).append($('#mobileClose'));
let outsideDown = false;
function toggleMobileMenu(open = !drawer.open) {
 if(open && compact.matches && app.ready){
  cancelJump();
  if(!drawer.open)drawer.showModal();
  $('#mobileClose').focus({preventScroll:true});
  sidebar.scrollTop=0;
 } else if(drawer.open) drawer.close();
 $('#mobileMenuButton').setAttribute('aria-expanded',String(drawer.open));
 $('.mobile-tab[data-view="more"]')?.setAttribute('aria-expanded',String(drawer.open));
}
function mountNavigation(){
 toggleMobileMenu(false);
 if(compact.matches) drawer.append(sidebar);
 else $('#app').prepend(sidebar);
}
drawer.addEventListener('close',()=>{
 $('#mobileMenuButton').setAttribute('aria-expanded','false');
 $('.mobile-tab[data-view="more"]')?.setAttribute('aria-expanded','false');
});
drawer.addEventListener('pointerdown',e=>{outsideDown=e.target===drawer});
drawer.addEventListener('click',e=>{
 if(outsideDown && e.target===drawer)toggleMobileMenu(false);
 outsideDown=false;
});
compact.addEventListener('change',mountNavigation);
mountNavigation();

function courseName(b){
 if(b.course)return b.course;
 if(b.id?.startsWith('tcm-')||b.name.includes('中医综合'))return '中医综合';
 if(b.id?.startsWith('gp-')||b.name.startsWith('全科医学'))return '全科医学';
 return b.name.split(' · ')[0]||'其他科目';
}
function dropZoneHtml(){
 return `<div id="dropArea" class="dropzone"><div class="drop-icon">${icon('upload')}</div><div class="grow">
 <h3>直接拖放 ZIP / DOCX / JSON 文件</h3>
 <p>ZIP 可以包含多个科目的原始 Word、标准题库 JSON、TXT；还支持旧版题库 HTML 和嵌套 ZIP。</p></div>
 <button class="btn primary" data-act="select-file">浏览本地文件</button></div>`;
}
function shuffleEligible(q){
 if(!q||q.explanationMismatch||q.answerConflict||/^原题给的答案/.test(q.explanation)||!['single','multi'].includes(q.type)||!Array.isArray(q.options)||q.options.length<2)return false;
 const body=q.options.map(o=>o.text).join(' ');
 // These choices refer to the position/letters of other choices; keep their
 // order to preserve the question's meaning.
 return !/(?:以上|上述|上列|前述|前列|前三|前四|前五|其余|其他)(?:各|几|所有|均|都|项|选项|说法|陈述|描述|答案|正确|错误)|(?:选项|答案)\s*[A-H](?:\s*[、和或及与,，]\s*[A-H])?|[A-H]\s*(?:[+＋/、和或及与,，]\s*[A-H])\s*(?:项|选项|均|都|正确|错误)?|[A-H]{2,5}\s*(?:选项|项|均|都|正确|错误)|(?:选项|答案)\s*[A-H]\s*(?:和|或|与)/i.test(body);
}
function freshOrderFor(q,prev){
 const original=q.options.map(o=>o.key);
 if(!shuffleEligible(q))return original.slice();
 let result=shuffle(original);
 const same=(a,b)=>!!b&&a.length===b.length&&a.every((x,i)=>x===b[i]);
 // For five-choice tests, avoid presenting the original order or the exact
 // previous permutation, so repeated sessions really change positions.
 for(let attempt=0;attempt<9&&(same(result,original)||same(result,prev));attempt++)result=shuffle(original);
 if(same(result,original)||same(result,prev)){
  result=original.slice(1).concat(original[0]);
  if(same(result,prev)&&result.length>2)[result[0],result[1]]=[result[1],result[0]];
 }
 return result;
}
function optionOrder(q,s){
 const original=q.options.map(o=>o.key);
 const saved=s?.optionOrders?.[q.id];
 if(Array.isArray(saved)&&saved.length===original.length&&saved.every(k=>original.includes(k))&&new Set(saved).size===saved.length)return saved;
 return original;
}
function displayOptions(q,s){
 const index=new Map(q.options.map(o=>[o.key,o]));
 return optionOrder(q,s).map((key,i)=>{
  const original=index.get(key);
  return{...original,originalKey:key,displayKey:String.fromCharCode(65+i)};
 });
}
function shownLetter(q,s,key){
 const pos=optionOrder(q,s).indexOf(key);
 return pos<0?key:String.fromCharCode(65+pos);
}
function shownAnswer(q,s){
 if(!q.options?.length||!['single','multi'].includes(q.type))return String(q.answer||'无参考答案');
 return [...String(q.answer)].map(key=>shownLetter(q,s,key)).sort().join('');
}
function rewriteExplanation(s,q,session){
 if(!session?.shuffleOptions||!q.options?.length)return String(s||'');
 const keys=q.options.map(o=>o.key),order=optionOrder(q,session);
 if(keys.every((k,i)=>k===order[i]))return String(s||'');
 const map=key=>keys.includes(key)?shownLetter(q,session,key):key;
 let t=String(s||'');
 // Replace original choice labels in answer summaries, option headings and
 // references to named choices; do not alter English medical abbreviations.
 t=t.replace(/((?:正确|参考)?答案(?:为|是|[:：])\s*(?:\*\*)?)([A-H]{1,7})(?![a-zA-Z0-9])|((?:\*\*\s*|^|[\s\n\-（(]))([A-H])(?=[.．、:：)）]|\s*选项)|((?:选项\s*|故|因此|所以|应选|选择))([A-H])(?=[\s，。,:：、)）；;])|(^|[^A-Za-z])([A-H])(?=\s*(?:选项|项)\s*(?:正确|错误|不正确|符合|不符合))/gm,(_,a,b,c,d,e,f,g,j)=>b?a+[...b].map(map).sort().join(''):d?c+map(d):f?e+map(f):g+map(j));
 return t;
}

function expMarkup(s){
 let text=h(String(s||'').replace(/<(?:br\s*\/?|\/p|\/li|\/tr|\/div)>/gi,'\n').replace(/<\/?(?:strong|b|p|ul|ol|li|table|tr|td|th|div|span)(?:\s[^>]*)?>/gi,'').replace(/###\s*选项分析[:：]?/g,'\n\n选项分析：\n'));
 text=text.replace(/\s*-\s+\*\*([A-H]\.\s*[^*]+)\*\*\s*[:：]/g,'\n• <strong>$1：</strong>');
 text=text.replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
 return text.replace(/\n/g,'<br>');
}
function renderImport(){
 return `<div class="stack"><div class="panel"><h2> 导入新科目，全部集中管理</h2>
 <p class="muted small">直接把 ZIP 文件拖到网页任意位置，系统会扫描压缩包内的题库。一个 ZIP 可以包含多个 DOCX 或 JSON；重复导入同一科目不会清空已经保存的正确率与错题记录。</p>
 ${dropZoneHtml()}</div>
 <div class="panel"><h2>最近一次扫描</h2><div class="import-report">${h(app.importReport)}</div></div>
 <div class="panel"><h2>受支持的文件格式</h2>
 <ul class="list-simple">
 <li><b>ZIP</b><span class="muted small">自动扫描内含 DOCX、JSON、TXT、MD、旧版题库 HTML，也支持嵌套 ZIP</span></li>
 <li><b>DOCX</b><span class="muted small">识别「1.题目 / A.选项 / 答案: / 解析:」格式</span></li>
 <li><b>JSON</b><span class="muted small">标准题库格式，完整保留题干、答案和解析</span></li>
 <li><b>PDF</b><span class="warning">暂不支持直接从 PDF 扫描；请先转换为标准 DOCX</span></li>
 </ul></div>
 <div class="panel"><h2>已有科目（${app.banks.size}）</h2>
 ${[...app.banks.values()].map(b=>`<div class="browse-row">
 <div class="num">${icon('book')}</div><div><div class="stem">${h(b.name)}</div><div class="summary">${b.questions.length} 道题 · 累计练习 ${getMetrics(b.id).tries} 次</div></div>
 <div class="button-group"><button class="btn small" data-act="subject" data-id="${h(b.id)}">进入</button>
 <button class="btn small" data-act="export-bank" data-id="${h(b.id)}">导出 ZIP</button>
 ${b.id===SITE.id?'':'<button class="btn small negative" data-act="delete-bank" data-id="'+h(b.id)+'">删除</button>'}</div></div>`).join('')}
 </div></div>`;
}
async function exportBankZip(sid){
 const b=app.banks.get(sid);if(!b)return;
 const zip=new JSZip();
 zip.file('题库数据/'+b.name+'.json',JSON.stringify(b,null,0));
 zip.file('题库清单.json',JSON.stringify({schema:'quiz-hub-bundle-v1',version:1,subjects:[{file:'题库数据/'+b.name+'.json',name:b.name,count:b.questions.length}]},null,2));
 const output=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
 const url=URL.createObjectURL(output),a=document.createElement('a');
 a.href=url;a.download=b.name+'_可导入题库.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
}

function exportWrongCSV(){
 const b=getSelectedBank();if(!b)return;
 const rows=[['科目','原题号','题型','题干','选项（原序）','参考答案','历史答错次数','原始解析','笔记','存疑']];
 for(const q of b.questions){
  const r=getRec(b.id,q.id);if(!r.wrong||r.cut)continue;
  rows.push([q.section||b.name,q.number,examLabel(q),q.stem,q.options.map(o=>o.key+'. '+o.text).join('  '),q.answer,r.wrong,q.explanation,r.note||'',r.flagged?'是':'']);
 }
 const content='\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/^(?=\s*[=+@-])/,"'").replace(/"/g,'""')+'"').join(',')).join('\r\n');
 bufferDownload(b.name+'_错题本_'+dayKey()+'.csv',content,'text/csv;charset=utf-8');
 notify('已导出当前题库错题清单，共 '+(rows.length-1)+' 道。');
}
async function requestPersistentStorage(){
 try{
  if(!navigator.storage?.persist)throw Error('此浏览器或当前打开方式不支持持久化授权。');
  const done=await navigator.storage.persist();
  notify(done?'浏览器已授权尽量持久地保存题库数据。':'浏览器未授予持久存储权限。请使用固定 HTTPS 网址并导出备份。');
 }catch(e){notify('持久存储申请不可用：'+e.message);}
}
async function removeBank(sid){
 const b=app.banks.get(sid);if(!b)return;
 if(sid===SITE.id)return; if(!confirm(`确定删除「${b.name}」及其本地学习记录？此操作不可恢复，建议先导出完整备份。`))return;
 const txStores=['banks','progress','sessions'];
 if(app.editingSid===sid){clearTimeout(app.noteTimer);app.noteTimer=0}await app.saving;
 if(app.db)await new Promise((res,rej)=>{let tx=app.db.transaction(txStores,'readwrite');
 tx.oncomplete=()=>res();tx.onerror=()=>rej(tx.error);for(const name of txStores)tx.objectStore(name).delete(sid);});
 try{localStorage.removeItem(RESCUE_PREFIX+sid);localStorage.removeItem(STORE+'bank:'+sid);}catch{}
 app.banks.delete(sid);app.sessions.delete(sid);app.progress.delete(sid);
 if(app.meta.plans)delete app.meta.plans[sid];if(app.meta.savedPlans)delete app.meta.savedPlans[sid];if(app.meta.goals)delete app.meta.goals[sid];
 if(!app.meta.hiddenSeedIds)app.meta.hiddenSeedIds=[];
 if(!app.meta.hiddenSeedIds.includes(sid))app.meta.hiddenSeedIds.push(sid);
 if(app.meta.selected===sid)app.meta.selected=SITE.id; indexBanks();
 saveMeta();render();notify('科目已删除。');
}



// Separate progress for each site, including on a shared GitHub Pages domain.
const STORE='zhixue-v6:'+SITE.key+':', META_KEY=STORE+'meta', IDB_NAME=STORE+'db', RESCUE_PREFIX=STORE+'record:';
const TYPE_LABELS={single:'单选题',multi:'多选题',free:'主观题',unkeyed:'待核对题'};
const NAV={home:['学习概览','home','首页'],setup:['开始刷题','play','刷题'],quiz:['继续练习','edit','继续'],browse:['题库检索','search','题库'],review:['错题与收藏','star','复习'],cut:['已斩题','cut'],stats:['学习统计','chart'],import:['导入题库','upload'],settings:['设置与备份','settings']};
const ICONS={
 plus:'M12 4v16M4 12h16',flag:'M5 21V4c6-5 8 5 15 0v11c-7 5-9-5-15 0',read:'M2 18 8 5l6 13M4 14h8M16 10c5-2 6 0 6 3v5M22 14c-9-2-7 6 0 3',
 home:'M3 10 12 3l9 7v10H15v-7H9v7H3Z',play:'M6 4v16l14-8Z',edit:'M15 5 19 9M4 20l5-1L21 7l-4-4L5 15Z',search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
 star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z',cut:'M8 16 20 4v5L11 18M4 13l7 7M3 21l4-4',chart:'M4 19V9M12 19V4M20 19v-6',upload:'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5',download:'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
 settings:'M3 6h5m4 0h9M3 18h9m4 0h5M3 12h11m4 0h3M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 menu:'M3 6h18M3 12h18M3 18h18',lock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',eye:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',arrow:'M3 12h17m-6-6 6 6-6 6',
 palette:'M12 3a9 9 0 1 0 0 18c3 0 0-6 5-6h1a4 4 0 0 0 3-4A9 9 0 0 0 12 3ZM7 12h.5M10 8h.5M15 8h.5',check:'M4 12l5 5L20 6',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2',flash:'M14 2 4 14h7l-1 8 10-13h-7Z',book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',reset:'M4 5v6h6M4 11a8 8 0 1 1 2 7',bell:'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5Zm6 3q2 2 4 0',close:'M5 5l14 14M5 19 19 5',grid:'M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z',down:'M5 9l7 7 7-7'};
function icon(k){return `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${ICONS[k]||ICONS.book}"/></svg>`}
const app={db:null,banks:new Map(),progress:new Map(),sessions:new Map(),idx:new Map(),trees:new Map(),meta:{selected:SITE.id,theme:SITE.key==='gp'?'jade':'blue'},view:'home',saving:Promise.resolve(),storageAlert:'',savedAt:0,importReport:'尚未导入新题库。',ready:false,browse:{},resultIndex:null};
const modeList={smart:['极速刷题','单选答对自动跳题，答错看解析','flash'],practice:['普通练习','逐题提交，立即看答案和解析','edit'],exam:['模拟考试','交卷后统一查看答案和解析','clock'],flash:['背题模式','直接看正确答案，逐题自评','book']};
let announcement='欢迎使用'+SITE.name+'题库，祝你学习顺利。';
function qById(sid,id){return app.idx.get(sid)?.get(id)}
function getMetrics(sid){
 const bank=app.banks.get(sid),m={total:bank.questions.length,unique:0,tries:0,right:0,wrong:0,favorites:0,wrongItems:0,due:0,cut:0};
 const p=ensureProgress(sid);
 for(const q of bank.questions){
  const r=p.items[q.id];if(!r)continue;
  if(r.tries>0){m.unique++;m.tries+=r.tries;m.right+=r.right||0;m.wrong+=r.wrong||0}
  if(r.cut){m.cut++;continue}
  if(r.favorite)m.favorites++;if(r.wrong)m.wrongItems++;if(matches(r,'due'))m.due++;
 }
 m.rate=percent(m.right,m.tries);return m;
}
function updateSavePill(t){const el=$('#savePill');el.textContent=t||(app.storageAlert?'请导出备份':'● 本地已保存');el.title=app.storageAlert||dateText(app.savedAt)}
function indexBanks(){
 cancelJump();app.idx.clear();app.trees.clear();app.twins=new Map();
 for(const b of app.banks.values()){
  const copies=new Map(),links=new Map();
  for(const q of b.questions){
   if(!q.options.length||!q.answerConflict)continue;
   const key=JSON.stringify([q.stem,...q.options.map(o=>o.text)]).normalize('NFKC');
   if(!copies.has(key))copies.set(key,[]);copies.get(key).push(q.id);
  }
  for(const ids of copies.values())if(ids.length>1)for(const id of ids)links.set(id,ids);
  app.twins.set(b.id,links);
  app.idx.set(b.id,new Map(b.questions.map(q=>[q.id,q])));app.trees.set(b.id,makeTree(b));ensureProgress(b.id);
  if(app.sessions.get(b.id)?.questionIds.some(id=>!qById(b.id,id)))app.sessions.delete(b.id);
 }
}
function navInit(){
 $('#navSet').innerHTML=Object.entries(NAV).map(([k,[name,ic]])=>`<button aria-label="${name}" class="nav-button" data-act="nav" data-view="${k}"><span class="nav-icon">${icon(ic)}</span><span>${name}</span></button>`).join('');
 $('.mobile-tabs').innerHTML=['home','setup','quiz','review','more'].map(k=>`<button class="mobile-tab" data-act="${k==='more'?'mobile-menu':'nav'}" data-view="${k}">${icon(NAV[k]?.[1]||'menu')}${NAV[k]?.[2]||'更多'}</button>`).join('');
}
function render(){
 if(!app.ready)return;
 const b=getSelectedBank(),v=app.view,m=getMetrics(b.id);
 $('#topTitle').textContent=v==='quiz'?(activeSession()?.ended?'练习结果':'正在练习'):NAV[v][0];
 $('#sectionName').textContent=b.name;
 $$('.nav-button,.mobile-tab').forEach(el=>el.classList.toggle('active',el.dataset.view===v));
 $('#sideSummary').innerHTML=`<b>${h(b.name)}</b> · ${m.total} 题<br>已斩 ${m.cut} 题 · 可抽 ${m.total-m.cut} 题`;
 applyReading();
 const resume=activeSession()?.ended?'上次成绩':'继续练习';
 $('.nav-button[data-view=quiz] span:last-child').textContent=resume;
 $('.nav-button[data-view=quiz]').setAttribute('aria-label',resume);
 
 $('.mobile-tab[data-view=quiz]').innerHTML=icon(activeSession()?.ended?'chart':'edit')+(activeSession()?.ended?'成绩':'继续');
 const views={home:renderHome,setup:renderSetup,quiz:renderQuiz,browse:renderBrowse,review:renderBrowse,cut:renderBrowse,stats:renderStats,settings:renderSettings,import:renderImport};
 $('#stage').innerHTML=views[v]();
 if(app.storageAlert)$('#stage').insertAdjacentHTML('afterbegin','<div class="panel warning storageWarn" role="status">'+h(app.storageAlert)+' <button class="textBtn" data-act="backup-export">导出备份</button></div>');
 if(['browse','review','cut'].includes(v))renderRows();
 if(v==='setup')refreshSetup();
 updateSavePill();paintFlow();updateClock();
}
function topPage(){window.scrollTo({top:0,behavior:'instant'})}
function changeView(v){
 if(!Object.hasOwn(NAV,v))return;
 cancelJump();toggleMobileMenu(false);app.resultIndex=null;app.view=v;
 app.meta.lastView=v;saveMeta();
 app.browse={filter:v==='review'?'wrong':v==='cut'?'cut':'all',query:'',page:1,chapter:''};
 render();topPage();
}
function currentTree(){return app.trees.get(app.meta.selected)}
function persistOnExit(){
 if(!app.ready)return;
 if(changeColor.timer){clearTimeout(changeColor.timer);changeColor.timer=0;saveMeta()}
 if(app.noteTimer){clearTimeout(app.noteTimer);app.noteTimer=0;if(app.banks.has(app.editingSid))saveSubject(app.editingSid)}
}
function migratedProgress(list){
 const out={id:SITE.id,items:{},activity:{},updatedAt:0};
 for(const p of list){
  if(!p?.items)continue;
  if(p.id===SITE.id&&Array.isArray(p.history))out.history=p.history.slice(0,30);
  for(const [id,r] of Object.entries(p.items))if(qById(SITE.id,id))out.items[id]=r;
  for(const [d,v] of Object.entries(p.activity||{})){
   const day=out.activity[d]??={total:0,right:0,wrong:0};
   for(const field of Object.keys(day))day[field]+=Number(v[field]||0);
  }
  out.updatedAt=Math.max(out.updatedAt,p.updatedAt||0);
 }
 return out;
}
const oldIds=SITE.key==='gp'?['gp-theory','gp-practice']:['neurology-renwei-1'];
async function bootstrap(){
 app.db=await openDB();
 if(!app.db)app.storageAlert='数据库不可用，当前依靠浏览器本地副本。';
 const all=async store=>idbGetAll(store).catch(()=>{app.storageAlert='本地数据库读取异常，请导出备份。';return []});
 const [banks,prog,sess,meta]=await Promise.all(['banks','progress','sessions','meta'].map(all));
 const saved=meta.find(x=>x.id==='main')?.value;
 if(saved?.updatedAt>(app.meta.updatedAt||0))Object.assign(app.meta,saved);
 initTheme();
 app.banks.set(SITE.id,window.ZX_BANK);
 if(!app.db)try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith(STORE+'bank:'))banks.push(tryJSON(safeLocalGet(k)))}}catch{}
 for(const raw of banks){const b=normalizeBank(raw,raw?.name);if(b&&b.id!==SITE.id)app.banks.set(b.id,b)}
 for(const b of app.banks.values()){
  const snap=tryJSON(safeLocalGet(RESCUE_PREFIX+b.id)),p=prog.find(x=>x.id===b.id),s=sess.find(x=>x.id===b.id);
  const pr=snap?.progress?.updatedAt>=(p?.updatedAt||0)?snap.progress:p;
  const ss=snap&&snap.updatedAt>=(s?.updatedAt||0)?snap.session:s;
  if(pr?.items)app.progress.set(b.id,pr);
  if(ss?.questionIds?.length)app.sessions.set(b.id,ss);
 }
 indexBanks();
 if(!ensureProgress(SITE.id).updatedAt){
  const prev=migratedProgress(oldIds.map(k=>tryJSON(safeLocalGet('question-hub-autosave-v2:'+k))?.progress));
  if(Object.keys(prev.items).length){app.progress.set(SITE.id,prev);saveSubject(SITE.id);notify('已读取同一浏览器中的历史答题记录。')}
 }
 if(!app.banks.has(app.meta.selected))app.meta.selected=SITE.id;
 navInit();setupDnD();app.ready=true;app.savedAt=Date.now();
 app.view=app.meta.lastView==='quiz'&&activeSession()?'quiz':'home';
 render();$('#gate').hidden=true;$('#app').classList.remove('hidden');document.body.classList.remove('locked');topPage();
 setInterval(updateClock,1000);
 if(location.protocol.startsWith('http')){refreshAnnouncement();setInterval(refreshAnnouncement,60000)}
 paintFlow();
}
async function refreshAnnouncement(){
 try{
  const r=await fetch('./announcement.txt',{cache:'no-store'});if(!r.ok)return;
  const msg=(await r.text()).trim();
  if(msg.startsWith('<!')||msg.startsWith('<html'))return;
  announcement=msg;
  if($('#message')){$('#message').textContent=msg;$('#news').hidden=!msg}
 }catch{}
}
function exportBackup(){
 const data={format:'QUIZ_HUB_BACKUP_V2',version:2,site:SITE.id,exportedAt:new Date().toISOString(),banks:[...app.banks.values()],progress:[...app.progress.values()],sessions:[...app.sessions.values()],meta:app.meta};
 bufferDownload(SITE.name+'_学习备份_'+dayKey()+'.json',JSON.stringify(data));notify('学习备份已导出。');
}
async function restoreLegacyProgress(){throw Error('请使用当前学科的完整 JSON 备份。')}
async function restoreBackup(data){
 if(!Array.isArray(data?.progress)||data.site&&data.site!==SITE.id)throw Error('请选择本学科的学习备份。');
 const relevant=data.progress.filter(p=>[SITE.id,...oldIds].includes(p?.id));
 if(!relevant.length)throw Error('备份中未找到本学科的学习记录。');
 if(data.site===SITE.id)validateBackup(data);
 if(!confirm('将用备份替换本学科的学习记录与本组练习，继续导入？'))return;
 cancelJump();
 if(data.site===SITE.id){
  for(const r of data.banks||[])if(r.id!==SITE.id)await installBank(r);
  if(data.meta){app.meta={...data.meta,selected:SITE.id};initTheme()}
 }
 indexBanks();
 for(const id of data.site===SITE.id?app.banks.keys():[SITE.id]){
  const p=id===SITE.id?migratedProgress(relevant):data.progress.find(v=>v.id===id);
  if(!p)continue;
  const s=data.sessions?.find(v=>v.id===id);
  app.progress.set(id,p);app.sessions.delete(id);
  if(s?.questionIds?.length&&s.questionIds.every(k=>qById(id,k))&&Object.hasOwn(modeList,s.mode)){
   s.before??={};s.selections??={};s.graded??={};s.round??=1;s.revealed??={};s.optionOrders??={};s.drafts??={};app.sessions.set(id,s);
  }else if(app.db){await app.saving;app.db.transaction('sessions','readwrite').objectStore('sessions').delete(id)}
  saveSubject(id);
 }
 app.meta.selected=SITE.id;changeView('home');notify('已恢复答题记录、斩题、收藏与笔记。');
}


// The animated background and the header share the same clock and colour stops.
const THEMES={blue:['雾蓝',228,67,53],jade:['青瓷',174,70,35],apricot:['奶油杏',27,78,50],lilac:['薰衣草',263,65,58],rose:['珊瑚粉',342,70,54],night:['深夜蓝',225,70,68],custom:['自定义',199,74,48]};
const limit=(v,min,max)=>Math.max(min,Math.min(max,Number(v)||0));
const prefersStill=matchMedia('(prefers-reduced-motion: reduce)');
let tone={},flowTime=.6,raf=0,prevTime=0;
function initTheme(){
 if(!Object.hasOwn(THEMES,app.meta.theme))app.meta.theme='blue';
 const c=app.meta.custom||{};
 app.meta.custom={h:limit(c.h??199,0,360),s:limit(c.s??74,0,100),l:limit(c.l??48,0,100)};
 app.meta.flow??=!prefersStill.matches;app.meta.power=limit(app.meta.power??78,0,100);app.meta.speed=limit(app.meta.speed??100,25,200);
 applyTheme();
}
function toHex(h,s,l){
 const a=s/100*Math.min(l/100,1-l/100);
 return '#'+[0,8,4].map(n=>{const k=(n+h/30)%12;return Math.round(255*(l/100-a*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0')}).join('');
}
function fromHex(value){
 const [r,g,b]=value.slice(1).match(/../g).map(v=>parseInt(v,16)/255),max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;
 const h=!d?0:60*((max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4)+6)%360;
 return {h,s:d?100*d/(1-Math.abs(2*l-1)):0,l:l*100}
}
function luminance(h,s,l){
 const v=toHex(h,s,l).slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
 return .2126*v[0]+.7152*v[1]+.0722*v[2];
}
function applyTheme(){
 const m=app.meta,night=m.theme==='night',root=document.documentElement;
 const [,ph,ps,pl]=THEMES[m.theme];
 const {h,s,l}=m.theme==='custom'?m.custom:{h:ph,s:ps,l:pl};
 root.dataset.theme=m.theme;
 let a=limit(l,23,54);while(a>18&&luminance(h,s,a)>.178)a--;
 const set=(k,v)=>root.style.setProperty('--'+k,v);
 const clr=(light,sat=s,shift=0)=>`hsl(${h+shift} ${sat}% ${light}%)`;
 set('h',h);set('sat',s+'%');set('power',m.power/100);
 set('accent',clr(night?76:a));set('accent-dark',clr(night?82:a-5));
 set('wash',clr(night?24:94,night?38:s*.8));set('line',clr(night?31:88,s*.46));
 set('hero1',clr(night?22:a-7));set('hero2',clr(night?40:a+2,s,21));
 set('muted',clr(night?77:39,Math.min(26,s*.33)));
 set('bg',clr(night?12:90+l*.075,night?45:s*.92));
 set('ink',clr(night?95:19,Math.min(43,s*.6)));
 set('paper',night?'#1b253c':clr(99.6,s*.4));
 set('custom',toHex(m.custom.h,m.custom.s,m.custom.l));
 tone={h,s,l,night};$('meta[name="theme-color"]').content=toHex(h,s,a);
 $$('.theme-card').forEach(el=>{el.classList.toggle('active',el.dataset.theme===m.theme);el.setAttribute('aria-pressed',el.dataset.theme===m.theme)});
 if($('#themeNote'))$('#themeNote').textContent=THEMES[m.theme][0];
 paintFlow();
}
function drawFlow(c,t){
 const wide=c.parentNode.id==='sky',w=c.clientWidth,ht=c.clientHeight;
 if(!w||!ht)return;
 const scale=Math.min(wide?1:1.5,devicePixelRatio||1, (wide?1400:1800)/w);
 const W=Math.round(w*scale),H=Math.round(ht*scale);
 if(c.width!==W||c.height!==H){c.width=W;c.height=H}
 const ctx=c.getContext('2d');if(!ctx)return;
 ctx.clearRect(0,0,W,H);
 const {h,s,l,night}=tone,intensity=app.meta.power*.01;if(!intensity)return;
 const col=(offset,light,alpha)=>`hsla(${h+offset},${Math.min(100,s*1.28)}%,${light}%,${alpha*intensity})`;
 ctx.globalCompositeOperation=wide?'source-over':'screen';
 const PI=Math.PI;
 if(wide)for(let i=0;i<4;i++){
  const x=W*(.46+.47*Math.cos(i*1.62+t*.58)),y=H*(.5+.48*Math.sin(i*2.17+t*.74));
  const g=ctx.createRadialGradient(x,y,0,x,y,Math.max(W,H)*.68);
  const off=[-43,26,-6,67][i];
  g.addColorStop(0,col(off,night?39:58+l*.21,night?.46:.46));g.addColorStop(1,col(off,night?24:85,0));
  ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 }
 for(let j=0;j<3;j++){
  const phase=t*(.98+j*.13)+j*2.13;
  const points=[];
  for(let k=0;k<=76;k++){
   const x=k/76,u=x*Math.PI;
   const y=(wide?.47:.48)+.28*Math.sin(phase+u*1.14)+.105*Math.cos(u*2.3-phase*.72)+.08*(j-1);
   const spread=.19+.17*Math.sin(u*1.6+phase*.85);
   points.push([W*x,H*y,H*spread]);
  }
  const path=d=>{points.forEach(([x,y,width],i)=>{const py=y+width*d;if(i)ctx.lineTo(x,py);else ctx.moveTo(x,py)})};
  const grad=ctx.createLinearGradient(0,0,W,0);
  for(let n=0;n<4;n++){
   const a=wide?(night?.18:.24):.41;
   grad.addColorStop(n/3,col([-54,-14,42,76][(j+n)%4],wide?(night?52:77):58,a*(wide?1:Math.pow(n/3,1.4))));
  }
  ctx.beginPath();path(-.3);for(let i=points.length-1;i>=0;i--){const [x,y,width]=points[i];ctx.lineTo(x,y+width*.8)}ctx.closePath();ctx.fillStyle=grad;ctx.fill();
  const line=ctx.createLinearGradient(0,0,W,0);
  line.addColorStop(0,col(0,95,wide?.18:0));line.addColorStop(.65,col(j*30-30,95,wide?.32:.5));line.addColorStop(1,col(42,98,.7));
  ctx.strokeStyle=line;
  const steps=wide?8:24;
  for(let i=0;i<steps;i++){ctx.lineWidth=(i===0?1.5:.65)*scale;ctx.globalAlpha=(wide?.72:.83)*(1-i/steps)**1.1;ctx.beginPath();path(-.3+i*1.1/steps);ctx.stroke()}
  ctx.globalAlpha=1;
 }
}
function paintFlow(){
 if(!tone.s&&tone.s!==0)return;
 $$('.flow').forEach(el=>drawFlow(el,flowTime));
 if(!raf&&!document.body.classList.contains('focused')&&app.meta.flow&&app.meta.power&&!document.hidden)raf=requestAnimationFrame(animate);
}
function animate(now){
 raf=0;if(document.body.classList.contains('focused')||!app.meta.flow||!app.meta.power||document.hidden){prevTime=0;return}
 if(prevTime&&now-prevTime<(compact.matches?46:37)){raf=requestAnimationFrame(animate);return}
 flowTime+=Math.min(80,now-(prevTime||now))*.00068*app.meta.speed/100;prevTime=now;paintFlow();
}
function colorControls(){
 const m=app.meta,c=m.custom;
 const slider=(k,label,min,max,val,unit='%')=>`<label class="slider"><span>${label}</span><input id="adj-${k}" type="range" data-pref="${k}" min="${min}" max="${max}" value="${Math.round(val)}"><output id="val-${k}">${Math.round(val)}${unit}</output></label>`;
 return `<div class="panel"><div class="row between"><h2>主题配色</h2><span class="badge" id="themeNote">${THEMES[m.theme][0]}</span></div>
 <div class="theme-grid">${Object.entries(THEMES).map(([k,[name,h,s,l]])=>`<button class="theme-card ${k===m.theme?'active':''}" data-act="theme" data-theme="${k}" aria-pressed="${k===m.theme}"><div class="theme-swatch" style="background:${k==='custom'?'linear-gradient(120deg,var(--custom),#ffc785,#84deda)':`linear-gradient(130deg,hsl(${h} ${s}% ${k==='night'?16:90}%),hsl(${h} ${s}% ${l}%))`}"></div><strong>${name}</strong></button>`).join('')}</div>
 <div class="grid prefs"><div><div class="row between"><h3>自定义颜色</h3><label class="colorInput">选择颜色 <input type="color" id="customColor" value="${toHex(c.h,c.s,c.l)}"></label></div>
 ${slider('h','色相',0,360,c.h,'°')}${slider('s','饱和度',0,100,c.s)}${slider('l','明度',0,100,c.l)}</div>
 <div><div class="row between"><h3>流光溢彩</h3><label class="switch"><input type="checkbox" id="motion" ${m.flow?'checked':''}>播放动效</label></div>
 ${slider('power','强度',0,100,m.power)}${slider('speed','速度',25,200,m.speed)}
 <button class="btn small" data-act="reset-theme">恢复默认主题</button></div></div>
 <div class="hero preview"><canvas class="flow" aria-hidden="true"></canvas><strong>${SITE.name} · 主题预览</strong></div></div>`;
}
function changeColor(el){
 const m=app.meta,c=m.custom,k=el.dataset.pref;
 if(el.id==='motion')m.flow=el.checked;
 else if(k==='power'||k==='speed'){m[k]=+el.value;$('#val-'+k).textContent=el.value+'%'}
 else{
  m.theme='custom';
  if(el.id==='customColor')Object.assign(c,fromHex(el.value));
  else{c[k]=+el.value;$('#customColor').value=toHex(c.h,c.s,c.l)}
  for(const key of ['h','s','l']){
   if(el.id==='customColor')$('#adj-'+key).value=Math.round(c[key]);
   $('#val-'+key).textContent=Math.round(c[key])+(key==='h'?'°':'%');
  }
 }
 applyTheme();safeLocalSet(META_KEY,JSON.stringify(m));clearTimeout(changeColor.timer);changeColor.timer=setTimeout(()=>{changeColor.timer=0;saveMeta()},180);
}


const filters={wrong:'错题',favorites:'收藏',unseen:'未做过',due:'到期复习',flagged:'存疑',notes:'有笔记'};
function matches(r,key){
 switch(key){case 'flagged':return !!r.flagged;case 'notes':return !!r.note?.trim();case 'wrong':return r.wrong>0;case 'favorites':return !!r.favorite;case 'unseen':return !r.tries;case 'due':return r.tries>0&&r.dueAt>0&&r.dueAt<=Date.now();case 'cut':return !!r.cut;default:return true}
}
function examLabel(q){
 const raw=(q.examType||'').replace(/汇总$/,'').replace(/^A3A4$/,'A3/A4');
 return raw==='X'?'X 多选':raw||TYPE_LABELS[q.type];
}
function locationName(q){
 const title=q.section&&q.section.endsWith(q.chapter)?q.section:[q.section,q.chapter].filter(Boolean).join(' · ');
 return title||'综合练习';
}
function makeTree(b){
 const groups=new Map(),leaves=[],byId=new Map();
 for(const q of b.questions){
  const key=q.section||q.chapter||'综合练习';
  if(!groups.has(key))groups.set(key,{name:key,types:new Map(),leaves:[],questions:[]});
  const group=groups.get(key),name=examLabel(q);
  const sub=q.chapter&&!key.endsWith(q.chapter)&&q.section!=='汇总补充'?q.chapter:'';
  const typeKey=sub+' / '+name;
  if(!group.types.has(typeKey))group.types.set(typeKey,{name,sub,questions:[],leaves:[]});
  group.types.get(typeKey).questions.push(q);group.questions.push(q);
 }
 for(const g of groups.values())for(const type of g.types.values()){
  const qs=type.questions;
  for(let i=0;i<qs.length;i+=50){
   const batch=qs.slice(i,i+50),id=leaves.length;
   const leaf={id,group:g.name,sub:type.sub,name:type.name,qs:batch,label:batch.length===1?'第 '+batch[0].number+' 题':batch[0].number+'–'+batch.at(-1).number+' 题'};
   for(const q of batch)byId.set(q.id,id);
   leaves.push(leaf);type.leaves.push(id);g.leaves.push(id);
  }
 }
 return {groups:[...groups.values()],leaves,byId};
}
function config(){
 const all=app.meta.plans??={};
 const k=app.meta.selected;
 if(!Object.hasOwn(all,k))all[k]={range:[],scope:[],mode:'smart',order:'random',count:'20',number:40,limit:60,shuffle:true};
 return all[k];
}
function validPlan(){
 const p=config(),tree=currentTree();
 p.range=p.range?.filter(id=>tree.leaves[id])||[];p.scope=p.scope?.filter(k=>Object.hasOwn(filters,k))||[];
 if(!Object.hasOwn(modeList,p.mode))p.mode='smart';
 return p;
}
function pool(p=config()){
 const b=getSelectedBank(),t=currentTree(),range=new Set(p.range);
 const counts={all:0,wrong:0,favorites:0,unseen:0,due:0,flagged:0,notes:0},ids=[];
 for(const q of b.questions){
  const r=getRec(b.id,q.id);
  if(r.cut||(range.size&&!range.has(t.byId.get(q.id))))continue;
  counts.all++;
  for(const k of Object.keys(filters))if(matches(r,k))counts[k]++;
  if(!p.scope.length||p.scope.some(k=>matches(r,k)))ids.push(q.id);
 }
 return {counts,ids};
}
function modeCards(name,chosen){
 return `<div class="mode-grid">${Object.entries(modeList).map(([id,[label,desc,ic]])=>`<label class="mode-item"><input type="radio" name="${name}" value="${id}" ${id===chosen?'checked':''}>${icon(ic)}<strong>${label}</strong><span>${desc}</span></label>`).join('')}</div>`;
}
function menuChoices(options,value){return options.map(([v,t])=>`<option value="${h(v)}" ${String(v)===String(value)?'selected':''}>${h(t)}</option>`).join('')}
function limits(v){return menuChoices([0,10,20,30,45,60,90,120,150,180].map(n=>[n,n?n+' 分钟':'不限时']),v)}
function validateBackup(data){
 const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
 const fail=()=>{throw Error('备份数据不完整，未替换本机记录。')};
 if(!obj(data.meta)||!Array.isArray(data.banks)||!Array.isArray(data.sessions))fail();
 if(!data.progress.some(p=>p.id===SITE.id))fail();
 for(const p of data.progress){
  if(!obj(p)||!obj(p.items)||!obj(p.activity)||Object.values(p.items).some(x=>!obj(x)||(x.note!=null&&typeof x.note!=='string')))fail();
  if(p.history&&(!Array.isArray(p.history)||p.history.some(x=>!obj(x))))fail();
 }
 for(const s of data.sessions){
  if(!Array.isArray(s?.questionIds)||!s.questionIds.length||!Number.isInteger(s.index)||s.index<0||s.index>=s.questionIds.length||!Object.hasOwn(modeList,s.mode)||!obj(s.graded)||!obj(s.selections))fail();
  if(s.id===SITE.id&&s.questionIds.some(id=>!qById(s.id,id)))fail();
  if(Object.values(s.selections).some(x=>!Array.isArray(x)))fail();
 }
 const valid=p=>obj(p)&&Array.isArray(p.range)&&Array.isArray(p.scope)&&Object.hasOwn(modeList,p.mode);
 for (const p of Object.values(data.meta.plans||{}))if(!valid(p))fail();
 for (const list of Object.values(data.meta.savedPlans||{}))if(!Array.isArray(list)||list.some(t=>!valid(t?.plan)))fail();
}
function renderSetup(){
 const p=validPlan(),m=getMetrics(app.meta.selected);
 return `<div class="stack">
 <section class="panel setupPanel">${renderTemplates()}<div class="row between"><h2>练习范围</h2>${pill('已排除 '+m.cut+' 道已斩题')}</div>
 ${bankSelect()}
 <button class="rangeOpen" data-act="open-range">${icon('book')}<div><strong>章节、小节与题型</strong><small id="rangeSummary"></small></div><span>选择 ${icon('arrow')}</span></button>
 <div class="section-head"><h3>题目状态 <span class="small muted">可多选，重合只算一次</span></h3></div>
 <div class="button-group scopeList">
 ${Object.entries({all:'全部',...filters}).map(([k,t])=>`<button class="btn scope" data-act="scope" data-key="${k}">${t}<span></span></button>`).join('')}
 </div></section>
 <section class="panel"><h2>练习模式</h2>${modeCards('mode',p.mode)}
 <div class="grid three fields">
 <label class="field">抽题数量<select class="select" id="countSelect">${menuChoices([...([10,20,30,50,100,200].map(n=>[n,n+' 题'])),[0,'全部符合条件的题'],['custom','自定义题量']],p.count)}</select></label>
 <label class="field" id="countInput">自定义题量<input class="input" id="customCount" type="number" min="1" step="1" inputmode="numeric" value="${h(p.number)}"></label>
 <label class="field">出题顺序<select class="select" id="orderSelect">${menuChoices([['random','随机抽题'],['sequential','原题顺序'],['frequent','错误次数多的优先']],p.order)}</select></label>
 <label class="field" id="timeField">考试时间<select id="limitSelect" class="select">${limits(p.limit)}</select></label></div>
 <label class="shuffle-setting"><input type="checkbox" id="shuffleOptions" ${p.shuffle?'checked':''}><span><strong>随机调整选项顺序</strong><small>同一套题内顺序固定，引用选项位置的题保留原序。</small></span></label>
 </section>
 <section class="panel launch"><div aria-live="polite"><strong id="eligibleCount"></strong><small id="scopeNote"></small></div><button id="start" class="btn primary" data-act="start-session">开始练习 ${icon('arrow')}</button></section>
 ${activeSession()&&!activeSession().ended?'<button class="btn" data-act="nav" data-view="quiz">继续上次未完成的练习</button>':''}</div>`;
}
function refreshSetup(){
 const p=validPlan(),tree=currentTree(),{counts,ids}=pool(p),n=ids.length;
 const chosen=p.range.map(i=>tree.leaves[i]),groups=[...new Set(chosen.map(l=>l.group))];
 $('#rangeSummary').textContent=!chosen.length?'全部章节与题型':(groups.length===1?groups[0]:groups.length+' 个章节')+' · '+[...new Set(chosen.map(l=>l.name))].join('、')+' · '+chosen.length+' 个小节';
 $$('.scope').forEach(el=>{
  const k=el.dataset.key,on=k==='all'?!p.scope.length:p.scope.includes(k);
  el.setAttribute('aria-pressed',on);el.classList.toggle('soft',on);$('span',el).textContent=counts[k];
 });
 $('#countInput').hidden=p.count!=='custom';$('#timeField').hidden=p.mode!=='exam';
 const custom=p.count==='custom',count=custom?Number(p.number):Number(p.count)||n;
 const bad=custom&&(!Number.isInteger(count)||count<=0||count>n);
 $('#customCount').max=n;$('#start').disabled=bad||!n;
 $('#eligibleCount').textContent=`可抽 ${n} 题`+(!bad&&n?` · 本次 ${Math.min(count,n)} 题`:'');
 $('#scopeNote').textContent=!n?'当前范围没有可抽题目，请调整筛选或恢复已斩题。':bad?`请输入 1 至 ${n} 之间的整数。`:p.scope.length?'已合并所选状态并去重。':'仅抽取未斩的题目。';
 $('#scopeNote').classList.toggle('warning',!!bad||!n);
}
let draftSet=new Set();
function openRange(){
 const tree=currentTree(),d=$('#picker');
 draftSet=new Set(config().range);
 const row=(ids,label,qty,cls)=>`<button data-act="select-range" class="checkBtn ${cls}" data-ids="${ids.join(',')}" role="checkbox"><i>${icon('check')}</i>${h(label)}<small>${qty}</small></button>`;
 const types=[...new Set(tree.leaves.map(x=>x.name))];
 d.innerHTML=`<div class="dialogHead"><div class="row between"><h2>章节与题型</h2><button class="btn small" data-act="dismiss" aria-label="关闭">${icon('close')}</button></div>
 <input type="search" id="rangeSearch" class="input" placeholder="搜索章节或题型" aria-label="搜索章节或题型">
 </div><div class="dialogScroll" tabindex="0"><div class="typeShortcuts">${types.map(t=>{
 const leaves=tree.leaves.filter(l=>l.name===t);return row(leaves.map(l=>l.id),t,leaves.reduce((s,l)=>s+l.qs.length,0),'tinyCheck')
 }).join('')}</div><small class="muted">点上方题型可跨章选择。展开章节可细选题号段。</small>
 ${tree.groups.map((g,i)=>`<details class="chapter" ${!i||g.leaves.some(id=>draftSet.has(id))?'open':''}><summary>${icon('down')}<strong>${h(g.name)}</strong><small>${g.questions.length} 题</small></summary>
 <div class="inside">${row(g.leaves,'整章',g.questions.length,'entire')}
 ${Array.from(g.types.values()).map(type=>`<div class="typeline">${row(type.leaves,[type.sub,type.name].filter(Boolean).join(' · '),type.questions.length,'bytype')}${type.leaves.length>1?`<div class="units">${type.leaves.map(i=>row([i],tree.leaves[i].label,'','unit')).join('')}</div>`:''}</div>`).join('')}</div></details>`).join('')}
 <div id="nothing" class="empty" hidden>未找到匹配的章节或题型。</div></div>
 <div class="dialogFoot"><button class="btn small" data-act="clear-range">清空选择</button><div id="picked" aria-live="polite"></div><button class="btn primary" data-act="apply-range">确定</button></div>`;
 d.showModal();$('.dialogScroll',d).scrollTop=0;$('.dialogHead button',d).focus({preventScroll:true});updateRange();
}
function filterRange(s){
 const norm=x=>x.toLowerCase().replace(/[\s/]+/g,'');const value=norm(s);
 let n=0;
 $$('.chapter').forEach(el=>{
  el.hidden=!!value&&!norm(el.textContent).includes(value);
  if(!el.hidden){n++;if(value)el.open=true}
 });$('#nothing').hidden=!!n;$('#picker .dialogScroll').scrollTop=0;
}
function updateRange(){
 $$('#picker [data-ids]').forEach(el=>{
  const ids=el.dataset.ids.split(',').map(Number),n=ids.filter(i=>draftSet.has(i)).length;
  el.setAttribute('aria-checked',n===ids.length?'true':n?'mixed':'false');
 });
 const count=pool({...config(),range:[...draftSet]}).ids.length;
 $('#picked').textContent=(draftSet.size?draftSet.size+' 小节':'全库')+' · 可抽 '+count+' 题';
}
function rangeAction(act,el){
 if(act==='select-range'){
  const ids=el.dataset.ids.split(',').map(Number),on=ids.every(i=>draftSet.has(i));
  ids.forEach(i=>on?draftSet.delete(i):draftSet.add(i));updateRange();
 }
 if(act==='clear-range'){draftSet.clear();updateRange()}
 if(act==='apply-range'){config().range=[...draftSet];saveMeta();$('#picker').close();refreshSetup()}
}
function startSetup(){
 if($('#start').disabled)return;
 const p=config();
 beginSession({ids:pool().ids,mode:p.mode,order:p.order,count:Number(p.count==='custom'?p.number:p.count),limit:p.limit,shuffle:p.shuffle});
}


// All ways to create a set, including retries and single-question links, go through this function.
let jumpTimer=0,transitionUntil=0;
function cancelJump(){clearTimeout(jumpTimer);jumpTimer=0}
function beginSession({ids,mode='practice',order='sequential',count=0,limit=0,shuffle:mix=true,round=1}){
 const sid=app.meta.selected,prev=activeSession();
 let list=Array.from(new Set(ids)).filter(id=>qById(sid,id)&&!getRec(sid,id).cut);
 if(!list.length)return notify('没有可练习的题目，请调整筛选范围。');
 if(prev&&!prev.ended&&!confirm('开始新练习会替换当前答题卡。已记录的成绩和笔记将保留，继续吗？'))return;
 if(order!=='sequential')list=shuffle(list);
 if(order==='frequent')list.sort((a,b)=>(getRec(sid,b).wrong||0)-(getRec(sid,a).wrong||0));
 if(count>0)list=list.slice(0,count);
 const orders={},groupOrders=new Map(),locked=new Set();
 const bKey=q=>q.examType?.startsWith('B1')?JSON.stringify([q.section,...q.options.map(o=>[o.key,o.text])]):'';
 if(mix)for(const id of list){const q=qById(sid,id);if(bKey(q)&&!shuffleEligible(q))locked.add(bKey(q))}
 for(const id of list){
  const q=qById(sid,id);
  if(q.options.length&&mix){
   const key=bKey(q);
   const order=locked.has(key)?q.options.map(o=>o.key):groupOrders.get(key)||freshOrderFor(q,prev?.optionOrders?.[id]);
   if(key)groupOrders.set(key,order);
   orders[id]=order;
  }
 }
 const now=Date.now();
 const s={id:sid,mode,round,questionIds:list,shuffleOptions:mix,optionOrders:orders,index:0,selections:{},drafts:{},graded:{},revealed:{},before:{},startedAt:now,limit,deadline:mode==='exam'&&limit?now+limit*60000:0,ended:false,updatedAt:now};
 app.sessions.set(sid,s);saveSubject(sid);changeView('quiz');
}
function currentQ(s=activeSession()){return qById(s.id,s.questionIds[app.resultIndex??s.index])}
function moveTo(i){
 const s=activeSession();
 $('#toast').classList.remove('show');
 if(!s||!Number.isInteger(i)||i<0||i>=s.questionIds.length)return;
 cancelJump();
 if(s.ended)app.resultIndex=i;else{s.index=i;saveSubject(s.id)}
 render();topPage();
}
function updateClock(){
 if(!app.ready)return;
 const s=activeSession();
 if(!s||s.mode!=='exam'||s.ended||!s.deadline)return;
 const delta=Math.ceil((s.deadline-Date.now())/1000);
 if(delta<=0){
  endSession(false);notify('考试时间到，已自动交卷。');return;
 }
 if($('#clock'))$('#clock').textContent=`剩余 ${Math.floor(delta/60)}:${String(delta%60).padStart(2,'0')}`;
}
const scoreFields=['tries','right','wrong','lastCorrect','lastAt','streak','dueAt'];
function recordAttempt(s,id,correct,self=false){
 if(s.graded[id])return;
 const pr=ensureProgress(s.id),r=pr.items[id]??={},now=Date.now(),day=dayKey(now);
 s.before[id]=Object.fromEntries(scoreFields.filter(k=>r[k]!==undefined).map(k=>[k,r[k]]));
 r.tries=(r.tries||0)+1;r.right=(r.right||0)+Number(correct);r.wrong=(r.wrong||0)+Number(!correct);
 r.streak=correct?(r.streak||0)+1:0;r.lastAt=now;r.lastCorrect=correct;
 r.dueAt=now+(correct?[1,3,7,14,30,60][Math.min(r.streak-1,5)]:1)*DAY;
 const a=pr.activity[day]??={total:0,right:0,wrong:0};a.total++;a[correct?'right':'wrong']++;
 s.graded[id]={correct,at:now,self,day};
}
function resetOne(){
 const s=activeSession();if(s.ended)return;
 cancelJump();
 const id=currentQ().id,g=s.graded[id],pr=ensureProgress(s.id),r=pr.items[id];
 if(g&&r){
  if(s.before?.[id]){
   for(const k of scoreFields)delete r[k];Object.assign(r,s.before[id]);
  }else{
   r.tries=Math.max(0,(r.tries||0)-1);const k=g.correct?'right':'wrong';r[k]=Math.max(0,(r[k]||0)-1);
  }
  const day=pr.activity[g.day||dayKey(g.at)];
  if(day){day.total=Math.max(0,day.total-1);const k=g.correct?'right':'wrong';day[k]=Math.max(0,day[k]-1)}
 }
 for(const k of ['selections','drafts','graded','revealed','before'])delete s[k][id];
 saveSubject(s.id);render();notify('本题作答已重置，笔记、收藏和斩题状态保留。');
}
function toggleMark(id,k){
 const sid=app.meta.selected;if(!qById(sid,id))return;
 cancelJump();
 const r=ensureProgress(sid).items[id]??={};
 r[k]=!r[k];
 const twins=qById(sid,id).sameQuestion||app.twins?.get(sid)?.get(id);
 if(k==='cut'){
  r.cutAt=r.cut?Date.now():0;
  if(twins)for(const other of twins)Object.assign(ensureProgress(sid).items[other]??={},{cut:r.cut,cutAt:r.cutAt});
 }
 saveSubject(sid);
 if(['browse','review','cut'].includes(app.view))renderListing();else render();
 if(twins&&k==='cut')return notify((r.cut?'已斩题':'已恢复')+'，相同的原题已同步处理。');
 notify(k==='cut'?(r.cut?'已斩题，后续练习将排除本题。':'已恢复，可再次抽到本题。'):k==='flagged'?(r.flagged?'已标记存疑，可在答题卡中筛选。':'已取消存疑'):(r.favorite?'已收藏':'已取消收藏'));
}
function isRight(s,id){
 const keys=s.selections[id]||[],q=qById(s.id,id);
 return keys.length>0&&keys.slice().sort().join('')===q.answer.split('').sort().join('');
}
function answer(key){
 const s=activeSession(),q=currentQ();
 if(s.mode==='exam'&&s.deadline&&s.deadline<=Date.now()&&!s.ended)return updateClock();
 if(s.ended||s.mode==='flash'||s.graded[q.id]||!['single','multi'].includes(q.type)||!q.options.some(o=>o.key===key))return;
 const a=s.selections[q.id]||[];
 s.selections[q.id]=q.type==='single'?[key]:(a.includes(key)?a.filter(v=>v!==key):[...a,key]).sort();
 if(s.mode==='smart'&&q.type==='single')return scoreOne();
 saveSubject(s.id);render();
}
function scoreOne(self){
 const s=activeSession(),q=currentQ();
 if(s.graded[q.id]||s.ended||s.mode==='exam')return;
 if(self===undefined&&(s.mode==='flash'||!['single','multi'].includes(q.type)))return;
 if(self===undefined&&!s.selections[q.id]?.length)return notify('请先选择答案。');
 const right=self??isRight(s,q.id);
 recordAttempt(s,q.id,right,self!==undefined);saveSubject(s.id);render();
 if(s.mode==='smart'&&right&&app.meta.autoNext!==false){
  cancelJump();
  jumpTimer=setTimeout(()=>{
   if(activeSession()!==s||s.ended||app.view!=='quiz'||currentQ().id!==q.id||!s.graded[q.id])return;
   const next=s.questionIds.findIndex((id,i)=>i>s.index&&!s.graded[id]),first=s.questionIds.findIndex(id=>!s.graded[id]);
   if(first<0)checkPaper(s);else{transitionUntil=performance.now()+160;moveTo(next<0?first:next)}
  },600);
 }
}
function endSession(ask=true){
 const s=activeSession();if(!s||s.ended)return;
 const exam=s.mode==='exam';
 if(ask)return checkPaper(s);
 if($('#aux').open&&app.view==='quiz')$('#aux').close();
 cancelJump();
 if(exam)for(const id of s.questionIds){
  if(s.selections[id]?.length&&['single','multi'].includes(qById(s.id,id).type))recordAttempt(s,id,isRight(s,id));
 }
 s.ended=true;s.endedAt=Date.now();s.retryMode='practice';s.retryLimit=s.limit||0;rememberRound(s);
 saveSubject(s.id);
 if(app.view==='quiz'){if($('#sheetBox').open)$('#sheetBox').close();app.resultIndex=null;render();topPage()}
}
function summary(s){
 let filled=0,good=0,bad=0,examRight=0,examCount=0;
 for(const id of s.questionIds){
  const g=s.graded[id];
  if(g){filled++;g.correct?good++:bad++}
  else if(s.mode==='exam'&&!s.ended){
   if(s.selections[id]?.length){filled++;examCount++;if(isRight(s,id))examRight++}
   else if(s.drafts[id]?.trim())filled++;
  }
 }
 const scored=good+bad+examCount;
 return {filled,good,bad,missing:s.questionIds.length-filled,rate:scored?percent(good+examRight,scored)+'%':'—'};
}
function sheetNav(s,full=false){
 const n=s.questionIds.length,i=app.resultIndex??s.index;
 const start=full?0:Math.min(Math.max(0,n-25),Math.max(0,i-10));
 return `<div class="sheet ${full?'full':''}">${s.questionIds.slice(start,full?n:start+25).map((id,j)=>{
  const g=s.graded[id],sel=s.selections[id]?.length||s.drafts[id]?.trim();
  const cls=g?(g.correct?'done':'bad'):sel?'answered':'';
  return `<button class="${cls} ${getRec(s.id,id).flagged?'marked':''} ${(!s.ended||app.resultIndex!==null)&&start+j===i?'on':''}" data-act="go" data-index="${start+j}" aria-label="第 ${start+j+1} 题，${getRec(s.id,id).flagged?'存疑，':''}${g?g.correct?'正确':'错误':sel?'已填写':'未答'}">${start+j+1}</button>`
 }).join('')}</div>`;
}
function pendingItem(s,id){
 return !s.graded[id] && !(s.mode==='exam'&&!s.ended&&(s.selections[id]?.length||s.drafts[id]?.trim()));
}
function checkPaper(s){
 cancelJump();
 const m=summary(s),exam=s.mode==='exam',ids=s.questionIds;
 const unfilled=ids.filter(id=>pendingItem(s,id)),flagged=ids.filter(id=>getRec(s.id,id).flagged);
 const draft=unfilled.filter(id=>s.selections[id]?.length||s.drafts[id]?.trim()).length;
 const spot=(list,label)=>list.length?`<button class="checkSpot" data-act="check-go" data-index="${ids.indexOf(list[0])}"><strong>${label}</strong><span>${list.length} 题 ${icon('arrow')}</span></button>`:'';
 dialogContent(exam?'交卷检查':'结束前检查',`
 <div class="checkSummary"><b>${m.filled}</b> / ${ids.length} 题${exam?'已答':'已评分'}</div>
 ${spot(unfilled,exam?'检查未答题':'检查未完成题')}${spot(flagged,'检查存疑题')}
 ${draft?`<p class="warning">有 ${draft} 道题已填写但未确认或自评，请返回检查。未确认的选择不会计分。</p>`:''}
 <p class="small muted">${exam?'交卷后公布答案，主观题可对照参考答案自评。':'正确率仅统计已评分题目。'}提交后可回顾或重练。</p>`,
 `<button class="btn" data-act="dismiss">继续答题</button><button class="btn primary" data-act="send-paper">${exam?'确认交卷':'确认结束'}</button>`);
}
function filterSheet(key){
 const d=$('#sheetBox'),s=activeSession();
 $$('.sheetFilters button',d).forEach(el=>{el.classList.toggle('soft',el.dataset.key===key);el.setAttribute('aria-pressed',el.dataset.key===key)});
 $$('.sheet button',d).forEach(el=>{
  const id=s.questionIds[+el.dataset.index];
  el.hidden=key==='flagged'?!getRec(s.id,id).flagged:key==='missing'?!pendingItem(s,id):key==='wrong'?!el.classList.contains('bad'):false;
 });
 $('.dialogScroll',d).scrollTop=0;
}
function openSheet(){
 cancelJump();const s=activeSession(),d=$('#sheetBox'),m=summary(s),flagged=s.questionIds.filter(id=>getRec(s.id,id).flagged).length;
 const choices=[['all','全部',s.questionIds.length],['missing',s.ended?'未评分':'未完成',m.missing],['flagged','存疑',flagged],['wrong','错题',m.bad]];
 d.innerHTML=`<div class="dialogHead"><div class="row between"><h2>答题卡</h2><button class="btn small" data-act="dismiss">关闭</button></div><p>已答 ${m.filled} 题　正确率 ${m.rate}</p><form id="jumpTo"><input type="number" class="input" inputmode="numeric" placeholder="输入题号" aria-label="输入题号" min="1" max="${s.questionIds.length}" required><button class="btn primary">跳转</button></form>
 <div class="sheetFilters button-group">${choices.filter(x=>x[2]).map(([key,l,n])=>`<button class="btn small ${key==='all'?'soft':''}" data-act="sheet-filter" data-key="${key}" aria-pressed="${key==='all'}">${l} ${n}</button>`).join('')}</div></div>
 <div class="dialogScroll">${sheetNav(s,true)}</div>`;
 d.showModal();$('.on',d)?.scrollIntoView({block:'center'});
}
function retryChoices(s){
 const b=s.questionIds.filter(id=>!getRec(s.id,id).cut);
 return {wrong:b.filter(id=>s.graded[id]?.correct===false),missing:b.filter(id=>!s.graded[id]),combined:b.filter(id=>!s.graded[id]?.correct),flagged:b.filter(id=>getRec(s.id,id).flagged)};
}
function availableRetries(s){
 const a=retryChoices(s),labels={wrong:'本次错题',missing:'未评分题',combined:'错题和未评分题',flagged:'存疑题'};
 return Object.keys(labels).filter(k=>a[k].length&&(k!=='combined'||a.wrong.length&&a.missing.length)).map(k=>[k,labels[k],a[k]]);
}
function renderResult(s){
 const m=summary(s),sets=availableRetries(s),mode=s.retryMode||'practice',n=s.questionIds.length;
 const self=s.questionIds.filter(id=>!s.graded[id]&&['free','unkeyed'].includes(qById(s.id,id).type));
 const pick=sets.find(x=>x[0]===s.retrySet)||sets[0];
 const minutes=Math.floor((s.endedAt-s.startedAt)/60000);
 const errMap=new Map();
 for(const id of s.questionIds)if(s.graded[id]?.correct===false){
  const k=locationName(qById(s.id,id));if(!errMap.has(k))errMap.set(k,[]);errMap.get(k).push(id);
 }
 return `<div class="stack"><div class="hero"><canvas class="flow"></canvas><div class="hero-inner"><small>${h(getSelectedBank().name)}　/　第 ${s.round} 轮　/　${minutes?minutes+' 分钟':'不足 1 分钟'}</small><h2>本次正确率 ${m.rate}</h2>
 <p>答对 ${m.good} 题　·　答错 ${m.bad} 题　·　未评分 ${m.missing} 题</p>
 <div class="button-group"><button class="btn light" data-act="nav" data-view="setup">重新组卷</button><button class="btn ghost" data-act="go" data-index="0">逐题回顾</button></div></div></div>
 ${self.length?`<div class="panel row between"><div>${self.length} 道主观题待自评，评分后计入结果。</div><button class="btn soft" data-act="go" data-index="${s.questionIds.indexOf(self[0])}">查看并自评</button></div>`:''}
 <div class="panel"><div class="row between"><h2>本次错题重练</h2>${pill('第 '+(s.round+1)+' 轮')}</div>
 ${pick?`<p class="small muted">只从本轮选题，已排除已斩题。每轮成绩单独保留。</p>
 <div class="button-group retryGroup">${sets.map(([key,label,ids])=>`<button class="btn ${key===pick[0]?'soft':''}" data-act="retry-set" data-key="${key}" aria-pressed="${key===pick[0]}">${label} ${ids.length}</button>`).join('')}</div>
 ${modeCards('retryMode',mode)}<div class="row between retryBar"><label><input id="retryShuffle" type="checkbox" ${(s.retryShuffle??s.shuffleOptions)?'checked':''}> 随机排列选项</label>
 <select id="retryTime" aria-label="重练考试时间" class="select" ${mode==='exam'?'':'hidden'}>${limits(s.retryLimit||0)}</select>
 <button class="btn primary" data-act="retry" data-key="${pick[0]}">重做 ${pick[2].length} 题 ${icon('arrow')}</button></div>`:`<p class="muted blank">${m.bad||m.missing?'已斩题已从重练范围排除，可在「已斩题」中恢复。':'本轮已全部答对。'}</p>`}</div>
 ${errMap.size?`<div class="panel"><h2>错题分布</h2>${[...errMap].sort((a,b)=>b[1].length-a[1].length).map(([k,v])=>`<button class="checkSpot" data-act="go" data-index="${s.questionIds.indexOf(v[0])}"><b>${h(k)}</b><span>${v.length} 题 ${icon('arrow')}</span></button>`).join('')}</div>`:''}
 <div class="panel"><div class="row between"><h2>结果答题卡</h2><button class="textBtn" data-act="sheet">筛选题号 ${icon('grid')}</button></div>${sheetNav(s,true)}</div></div>`;
}

function toolsRow(q,r,review=false){
 return `<div class="tool-row actionsRow"><button class="btn small ${r.cut?'soft':''}" title="已斩的题目不再进入新练习" data-act="cut" data-id="${h(q.id)}" aria-pressed="${!!r.cut}">${icon(r.cut?'reset':'cut')}${r.cut?'撤销斩题':'斩题'}</button>
 <button class="btn small ${r.favorite?'soft':''}" data-act="favorite" data-id="${h(q.id)}" aria-pressed="${!!r.favorite}">${icon('star')}${r.favorite?'已收藏':'收藏'}</button>
 <button class="btn small ${r.flagged?'soft':''}" data-act="flag" data-id="${h(q.id)}" aria-pressed="${!!r.flagged}">${icon('flag')}${r.flagged?'已存疑':'存疑'}</button>
 ${review?'':`<button class="btn small" data-act="reset">${icon('reset')}重置本题</button>`}</div>`;
}
function answerSummary(q,s){
 const key=shownAnswer(q,s);
 const txt=q.options.length&&q.type!=='unkeyed'?displayOptions(q,s).filter(o=>q.answer.includes(o.originalKey)).map(o=>'【'+o.displayKey+'】'+o.text).join('　'):key;
 return `<div class="answerTop"><strong>${q.explanationMismatch||q.answerConflict?'题库参考答案':q.options.length?'正确答案':'参考答案'}</strong><div>${h(txt)}</div>${q.explanationMismatch?'<span class="warning">原题答案与解析开头不一致，按题库答案计分，请核对原资料。</span>':q.answerConflict?'<span class="warning">原资料有不同答案版本，请核对。</span>':''}</div>`;
}
function renderQuiz(){
 const s=activeSession();
 if(!s)return `<div class="panel empty">还没有练习记录。 <button class="btn primary" data-act="nav" data-view="setup">去创建练习</button></div>`;
 if(s.ended&&app.resultIndex===null)return renderResult(s);
 const review=s.ended,q=currentQ(),id=q.id,g=s.graded[id],r=getRec(s.id,id),flash=s.mode==='flash',exam=s.mode==='exam';
 const subj=['free','unkeyed'].includes(q.type),open=review||!!g||(!exam&&(s.revealed[id]??(flash&&!app.meta.flashHide)));
 const sel=s.selections[id]||[],i=app.resultIndex??s.index,n=s.questionIds.length,m=summary(s);
 const opts=displayOptions(q,s).map(o=>{
  const picked=sel.includes(o.originalKey),right=open&&!subj&&q.answer.includes(o.originalKey),wrong=open&&picked&&!right;
  const tag=right?(q.answerConflict||q.explanationMismatch?'参考':'✓ 正确')+(picked?' · 已选':''):wrong?'✕ 误选':picked?'已选':'';
  return `<button type="button" class="option ${picked?'selected':''} ${right?'right':''} ${wrong?'wrong':''}" data-act="answer" data-qid="${h(id)}" data-key="${h(o.originalKey)}" aria-pressed="${picked}" ${flash||open||subj?'disabled':''}><span class="letter">${o.displayKey}</span><span class="optText">${h(o.text)}</span>${tag?`<b class="optTag">${tag}</b>`:''}</button>`;
 }).join('');
 const grade=`<button class="btn primary" data-act="grade" data-ok="1">已掌握</button><button class="btn" data-act="grade" data-ok="0">还不会</button>`;
 let act='';
 if(g)act=pill(g.correct?'✓ 本题正确':'✕ 本题错误',g.correct?'good':'bad');
 else if(review)act=subj?grade:pill('本题未作答');
 else if(exam)act='<span class="small muted">已自动保存，交卷后查看解析。</span>';
 else if(subj||flash)act=open?grade:'<button class="btn primary" data-act="reveal">显示答案</button>';
 else if(s.mode==='smart'&&q.type==='single')act='<small class="muted">点击单选项后立即判分。</small>';
 else act=`<button class="btn primary" data-act="confirm">${q.type==='multi'?'提交多选答案':'确认答案'}</button>`;
 const score=`<span>本次正确率 <b class="rate">${m.rate}</b></span>`;
 const resultBanner=review?'<button class="btn small soft" data-act="result-back">返回成绩</button>':`<button class="btn small" data-act="finish">${exam?'交卷':'结束练习'}</button>`;
 return `<div class="quiz-wrap"><div class="stack"><section class="panel quiz-body" data-mode="${s.mode}">
 <div class="quiz-top"><strong>${review?'逐题回顾':modeList[s.mode][0]} · ${i+1} / ${n}</strong><div class="row"><button class="btn small readBtn" aria-label="阅读设置" data-act="read">${icon('read')}</button><b id="clock"></b>${resultBanner}</div></div>
 <div class="progress-track"><div class="progress-fill" style="width:${percent(m.filled,n)}%"></div></div>
 <div class="row between quizProgress">${score}<button class="btn small" data-act="sheet">${icon('grid')} 答题卡 ${m.filled}/${n}</button></div>
 <div class="q-type">${pill(locationName(q))}${pill(examLabel(q)+' · '+TYPE_LABELS[q.type])}${pill('原题 '+q.number)}${pill('错 '+(r.wrong||0)+' 次',r.wrong?'bad':'')}${r.cut?pill('已斩 · 新练习排除','good'):''}</div>
 ${s.mode==='smart'&&!review?`<label class="autoNext"><input type="checkbox" id="autoNext" ${app.meta.autoNext!==false?'checked':''}>答对自动跳题</label>`:''}
 <div class="q-stem" aria-live="polite">${h(q.stem)}</div>
 ${flash&&!review?`<label class="flashSwitch"><input type="checkbox" id="maskFlash" ${app.meta.flashHide?'checked':''}>先隐藏答案，回忆后揭晓</label>`:''}
 ${open?answerSummary(q,s):''}
 ${opts?`<div class="options">${opts}</div>`:''}
 ${subj&&!flash?(review?`<p class="draftText">我的作答　${h(s.drafts[id]||'未填写')}</p>`:`<textarea id="subjectiveDraft" class="textarea" placeholder="写下你的作答…" ${g?'readonly':''}>${h(s.drafts[id]||'')}</textarea>`):''}
 ${toolsRow(q,r,review)}
 <div class="row between gradeBar"><div class="button-group">${act}</div></div>
 <div class="q-nav"><button class="btn" data-act="prev" ${i===0?'disabled':''}>上一题</button><button class="btn mobileCard" data-act="sheet" aria-label="打开答题卡">${icon('grid')} ${i+1}/${n}</button>
 ${i<n-1?'<button class="btn primary" data-act="next">下一题 →</button>':resultBanner}</div>
 ${open?`<div class="feedback"><h3>${subj||q.explanationMismatch||q.answerConflict?'原题解析':'正确答案　'+h(shownAnswer(q,s))}</h3><p>${q.explanation?expMarkup(rewriteExplanation(q.explanation,q,s)):'原题库未提供单独解析。'}</p></div>`:''}
 <details class="note" ${r.note?'open':''}><summary>学习笔记</summary><textarea id="personalNote" class="textarea" placeholder="记录易错点，自动保存在本机">${h(r.note||'')}</textarea></details>
 </section></div>
 <aside class="q-sidebar"><div class="panel"><div class="row between"><h3>本组答题卡</h3>${pill(m.filled+' / '+n)}</div><div class="quizRate">${score}<small>未完成 ${m.missing} 题</small></div>
 ${sheetNav(s)}<button class="btn wide" data-act="sheet">全部题号与跳转</button></div></aside></div>`;
}
function formatQty(n){return n.toLocaleString('zh-CN')}
function dialogContent(title,body,foot='',focus=''){
 const d=$('#aux');
 d.innerHTML=`<div class="dialogHead"><div class="row between"><h2 id="auxTitle">${h(title)}</h2><button class="btn small" data-act="dismiss" aria-label="关闭">${icon('close')}</button></div></div>
 <div class="dialogScroll">${body}</div>${foot?'<div class="dialogFoot">'+foot+'</div>':''}`;
 if(!d.open)d.showModal();
 $('.dialogScroll',d).scrollTop=0;
 if(focus)$(focus,d)?.focus({preventScroll:true});
}
const dailyGoal=()=>limit(app.meta.goals?.[app.meta.selected]??20,1,9999);
const dayBefore=(i)=>{let d=new Date();d.setDate(d.getDate()-i);return d};
function dailyCard(m){
 const a=ensureProgress(app.meta.selected).activity,now=a[dayKey()]||{},goal=dailyGoal(),done=now.total||0;
 let streak=0;for(let i=done?0:1;a[dayKey(dayBefore(i))]?.total>0&&i<9999;i++)streak++;
 return `<section class="panel daily"><div class="row between"><h3>今日目标</h3><button class="textBtn" data-act="goal">调整 ${icon('edit')}</button></div>
 <div class="dayLine"><span><b>${done}</b> / ${goal} 题</span><small>${done>=goal?'今日已达标':streak?'连续练习 '+streak+' 天':'还差 '+(goal-done)+' 题'}</small></div>
 <div class="progress-track"><div class="progress-fill" style="width:${percent(done,goal)}%"></div></div>
 <div class="week">${Array.from({length:7},(_,i)=>{
  const d=dayBefore(6-i),k=dayKey(d),t=a[k]?.total||0;
  return `<div class="${i===6?'today':''} ${t?'studied':''}" aria-label="${k} 作答 ${t} 题" title="${k} 作答 ${t} 题"><span>${i===6?'今':'日一二三四五六'[d.getDay()]}</span><b>${t>=goal?icon('check'):t||'·'}</b></div>`
 }).join('')}</div></section>`;
}
function goalDialog(){
 dialogContent('每日目标',`<form id="goalForm"><label class="field">每日完成题量<input id="goalValue" class="input" type="number" inputmode="numeric" required min="1" max="9999" step="1" value="${dailyGoal()}"></label>
 <div class="button-group presets">${[10,20,30,50,100].map(v=>`<button type="button" class="btn small" data-act="set-goal" data-index="${v}">${v} 题</button>`).join('')}</div>
 <p class="small muted">按本题库当天已判分的作答次数计算，含重练和自评。重置本题会撤回对应次数。</p><button class="btn primary wide">保存目标</button></form>`);
}
function templates(){return (app.meta.savedPlans??={})[app.meta.selected]??=[]}
function templateSummary(p){
 const scope=p.scope.map(k=>filters[k]).filter(Boolean).join('、')||'全部状态';
 const count=p.count==='custom'?p.number:+p.count||'全部';
 return [modeList[p.mode][0],count==='全部'?'全部题量':count+' 题',p.range.length?p.range.length+' 个小节':'全库',scope].join(' · ');
}
function templateDialog(){
 dialogContent('保存组卷方案',`<form id="planForm"><label class="field">方案名称<input class="input" id="planName" maxlength="30" autocomplete="off" required placeholder="例如　考前错题复习" value="${h(modeList[config().mode][0]+' '+(templates().length+1))}"></label>
 <p class="muted">${h(templateSummary(config()))}</p><p class="small muted">保存章节、题型、状态、顺序和考试设置。下次使用时按最新记录重新筛选，并自动排除已斩题。</p>
 <button class="btn primary wide">保存方案</button></form>`,'','#planName');
 $('#planName').select();
}
function renderTemplates(){
 const plans=templates();
 return `<div class="templateBar"><details ${plans.length?'':'class="none"'}><summary>${icon('book')} 常用方案 <span>${plans.length}</span>${icon('down')}</summary>
 <div class="savedList">${plans.map((t,i)=>`<div><button class="savedItem" data-act="use-plan" data-index="${i}"><strong>${h(t.name)}</strong><small>${h(templateSummary(t.plan))}</small></button><button class="btn small" aria-label="删除方案 ${h(t.name)}" data-act="remove-plan" data-index="${i}">${icon('close')}</button></div>`).join('')||'<p class="muted small">保存当前配置后，就能在这里一键套用。</p>'}</div></details>
 <button class="textBtn" data-act="save-plan">${icon('plus')} 保存当前方案</button></div>`;
}
$('#aux').addEventListener('submit',e=>{
 e.preventDefault();
 if(e.target.id==='goalForm'){
  (app.meta.goals??={})[app.meta.selected]=Number($('#goalValue').value);
 }else if(e.target.id==='planForm'){
  let name=$('#planName').value.trim();
  if(!name){$('#planName').value='';return $('#planName').reportValidity()}
  const plans=templates(),i=plans.findIndex(t=>t.name===name);
  if(i!==-1){if(!confirm('已存在同名方案，确认覆盖？'))return;plans.splice(i,1)}
  plans.unshift({name,plan:structuredClone(validPlan())});
 }
 $('#aux').close();saveMeta();render();notify(e.target.id==='goalForm'?'每日目标已更新':'组卷方案已保存');
});
function readingSettings(){
 return `<div class="readingSettings"><div class="row between"><h3>阅读字号</h3><span class="muted small">题干、选项与解析</span></div>
 <div class="button-group fontChoices">${['标准','大号','特大'].map((n,i)=>`<button class="btn ${i===Number(app.meta.fontSize||0)?'soft':''}" data-act="font" data-index="${i}" aria-pressed="${i===Number(app.meta.fontSize||0)}">${n}</button>`).join('')}</div>
 <div class="readSample">选择最合适的答案，注意题干中的限定条件。</div>
 <label class="shuffle-setting"><input type="checkbox" id="focusMode" ${app.meta.focusMode?'checked':''}><span><strong>专注答题</strong><small>练习时隐藏流光背景和桌面侧栏，保留题号跳转。</small></span></label></div>`;
}
function applyReading(){
 document.documentElement.style.setProperty('--extra',(limit(app.meta.fontSize,0,2)*2)+'px');
 const quiz=app.view==='quiz'&&activeSession()&&(!activeSession().ended||app.resultIndex!==null);
 document.body.classList.toggle('in-question',!!quiz);
 document.body.classList.toggle('focused',!!quiz&&!!app.meta.focusMode);
}
function editReading(){cancelJump();dialogContent('阅读设置',readingSettings(),'<button class="btn primary wide" data-act="dismiss">完成</button>')}
function extraAction(act,el){
 const i=Number(el.dataset.index),s=activeSession();
 switch(act){
  case 'goal':goalDialog();break;
  case 'set-goal':$('#goalValue').value=i;break;
  case 'save-plan':if($('#start').disabled&&config().count==='custom'&&!(Number.isInteger(+config().number)&&+config().number>0))return notify('请先输入有效题量。');templateDialog();break;
  case 'use-plan':app.meta.plans[app.meta.selected]=structuredClone(templates()[i].plan);validPlan();saveMeta();render();notify('已套用方案，请核对可抽题量。');break;
  case 'remove-plan':if(confirm('删除方案「'+templates()[i].name+'」？')){templates().splice(i,1);saveMeta();render();$('.templateBar details').open=true}break;
  case 'read':editReading();break;
  case 'leave-focus':app.meta.focusMode=false;applyReading();saveMeta();paintFlow();break;
  case 'font':app.meta.fontSize=i;applyReading();saveMeta();$$('.fontChoices .btn').forEach(b=>{b.classList.toggle('soft',+b.dataset.index===i);b.setAttribute('aria-pressed',+b.dataset.index===i)});break;
  case 'flag':toggleMark(el.dataset.id,'flagged');break;
  case 'sheet-filter':filterSheet(el.dataset.key);break;
  case 'send-paper':$('#aux').close();endSession(false);break;
  case 'check-go':$('#aux').close();moveTo(i);break;
  case 'back-review':app.resultIndex=null;render();topPage();break;
  case 'type-home':{
   const p=config();p.range=el.dataset.ids.split(',').map(Number);p.scope=[];changeView('setup');break;
  }
  case 'due':{const p=config();p.scope=['due'];p.range=[];p.mode='practice';p.count='0';changeView('setup');break}
  case 'browse-run':{
   const ids=app.matchIds||[];if(!ids.length)return;
   beginSession({ids,mode:'practice',shuffle:config().shuffle});break;
  }
  default:return false;
 }
 return true;
}
function rememberRound(s){
 const pr=ensureProgress(s.id),list=pr.history??=[],m=summary(s);
 const row={start:s.startedAt,end:s.endedAt,mode:s.mode,round:s.round,total:s.questionIds.length,right:m.good,wrong:m.bad};
 pr.history=[row,...list.filter(r=>r.start!==s.startedAt)].slice(0,30);
}
function historyBlock(pr){
 const rows=pr.history||[];
 return `<section class="panel"><div class="row between"><h2>练习记录</h2><span class="muted small">最近 30 组</span></div>
 ${rows.length?rows.map((r,i)=>`<div class="historyItem"><div><b>${modeList[r.mode]?.[0]||'练习'} · 第 ${Number(r.round)} 轮</b><small>${dateText(r.end)}　已评 ${r.right+r.wrong} / ${Number(r.total)} 题</small></div><span>错 ${Number(r.wrong)} 题</span><strong>${r.right+r.wrong?percent(r.right,r.right+r.wrong)+'%':'—'}</strong></div>`).join(''):'<p class="small muted blank">交卷后会在这里保留每轮成绩。</p>'}</section>`;
}

function bankSelect(){
 return app.banks.size>1?`<label class="field">当前题库<select class="select" id="setupSubject">${menuChoices([...app.banks.values()].map(b=>[b.id,b.name]),app.meta.selected)}</select></label>`:'';
}
function renderHome(){
 const b=getSelectedBank(),m=getMetrics(b.id),s=activeSession(),t=currentTree(),ongoing=s&&!s.ended,progress=percent(m.unique,m.total);
 const quick=[['累计正确率',m.tries?m.rate+'%':'—','stats','chart',''],['错题本',m.wrongItems,'review','reset','wrong'],['我的收藏',m.favorites,'review','star','favorites'],['已斩题',m.cut,'cut','cut','cut']];
 return `<div class="stack overview">
 ${bankSelect()}
 <div class="dashboard"><div class="hero mainHero"><canvas class="flow" aria-hidden="true"></canvas><div class="hero-inner"><small>${b.id===SITE.id?SITE.en:'QUESTION STUDIO'}</small>
 <h2>${h(b.name)}</h2>
 <p>${ongoing?`${modeList[s.mode][0]}　·　第 ${s.index+1} / ${s.questionIds.length} 题`:`共 ${formatQty(m.total)} 题　·　已练 ${formatQty(m.unique)} 题`}</p>
 <div class="button-group"><button class="btn light" data-act="nav" data-view="${ongoing?'quiz':'setup'}">${ongoing?'继续练习':'开始刷题'} ${icon('arrow')}</button>
 <button class="btn ghost" data-act="${s?.ended?'nav':'pick-home'}" data-view="quiz">${s?.ended?'上次成绩':'组合练习'}</button></div></div>
 <div class="ring" style="--pct:${progress}%"><div><b>${progress}%</b><span>总进度</span></div></div></div>
 ${dailyCard(m)}</div>
 <div class="grid four quick">${quick.map(([name,num,v,ic,f])=>`<button class="panel stat" data-act="quick" data-view="${v}" data-filter="${f}"><span class="bubble">${icon(ic)}</span><span class="statText"><span class="label">${name}</span><strong class="num">${num}</strong></span></button>`).join('')}</div>
 ${m.due?`<div class="panel dueBanner"><div>${icon('clock')} 今天有 <strong>${m.due}</strong> 道题到期</div><button class="btn soft" data-act="due">复习到期题 ${icon('arrow')}</button></div>`:''}
 <div id="news" class="panel news" ${announcement?'':'hidden'}>${icon('bell')}<strong>公告</strong><span id="message">${h(announcement)}</span></div>
 <div class="panel chapters"><div class="row between"><h2>章节练习</h2><button class="textBtn" data-act="pick-home">多选章节与题型 ${icon('arrow')}</button></div>
 ${t.groups.length>6?'<input class="input" id="chapterQuery" type="search" aria-label="查找章节" placeholder="查找章节或题型">':''}
 <div class="chapterCards">${t.groups.map((g,i)=>{
 const done=g.questions.filter(q=>getRec(b.id,q.id).tries).length;
 return `<article class="homeChapter"><button data-act="group" data-index="${i}"><strong>${h(g.name)}</strong>${icon('arrow')}</button>
 <div class="tagRow">${Array.from(g.types.values()).map(type=>`<button class="chapterTag" data-act="type-home" data-ids="${type.leaves.join(',')}">${h(type.name)} <span>${type.questions.length}</span></button>`).join('')}</div>
 <div class="chapterFoot"><div class="progress-track"><div class="progress-fill" style="width:${percent(done,g.questions.length)}%"></div></div><span>已练 ${done} / ${g.questions.length}</span></div></article>`
 }).join('')}</div><p hidden id="emptyChapters" class="muted">找不到符合条件的章节。</p></div></div>`;
}

function renderBrowse(){
 const cut=app.view==='cut',review=app.view==='review',p=app.browse;
 const opts=review?[['wrong','错题本'],['favorites','收藏'],['due','到期复习'],['flagged','存疑'],['notes','有笔记']]:[['all','全部题目'],['single','单选题'],['multi','多选题'],['free','主观题'],...Object.entries(filters),['cut','已斩题']];
 return `<div class="stack"><section class="panel">${bankSelect()}
 <h2>${cut?'已斩题':review?'错题与收藏':'题库检索'}</h2><p class="small muted">${cut?'已斩题不进入新练习。恢复后可再次抽取，历史成绩和笔记保留。':review?'错题按历次答错记录收录。已斩题从练习列表中隐藏。':'可按题号、关键词、笔记或章节查找题目。'}</p>
 <div class="grid fields"><input class="input" id="filterSearch" type="search" aria-label="检索题目" placeholder="题号、关键词或笔记" value="${h(p.query)}">
 <select id="browseChapter" class="select" aria-label="检索章节">${menuChoices([['','全部章节'],...currentTree().groups.map((g,i)=>[i,g.name])],p.chapter)}</select></div>
 ${cut?'':`<div class="button-group browseTabs">${opts.map(([k,label])=>`<button class="btn small ${k===p.filter?'soft':''}" data-act="filter" data-key="${k}">${label}</button>`).join('')}</div>`}
 <div class="button-group browseTabs">${review?'<button class="btn primary" data-act="review-start">设置练习模式与题量</button><button class="btn" data-act="export-wrong">导出错题 CSV</button>':cut?'<button class="btn" data-act="uncut-all">全部恢复</button>':''}</div></section>
 <section class="panel"><div class="row between"><strong id="browseCount"></strong>${cut?'':'<button class="textBtn" id="runMatches" data-act="browse-run">练习筛选结果 '+icon('arrow')+'</button>'}</div><div id="browseRows"></div><div id="browsePages" class="row"></div></section></div>`;
}
function renderListing(){
 const y=scrollY;render();window.scrollTo(0,y);
}
function renderRows(){
 const b=getSelectedBank(),p=app.browse,key=p.query.trim().toLowerCase(),f=p.filter;
 let list=(currentTree().groups[p.chapter]?.questions||b.questions).filter(q=>{
  const r=getRec(b.id,q.id);
  if(r.cut&&f!=='all'&&f!=='cut')return false;
  if(['single','multi','free'].includes(f)?q.type!==f:!matches(r,f))return false;
  return !key||String(q.number)===key||[q.stem,r.note,q.examType,locationName(q),...q.options.map(o=>o.text)].some(x=>String(x||'').toLowerCase().includes(key))
 });
 const metric=f==='cut'?'cutAt':f==='wrong'?'wrong':'';
 if(metric)list=list.slice().sort((x,y)=>(getRec(b.id,y.id)[metric]||0)-(getRec(b.id,x.id)[metric]||0));
 const n=list.length,pages=Math.max(1,Math.ceil(n/20));p.page=limit(p.page,1,pages);
 app.matchIds=list.filter(q=>!getRec(b.id,q.id).cut).map(q=>q.id);
 if($('#runMatches')){$('#runMatches').disabled=!app.matchIds.length;$('#runMatches').textContent='练习筛选结果 · '+app.matchIds.length+' 题'}
 $('#browseCount').textContent='共 '+n+' 题';
 $('#browseRows').innerHTML=list.slice((p.page-1)*20,p.page*20).map(q=>{
  const r=getRec(b.id,q.id);
  return `<article class="browse-row"><span class="num">${q.number}.</span><div><div class="stem">${h(short(q.stem,160))}</div>
  <div class="summary">${h(locationName(q))} · ${h(examLabel(q))} · 错 ${r.wrong||0} 次 ${r.cut?'· 已斩题':''} ${r.favorite?'· 已收藏':''} ${r.flagged?'· 存疑':''}</div>
  ${r.note?`<div class="summary">笔记　${h(short(r.note))}</div>`:''}</div>
  <div class="button-group">${r.cut?`<button data-act="cut" data-id="${h(q.id)}" class="btn soft small">恢复此题</button>`:`<button data-act="favorite" data-id="${h(q.id)}" class="btn small ${r.favorite?'soft':''}" aria-label="${r.favorite?'取消收藏':'收藏'}" aria-pressed="${!!r.favorite}">${icon('star')}</button><button class="btn small" data-act="one" data-id="${h(q.id)}">练习此题</button>`}</div></article>`;
 }).join('')||'<div class="empty">当前没有符合条件的题目。</div>';
 $('#browsePages').innerHTML=pages===1?'':`<button class="btn small" data-act="page" data-index="${p.page-1}" ${p.page===1?'disabled':''}>上一页</button><span>${p.page} / ${pages}</span><button class="btn small" data-act="page" data-index="${p.page+1}" ${p.page===pages?'disabled':''}>下一页</button>`;
}
function renderStats(){
 const b=getSelectedBank(),m=getMetrics(b.id),pr=ensureProgress(b.id);
 return `<div class="stack">${bankSelect()}<div class="grid four">${statBox('累计答题',m.tries,'含重复练习')}${statBox('累计正确率',m.tries?m.rate+'%':'—','正确 '+m.right+' 次')}${statBox('累计错误',m.wrong,'可复习错题 '+m.wrongItems+' 道')}${statBox('已斩题',m.cut,'可抽 '+(m.total-m.cut)+' 道')}</div>
 <div class="panel"><h2>最近 14 天</h2><div class="days">${Array.from({length:14},(_,i)=>{
 const k=dayKey(dayBefore(13-i)),a=pr.activity[k]?.total||0;
 return `<div><strong>${a}</strong><div class="progress-track"><div class="progress-fill" style="width:${Math.min(100,a*4)}%"></div></div><small>${k.slice(5)}</small></div>`
 }).join('')}</div></div>
 ${historyBlock(pr)}<div class="panel"><h2>各章学习进度</h2>${currentTree().groups.map(g=>{
 const rs=g.questions.map(q=>getRec(b.id,q.id)),count=rs.filter(r=>r.tries).length,tries=rs.reduce((n,r)=>n+(r.tries||0),0),right=rs.reduce((n,r)=>n+(r.right||0),0);
 return `<div class="report"><strong>${h(g.name)}</strong><div class="small muted">已练 ${count} / ${rs.length}　已斩 ${rs.filter(r=>r.cut).length}　正确率 ${tries?percent(right,tries)+'%':'—'}</div><div class="progress-track"><div class="progress-fill" style="width:${percent(count,rs.length)}%"></div></div></div>`
 }).join('')}</div></div>`;
}
function renderSettings(){
 return `<div class="stack">${colorControls()}<section class="panel">${readingSettings()}</section><section class="panel"><h2>学习记录与备份</h2>
 <p class="muted small">答题记录保存在当前浏览器。更换设备、浏览器或网址前请先导出备份，备份包括斩题记录、收藏、笔记和未完成练习。</p>
 ${app.storageAlert?`<p class="warning">${h(app.storageAlert)}</p>`:''}
 <div class="button-group"><button class="btn primary" data-act="backup-export">导出完整备份</button><button class="btn" data-act="backup-select">导入已有备份</button><button class="btn" data-act="persist">申请持久保存</button></div></section>
 <section class="panel"><h2>快捷操作</h2><p class="small muted">数字键 1–8 选择对应选项，左右方向键切题，Enter 确认答案，F 收藏，M 标记存疑。极速刷题时可以关闭「答对自动跳题」，留在本题阅读解析或斩题。斩题后可在「已斩题」恢复。</p></section></div>`;
}


function actOn(act,el,e){
 const {id,key,view,index}=el.dataset,i=Number(index),s=activeSession();
 if(extraAction(act,el))return;
 if(act==='mobile-menu')return toggleMobileMenu();
 if(act==='mobile-close')return toggleMobileMenu(false);
 if(act==='nav')return changeView(view);
 if(act==='lock'){persistOnExit();location.reload();return}
 if(act==='dismiss')return el.closest('dialog').close();
 if(act==='quick'){
  changeView(view);
  if(el.dataset.filter){app.browse.filter=el.dataset.filter;render()}
  return;
 }
 if(act==='group'||act==='pick-home'||act==='review-start'){
  const p=config();
  p.scope=act==='review-start'?[app.browse.filter]:[];
  p.range=act==='group'?currentTree().groups[i].leaves.slice():act==='review-start'&&app.browse.chapter!==''?currentTree().groups[app.browse.chapter].leaves.slice():[];
  changeView('setup');if(act==='pick-home')openRange();return;
 }
 if(act==='scope'){
  const p=config();
  p.scope=key==='all'?[]:p.scope.includes(key)?p.scope.filter(x=>x!==key):[...p.scope,key];refreshSetup();saveMeta();return;
 }
 if(act==='open-range')return openRange();
 if(act.endsWith('-range'))return rangeAction(act,el);
 if(act==='start-session')return startSetup();
 if(act==='cut'||act==='favorite')return toggleMark(id,act);
 if(act==='uncut-all'){
  const sid=app.meta.selected,rs=Object.values(ensureProgress(sid).items).filter(r=>r.cut);
  if(rs.length&&confirm('恢复当前题库全部 '+rs.length+' 道已斩题？')){
   rs.forEach(r=>{r.cut=false;r.cutAt=0});saveSubject(sid);render();notify('全部已斩题已恢复。');
  }return;
 }
 if(act==='one')return beginSession({ids:[id],shuffle:config().shuffle});
 if(act==='filter'){app.browse.filter=key;app.browse.page=1;render();return}
 if(act==='page'){app.browse.page=i;renderRows();$('#browseCount').scrollIntoView({block:'start'});return}
 if(act==='theme'){app.meta.theme=el.dataset.theme;applyTheme();saveMeta();return}
 if(act==='reset-theme'){
  Object.assign(app.meta,{theme:SITE.key==='gp'?'jade':'blue',flow:!prefersStill.matches,power:78,speed:100,custom:null});
  initTheme();saveMeta();render();return;
 }
 if(act==='subject'){app.meta.selected=id;changeView('home');return}
 if(act==='backup-export'){toggleMobileMenu(false);return exportBackup()}
 if(act==='backup-select')return $('#backupPicker').click();
 if(act==='persist')return requestPersistentStorage();
 if(act==='select-file')return $('#filePicker').click();
 if(act==='delete-bank')return removeBank(id).catch(e=>notify(e.message));
 if(act==='export-bank')return exportBankZip(id).catch(e=>notify(e.message));
 if(act==='export-wrong')return exportWrongCSV();
 if(!s||app.view!=='quiz')return;
 if(act==='retry-set'&&s.ended){s.retrySet=key;saveSubject(s.id);render();return}
 if(act==='retry'&&s.ended)return beginSession({ids:retryChoices(s)[key],mode:$('[name=retryMode]:checked').value,limit:Number($('#retryTime').value),shuffle:$('#retryShuffle').checked,round:s.round+1});
 if(act==='result-back'){app.resultIndex=null;render();topPage();return}
 if(act==='sheet')return openSheet();
 if(act==='go'){if($('#sheetBox').open)$('#sheetBox').close();return moveTo(i)}
 if(act==='prev'||act==='next')return moveTo((app.resultIndex??s.index)+(act==='prev'?-1:1));
 const q=currentQ();
 if(act==='grade'&&s.ended&&!s.graded[q.id]){
  recordAttempt(s,q.id,el.dataset.ok==='1',true);rememberRound(s);saveSubject(s.id);render();return;
 }
 if(s.ended)return;
 if(act==='answer'&&el.dataset.qid===q.id){
  if(e.detail>0&&performance.now()<transitionUntil)return;
  return answer(key);
 }
 if(act==='confirm')return scoreOne();
 if(act==='finish')return endSession();
 if(act==='grade')return scoreOne(el.dataset.ok==='1');
 if(act==='reveal'){s.revealed[q.id]=true;saveSubject(s.id);render();$('.answerTop')?.scrollIntoView({block:'nearest'});return}
 if(act==='reset')return resetOne();
}
document.addEventListener('pointerdown',e=>{
 if(jumpTimer&&e.target.closest('button,.autoNext,.note'))cancelJump();
});
document.addEventListener('click',e=>{
 if(!app.ready)return;
 
 const el=e.target.closest('[data-act]');if(!el||el.disabled)return;
 actOn(el.dataset.act,el,e);
});
document.addEventListener('change',e=>{
 if(!app.ready)return;
 const x=e.target,val=x.value,s=activeSession();
 if(x.id==='focusMode'){app.meta.focusMode=x.checked;applyReading();paintFlow();saveMeta();return}
 if(x.id==='retryShuffle'){s.retryShuffle=x.checked;saveSubject(s.id);return}
 if(x.id==='setupSubject'){app.meta.selected=val;changeView(app.view);return}
 if(x.id==='browseChapter'){app.browse.chapter=val;app.browse.page=1;renderRows();return}
 if(x.name==='retryMode'){s.retryMode=val;$('#retryTime').hidden=val!=='exam';saveSubject(s.id);return}
 if(x.id==='retryTime'){s.retryLimit=+val;saveSubject(s.id);return}
 if(x.id==='autoNext'){app.meta.autoNext=x.checked;cancelJump();saveMeta();return}
 if(x.id==='maskFlash'){
  app.meta.flashHide=x.checked;delete s.revealed[currentQ().id];saveMeta();saveSubject(s.id);render();return;
 }
 if(app.view==='setup'){
  const p=config();
  if(x.name==='mode')p.mode=val;
  if(x.id==='countSelect')p.count=val;
  if(x.id==='orderSelect')p.order=val;
  if(x.id==='limitSelect')p.limit=+val;
  if(x.id==='shuffleOptions')p.shuffle=x.checked;
  refreshSetup();saveMeta();
 }
});
document.addEventListener('input',e=>{
 if(!app.ready)return;
 const x=e.target;
 if(x.dataset.pref||x.id==='customColor'||x.id==='motion')return changeColor(x);
 if(x.id==='chapterQuery'){
  const q=x.value.trim().toLowerCase().replace(/[\s/]+/g,'');
  let n=0;for(const row of $$('.homeChapter')){row.hidden=!row.textContent.toLowerCase().replace(/[\s/]+/g,'').includes(q);if(!row.hidden)n++}
  $('#emptyChapters').hidden=!!n;return;
 }
 if(x.id==='rangeSearch')return filterRange(x.value);
 if(x.id==='filterSearch'){app.browse.query=x.value;app.browse.page=1;renderRows();return}
 if(x.id==='customCount'){config().number=x.value;refreshSetup();saveMeta();return}
 if(['subjectiveDraft','personalNote'].includes(x.id)){
  cancelJump();const s=activeSession(),id=currentQ().id;
  if(x.id==='subjectiveDraft'){
   s.drafts[id]=x.value;
   if(s.mode==='exam'&&!s.ended){
    const m=summary(s),n=s.questionIds.length;
    $('.quiz-body .progress-fill').style.width=percent(m.filled,n)+'%';
    $('.quizProgress button').innerHTML=icon('grid')+' 答题卡 '+m.filled+'/'+n;
    $('.q-sidebar .badge').textContent=m.filled+' / '+n;
    $('.quizRate small').textContent='未完成 '+m.missing+' 题';
    $('.q-sidebar .sheet').outerHTML=sheetNav(s);
   }
  }
  else (ensureProgress(s.id).items[id]??={}).note=x.value;
  immediateMirror(s.id);clearTimeout(app.noteTimer);app.editingSid=s.id;app.noteTimer=setTimeout(()=>{app.noteTimer=0;if(app.banks.has(s.id))saveSubject(s.id)},380);
 }
});
document.addEventListener('keydown',e=>{
 if(!app.ready||$('dialog[open]'))return;
 
 if(app.view!=='quiz'||!activeSession()||e.ctrlKey||e.metaKey||e.altKey||e.repeat||e.isComposing||e.target.closest('input,select,textarea,[contenteditable]'))return;
 const s=activeSession();if(s.ended&&app.resultIndex===null)return;
 const q=currentQ();
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();return moveTo((app.resultIndex??s.index)+(e.key==='ArrowRight'?1:-1))}
 if(e.key.toLowerCase()==='m'){e.preventDefault();return toggleMark(q.id,'flagged')}
 if(e.key.toLowerCase()==='f'){e.preventDefault();return toggleMark(q.id,'favorite')}
 if(s.ended)return;
 if(e.key==='Enter'&&!e.target.closest('button,summary')){e.preventDefault();return scoreOne()}
 if(/^[1-8]$/.test(e.key)){
  const k=optionOrder(q,s)[Number(e.key)-1];if(k){e.preventDefault();answer(k)}
 }
});
$('#sheetBox').addEventListener('submit',e=>{
 e.preventDefault();const i=Number($('input',e.target).value)-1;$('#sheetBox').close();moveTo(i);
});
window.addEventListener('resize',paintFlow);
window.addEventListener('pagehide',persistOnExit);
document.addEventListener('visibilitychange',()=>{if(document.hidden)persistOnExit();else{paintFlow();updateClock();if(app.ready&&location.protocol.startsWith('http'))refreshAnnouncement()}});
$$('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
Object.assign(app.meta,tryJSON(safeLocalGet(META_KEY))||{});initTheme();
$('#eye').onclick=()=>{
 const input=$('#password');input.type=input.type==='password'?'text':'password';
 $('#eye').setAttribute('aria-label',input.type==='text'?'隐藏密码':'显示密码');input.focus();
};
$('#password').oninput=()=>{$('#loginNotice').textContent=''};
$('#signIn').onsubmit=async e=>{
 e.preventDefault();
 const input=$('#password'),btn=$('#signIn [type=submit]');
 if(btn.disabled)return;
 if(input.value!=='77'){$('#loginNotice').textContent='密码有误，请重新输入。';input.focus();input.select();return}
 input.value='';btn.disabled=true;$('#loginNotice').textContent='正在载入题库…';
 try{
  if(!window.ZX_BANK)await new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.onload=resolve;script.onerror=()=>reject(Error('请检查 bank.js 是否已上传。'));script.src='./bank.js?v=7.2';document.head.appendChild(script);
  });
  if(window.ZX_BANK?.id!==SITE.id)throw Error('题库数据与网页不匹配，请核对上传的文件。');
  await bootstrap();
 }catch(err){console.error(err);btn.disabled=false;$('#loginNotice').textContent='加载失败，'+err.message}
};
