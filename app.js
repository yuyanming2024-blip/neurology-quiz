/* 知学题库 · 神经病学 · GitHub Pages 静态版。题库与 TXT 配置均为公开资源，入口口令仅用于轻量访问控制。 */
(() => {
'use strict';
const TYPES=['A1','A2','B1','A3/A4','X','简答'];
const TYPE_NAMES={A1:'A1 型 · 单句型',A2:'A2 型 · 病例摘要型',B1:'B1 型 · 配伍题','A3/A4':'A3/A4 型 · 病例题',X:'X 型 · 多项选择',简答:'简答及病例分析题'};
let VOLUMES=[]; // populated from the actual bank chapters at login
const THEMES=[['mist','雾蓝','#e8f1ff','#5375c9'],['apricot','奶油杏','#fff0da','#ae7146'],['lavender','薰衣草','#f1eaff','#8066b6'],['coral','珊瑚粉','#ffeaf0','#bf6d86'],['midnight','深夜蓝','#26334e','#9bb8ff'],['custom','自定义','hsl(213 60% 94%)','#5079c7']];
const NAV=[['home','⌂','首页'],['start','✎','开始刷题'],['resume','↻','继续练习'],['library','▦','题库目录'],['wrong','✕','错题本'],['favorites','☆','收藏夹'],['review','◴','间隔复习'],['stats','▥','学习统计'],['settings','⚙','设置与备份']];
const CONFIG=window.ZHIXUE_CONFIG||{};
const OFFLINE=!!window.ZHIXUE_OFFLINE_BANK;
const PASS_FILE=CONFIG.PASSWORD_FILE||'password.txt';
const NOTICE_FILE=CONFIG.ANNOUNCEMENT_FILE||'announcement.txt';
const BANK_FILE=CONFIG.BANK_FILE||'bank.json';
const TOKEN_KEY='zhixue-neuro-gh-session-v1';
const STORAGE_KEY='zhixue-neuro-v6-progress';
const DB_NAME='zhixue-neuro-v6-storage';
const DB_STORE='items';
let bank=null, all=[], byId=new Map(), db=null, state=null, currentTab='home', navOpen=false;
let token=OFFLINE?'offline':(sessionStorage.getItem(TOKEN_KEY)||'');
let passwordHash='', passwordReady=false, filesReady=false, refreshing=null, lastSettingsError='';
let announcement={title:'题库公告',body:OFFLINE?'离线版已就绪，可直接开始练习。':'正在读取公告…',updatedAt:''};
let lastAnnounce=''; let autoAdvance=null; let draft={};let textFilter='';let toastTimer=null;
const $=(sel,root=document)=>root.querySelector(sel);
const esc=(x)=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const nd=(n)=>Number(n||0).toLocaleString('zh-CN');
const pct=(x,n)=>n?`${Math.round(100*x/n)}%`:'—';
const letter=i=>String.fromCharCode(65+i);
const truthy=x=>x===true;
const now=()=>Date.now();
function initialState(){return {version:6,updatedAt:0,theme:'mist',customHue:213,customSaturation:60,customLightness:95,flowing:false,flowSeconds:65,chapterSelection:[],mixSelection:null,mixFilterInitialized:false,shuffle:true,autoNext:true,favorites:{},notes:{},mistakes:{},sessions:[],currentId:null,activeTab:'home'};}
function toast(s){const el=$('#toast');el.textContent=s;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2400);}
function errorMessage(err){return err?.message||'操作未完成，请重试';}
function openDB(){return new Promise(resolve=>{if(!('indexedDB'in window))return resolve(null);const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(DB_STORE))req.result.createObjectStore(DB_STORE);};req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null);});}
function dbGet(){return new Promise(resolve=>{if(!db)return resolve(null);try{let tx=db.transaction(DB_STORE,'readonly');const req=tx.objectStore(DB_STORE).get('state');req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>resolve(null);}catch{resolve(null);}});}
function dbPut(obj){if(!db)return;try{const tx=db.transaction(DB_STORE,'readwrite');tx.objectStore(DB_STORE).put(obj,'state');}catch{}}
function normalizeState(x){if(!x||x.version!==6||!Array.isArray(x.sessions))return initialState();let d={...initialState(),...x};d.favorites=d.favorites||{};d.notes=d.notes||{};d.mistakes=d.mistakes||{};d.chapterSelection=Array.isArray(d.chapterSelection)?d.chapterSelection.filter(t=>typeof t==='string'):[];d.customHue=bound(d.customHue,0,359,213);d.customSaturation=bound(d.customSaturation,20,95,60);d.customLightness=bound(d.customLightness,88,99,95);d.flowSeconds=bound(d.flowSeconds,30,120,65);d.flowing=!!d.flowing;return d;}
async function loadProgress(){db=await openDB();let a=null;try{a=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null')}catch{}let b=await dbGet();state=normalizeState((b?.updatedAt||0)>(a?.updatedAt||0)?b:a);applyTheme();}
function persist(){if(!state)return;state.updatedAt=now();try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));}catch{ /* Browser storage limits; IndexedDB still persists. */ }dbPut(state);}
function bound(v,lo,hi,fallback){const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,Math.round(n))):fallback;}
function applyTheme(){const root=document.documentElement,s=state||initialState();root.dataset.theme=s.theme||'mist';root.dataset.flowing=s.flowing?'on':'off';root.style.setProperty('--custom-hue',String(s.customHue));root.style.setProperty('--custom-sat',s.customSaturation+'%');root.style.setProperty('--custom-light',s.customLightness+'%');root.style.setProperty('--flow-seconds',s.flowSeconds+'s');}
function updateCustomControls(){const h=$('#custom-hue'),sat=$('#custom-saturation'),light=$('#custom-lightness'),speed=$('#custom-speed');
 if($('#custom-hue-value'))$('#custom-hue-value').textContent=(h?.value||state.customHue)+'°';
 if($('#custom-sat-value'))$('#custom-sat-value').textContent=(sat?.value||state.customSaturation)+'%';
 if($('#custom-light-value'))$('#custom-light-value').textContent=(light?.value||state.customLightness)+'%';
 if($('#custom-speed-value'))$('#custom-speed-value').textContent=(speed?.value||state.flowSeconds)+' 秒';
 const preview=$('#custom-live-preview');if(preview)preview.style.background=`linear-gradient(115deg,hsl(${state.customHue} ${state.customSaturation}% 90%),hsl(${(state.customHue+38)%360} 65% 84%),hsl(${(state.customHue+320)%360} 65% 90%))`;
}
function setCustomFromInput(el){const map={'custom-hue':'customHue','custom-saturation':'customSaturation','custom-lightness':'customLightness','custom-speed':'flowSeconds'};const key=map[el.id];if(!key)return;const ranges={customHue:[0,359],customSaturation:[20,95],customLightness:[88,99],flowSeconds:[30,120]};state[key]=bound(el.value,...ranges[key],state[key]);state.theme='custom';applyTheme();persist();updateCustomControls();const choices=document.querySelectorAll('.color-choice');for(const x of choices)x.classList.toggle('active',x.dataset.theme==='custom');}
function chapterKey(v,c){return `${v}§${c}`;}
function selectedChapterSet(){return new Set(state?.chapterSelection||[]);}
function setChapterSelection(vals){
   const old=new Set(state.chapterSelection||[]),nxt=new Set(vals.filter(k=>bank.chapters.some(c=>chapterKey(c.volume,c.name)===k)));
   let current=mixCurrent();
   if(!old.size&&nxt.size&&!Array.isArray(state.mixSelection))current=new Set();
   for(const ch of bank.chapters){const key=chapterKey(ch.volume,ch.name);if(old.has(key)===nxt.has(key))continue;
    for(const leaf of mixAllKeys){const parts=leaf.split('§');if(chapterKey(parts[0],parts[1])!==key)continue;if(nxt.has(key))current.add(leaf);else current.delete(leaf);}
   }
   if(!nxt.size)current=new Set(mixAllKeys);state.chapterSelection=[...nxt];saveMixSelection(current);refreshChapterSelectionSummary();
  }
 function refreshChapterSelectionSummary(){const n=state.chapterSelection.length;for(const el of document.querySelectorAll('[data-selected-summary]'))el.textContent=n?`已勾选 ${n} 个章节，抽题时只选这些章节`:'暂未勾选章节：按当前类别抽取全部章节';}
function filterChapterRows(value){const search=String(value||'').toLowerCase().trim();for(const row of document.querySelectorAll('#chapter-picker .chapter-pick-row')){row.hidden=!!search&&!row.dataset.search.includes(search);if(search&&!row.hidden)row.closest('details')?.setAttribute('open','');}}


// 组合练习：类别 / 原始章节 / 练习小节 / 题型，所有层级均可多选。
// 原始文档没有小节标题。练习小节仅按各题型的原题顺序均匀分组，不另造知识点名称。
let mixSections=[],mixLeafMap=new Map(),mixAllKeys=[],mixSearch='';
function mixKey(v,c,section,t){return [v,c,section,t].join('§');}
function buildMixIndex(){
 mixSections=[];mixLeafMap=new Map();
 for(const ch of bank.chapters){
  const qs=all.filter(q=>q.volume===ch.volume&&q.chapter===ch.name);
  if(!qs.length)continue;
  const n=Math.max(1,Math.ceil(qs.length/54)),parts=Array.from({length:n},()=>[]);
  for(const type of TYPES){
   const typed=qs.filter(q=>q.type===type),atoms=[];
   for(const q of typed){
    const atomic=q.type==='B1'&&q.group?`b:${q.group}`:q.caseStem?`c:${q.caseStem}`:`q:${q.id}`;
    const last=atoms[atoms.length-1];
    if(last&&last.key===atomic)last.items.push(q);else atoms.push({key:atomic,items:[q]});
   }
   let done=0;
   for(const atom of atoms){
    const slot=Math.min(n-1,Math.floor((done+atom.items.length/2)*n/typed.length));
    parts[slot].push(...atom.items);done+=atom.items.length;
   }
  }
  parts.forEach((qs,index)=>{
   if(!qs.length)return;
   const id='s'+String(index+1).padStart(2,'0');
   const section={volume:ch.volume,chapter:ch.name,id,name:`练习小节 ${String(index+1).padStart(2,'0')}`,count:qs.length};
   mixSections.push(section);
   for(const q of qs){q._mixSection=id;const key=mixKey(q.volume,q.chapter,id,q.type);if(!mixLeafMap.has(key))mixLeafMap.set(key,[]);mixLeafMap.get(key).push(q.id);}
  });
 }
 mixAllKeys=[...mixLeafMap.keys()];
 // 与旧版的“多章节选择”兼容，不变更历史答题记录及其键名。
 if(!state.mixFilterInitialized&&!Array.isArray(state.mixSelection)&&Array.isArray(state.chapterSelection)&&state.chapterSelection.length){
  const oldChapters=new Set(state.chapterSelection);
  state.mixSelection=mixAllKeys.filter(k=>{const p=k.split('§');return oldChapters.has(chapterKey(p[0],p[1]));});
 }
 if(Array.isArray(state.mixSelection))state.mixSelection=[...new Set(state.mixSelection.filter(k=>mixLeafMap.has(k)))];state.mixFilterInitialized=true;
}
function mixCurrent(){return new Set(Array.isArray(state.mixSelection)?state.mixSelection:mixAllKeys);}
function saveMixSelection(keys){const found=[...new Set(keys)].filter(k=>mixLeafMap.has(k));state.mixSelection=found.length===mixAllKeys.length?null:found;state.mixFilterInitialized=true;persist();}
function mixSelectedCount(){const keys=mixCurrent();let count=0;for(const k of keys)count+=mixLeafMap.get(k)?.length||0;return count;}
function mixSectionTypes(s){return TYPES.filter(t=>mixLeafMap.has(mixKey(s.volume,s.chapter,s.id,t)));}
function chapterTypeOptions(v,c,secs){return TYPES.map(t=>({type:t,count:secs.reduce((n,s)=>n+(mixLeafMap.get(mixKey(v,c.name,s.id,t))?.length||0),0)})).filter(o=>o.count>0);}
function mixGroupLeaves(input){
 const level=input.dataset.level;
 const scope=input.closest(level==='volume'?'.mix-volume':(level==='chapter'||level==='chapter-type')?'.mix-chapter':'.mix-section');
 if(!scope)return [];
 const found=[...scope.querySelectorAll('.mix-leaf')];
 return level==='chapter-type'?found.filter(x=>x.value.endsWith('§'+input.dataset.type)):found;
}

/* Fast combination entry: choose types first, then chapters. All old fine-grained keys are preserved. */
let quickTypes=new Set(['A1']),quickChapters=new Set(),quickSearch='';
function quickChapterKey(volume,chapter){return volume+'§'+chapter;}
function quickChapterCount(volume,chapter){
 let count=0;
 for(const s of mixSections){
  if(s.volume!==volume||s.chapter!==chapter)continue;
  for(const type of quickTypes)count+=(mixLeafMap.get(mixKey(volume,chapter,s.id,type))?.length||0);
 }
 return count;
}
function quickKeySet(allChapters){
 if(!quickTypes.size)return [];
 const scope=allChapters?new Set(bank.chapters.map(c=>quickChapterKey(c.volume,c.name))):quickChapters;
 return mixAllKeys.filter(key=>{
  const p=key.split('§');
  return scope.has(quickChapterKey(p[0],p[1]))&&quickTypes.has(p[3]);
 });
}
function quickPickerHTML(){
 const typeChips=TYPES.map(type=>{
  const n=all.reduce((s,q)=>s+(q.type===type?1:0),0);
  if(!n)return '';
  return `<label class="quick-type-chip"><input class="quick-type" type="checkbox" data-type="${esc(type)}" ${quickTypes.has(type)?'checked':''}><span>${esc(type)}</span><small>${nd(n)}</small></label>`;
 }).join('');
 const volumes=VOLUMES.map((volume,vi)=>{
  const chapters=chaptersFor(volume);
  return `<details class="quick-volume" ${vi===0?'open':''} data-volume="${esc(volume)}">
   <summary><strong>${esc(volume)}</strong><span class="quick-volume-meta">${chapters.length} 章</span></summary>
   <div class="quick-volume-body">
    <label class="quick-category-row"><input type="checkbox" class="quick-category" data-volume="${esc(volume)}"><span>选择本类符合条件的章节</span></label>
    ${chapters.map(ch=>{
     const key=quickChapterKey(volume,ch.name);
     return `<label class="quick-chapter-row" data-search="${esc((volume+' '+ch.name).toLowerCase())}" data-volume="${esc(volume)}" data-chapter="${esc(ch.name)}">
      <input class="quick-chapter" type="checkbox" value="${esc(key)}" ${quickChapters.has(key)?'checked':''}>
      <span class="quick-chapter-name">${esc(ch.name)}</span><small class="quick-chapter-count"></small>
     </label>`;
    }).join('')}
   </div>
  </details>`;
 }).join('');
 return `<section class="quick-picker" id="quick-picker" aria-label="先选择题型，再选择章节">
  <div class="quick-heading"><div><strong>⚡ 题型快捷选章</strong><p>先选题型，再圈定章节；不必逐个展开所有小节。</p></div><span class="quick-mark">快捷组合</span></div>
  <div class="quick-step-label"><b>① 题型</b><span>支持单选或多选</span></div>
  <div class="quick-types">${typeChips}</div>
  <div class="quick-step-label"><b>② 章节</b><span>支持跨类别多选、搜索与整类全选</span></div>
  <div class="quick-toolbar"><input type="search" id="quick-search" placeholder="搜索章节（如：脑血管、肝炎）" value="${esc(quickSearch)}" aria-label="快捷筛选章节">
   <button class="btn small" type="button" data-action="quick-chapters-all">勾选匹配章节</button>
   <button class="btn small" type="button" data-action="quick-chapters-none">清空章节</button>
  </div>
  <div class="quick-chapter-scroll">${volumes}</div>
  <div class="quick-result"><div id="quick-preview" aria-live="polite"></div><div id="quick-applied" class="small muted"></div></div>
  <div class="quick-actions">
   <button type="button" class="btn small soft" data-action="quick-apply-all">全库选中题型</button>
   <button type="button" class="btn small primary" data-action="quick-apply-replace">按勾选章节替换范围</button>
   <button type="button" class="btn small" data-action="quick-apply-add">追加到现有组合</button>
  </div>
  <p class="quick-footnote">完成选择后点击应用，下方的精细筛选会自动同步；仍可继续逐小节调整。<strong>“替换”会取消之前选中的其他条件。</strong></p>
 </section>`;
}
function quickUpdateUI(){
 const root=$('#quick-picker');if(!root)return;
 const term=quickSearch.trim().toLowerCase();
 for(const type of root.querySelectorAll('.quick-type'))type.checked=quickTypes.has(type.dataset.type);
 let shown=0;
 for(const v of root.querySelectorAll('.quick-volume')){
  let n=0;
  const volume=v.dataset.volume;
  for(const row of v.querySelectorAll('.quick-chapter-row')){
   const count=quickChapterCount(volume,row.dataset.chapter);
   const match=count>0&&(!term||row.dataset.search.includes(term));
   row.hidden=!match;
   row.querySelector('.quick-chapter-count').textContent=`${nd(count)} 题`;
   row.querySelector('.quick-chapter').checked=quickChapters.has(quickChapterKey(volume,row.dataset.chapter));
   if(match){n++;shown++;}
  }
  v.hidden=!n;
  if(term&&n)v.open=true;
  const visible=[...v.querySelectorAll('.quick-chapter-row:not([hidden]) .quick-chapter')];
  const checked=visible.filter(x=>x.checked).length;
  const group=v.querySelector('.quick-category');
  if(group){group.checked=visible.length>0&&checked===visible.length;group.indeterminate=checked>0&&checked<visible.length;}
  const meta=v.querySelector('.quick-volume-meta');if(meta)meta.textContent=`${n} 章可选`;
 }
 const matching=quickKeySet(false),qty=matching.reduce((n,key)=>n+(mixLeafMap.get(key)?.length||0),0);
 const chosen=[...quickChapters].filter(key=>{const [v,...a]=key.split('§');return quickChapterCount(v,a.join('§'))>0;});
 const preview=$('#quick-preview');
 if(preview)preview.textContent=`已选 ${quickTypes.size} 种题型 · ${chosen.length} 章 · 预计 ${nd(qty)} 题（当前可见 ${shown} 章）`;
 const applied=$('#quick-applied');if(applied)applied.textContent=`当前已应用范围：${nd(mixSelectedCount())} 题`;
 const all=root.querySelector('[data-action="quick-apply-all"]');if(all)all.disabled=!quickTypes.size;
 const replace=root.querySelector('[data-action="quick-apply-replace"]');if(replace)replace.disabled=!matching.length;
 const add=root.querySelector('[data-action="quick-apply-add"]');if(add){
  add.disabled=!matching.length||mixCurrent().size===mixAllKeys.length;
  add.title=mixCurrent().size===mixAllKeys.length?'当前范围为全库，请先使用“替换范围”缩小选择，之后再追加':'';
 }
}
function quickChangeInput(input){
 if(input.classList.contains('quick-type')){
  if(input.checked)quickTypes.add(input.dataset.type);else quickTypes.delete(input.dataset.type);
 }else if(input.classList.contains('quick-chapter')){
  if(input.checked)quickChapters.add(input.value);else quickChapters.delete(input.value);
 }else if(input.classList.contains('quick-category')){
  const root=input.closest('.quick-volume');
  for(const el of root.querySelectorAll('.quick-chapter-row:not([hidden]) .quick-chapter')){
   if(input.checked)quickChapters.add(el.value);else quickChapters.delete(el.value);
  }
 }
 quickUpdateUI();
}
function quickChapterBulk(mode){
 if(mode==='none')quickChapters.clear();
 else for(const el of document.querySelectorAll('#quick-picker .quick-chapter-row:not([hidden]) .quick-chapter'))quickChapters.add(el.value);
 quickUpdateUI();
}
function quickApply(mode){
 if(!quickTypes.size){toast('请先选择一种或多种题型');return;}
 const picked=quickKeySet(mode==='all');
 if(!picked.length){toast('当前章节没有符合所选题型的题目，请换个章节或题型');return;}
 if(mode==='add'&&mixCurrent().size===mixAllKeys.length){toast('当前为全库范围，请先使用“替换范围”，再追加其他条件');return;}
 const combined=mode==='add'?[...new Set([...mixCurrent(),...picked])]:picked;
 saveMixSelection(combined);syncMixTree();
 toast(`已应用：${nd(mixSelectedCount())} 题，${mode==='add'?'已加入原有范围':'已更新抽题范围'}`);
}

function mixPickerHTML(){
 const volumes=VOLUMES.map((v,vi)=>{
  const chapters=chaptersFor(v);
  return `<details class="mix-volume" ${vi===0?'open':''}><summary><strong>${esc(v)}</strong><span class="pill">${chapters.reduce((n,c)=>n+c.count,0)} 题 · ${chapters.length} 章</span></summary>
   <div class="mix-volume-body"><label class="mix-select-row"><input type="checkbox" class="mix-group" data-level="volume">选取该类别全部章节、小节和题型</label>
   ${chapters.map(c=>{
    const secs=mixSections.filter(s=>s.volume===v&&s.chapter===c.name),qkey=(v+' '+c.name).toLowerCase(),chapterTypes=chapterTypeOptions(v,c,secs);
    return `<details class="mix-chapter" data-search="${esc(qkey)}"><summary><span class="mix-chapter-title">${esc(c.name)}<small class="mix-chapter-summary-types">${chapterTypes.map(o=>`${esc(o.type)} ${o.count}`).join(' · ')}</small></span><span class="pill">${c.count} 题 · ${secs.length} 小节</span></summary>
     <div class="mix-chapter-body"><label class="mix-select-row"><input type="checkbox" class="mix-group" data-level="chapter">整章 · 全部小节与题型</label>
     <div class="mix-chapter-type-block"><div class="mix-type-block-title">本章题型 · 可同时勾选多个，自动包含本章对应的所有练习小节</div><div class="mix-type-chips">${chapterTypes.map(o=>`<label class="mix-type-chip mix-chapter-type-chip"><input type="checkbox" class="mix-group" data-level="chapter-type" data-type="${esc(o.type)}"><span>${esc(TYPE_NAMES[o.type]||o.type)}</span><small>${o.count} 题</small></label>`).join('')}</div></div>
     ${secs.map(s=>`<div class="mix-section"><div class="mix-section-top"><label><input type="checkbox" class="mix-group" data-level="section">${esc(s.name)}</label><small>${s.count} 题</small></div>
     <div class="mix-type-chips">${mixSectionTypes(s).map(t=>{const key=mixKey(v,c.name,s.id,t);return `<label class="mix-type-chip"><input type="checkbox" class="mix-leaf" value="${esc(key)}"><span>${esc(t)}</span><small>${mixLeafMap.get(key).length}</small></label>`;}).join('')}</div></div>`).join('')}
     </div></details>`;
   }).join('')}</div></details>`;
 }).join('');
 return `<section class="mix-picker" id="mix-picker" aria-label="跨章跨小节与题型组合选择"><div class="mix-head"><div><strong>组合练习范围</strong><p class="small muted" style="margin:2px 0" id="mix-summary">正在计算可抽题量…</p></div><div class="mix-actions"><button class="btn small soft" type="button" data-action="mix-all">全选所有</button><button class="btn small" type="button" data-action="mix-none">清空所有</button></div></div>
 <div class="mix-tip">支持同时选择不同章节中的不同小节，并为<strong>每个小节单独勾选多个题型</strong>。小节为原题顺序的练习分组，并非教材另设的章节标题。</div>
 <input type="search" id="mix-search" placeholder="查找章节或疾病类别…" value="${esc(mixSearch)}" aria-label="搜索章节" autocomplete="off">
 <div class="mix-scroll">${volumes}</div><div class="mix-foot"><strong id="mix-total">—</strong><span class="small muted">仅从勾选范围抽取，未选的题型不会混入。</span></div></section>`;
}
function syncMixTree(){
 const root=$('#mix-picker');if(!root)return;
 const keys=mixCurrent();
 for(const inp of root.querySelectorAll('.mix-leaf'))inp.checked=keys.has(inp.value);
 for(const g of root.querySelectorAll('.mix-group')){
  const leaves=mixGroupLeaves(g),selected=leaves.filter(x=>x.checked).length;
  g.checked=selected===leaves.length&&leaves.length>0;g.indeterminate=selected>0&&selected<leaves.length;
 }
 let n=0;const chapters=new Set(),sections=new Set();
 for(const k of keys){n+=mixLeafMap.get(k)?.length||0;const a=k.split('§');chapters.add(a[0]+'§'+a[1]);sections.add(a[0]+'§'+a[1]+'§'+a[2]);}
 $('#mix-summary').textContent=`已选 ${chapters.size} 章 · ${sections.size} 小节 · ${keys.size} 个题型组合`;
 $('#mix-total').textContent=`可抽 ${nd(n)} 道题`;
 const submit=$('#mix-submit');if(submit)submit.disabled=!n;
 filterMixChapters(mixSearch);
 quickUpdateUI();
}
function changeMixCheckbox(input){
 if(input.classList.contains('mix-group')){
  for(const child of mixGroupLeaves(input))child.checked=input.checked;
 }
 const selected=[...document.querySelectorAll('#mix-picker .mix-leaf:checked')].map(i=>i.value);
 saveMixSelection(selected);syncMixTree();
}
function filterMixChapters(term){
 mixSearch=String(term||'').trim().toLowerCase();const root=$('#mix-picker');if(!root)return;
 for(const vol of root.querySelectorAll('.mix-volume')){
  let shown=0;const v=vol.querySelector('summary strong')?.textContent?.toLowerCase()||'';
  for(const ch of vol.querySelectorAll('.mix-chapter')){
   const hit=!mixSearch||v.includes(mixSearch)||ch.dataset.search.includes(mixSearch);
   ch.hidden=!hit;if(hit)shown++;if(mixSearch&&hit)ch.open=true;
  }
  vol.hidden=!!mixSearch&&!shown;if(mixSearch&&shown)vol.open=true;
 }
}
function mixBulk(allOn){saveMixSelection(allOn?mixAllKeys:[]);syncMixTree();}

function session(){return state?.sessions.find(s=>s.id===state.currentId)||null;}
function wrongCount(id){return Math.max(0,Number(state?.mistakes?.[id]||0));}
function shiftWrongCount(id,diff){const prev=wrongCount(id),next=Math.max(0,prev+diff);if(next)state.mistakes[id]=next;else delete state.mistakes[id];}
function adjustAnswerRecord(id,oldAnswer,newAnswer){if(recordedAnswer(oldAnswer)&&!oldAnswer.correct)shiftWrongCount(id,-1);if(recordedAnswer(newAnswer)&&!newAnswer.correct)shiftWrongCount(id,1);}
function errorRanking(){return all.filter(q=>wrongCount(q.id)>0).sort((a,b)=>wrongCount(b.id)-wrongCount(a.id)||a.num-b.num);}
function chooseWeighted(ids){return ids.map(id=>({id,key:-Math.log(Math.max(1e-10,Math.random()))/(1+Math.min(20,wrongCount(id))*5)})).sort((a,b)=>a.key-b.key).map(x=>x.id);}
function chaptersFor(volume='all'){return bank?.chapters?.filter(c=>volume==='all'||c.volume===volume)||[];}
function totalChapter(volume,chapter,type='all'){return all.filter(q=>q.volume===volume&&q.chapter===chapter&&(type==='all'||q.type===type)).length;}

function qCurrent(){const s=session();return s?byId.get(s.ids[s.index]):null;}
function recordedAnswer(a){return a&&typeof a.correct==='boolean';}
function sessionMetrics(s){const entries=Object.values(s?.answers||{}).filter(recordedAnswer);let c=entries.filter(x=>x.correct).length;return {correct:c,wrong:entries.length-c,answered:entries.length,total:s?.ids?.length||0,rate:pct(c,entries.length)};}
function allRecords(){const list=[];for(const s of state?.sessions||[])for(const [id,a] of Object.entries(s.answers||{}))if(recordedAnswer(a))list.push({id,correct:a.correct,at:a.time||s.createdAt,sessionId:s.id});return list;}
function globalMetrics(){const rec=allRecords();let c=rec.filter(x=>x.correct).length;let by={};for(const r of rec)if(!by[r.id]||by[r.id].at<r.at)by[r.id]=r;const wrong=Object.keys(by).filter(id=>!by[id].correct);return {attempts:rec.length,correct:c,wrong:rec.length-c,rate:pct(c,rec.length),unique:Object.keys(by).length,wrongIds:wrong,latest:by};}
function wrongIds(){return globalMetrics().wrongIds.filter(x=>byId.has(x));}
function reviewIds(){const m=globalMetrics();return all.filter(q=>{const v=m.latest[q.id];if(!v)return false;const age=(now()-v.at)/(86400000);return !v.correct&&age>=0.5 || (v.correct&&age>=7);}).map(q=>q.id);}
function totalType(t,v='all'){return all.filter(q=>(v==='all'||q.volume===v)&&q.type===t).length;}
function setView(tab){cancelAuto();if(tab==='resume'){if(!session()){toast('还没有可继续的练习');tab='start';}else tab='quiz';}currentTab=tab;state.activeTab=tab;persist();render();closeMenu();window.scrollTo({top:0,behavior:'instant'});}
function render(){if($('#app').hidden)return;renderNav();renderMobile();renderToolbar();const main=$('#main-view');const f={home:renderHome,start:renderStart,quiz:renderQuiz,library:renderLibrary,wrong:()=>renderList('wrong'),favorites:()=>renderList('favorites'),review:()=>renderList('review'),stats:renderStats,settings:renderSettings}[currentTab]||renderHome;main.innerHTML=f();syncMixTree();if(currentTab==='settings')updateCustomControls();}
function renderNav(){const sess=session();$('#sidebar').innerHTML=`<div class="sidebar-heading">学习中心</div>${NAV.map(([id,ico,title])=>`<button class="nav-item ${currentTab===id||(currentTab==='quiz'&&id==='resume')?'active':''}" data-action="view" data-view="${id}"><span class="nav-ico">${ico}</span><span>${title}</span>${id==='resume'&&sess?'<span class="pill accent">进行中</span>':''}</button>`).join('')}<div class="sidebar-footer">神经病学 · ${nd(all.length)} 道题<br>累计错题次数在本设备独立保存。<br>${OFFLINE?'本地离线模式':'GitHub Pages · 静态口令入口'}<div style="margin-top:12px"><button class="btn small" data-action="signout">${OFFLINE?'返回首页':'退出登录'}</button></div></div>`;$('#sidebar').classList.toggle('open',navOpen);$('#backdrop').classList.toggle('open',navOpen);}
function renderMobile(){let tabs=[['home','⌂','首页'],['start','✎','刷题'],['library','▦','题库'],['wrong','✕','错题'],['menu','☰','全部']];$('#mobile-tabs').innerHTML=tabs.map(([id,ico,text])=>`<button class="mobile-tab ${currentTab===id?'active':''}" data-action="${id==='menu'?'toggle-menu':'view'}" ${id==='menu'?'':`data-view="${id}"`}><span>${ico}</span>${text}</button>`).join('');}
function renderToolbar(){const s=session(),m=s?sessionMetrics(s):null;$('#toolbar-live').innerHTML=m&&currentTab==='quiz'?`本次正确率 <b>${m.rate}</b> <span class="hide-sm">· ${m.answered}/${m.total} 已答</span>`:`题库 <b>${nd(all.length)}</b> 题`;}
function titleHTML(title,sub,actions=''){return `<div class="view-header"><div><h1 class="view-title">${title}</h1><p class="view-sub">${sub}</p></div>${actions?`<div class="inline">${actions}</div>`:''}</div>`;}
function statCard(label,value,sub=''){return `<div class="card metric"><div class="label">${label}</div><div class="value num">${value}</div>${sub?`<div class="sub">${sub}</div>`:''}</div>`;}
function renderHome(){const m=globalMetrics(),sess=session(),sM=sessionMetrics(sess);return `<div class="content-stack">
${titleHTML('学习首页','神经病学 · 分类别 / 章节 / 题型练习')}
<section class="card hero-card"><div><div class="eyebrow">ZHIXUE · NEUROLOGY</div><h2>把易错题，练成稳拿分。</h2><p>覆盖 22 个教材章节与 4 个汇总专题，支持跨章节选题、错题循环重考及高频错题优先抽题。</p><div class="action-row"><button class="btn primary" data-action="view" data-view="start">开始新的练习 →</button>${sess?'<button class="btn" data-action="view" data-view="resume">继续上次练习</button>':''}</div></div><div class="hero-symbol">📚</div></section>
<section class="stats-grid">${statCard('题目总量',nd(all.length),'22 个教材章节 + 汇总补充')}${statCard('累计练习',nd(m.attempts),'次有效作答')}${statCard('累计正确率',m.rate,'正确 '+nd(m.correct)+' 次')}${statCard('累计错误次数',nd(Object.values(state.mistakes).reduce((a,n)=>a+Number(n||0),0)),'独立保存 · 重置本题可撤销')}</section>
<section class="card panel"><div class="between"><h2 style="margin:0">${esc(announcement.title||'题库公告')}</h2><span class="pill">${OFFLINE?'本地公告':'GitHub 自动读取'}</span></div><div class="notice-box" style="margin-top:14px">${esc(announcement.body||'暂无公告')}</div></section>
${sess?`<section class="card panel"><div class="between"><div><h2 style="margin:0 0 4px">当前练习</h2><div class="muted small">${esc(sess.title)} · 第 ${sess.index+1}/${sess.ids.length} 题</div></div><span class="pill accent">本次正确率 ${sM.rate}</span></div><div class="progressbar" style="margin:17px 0"><span style="width:${(sM.answered/sM.total*100||0).toFixed(2)}%"></span></div><div class="action-row"><button class="btn soft" data-action="view" data-view="resume">返回练习 →</button>${sess.submitted?'<button class="btn" data-action="show-report">查看本次成绩</button>':''}</div></section>`:''}
<section class="card panel"><div class="between"><h2 style="margin:0">分类速览</h2><button class="btn small" data-action="view" data-view="library">展开全部章节 →</button></div><div class="triple-columns" style="margin-top:14px">${VOLUMES.map(v=>{const len=all.filter(q=>q.volume===v).length;return `<div class="subject-card"><div class="between"><b>${esc(v)}</b><span class="pill">${len} 题</span></div><div class="muted small" style="margin:9px 0">${chaptersFor(v).length} 个章节</div><button class="btn small soft" data-action="start-scope" data-volume="${esc(v)}" data-chapter="all" data-type="all">练习此类 →</button></div>`;}).join('')}</div></section>
</div>`;}
function chapterPickerHTML(volume='all'){
 const selected=selectedChapterSet(),vs=VOLUMES.filter(v=>volume==='all'||volume===v);
 const sections=vs.map(v=>{
   const chapters=chaptersFor(v);return `<details class="chapter-pick-section" open><summary><strong>${esc(v)}</strong><span class="pill">${chapters.length} 个专题</span></summary><div class="chapter-pick-rows">${chapters.map(c=>{
    const key=chapterKey(v,c.name);return `<label class="chapter-pick-row" data-search="${esc((v+' '+c.name).toLowerCase())}"><input type="checkbox" name="chapter-ids" value="${esc(key)}" ${selected.has(key)?'checked':''}><span class="chapter-pick-text">${esc(c.name)}</span><span class="mini muted">${c.count} 题</span></label>`;
   }).join('')}</div></details>`;}).join('');
 return `<div id="chapter-picker" class="chapter-picker"><div class="chapter-picker-header"><div><strong>多选练习章节</strong><div class="mini muted" data-selected-summary>${selected.size?`已勾选 ${selected.size} 个章节，抽题时只选这些章节`:'暂未勾选章节：按当前类别抽取全部章节'}</div></div><div class="inline"><button class="btn small soft" type="button" data-action="chapter-select-all">勾选当前全部</button><button class="btn small" type="button" data-action="chapter-clear">清空选择</button></div></div><input id="chapter-filter" type="search" placeholder="搜索子章节，例如脑血管、癫痫…" aria-label="搜索章节">${sections}</div>`;
}
function renderStart(pref={}){return `<div class="content-stack">${titleHTML('开始刷题','跨类别、跨章节、跨小节组合题型；每个小节可选不同题型')}
<section class="card panel"><form id="start-form"><div class="form-grid">
<div class="form-field full">${quickPickerHTML()}${mixPickerHTML()}</div>
<div class="form-field"><label for="scope-source">题目来源</label><select id="scope-source" name="source"><option value="all">全部题目</option><option value="wrong">当前错题（上次做错）</option><option value="ever-wrong">历史曾错（累计错 ≥ 1 次）</option><option value="favorites">我的收藏</option><option value="review">到期复习</option></select></div>
<div class="form-field"><label for="scope-count">抽题数量</label><select id="scope-count" name="count"><option value="10">10 题</option><option value="20">20 题</option><option value="30" selected>30 题</option><option value="50">50 题</option><option value="100">100 题</option><option value="all">全部符合条件</option></select></div>
<div class="form-field"><label for="scope-mode">练习模式</label><select id="scope-mode" name="mode"><option value="rapid">⚡ 极速刷题（答对自动下一题）</option><option value="practice">普通练习（逐题看结果）</option><option value="exam">模拟考试（交卷后统一看结果）</option><option value="study">背题模式（显示参考答案）</option></select></div>
<div class="form-field"><label for="scope-order">抽题优先顺序</label><select id="scope-order" name="order"><option value="random">均匀随机抽取</option><option value="weighted">🔥 高频错题优先（错误次数加权）</option><option value="sequence">原题顺序</option></select><p class="mini muted" style="margin:3px 0">历史错误越多，被抽中的机会越高。</p></div>
<div class="form-field full"><div class="inline"><label class="chip-check"><input type="checkbox" name="shuffle" ${state.shuffle?'checked':''}> 每次新练习随机调整选项</label><label class="chip-check"><input type="checkbox" name="autoNext" ${state.autoNext?'checked':''}> 答对自动下一题</label></div><p class="mini muted" style="margin:10px 0 0">同一练习中选项位置固定；同组 B1 题使用一致的排列顺序。</p></div>
</div><div class="hr"></div><div class="between"><span class="muted small">组合筛选、答题记录和错误次数保存在本设备。</span><button id="mix-submit" class="btn primary" type="submit">生成练习题目 →</button></div></form></section></div>`;}

function shuffleArray(xs){const a=[...xs];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function startFromIds(ids,config={}){
 if(!ids.length){toast('当前筛选没有符合条件的题目');return;}
 cancelAuto();const unique=[...new Set(ids)].filter(id=>byId.has(id));const mode=config.mode||'rapid';const count=config.count==='all'?unique.length:Math.min(Number(config.count)||30,unique.length);
 const pool=config.order==='sequence'?unique:config.order==='weighted'?chooseWeighted(unique):shuffleArray(unique);
 const chosen=pool.slice(0,count);const grouped={},orders={};
 for(const id of chosen){const q=byId.get(id);if(!q?.options.length)continue;
  const optionKey=q.type==='B1'&&q.group?`b1-${q.group}`:`qid-${id}`;
  if(!grouped[optionKey])grouped[optionKey]=(config.shuffle!==false&&q.shuffleSafe!==false)?shuffleArray(q.options.map((_,i)=>i)):q.options.map((_,i)=>i);
  orders[id]=grouped[optionKey];
 }
 const parentId=config.parentId||null;
 const s={id:`neu-${now()}-${Math.floor(Math.random()*1e8)}`,title:config.title||`${config.volume&&config.volume!=='all'?config.volume:'神经病学综合'} · ${config.chapter&&config.chapter!=='all'?config.chapter:config.type&&config.type!=='all'?config.type:'全部题型'}`,ids:chosen,index:0,mode,shuffle:config.shuffle!==false,autoNext:config.autoNext!==false,orderMode:config.order||'random',orders,answers:{},revealed:{},submitted:false,reviewing:false,createdAt:now(),elapsedSeconds:0,parentId,rootId:config.rootId||null,round:Number(config.round)||1};
 state.sessions.push(s);state.currentId=s.id;
 // The cumulative mistake counters are held separately and never pruned when old sessions are compacted.
 if(state.sessions.length>150)state.sessions=state.sessions.slice(-150);
 draft={};setView('quiz');toast(`已抽取 ${chosen.length} 道题`);
}
function startFromForm(form){
 const d=new FormData(form),source=d.get('source'),keys=mixCurrent();
 if(!keys.size){toast('请先勾选至少一个小节和题型');return;}
 let items=all.filter(q=>keys.has(mixKey(q.volume,q.chapter,q._mixSection,q.type)));
 if(source==='wrong'){const ids=new Set(wrongIds());items=items.filter(q=>ids.has(q.id));}
 if(source==='ever-wrong')items=items.filter(q=>wrongCount(q.id)>0);
 if(source==='favorites')items=items.filter(q=>state.favorites[q.id]);
 if(source==='review'){const ids=new Set(reviewIds());items=items.filter(q=>ids.has(q.id));}
 state.shuffle=d.get('shuffle')==='on';state.autoNext=d.get('autoNext')==='on';
 const chosenChapters=new Set([...keys].map(k=>k.split('§').slice(0,2).join('§')));
 const label=`${chosenChapters.size} 章 · ${keys.size} 个小节题型组合`;
 startFromIds(items.map(q=>q.id),{mode:d.get('mode'),count:d.get('count'),order:d.get('order'),shuffle:state.shuffle,autoNext:state.autoNext,volume:'all',chapter:label,type:'all',title:`组合练习 · ${label}`});
}

function cancelAuto(){if(autoAdvance){clearTimeout(autoAdvance);autoAdvance=null;}}
function move(delta){const s=session();if(!s)return;cancelAuto();s.index=Math.min(Math.max(s.index+delta,0),s.ids.length-1);persist();render();window.scrollTo({top:0,behavior:'instant'});}
function jumpTo(index){const s=session();if(!s)return;cancelAuto();s.index=Math.min(Math.max(index,0),s.ids.length-1);persist();render();window.scrollTo({top:0,behavior:'instant'});}
function displayOrders(q,s){return s.orders?.[q.id]||q.options.map((_,i)=>i);}
function newAnswerLetters(q,s){const order=displayOrders(q,s);return q.answer.split('').map(ch=>order.indexOf(ch.charCodeAt(0)-65)).filter(i=>i>=0).sort((a,b)=>a-b).map(letter).join('');}
function remapExplanation(q,s){
 let t=String(q.explanation||'').replace(/\*\*/g,'').replace(/#{2,4}\s*/g,'');
 if(!q.options.length)return t;
 const map={};displayOrders(q,s).forEach((orig,newI)=>{map[letter(orig)]=letter(newI)});
 // Perform one pass only.  A second pass can remap a newly assigned label twice.
 const remapLetters=chars=>[...chars].map(ch=>map[ch]||ch).join('');
 return t.replace(/(选项\s*)([A-E])|(正确答案(?:是|为|[:：])|参考答案(?:是|为|[:：])|答案(?:是|为|[:：])|故选|应选|选择)\s*([A-E]{1,5})|(?<![A-Za-z0-9])([A-E])(?=\s*(?:[.．、:：](?:\s|$)|选项|项(?!目)))|((?:和|与|及|或)\s*)([A-E])(?=\b|[^A-Za-z0-9])/g,
  (full,p1,l1,p2,l2,l3,p4,l4)=> p1? p1+remapLetters(l1): p2?p2+remapLetters(l2): l3?remapLetters(l3):p4?p4+remapLetters(l4):full);
}
function grade(q,selected){if(!q.options.length)return null;const set=selected.slice().sort().join('');return set===q.answer.split('').sort().join('');}
function chooseAnswer(original){const s=session(),q=qCurrent();if(!s||!q||!q.options.length||s.submitted)return;cancelAuto();if(s.mode!=='exam'&&s.answers[q.id])return;if(s.mode==='study'&&s.answers[q.id])return;
  if(q.type==='X'){
    const set=new Set(draft[q.id]||[]);set.has(original)?set.delete(original):set.add(original);draft[q.id]=[...set];render();return;
  }
  setAnswer([original]);
}
function setAnswer(selected){const s=session(),q=qCurrent();if(!s||!q||s.submitted)return;
 const correct=grade(q,selected);const next={selected,correct,time:now()};adjustAnswerRecord(q.id,s.answers[q.id],next);s.answers[q.id]=next;
 delete s.revealed[q.id];delete draft[q.id];persist();render();
 if(s.mode==='rapid'&&correct&&s.autoNext&&s.index<s.ids.length-1){const sourceId=q.id;autoAdvance=setTimeout(()=>{if(session()===s&&qCurrent()?.id===sourceId&&s.answers[sourceId]?.correct){move(1);}},460);}
}
function submitMulti(){const q=qCurrent();if(!q||q.type!=='X')return;const a=draft[q.id]||[];if(!a.length){toast('请至少选择一项');return;}setAnswer(a);}
function markSubject(correct){const s=session(),q=qCurrent();if(!s||!q||q.options.length||s.submitted)return;const next={selected:[],correct,time:now(),selfAssessed:true};adjustAnswerRecord(q.id,s.answers[q.id],next);s.answers[q.id]=next;s.revealed[q.id]=true;persist();render();
 if(s.mode==='rapid'&&correct&&s.autoNext&&s.index<s.ids.length-1){const id=q.id;autoAdvance=setTimeout(()=>{if(qCurrent()?.id===id)move(1);},460);}}
function resetOne(){const s=session(),q=qCurrent();if(!s||!q||s.submitted)return;cancelAuto();adjustAnswerRecord(q.id,s.answers[q.id],null);delete s.answers[q.id];delete s.revealed[q.id];delete draft[q.id];persist();render();toast('本题已重置，错误次数和正确率已同步回退');}
function revealAnswer(){const s=session(),q=qCurrent();if(!s||!q)return;s.revealed[q.id]=!s.revealed[q.id];persist();render();}
function toggleFavorite(){const q=qCurrent();if(!q)return;if(state.favorites[q.id])delete state.favorites[q.id];else state.favorites[q.id]=true;persist();render();toast(state.favorites[q.id]?'已加入收藏':'已取消收藏');}
function submitExam(){const s=session();if(!s)return;
 if(s.submitted){s.reviewing=false;persist();render();return;}
 const m=sessionMetrics(s);const remaining=m.total-m.answered;
 if(!window.confirm(`确认结束本次练习并查看成绩？\n已答 ${m.answered} 题；未答 ${remaining} 题。`))return;
 cancelAuto();s.submitted=true;s.reviewing=false;s.completedAt=now();persist();render();toast('交卷完成，可将本次错题生成新的重考卷');
}
function retakeFromSession(includeBlank=false){const parent=session();if(!parent||!parent.submitted)return;
 const wrong=parent.ids.filter(id=>{const a=parent.answers[id];return (a&&!a.correct)||(includeBlank&&!recordedAnswer(a));});
 if(!wrong.length){toast('本轮没有需要重做的错题');return;}
 const round=Number(parent.round||1)+1;
 startFromIds(wrong,{count:'all',mode:'exam',order:'sequence',shuffle:parent.shuffle,autoNext:false,parentId:parent.id,rootId:parent.rootId||parent.id,round,title:`第 ${round} 轮 · ${includeBlank?'错题与未答题':'错题'}重考`});
}
function renderReport(s){const m=sessionMetrics(s),blanks=m.total-m.answered,wrongIds=s.ids.filter(id=>s.answers[id]?.correct===false),pending=s.ids.filter(id=>!recordedAnswer(s.answers[id]));
 const round=s.round||1;let chain=[];let x=s;for(let i=0;i<30&&x;i++){chain.push(x);x=x.parentId?state.sessions.find(v=>v.id===x.parentId):null;}
 chain=chain.reverse();let history=chain.map((v,i)=>{const z=sessionMetrics(v);return `<div class="round-step ${v.id===s.id?'active':''}"><span>第 ${v.round||i+1} 轮</span><strong>${z.correct}/${z.total}</strong><small>错误 ${z.wrong} · 未答 ${z.total-z.answered}</small></div>`;}).join('');
 return `<div class="content-stack">${titleHTML('本次考试成绩',esc(s.title),'<span class="pill good">已交卷</span>')}
 <section class="card panel report-banner"><div class="eyebrow">ROUND ${round} · REVIEW</div><h2>${wrongIds.length?`这一轮还有 ${wrongIds.length} 道错题，继续巩固。`:'本轮已作答题目全部正确！'}</h2><p class="muted">本次得分按全卷题数计算；未作答题不算答对。下方可单独重考错题，也可将未答题一起加入新卷。</p><div class="stats-grid">${statCard('本轮得分',pct(m.correct,m.total),'正确 / 全卷')}${statCard('答对',m.correct,'题')}${statCard('答错',wrongIds.length,'题')}${statCard('未答',blanks,'题')}</div>
 <div class="action-row" style="margin-top:23px"><button class="btn primary" data-action="retake-wrong" ${wrongIds.length?'':'disabled'}>↻ 重做本次错题（${wrongIds.length}）</button><button class="btn soft" data-action="retake-all" ${wrongIds.length+blanks?'':'disabled'}>重做错题＋未答题（${wrongIds.length+blanks}）</button><button class="btn" data-action="review-paper">查看本次试卷与解析</button><button class="btn" data-action="view" data-view="start">开始新的练习</button></div></section>
 ${chain.length>1?`<section class="card panel"><h2>错题重考历程</h2><div class="round-timeline">${history}</div></section>`:''}
 <section class="card panel"><div class="between"><h2 style="margin:0">本次错题</h2><span class="pill bad">${wrongIds.length} 道</span></div>${wrongIds.length?`<div class="question-list" style="margin-top:12px">${wrongIds.slice(0,40).map(id=>{const q=byId.get(id);return `<div class="question-list-item" style="border-bottom:1px solid var(--line)"><div class="mini muted">${esc(q.volume)} / ${esc(q.chapter)} · 第 ${q.num} 题 · 历史答错 ${wrongCount(id)} 次</div><h4>${esc(q.stem)}</h4><button class="btn small" data-action="practice-one" data-id="${id}">单题重练</button></div>`;}).join('')}</div>`:'<p class="muted" style="margin-top:12px">暂无错题，做得不错。</p>'}</section></div>`;
}
function questionLabel(q){return `${q.volume} / ${q.chapter} · 原第 ${q.num} 题`+(q.group?` · ${q.type} 题组`:'');}
function renderJumpCore(s){const m=sessionMetrics(s);return `<div class="live-rate"><div><div class="muted mini">本次考试 / 练习正确率</div><div class="rate num">${m.rate}</div></div><span class="pill accent">${m.answered}/${m.total} 已答</span></div>
<div class="progressbar"><span style="width:${m.total?(m.answered/m.total*100).toFixed(2):0}%"></span></div>
<div style="margin:12px 0" class="stat-line"><span class="good">✓ 正确 ${m.correct}</span><span class="bad">✕ 错误 ${m.wrong}</span><span>未答 ${m.total-m.answered}</span></div>
<div class="hr" style="margin:14px 0"></div><div class="between"><b class="small">题号跳转</b><span class="muted mini">点击题号快速定位</span></div>
<div class="jump-grid">${s.ids.map((id,i)=>{const a=s.answers[id];return `<button class="jump-btn ${i===s.index?'current':''} ${recordedAnswer(a)?(a.correct?'done-good':'done-bad'):''}" data-action="jump" data-index="${i}" title="第 ${i+1} 题">${i+1}</button>`;}).join('')}</div>
<div class="aside-tools"><span class="pill good">绿色：正确</span><span class="pill bad">红色：错误</span><span class="pill">空白：未作答</span></div>`;}
function renderQuiz(){const s=session();if(!s)return renderStart();if(s.submitted&&!s.reviewing)return renderReport(s);const q=qCurrent();if(!q)return `<section class="card panel">练习题目未加载，请返回首页并重新进入。</section>`;
const a=s.answers[q.id];const order=displayOrders(q,s);const drafted=draft[q.id]||[];const m=sessionMetrics(s);
const showSolution=!!s.revealed[q.id]||s.submitted||s.mode==='study'||(recordedAnswer(a)&&s.mode!=='exam');
const showOutcome=recordedAnswer(a)&&(s.mode!=='exam'||s.submitted);
const optionsLocked=(!!a&&s.mode!=='exam')||s.submitted;
const isX=q.type==='X';let optsHtml='';
if(q.options.length){optsHtml=`<div class="quiz-options">${order.map((orig,i)=>{
 const origLet=letter(orig);const selected=!!a?.selected?.includes(origLet)||(!a&&drafted.includes(origLet));
 const isCorrect=q.answer.includes(origLet),vClass=showSolution&&a?(isCorrect?'correct':selected?'wrong':''):'';
 return `<button type="button" class="option ${selected?'selected':''} ${vClass}" data-action="choice" data-original="${origLet}" aria-pressed="${selected}" ${optionsLocked?'disabled':''}><span class="option-letter">${letter(i)}</span><span class="option-body">${esc(q.options[orig])}</span>${selected&&isX?'<span aria-label="已选择">☑</span>':''}</button>`;}).join('')}</div>`;}
else optsHtml=`<div class="notice-box small" style="margin:19px 0">主观题：请先自行组织答案，再点击「查看参考答案」并自我评定。</div>`;
const optionsSubmit = isX&&!a?`<button class="btn primary" data-action="submit-multi">提交多选答案</button>`:'';
const outcome = showOutcome?`<span class="pill ${a.correct?'good':'bad'}">${a.correct?'✓ 回答正确':'✕ 回答错误'}</span>`:'';
const markBtns = !q.options.length&&showSolution&&!recordedAnswer(a)?`<div class="inline" style="margin-top:15px"><button class="btn small primary" data-action="self-mark-good">自评正确</button><button class="btn small danger" data-action="self-mark-bad">自评需复习</button></div>`:'';
const solution = showSolution?`<div class="feedback"><div class="between"><div class="feedback-title">${q.options.length?'正确答案':'参考答案'}</div>${outcome}</div><div class="answer">${q.options.length?esc(newAnswerLetters(q,s)):esc(q.answer)}</div>${q.explanation?`<div class="explanation"><div class="explanation-label">参考解析</div><div class="explanation-content">${esc(remapExplanation(q,s))}</div></div>`:''}${markBtns}</div>`:'';
const actionReveal=(s.mode!=='exam'||s.submitted||!q.options.length)?`<button class="btn small" data-action="reveal">${s.revealed[q.id]?'收起解析':showSolution?'隐藏解析':'查看答案 / 解析'}</button>`:'';
const statPanel=renderJumpCore(s);
return `<div class="content-stack">${titleHTML('正在练习',esc(s.title),`<span class="pill accent">${esc(s.mode==='rapid'?'⚡ 极速刷题':s.mode==='exam'?'模拟考试':s.mode==='study'?'背题模式':'普通练习')}</span>`)}
<div class="quiz-shell"><div class="quiz-main">
<div class="card quiz-card"><div class="quiz-top"><div class="quiz-type"><span class="question-no">第 ${s.index+1} / ${s.ids.length} 题</span><span class="pill">${esc(q.type==='简答'?'简答及病例分析':q.type+' 型')}${q.options.length?'':' · 主观题'}</span><span class="mini muted">${esc(questionLabel(q))}</span><span class="pill bad">累计答错 ${wrongCount(q.id)} 次</span></div><span class="pill">⏱ <span id="exam-timer">${formatDuration(s.elapsedSeconds)}</span></span></div>
<div class="progressbar" style="margin:14px 0 20px"><span style="width:${((s.index+1)/s.ids.length*100).toFixed(2)}%"></span></div>
${q.caseStem?`<div class="case-stem"><div class="mini muted">共用病例材料</div>${esc(q.caseStem)}</div>`:''}<div class="question-stem">${esc(q.stem)}</div>${optsHtml}
<div class="question-tools">${optionsSubmit}<button class="btn small danger" data-action="reset-one" ${s.submitted?'disabled':''}>↻ 重置本题</button><button class="btn small" data-action="favorite">${state.favorites[q.id]?'★ 取消收藏':'☆ 收藏本题'}</button>${actionReveal}</div>
<div class="question-nav"><button class="btn" data-action="prev" ${s.index===0?'disabled':''}>← 上一题</button><button class="btn primary" data-action="next" ${s.index===s.ids.length-1?'disabled':''}>下一题 →</button></div>
${s.index===s.ids.length-1||s.mode==='exam'||s.submitted?`<div style="margin-top:12px"><button class="btn ${s.submitted?'soft':'primary'}" data-action="finish-exam">${s.submitted?'← 返回成绩':'结束本次练习 / 查看成绩'}</button></div>`:''}
${solution}
</div>
<div class="card note-panel"><div class="between"><b>✎ 我的笔记</b><span class="small muted">自动保存</span></div><textarea data-action="save-note" data-qid="${q.id}" class="notes-box" placeholder="可记录易错点、口诀或复习提醒…">${esc(state.notes[q.id]||'')}</textarea></div>
<div class="card quiz-aside mobile-jump"><details><summary>题号跳转 · 本次正确率 ${m.rate}　<span class="mini muted">点击展开 ▾</span></summary>${statPanel}</details></div>
</div><aside class="quiz-aside card"><div class="between"><strong>本次作答情况</strong><span class="pill">实时</span></div>${statPanel}</aside></div></div>`;}
function renderLibrary(){const selected=selectedChapterSet();const groups=VOLUMES.map((v,vi)=>{const items=all.filter(q=>q.volume===v),chapters=chaptersFor(v);return `<details class="tree-folder" ${vi===0?'open':''}><summary><span>${esc(v)}</span><span class="pill">${items.length} 题 · ${chapters.length} 章</span></summary><div class="tree-inner"><div class="tree-line"><strong>该类别全部章节</strong><button class="btn small soft" data-action="start-scope" data-volume="${esc(v)}" data-chapter="all" data-type="all">抽题 →</button></div>
 ${chapters.map(ch=>{const types=TYPES.filter(t=>totalChapter(v,ch.name,t)),key=chapterKey(v,ch.name);return `<details class="chapter-folder"><summary><span class="chapter-label-with-types">${esc(ch.name)}<small class="chapter-subtypes">${types.map(t=>`${esc(t)} ${totalChapter(v,ch.name,t)}`).join(' · ')}</small></span><span class="pill">${ch.count} 题</span></summary><div class="chapter-inner"><div class="tree-line"><label class="library-check"><input type="checkbox" class="library-chapter-check" value="${esc(key)}" ${selected.has(key)?'checked':''}> 加入多章节混合练习</label><button class="btn small soft" data-action="start-scope" data-volume="${esc(v)}" data-chapter="${esc(ch.name)}" data-type="all">本章抽题 →</button></div>${types.map(t=>`<div class="tree-line"><span>${esc(TYPE_NAMES[t])}<span class="mini muted"> ${totalChapter(v,ch.name,t)} 题</span></span><button class="btn small" data-action="start-scope" data-volume="${esc(v)}" data-chapter="${esc(ch.name)}" data-type="${esc(t)}">练习 →</button></div>`).join('')}</div></details>`;}).join('')}</div></details>`;}).join('');
 return `<div class="content-stack">${titleHTML('神经病学题库目录','22 个教材章节 + 4 个汇总补充专题，支持折叠查找与混合练习')}
 <section class="card panel"><div class="between"><div><h2 style="margin:0 0 3px">多章节组合</h2><div data-selected-summary class="small muted">${selected.size?`已勾选 ${selected.size} 个章节，抽题时只选这些章节`:'暂未勾选章节：按当前类别抽取全部章节'}</div></div><button class="btn primary" data-action="library-to-start">前往组合练习 →</button></div></section>
 <section class="card panel"><div class="form-field"><label for="search-library">题干关键词搜索</label><input id="search-library" placeholder="搜索诊断、病名、症状、题干…" value="${esc(textFilter)}"></div><div id="search-results" class="question-list" style="margin-top:14px">${renderSearchMatches()}</div></section>
 <section class="card panel"><div class="between"><h2 style="margin:0">选择需要的章节</h2><span class="mini muted">${VOLUMES.length} 类 · ${bank.chapters.length} 个专题</span></div>${groups}</section></div>`;
}
function renderSearchMatches(){if(!textFilter.trim())return '<p class="small muted" style="margin:0">输入关键词，可直接定位相应题目。</p>';const key=textFilter.trim().toLowerCase();const found=all.filter(q=>(q.stem+' '+(q.caseStem||'')+' '+q.options.join(' ')).toLowerCase().includes(key)).slice(0,50);return `<div class="small muted">匹配题目：${found.length} 道（最多展示 50 道）</div>${found.map(q=>`<div class="card question-list-item"><div class="mini muted">${esc(q.volume)} / ${esc(q.chapter)} · ${esc(q.type)} · 原第 ${q.num} 题 · 错 ${wrongCount(q.id)} 次</div><h4>${esc(q.stem)}</h4><div><button class="btn small" data-action="practice-one" data-id="${q.id}">练习此题 →</button></div></div>`).join('')}`;}
function renderList(kind){let ids=kind==='wrong'?wrongIds():kind==='favorites'?Object.keys(state.favorites).filter(id=>byId.has(id)):reviewIds();
 if(kind==='wrong')ids.sort((a,b)=>wrongCount(b)-wrongCount(a)||byId.get(a).num-byId.get(b).num);
 const title=kind==='wrong'?'错题本':kind==='favorites'?'我的收藏':'间隔复习';const desc=kind==='wrong'?'优先显示历史错误次数较高、最近仍做错的题':kind==='favorites'?'随时重练收藏的考点':'根据作答时间筛选需要再次复习的题目';
 return `<div class="content-stack">${titleHTML(title,desc)}<div class="card panel"><div class="between"><span><b>${ids.length}</b> 道待练习题目</span><button class="btn primary" data-action="start-id-list" data-kind="${kind}" ${ids.length?'':'disabled'}>抽题练习 →</button></div><div class="hr"></div><div class="question-list">${ids.length?ids.slice(0,100).map(id=>{const q=byId.get(id);return `<div class="question-list-item" style="border-bottom:1px solid var(--line)"><div class="mini muted">${esc(q.volume)} / ${esc(q.chapter)} · ${esc(q.type)} · 第 ${q.num} 题 · 累计错 ${wrongCount(id)} 次</div><h4>${esc(q.stem)}</h4><div><button class="btn small" data-action="practice-one" data-id="${id}">重练本题</button></div></div>`;}).join(''):'<p class="muted small">目前没有对应题目，可以先开始一组练习。</p>'}</div></div></div>`;}
function renderStats(){const m=globalMetrics(),s=session(),rank=errorRanking().slice(0,15),totalMistakes=Object.values(state.mistakes).reduce((a,b)=>a+Number(b||0),0);return `<div class="content-stack">${titleHTML('学习统计','累计作答、各章节正确率与高频错题排行')}
<section class="stats-grid">${statCard('累计作答',nd(m.attempts),'有效答题记录')}${statCard('总体正确率',m.rate,'错误率 '+pct(m.wrong,m.attempts))}${statCard('累计错误次数',nd(totalMistakes),'独立记录，不随旧试卷清理')}${statCard('当前待复习错题',nd(m.wrongIds.length),'最后一次作答为错')}</section>
${s?`<section class="card panel"><div class="between"><h2 style="margin:0">本次练习</h2><span class="pill accent">${sessionMetrics(s).rate} 已答正确率</span></div><div style="margin-top:15px">已答 ${sessionMetrics(s).answered} · 正确 ${sessionMetrics(s).correct} · 错误 ${sessionMetrics(s).wrong} · 共 ${s.ids.length} 题</div><div class="progressbar" style="margin:11px 0"><span style="width:${(sessionMetrics(s).answered/s.ids.length*100||0)}%"></span></div><button class="btn soft small" data-action="view" data-view="resume">回到本次练习</button></section>`:''}
<section class="card panel"><h2>高频错题排行</h2>${rank.length?`<div class="question-list">${rank.map((q,i)=>`<div class="tree-line"><span><b>#${i+1}</b> · <span class="mini muted">${esc(q.chapter)} · 第 ${q.num} 题</span> <strong class="bad">错 ${wrongCount(q.id)} 次</strong><div class="small">${esc(q.stem).slice(0,105)}</div></span><button class="btn small" data-action="practice-one" data-id="${q.id}">重练</button></div>`).join('')}</div>`:'<p class="muted small">尚无错误记录。做错一次后这里会自动更新。</p>'}</section>
<section class="card panel"><h2>章节类别正确率</h2><div class="chart-bars">${VOLUMES.map(v=>{const rec=allRecords().filter(x=>byId.get(x.id)?.volume===v),correct=rec.filter(x=>x.correct).length;return `<div class="chart-row"><span>${esc(v)}</span><div class="progressbar"><span style="width:${rec.length?100*correct/rec.length:0}%"></span></div><strong>${pct(correct,rec.length)}</strong></div>`;}).join('')}</div></section>
<section class="card panel"><h2>题型专项统计</h2><div class="table-wrap"><table class="stats-table"><thead><tr><th>题型</th><th>题库数量</th><th>作答次数</th><th>正确率</th></tr></thead><tbody>${TYPES.map(t=>{const rec=allRecords().filter(x=>byId.get(x.id)?.type===t);return `<tr><td>${esc(t)}</td><td>${totalType(t)}</td><td>${rec.length}</td><td>${pct(rec.filter(x=>x.correct).length,rec.length)}</td></tr>`;}).join('')}</tbody></table></div></section></div>`;}
function renderSettings(){return `<div class="content-stack">${titleHTML('设置与备份','主题颜色、动态背景、刷题习惯与学习记录管理')}
<section class="card panel"><h2>界面主题</h2><div class="color-options">${THEMES.map(([id,name,bg,c])=>`<button class="color-choice ${state.theme===id?'active':''}" data-action="set-theme" data-theme="${id}"><span class="theme-preview" style="background:${bg};box-shadow:inset 0 0 0 7px ${c}"></span>${name}</button>`).join('')}</div>
<div class="hr"></div><div class="between"><div><h2 style="margin:0">自定义调色板</h2><p class="small muted" style="margin:3px 0 0">拖动滑杆实时调整背景色和强调色，自动切换为自定义主题。</p></div><div id="custom-live-preview" class="custom-live-preview" role="img" aria-label="自定义主题预览"></div></div>
<div class="color-slider-grid">
 <label class="color-slider-field"><span>色相 <strong id="custom-hue-value">${state.customHue}°</strong></span><input type="range" id="custom-hue" min="0" max="359" step="1" value="${state.customHue}" style="--slider-track:linear-gradient(90deg,red,orange,yellow,green,cyan,blue,magenta,red)"></label>
 <label class="color-slider-field"><span>色彩浓度 <strong id="custom-sat-value">${state.customSaturation}%</strong></span><input type="range" id="custom-saturation" min="20" max="95" value="${state.customSaturation}"></label>
 <label class="color-slider-field"><span>背景明度 <strong id="custom-light-value">${state.customLightness}%</strong></span><input type="range" id="custom-lightness" min="88" max="99" value="${state.customLightness}"></label>
 <label class="color-slider-field"><span>极光流动周期 <strong id="custom-speed-value">${state.flowSeconds} 秒</strong></span><input type="range" id="custom-speed" min="30" max="120" step="5" value="${state.flowSeconds}"></label>
</div><div class="aurora-demo" aria-hidden="true"><strong>PRISM AURORA</strong><small>柔光 / 折射 / 慢速漂移</small></div><div class="flow-control"><label class="toggle-label"><input id="pref-flowing" type="checkbox" ${state.flowing?'checked':''}><span><strong>极光流动背景</strong><small>多层光带、柔和折射与缓慢漂移；关闭后保持纯色背景。</small></span></label><span class="pill">尊重系统减少动态效果设置</span></div>
<div class="hr"></div><h2>练习偏好</h2><div class="inline"><label class="chip-check"><input id="pref-shuffle" type="checkbox" ${state.shuffle?'checked':''}> 每组练习重新打乱选项</label><label class="chip-check"><input id="pref-autonext" type="checkbox" ${state.autoNext?'checked':''}> 答对自动跳下一题</label></div></section>
<section class="card panel"><h2>学习进度完整备份</h2><p class="muted small">包括累计错误次数、错题重考轮次、章节小节题型组合、个性化配色、收藏、笔记和未完成的练习。优先保存在 IndexedDB，并在 localStorage 做备份；更换设备前请导出 JSON。</p><div class="action-row"><button class="btn primary" data-action="backup-export">↓ 导出完整记录 JSON</button><label class="btn" for="backup-import">↑ 导入历史记录</label><input type="file" id="backup-import" accept=".json,application/json" hidden></div><p class="mini muted" style="margin-top:11px">历史练习：${state.sessions.length} 组 · 历史错题：${Object.keys(state.mistakes).length} 道 · 收藏：${Object.keys(state.favorites).length} 道</p></section>
<section class="card panel"><h2>访问说明</h2><p class="small muted">GitHub Pages 发布的 password.txt 与 bank.json 可以被直接读取，网页密码只是入口限制；题库和登录记录不具备服务器端保密。学习进度仅存于当前浏览器，无法自动跨设备同步。</p><button class="btn danger" data-action="signout">退出登录</button></section></div>`;
}
function formatDuration(s){const m=Math.floor((s||0)/60),sec=(s||0)%60;return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;}
function closeMenu(){navOpen=false;$('#sidebar')?.classList.remove('open');$('#backdrop')?.classList.remove('open');}
function toggleMenu(){navOpen=!navOpen;$('#sidebar')?.classList.toggle('open',navOpen);$('#backdrop')?.classList.toggle('open',navOpen);}
function exportBackup(){const dump={kind:'zhixue-neuro-progress',schemaVersion:6,exportedAt:new Date().toISOString(),progress:state};const blob=new Blob([JSON.stringify(dump,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`神经病学题库_学习记录_${new Date().toISOString().slice(0,10)}.json`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);toast('学习记录备份已生成');}
async function importBackup(file){if(!file)return;try{const txt=await file.text();const obj=JSON.parse(txt);if(obj.kind!=='zhixue-neuro-progress'||obj.schemaVersion!==6||!obj.progress||!Array.isArray(obj.progress.sessions))throw Error('不是本题库的有效备份文件');if(!window.confirm('导入后将替换此浏览器中的现有学习记录。建议先导出当前备份。是否继续？'))return;state=normalizeState(obj.progress);persist();applyTheme();currentTab='home';render();toast('学习记录及累计错误次数已恢复');}catch(err){toast('导入失败：'+errorMessage(err));}}
function finishLogin(bankData){if(!bankData?.questions?.length)throw Error('题库数据不存在');bank=bankData;all=bankData.questions;byId=new Map(all.map(x=>[x.id,x]));if(byId.size!==all.length)throw Error('题库中发现重复编号');VOLUMES=[...new Set(all.map(q=>q.volume))];buildMixIndex();$('#gate').hidden=true;$('#app').hidden=false;currentTab=(state.activeTab==='quiz'&&session())?'quiz':'home';render();}
function fileUrl(name){const u=new URL(name,document.baseURI);u.searchParams.set('_r',String(Date.now()));return u.toString();}
async function readText(name){
 const response=await fetch(fileUrl(name),{cache:'no-store',credentials:'same-origin'});
 if(!response.ok)throw Error(`${name} 读取失败（HTTP ${response.status}）`);
 return (await response.text()).replace(/^\uFEFF/,'');
}
async function sha256(value){
 if(!globalThis.crypto?.subtle)throw Error('请通过 HTTPS 的 GitHub Pages 网站打开；此浏览器无法进行密码验证');
 const bytes=new TextEncoder().encode(value);const d=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(d),x=>x.toString(16).padStart(2,'0')).join('');
}
function extractPassword(text){
 const first=text.split(/\r?\n/).map(s=>s.trim()).find(x=>x&&!x.startsWith('#'))||'';
 const configured=!!first&&!first.startsWith('请在GitHub修改此行')&&!first.startsWith('CHANGE_ME');
 return configured?first:'';
}
async function refreshPassword(){
 const raw=extractPassword(await readText(PASS_FILE));
 const newHash=raw?(raw.startsWith('sha256:')&&/^sha256:[0-9a-fA-F]{64}$/.test(raw)?raw.slice(7).toLowerCase():await sha256(raw)):'';
 const changed=filesReady&&(passwordHash!==newHash);
 passwordHash=newHash;passwordReady=!!newHash;filesReady=true;
 if(changed&&token&&token!==passwordHash){signout();$('#login-error').textContent='访问密码已更新，请输入新的密码。';}
 return passwordReady;
}
function decodeAnnouncement(text){
 const lines=text.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').trim().split('\n');
 return {title:lines.shift()?.trim()||'题库公告',body:lines.join('\n').trim()||'暂无公告',updatedAt:''};
}
async function refreshAnnouncement(){
 const next=decodeAnnouncement(await readText(NOTICE_FILE));
 const changed=JSON.stringify({title:announcement.title,body:announcement.body})!==JSON.stringify({title:next.title,body:next.body});
 announcement=next;
 const gateHeader=$('#gate-announcement strong'),gateBody=$('#gate-announcement-text');
 if(gateHeader)gateHeader.textContent=announcement.title;
 if(gateBody)gateBody.textContent=announcement.body;
 if(changed&&!$('#app').hidden&&currentTab==='home'){render();toast('公告内容已更新');}
}
async function updateSettings(){
 if(OFFLINE)return;
 if(refreshing)return refreshing;
 refreshing=(async()=>{
  const [pass,notice]=await Promise.allSettled([refreshPassword(),refreshAnnouncement()]);
  const errors=[];
  if(pass.status==='rejected')errors.push(errorMessage(pass.reason));
  if(notice.status==='rejected')errors.push(errorMessage(notice.reason));
  const msg=errors.length?'配置刷新暂时失败：'+errors.join('；'):
      (passwordReady?'已读取 GitHub 配置 · 神经病学 3,535 题':'请先在 GitHub 的 password.txt 中设置访问密码');
  lastSettingsError=errors.length?msg:'';
  $('#gate-connection-status').textContent=msg;
  if(errors.length&&$('#app').hidden)$('#login-error').textContent=msg;
  if(!errors.length&&$('#app').hidden&&$('#login-error').textContent.startsWith('配置刷新'))$('#login-error').textContent='';
  return !errors.length;
 })();
 try{return await refreshing;}finally{refreshing=null;}
}
async function getBank(){
 const r=await fetch(fileUrl(BANK_FILE),{cache:'no-store',credentials:'same-origin'});
 if(!r.ok)throw Error('题库文件加载失败，请检查 bank.json 是否已发布');
 const data=await r.json();
 if(!Array.isArray(data?.questions)||data.questions.length!==3535||data.version!==6)
   throw Error('题库数据不完整或格式错误');
 return data;
}
async function verifyAndLoad(){
 if(OFFLINE){await loadProgress();finishLogin(window.ZHIXUE_OFFLINE_BANK);return;}
 const ok=await updateSettings();
 if(!ok||!passwordReady||!token||token!==passwordHash){if(token&&token!==passwordHash){sessionStorage.removeItem(TOKEN_KEY);token='';}return;}
 try{const result=await getBank();await loadProgress();finishLogin(result);}
 catch(err){sessionStorage.removeItem(TOKEN_KEY);token='';$('#gate').hidden=false;$('#app').hidden=true;$('#login-error').textContent=errorMessage(err);}
}
async function doLogin(event){
 event.preventDefault();if(OFFLINE)return;
 const b=$('#login-button'),p=$('#entry-password'),e=$('#login-error');e.textContent='';
 b.disabled=true;b.textContent='正在核对…';
 try{
  const ok=await updateSettings();if(!ok)throw Error(lastSettingsError||'无法读取配置文件');
  if(!passwordReady)throw Error('请先在 GitHub 的 password.txt 中设置访问密码');
  const inputHash=await sha256(p.value.trim());
  if(inputHash!==passwordHash)throw Error('访问密码不正确');
  const payload=await getBank();
  token=passwordHash;sessionStorage.setItem(TOKEN_KEY,token);
  await loadProgress();finishLogin(payload);p.value='';
 }catch(err){e.textContent=errorMessage(err);}
 finally{b.disabled=false;b.textContent='验证并进入　→';}
}
function signout(){
 if(OFFLINE){setView('home');return;}
 cancelAuto();persist();token='';sessionStorage.removeItem(TOKEN_KEY);
 bank=null;all=[];byId.clear();$('#app').hidden=true;$('#gate').hidden=false;
 $('#entry-password').value='';$('#login-error').textContent='';
 toast('已退出，学习记录仍保存在当前浏览器');
}
function actionClick(ev){const btn=ev.target.closest('[data-action]');if(!btn||btn.disabled)return;const name=btn.dataset.action;
if(name==='quick-chapters-all')return quickChapterBulk('all');if(name==='quick-chapters-none')return quickChapterBulk('none');if(name==='quick-apply-all')return quickApply('all');if(name==='quick-apply-replace')return quickApply('replace');if(name==='quick-apply-add')return quickApply('add');
if(name==='toggle-menu')return toggleMenu();if(name==='close-menu')return closeMenu();if(name==='view')return setView(btn.dataset.view);if(name==='signout')return signout();
if(name==='show-report'){const s=session();if(s&&s.submitted){s.reviewing=false;persist();setView('quiz');}return;}if(name==='review-paper'){const s=session();if(s&&s.submitted){s.reviewing=true;persist();render();}return;}if(name==='retake-wrong')return retakeFromSession(false);if(name==='retake-all')return retakeFromSession(true);
if(name==='choice')return chooseAnswer(btn.dataset.original);if(name==='prev')return move(-1);if(name==='next')return move(1);if(name==='jump')return jumpTo(Number(btn.dataset.index));if(name==='reset-one')return resetOne();if(name==='favorite')return toggleFavorite();if(name==='reveal')return revealAnswer();if(name==='submit-multi')return submitMulti();if(name==='self-mark-good')return markSubject(true);if(name==='self-mark-bad')return markSubject(false);if(name==='finish-exam')return submitExam();
if(name==='start-scope'){const v=btn.dataset.volume,t=btn.dataset.type,ch=btn.dataset.chapter||'all';return startFromIds(all.filter(q=>(v==='all'||q.volume===v)&&(ch==='all'||q.chapter===ch)&&(t==='all'||q.type===t)).map(q=>q.id),{volume:v,chapter:ch,type:t,mode:'rapid',shuffle:state.shuffle,autoNext:state.autoNext,count:30,order:'random'});}
if(name==='practice-one')return startFromIds([btn.dataset.id],{count:1,order:'sequence',mode:'practice',shuffle:state.shuffle,title:'单题练习'});
if(name==='start-id-list'){let ids=btn.dataset.kind==='wrong'?wrongIds():btn.dataset.kind==='favorites'?Object.keys(state.favorites):reviewIds();return startFromIds(ids.filter(id=>byId.has(id)),{count:30,mode:'rapid',shuffle:state.shuffle,autoNext:state.autoNext,title:btn.dataset.kind==='wrong'?'错题专项':'专项复习'});}
if(name==='mix-all'){mixBulk(true);return;}if(name==='mix-none'){mixBulk(false);return;}
if(name==='set-theme'){state.theme=btn.dataset.theme;applyTheme();persist();render();updateCustomControls();return;}
 if(name==='chapter-select-all'){const v=$('#scope-volume')?.value||'all';setChapterSelection(chaptersFor(v).map(c=>chapterKey(c.volume,c.name)));const container=$('#chapter-picker');if(container)container.outerHTML=chapterPickerHTML(v);return;}
 if(name==='chapter-clear'){setChapterSelection([]);const v=$('#scope-volume')?.value||'all';const container=$('#chapter-picker');if(container)container.outerHTML=chapterPickerHTML(v);return;}
 if(name==='library-to-start'){setView('start');return;}
if(name==='backup-export')return exportBackup();
}
function keyboard(ev){if($('#app').hidden||currentTab!=='quiz'||ev.ctrlKey||ev.metaKey||ev.altKey)return;if(/input|textarea|select/i.test(document.activeElement?.tagName||''))return;const s=session(),q=qCurrent();if(!s||!q)return;if(ev.key.toLowerCase()==='r'){ev.preventDefault();resetOne();}else if(ev.key==='ArrowLeft'){ev.preventDefault();move(-1);}else if(ev.key==='ArrowRight'){ev.preventDefault();move(1);}else if(ev.key.toLowerCase()==='f'){ev.preventDefault();toggleFavorite();}else if(/^[1-5]$/.test(ev.key)&&q.options.length){const idx=Number(ev.key)-1,orig=displayOrders(q,s)[idx];if(orig!==undefined)chooseAnswer(letter(orig));}}
async function boot(){document.addEventListener('click',actionClick);$('#login-form').addEventListener('submit',doLogin);document.addEventListener('keydown',keyboard);
 document.addEventListener('submit',ev=>{if(ev.target.id==='start-form'){ev.preventDefault();startFromForm(ev.target);}});
 document.addEventListener('input',ev=>{if(ev.target.id==='quick-search'){quickSearch=ev.target.value;quickUpdateUI();}else if(ev.target.id==='mix-search'){filterMixChapters(ev.target.value);}else if(ev.target.id==='search-library'){textFilter=ev.target.value;const out=$('#search-results');if(out)out.innerHTML=renderSearchMatches();}else if(ev.target.id==='chapter-filter'){filterChapterRows(ev.target.value);}else if(['custom-hue','custom-saturation','custom-lightness','custom-speed'].includes(ev.target.id)){setCustomFromInput(ev.target);}else if(ev.target.dataset.action==='save-note'){state.notes[ev.target.dataset.qid]=ev.target.value;persist();}});
 document.addEventListener('change',ev=>{if(ev.target.matches?.('.quick-type,.quick-chapter,.quick-category')){quickChangeInput(ev.target);return;}if(ev.target.classList?.contains('mix-group')||ev.target.classList?.contains('mix-leaf')){changeMixCheckbox(ev.target);return;}
if(ev.target.name==='chapter-ids'||ev.target.classList?.contains('library-chapter-check')){const key=ev.target.value;const s=selectedChapterSet();ev.target.checked?s.add(key):s.delete(key);setChapterSelection([...s]);}if(ev.target.id==='pref-flowing'){state.flowing=ev.target.checked;applyTheme();persist();}if(ev.target.id==='backup-import'){importBackup(ev.target.files?.[0]);ev.target.value='';}if(ev.target.id==='pref-shuffle'){state.shuffle=ev.target.checked;persist();}if(ev.target.id==='pref-autonext'){state.autoNext=ev.target.checked;persist();}});
 window.addEventListener('pagehide',persist);window.addEventListener('beforeunload',persist);
 await verifyAndLoad();
 // Poll both public GitHub TXT files; run again immediately after returning to the tab.
 const pollSeconds=Math.max(10,Math.min(3600,Number(CONFIG.PASSWORD_REFRESH_SECONDS)||30));
 setInterval(()=>{if(!OFFLINE&&document.visibilityState==='visible')updateSettings();},pollSeconds*1000);
 document.addEventListener('visibilitychange',()=>{if(!OFFLINE&&document.visibilityState==='visible')updateSettings();});
 window.addEventListener('focus',()=>{if(!OFFLINE)updateSettings();});
 setInterval(()=>{const s=session();if($('#app').hidden||currentTab!=='quiz'||!s||s.submitted)return;s.elapsedSeconds=(s.elapsedSeconds||0)+1;const timer=$('#exam-timer');if(timer)timer.textContent=formatDuration(s.elapsedSeconds);if(s.elapsedSeconds%8===0)persist();},1000);
}
boot().catch(err=>{$('#gate-connection-status').textContent='初始化失败：'+errorMessage(err);console.error(err);});
})();
