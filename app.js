'use strict';
/* 房屋家具配置工具 v2 — vanilla JS + SVG。viewBox 以公分為座標 → 比例尺自動成立。
   多分頁文件、框選群組、四角縮放、牆編輯、門開向、自訂家具。 */

/* ---------- 內建家具目錄（台灣常見預設 寬×深 cm） ---------- */
const CATALOG = [
  {cat:'床',   color:'#c7d2fe', items:[['單人床',90,190],['雙人床',152,190],['加大雙人床',182,190]]},
  {cat:'客廳', color:'#bbf7d0', items:[['沙發',200,90],['單人沙發',90,85],['L型沙發',250,160],['茶几',120,60],['邊桌',45,45],['扶手椅',75,75],['電視櫃',150,40],['壁掛電視',120,8]]},
  {cat:'餐廚', color:'#fed7aa', items:[['餐桌',120,80],['餐椅',45,50],['吧檯椅',40,40],['冰箱',70,70],['流理台',180,60]]},
  {cat:'收納', color:'#fde68a', items:[['衣櫃',120,60],['書桌',120,60],['書桌椅',55,55],['書櫃',80,30],['鞋櫃',90,35],['斗櫃',80,45],['化妝台',100,45]]},
  {cat:'書房', color:'#fbcfe8', items:[['電腦桌',140,70],['電腦',60,40],['辦公椅',60,60],['電競椅',65,65]]},
  {cat:'衛浴', color:'#a5f3fc', items:[['馬桶',40,60],['浴缸',160,75],['淋浴間',90,90],['洗手台',60,45],['洗衣機',60,65]]},
  {cat:'開口', color:'#e5e7eb', items:[['門',90,10],['滑門',150,10],['窗',120,10],['落地窗',200,10]]},
  {cat:'結構', color:'#cbd5e1', items:[['柱子',30,30]]},
  {cat:'水電', color:'#e9d5ff', items:[['插座',15,8],['專用插座',15,8],['開關',15,8],['網路孔',15,8]]},
];
const TYPE = {};   // 內建 type -> {w,d,color}
CATALOG.forEach(g => g.items.forEach(([n,w,d]) => TYPE[n] = {w,d,color:g.color}));
const CUSTOM_COLOR = '#ddd6fe';
/* 水電符號：電氣平面圖示意符號，畫符號不畫色塊；尺寸為圖面可讀性，非實際器具大小 */
const FIXTURES = new Set(['插座','專用插座','開關','網路孔']);
const FIX_SOLID = new Set(['專用插座','網路孔']);   // 實心符號，與一般插座區分
function isFixture(f){ return FIXTURES.has(f.type); }
/* 走道檢查：開口、水電符號、離地或放桌上的東西、可推動的椅子不當障礙物，也不被檢查（否則門前、插座旁、桌邊永遠紅） */
const CLEAR_SKIP = new Set(['門','滑門','窗','落地窗','插座','專用插座','開關','網路孔','壁掛電視','電腦','餐椅','書桌椅','辦公椅','電競椅','吧檯椅']);
const PYEONG_CM2 = 33058;          // 1 坪 ≈ 3.3058 m² = 33058 cm²
const WALL_THICK = 10;             // 後備牆厚（實際 = 格線值，填滿一格）
function marginCm(){ return Math.max(60, state.grid + 20); }   // 畫布外留白，容納外牆外推

/* ---------- 狀態 ---------- */
const LS = 'roomplanner_v2';
let doc, state, view = null, fitW = 0, mode = 'select', nextId = 1;
let selected = [];                 // [{kind,id}]  多選
let spaceDown = false;
let showAreas = false;             // 顯示房間面積（不存檔）
let showTitleBlock = true;         // 顯示圖框標題欄（不存檔，匯出時帶上）
let roomsCache = {key:null, rooms:[]};
let measure = null;                // 量測線 {x1,y1,x2,y2}（暫態，不存檔）
let clearance = {on:true, min:70};// 走道檢查，預設開（不存進格局，只記在 localStorage；使用者關掉後記住）
let gapsCache = {key:null, gaps:[]};
let clip = null;                   // 複製暫存
let pinching = false;              // 雙指縮放中
const NS = 'http://www.w3.org/2000/svg';
const FCOLORS = ['#fecaca','#fed7aa','#fde68a','#bbf7d0','#a5f3fc','#c7d2fe','#f5d0fe','#e2e8f0'];

function todayStr(){ return new Date().toLocaleDateString('sv-SE'); }   // 本地日期 YYYY-MM-DD（toISOString 是 UTC，台灣早上 8 點前會少一天）
function blankLayout(name){
  return { name, date:todayStr(), area:{w:600,h:500}, grid:10, snap:true, walls:[], furniture:[], texts:[], customTypes:[] };
}
function blankDoc(){ return { version:2, active:0, tabs:[ blankLayout('格局 1') ] }; }
function setActive(i){ endWallDraft(); doc.active = i; state = doc.tabs[i]; }   // 換分頁／復原／讀檔都經過這裡，畫一半的牆一併取消
function uid(){ return 'i' + (nextId++); }
function fixIds(){
  let max = 0;
  doc.tabs.forEach(L => [...L.walls, ...L.furniture, ...L.texts].forEach(o => {
    const n = +String(o.id||'').replace(/\D/g,''); if(n>max) max=n;
  }));
  nextId = max + 1;
}
function typeInfo(t){ return TYPE[t] || state.customTypes.find(c => c.n === t) && {w:0,d:0,color:CUSTOM_COLOR, ...state.customTypes.find(c=>c.n===t)} || {w:60,d:60,color:CUSTOM_COLOR}; }
function typeColor(t){ const c = state.customTypes.find(c=>c.n===t); return c ? CUSTOM_COLOR : (TYPE[t]||{}).color || '#e2e8f0'; }
function isDoor(f){ return f.type === '門'; }

/* ---------- DOM ---------- */
const svg = document.getElementById('board');
const toast = document.getElementById('toast');
const $ = id => document.getElementById(id);

/* ---------- 工具函式 ---------- */
function esc(s){ return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
function snap(v){ return state.snap ? Math.round(v/state.grid)*state.grid : Math.round(v); }
function clampArea(){ state.area.w = Math.max(100, Math.min(3000, state.area.w)); state.area.h = Math.max(100, Math.min(3000, state.area.h)); }
function rot2(vx,vy,deg){ const r=deg*Math.PI/180,c=Math.cos(r),s=Math.sin(r); return {x:vx*c-vy*s, y:vx*s+vy*c}; }
function center(o){ return {x:o.x+o.w/2, y:o.y+o.d/2}; }
function toSvg(ev){
  const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
  const m = svg.getScreenCTM(); if(!m) return {x:0,y:0};
  const p = pt.matrixTransform(m.inverse()); return {x:p.x, y:p.y};
}
function showToast(msg){
  toast.textContent = msg; toast.classList.add('show');
  clearTimeout(showToast._t); showToast._t = setTimeout(()=>toast.classList.remove('show'), 1600);
}
// 取代 prompt()：小表單彈窗，回傳 {欄位值} 或 null（取消）。Enter 確定、Esc / 點外面取消。
function askForm(title, fields){
  return new Promise(resolve => {
    const ov = document.createElement('div'); ov.className = 'overlay';
    const rows = fields.map(f => `<label class="dlg-row"><span>${esc(f.label)}</span>`
      + `<input id="dlg_${f.id}" type="${f.type||'text'}" value="${esc(f.value==null?'':f.value)}"`
      + `${f.min!=null?` min="${f.min}"`:''}${f.max!=null?` max="${f.max}"`:''}${f.step!=null?` step="${f.step}"`:''}`
      + ` placeholder="${esc(f.placeholder||'')}">${f.suffix?`<em>${esc(f.suffix)}</em>`:''}</label>`).join('');
    ov.innerHTML = `<div class="modal dlg" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <h2>${esc(title)}</h2>${rows}
      <div class="dlg-actions"><button type="button" class="dlg-cancel">取消</button><button type="button" class="dlg-ok">確定</button></div></div>`;
    document.body.appendChild(ov);
    const done = v => { ov.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const submit = () => { const out = {}; fields.forEach(f => out[f.id] = $(`dlg_${f.id}`).value); done(out); };
    ov.querySelector('.dlg-ok').onclick = submit;
    ov.querySelector('.dlg-cancel').onclick = () => done(null);
    ov.addEventListener('mousedown', e => { if(e.target === ov) done(null); });
    function onKey(e){ if(e.key==='Escape'){ e.stopPropagation(); done(null); } else if(e.key==='Enter' && e.target.tagName==='INPUT'){ e.preventDefault(); submit(); } }
    document.addEventListener('keydown', onKey, true);
    const first = ov.querySelector('input'); if(first){ first.focus(); first.select(); }
  });
}
let H_CM = 6;   // 控制點半徑（公分，依縮放換算成 ~9px）
function calcHandleSize(){ H_CM = (view.w / (svg.clientWidth||800)) * 9; }
function pxCm(n){ return n * view.w / (svg.clientWidth||800); }   // 螢幕 px → 公分
// 畫的過程即時尺寸標籤（固定約 13px 字，不隨縮放變大變小）
function liveLabel(x, y, txt){
  return `<text class="dim" x="${x}" y="${y}" font-size="${pxCm(13)}" text-anchor="middle" fill="var(--canvas-accent)" paint-order="stroke" stroke="#fff" stroke-width="${pxCm(4)}" font-weight="700" pointer-events="none">${txt}</text>`;
}

/* ---------- 縮放 / 平移 ---------- */
function fitView(){ const M=marginCm(); view = { x:-M, y:-M, w:state.area.w+2*M, h:state.area.h+2*M }; fitW = view.w; }
function applyView(){
  svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  const lbl = $('zoomLabel'); if(lbl) lbl.textContent = Math.round((fitW||view.w)/view.w*100) + '%';
  positionCtxBar();
}
function zoomBy(f, cx, cy){
  if(!view) fitView();
  if(cx == null){ cx = view.x+view.w/2; cy = view.y+view.h/2; }
  let nw = view.w/f; nw = Math.max(40, Math.min(state.area.w*4, nw));
  const af = view.w/nw;
  view.x = cx-(cx-view.x)/af; view.y = cy-(cy-view.y)/af;
  view.w /= af; view.h /= af;
  applyView();
}

/* ---------- 復原 / 重做 / 存檔 ---------- */
let undoStack = [], redoStack = [], saveTimer;
let editPrev = null;   // 文字/標籤即時編輯：focus 時抓一次基準，blur(change) 才提交一筆 undo
function snapshot(){ return JSON.stringify(doc); }
function commit(prev){
  if(prev !== undefined && prev !== snapshot()){
    undoStack.push(prev); if(undoStack.length>80) undoStack.shift(); redoStack = []; histBtns();
  }
  save();
}
/* 沒得復原／重做時按鈕變灰。用 aria-disabled 不用 disabled：鍵盤焦點不會掉，打字中按復原也不會被吃掉 */
function histBtns(){ $('btnUndo').setAttribute('aria-disabled', !undoStack.length); $('btnRedo').setAttribute('aria-disabled', !redoStack.length); }
function applyDoc(o, refit){
  doc = o; setActive(Math.min(doc.active||0, doc.tabs.length-1)); fixIds();
  selected = []; if(refit || !view) fitView();
  render(); renderTabs(); renderCatalog(); syncInputs(); save();
}
function undo(){ if(!undoStack.length) return; redoStack.push(snapshot()); applyDoc(JSON.parse(undoStack.pop())); histBtns(); }
function redo(){ if(!redoStack.length) return; undoStack.push(snapshot()); applyDoc(JSON.parse(redoStack.pop())); histBtns(); }
let saveFailed = false;
function setSaveState(t){ const el = $('saveState'); if(el) el.textContent = t; }
function save(){ clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }
function saveNow(){ clearTimeout(saveTimer); saveTimer = null;
  try{ localStorage.setItem(LS, snapshot()); saveFailed=false;
       setSaveState('已自動儲存 ' + new Date().toTimeString().slice(0,5)); }
  catch(e){ setSaveState('自動儲存失敗');
    if(!saveFailed){ saveFailed=true; showToast('自動儲存失敗（空間不足，底圖可能過大）→ 請用「存檔」'); } }
}
/* 走道門檻是使用者偏好，不進格局檔（存檔／分享連結不受影響） */
const CLEAR_LS = 'roomplanner_clearance';
function loadClearance(){
  try{ const o = JSON.parse(localStorage.getItem(CLEAR_LS) || 'null');
       if(o){ clearance.on = !!o.on; clearance.min = Math.max(30, Math.min(300, +o.min || 70)); } }catch(e){}
}
function saveClearance(){ try{ localStorage.setItem(CLEAR_LS, JSON.stringify({on:clearance.on, min:clearance.min})); }catch(e){} }

/* ---------- 選取模型（多選） ---------- */
function findObj(s){
  const arr = s.kind==='furniture' ? state.furniture : s.kind==='wall' ? state.walls : state.texts;
  return arr.find(o => o.id === s.id) || null;
}
function selObjs(){ return selected.map(findObj).filter(Boolean); }
function isSel(kind,id){ return selected.some(s => s.kind===kind && s.id===id); }
function setSel(list){ selected = list.slice(); }
function addSel(s){ if(!isSel(s.kind,s.id)) selected.push(s); }
function toggleSel(s){ const i=selected.findIndex(x=>x.kind===s.kind&&x.id===s.id); if(i>=0) selected.splice(i,1); else selected.push(s); }
function clearSel(){ selected = []; }
function single(){                       // 恰好選 1 個 → {kind,obj}
  if(selected.length !== 1) return null;
  const o = findObj(selected[0]); return o ? {kind:selected[0].kind, o} : null;
}

/* ---------- SVG 片段 ---------- */
function gridSvg(){
  const {w,h} = state.area, g = state.grid; let s = '<g class="grid">';
  for(let x=0; x<=w; x+=g){ const M=x%100===0; s += `<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="${M?'#b9d2e0':'#e3edf3'}" stroke-width="${M?0.7:0.3}"/>`; }
  for(let y=0; y<=h; y+=g){ const M=y%100===0; s += `<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="${M?'#b9d2e0':'#e3edf3'}" stroke-width="${M?0.7:0.3}"/>`; }
  s += `<rect x="0" y="0" width="${w}" height="${h}" fill="none" stroke="#8fb2c8" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  return s + '</g>';
}
// 格線公尺標籤（畫最上層，含白色光暈避免被牆蓋住）
function gridLabelsSvg(){
  const {w,h} = state.area; let s = '<g class="grid" pointer-events="none">';
  for(let x=0; x<=w; x+=100) s += `<text class="dim" x="${x+2}" y="13" font-size="11" fill="#64748b" paint-order="stroke" stroke="#fff" stroke-width="3">${x/100}m</text>`;
  for(let y=100; y<=h; y+=100) s += `<text class="dim" x="3" y="${y-3}" font-size="11" fill="#64748b" paint-order="stroke" stroke="#fff" stroke-width="3">${y/100}m</text>`;
  return s + '</g>';
}
function wallLabelSvg(wl){
  const d = wallDisp(wl);
  const len = Math.round(Math.hypot(wl.x2-wl.x1, wl.y2-wl.y1));
  const mx=(d.x1+d.x2)/2, my=(d.y1+d.y2)/2;
  const vert = d.x1===d.x2;
  // 垂直牆標籤放右側、水平牆放上方，並加白色光暈
  const tx = vert ? mx+d.t : mx, ty = vert ? my : my-d.t;
  return `<text class="dim" x="${tx}" y="${ty}" font-size="13" text-anchor="middle" fill="#15324A" paint-order="stroke" stroke="#fff" stroke-width="3.5" pointer-events="none">${len}</text>`;
}
// 牆填滿一格：厚度=格線。內牆往 +側填（兩面落格線）；外牆往外填（不吃室內）。
function wallBox(wl, t, A){         // 純函式版，走道檢查用得到
  let {x1,y1,x2,y2} = wl; const h = t/2;
  if(x1===x2){ const cx = x1<=0 ? x1-h : x1>=A.w ? x1+h : x1+h; x1=x2=cx; }
  else if(y1===y2){ const cy = y1<=0 ? y1-h : y1>=A.h ? y1+h : y1+h; y1=y2=cy; }
  return {x1,y1,x2,y2,t};
}
function wallDisp(wl){ return wallBox(wl, state.grid, state.area); }
function wallSvg(wl){
  const sel = isSel('wall', wl.id);
  const d = wallDisp(wl);
  const len = Math.round(Math.hypot(wl.x2-wl.x1, wl.y2-wl.y1));
  const mx=(d.x1+d.x2)/2, my=(d.y1+d.y2)/2;
  let h = '';
  if(single() && single().kind==='wall' && single().o.id===wl.id){
    h = `<circle class="wend" data-id="${wl.id}" data-end="1" cx="${wl.x1}" cy="${wl.y1}" r="${H_CM}"/>`
      + `<circle class="wend" data-id="${wl.id}" data-end="2" cx="${wl.x2}" cy="${wl.y2}" r="${H_CM}"/>`;
  }
  return `<g class="wall" data-id="${wl.id}">
    <line x1="${d.x1}" y1="${d.y1}" x2="${d.x2}" y2="${d.y2}" stroke="transparent" stroke-width="${d.t*2.4}" stroke-linecap="round"/>
    <line x1="${d.x1}" y1="${d.y1}" x2="${d.x2}" y2="${d.y2}" stroke="${sel?'var(--canvas-accent)':'#334155'}" stroke-width="${d.t}" stroke-linecap="round"/>
    ${h}</g>`;
}
function doorSvg(f){
  const L=f.w, t=f.d, x=f.x, y=f.y, sw=f.swing||0;
  const left = (sw===0||sw===3), down = (sw===0||sw===1);
  const Hx = x + (left?0:L), Cx = x + (left?L:0), Hy = y, Cy = y;
  const Ox = Hx, Oy = y + (down?L:-L);
  const sweep = (left === down) ? 0 : 1;
  return `<rect x="${x}" y="${y}" width="${L}" height="${t}" fill="#e5e7eb" stroke="#475569" stroke-width="1" vector-effect="non-scaling-stroke"/>
    <line x1="${Hx}" y1="${Hy}" x2="${Ox}" y2="${Oy}" stroke="#94a3b8" stroke-width="2" vector-effect="non-scaling-stroke"/>
    <path d="M ${Ox} ${Oy} A ${L} ${L} 0 0 ${sweep} ${Cx} ${Cy}" fill="none" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="6 6" vector-effect="non-scaling-stroke"/>`;
}
function handlesSvg(f){          // 單選家具：四角 + 旋轉
  const hs = H_CM, ro = H_CM*3.2;
  const cx = f.x+f.w/2;
  const corner = (cn,px,py) => `<rect class="handle" data-id="${f.id}" data-cn="${cn}" x="${px-hs}" y="${py-hs}" width="${hs*2}" height="${hs*2}"/>`;
  return corner('tl',f.x,f.y) + corner('tr',f.x+f.w,f.y) + corner('br',f.x+f.w,f.y+f.d) + corner('bl',f.x,f.y+f.d)
    + `<line x1="${cx}" y1="${f.y}" x2="${cx}" y2="${f.y-ro}" stroke="var(--canvas-accent)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`
    + `<circle class="handle rot" data-id="${f.id}" data-rot="1" cx="${cx}" cy="${f.y-ro}" r="${hs}"/>`;
}
/* 家具線稿 glyph：在 footprint(x,y,w,d) 內畫外形細節（描邊，不含底色 rect） */
const bed = (x,y,w,d,dbl) => {
  const m=Math.min(w,d)*0.07, ph=d*0.2;
  let s=`<rect x="${x+m}" y="${y+m}" width="${w-2*m}" height="${ph}" rx="${ph*0.25}"/>`;
  s+=`<line x1="${x+m}" y1="${y+ph+m*1.3}" x2="${x+w-m}" y2="${y+ph+m*1.3}"/>`;
  if(dbl) s+=`<line x1="${x+w/2}" y1="${y+m}" x2="${x+w/2}" y2="${y+ph+m}"/>`;
  return s;
};
const sofa = (x,y,w,d) => {
  const back=d*0.26, arm=w*0.07;
  let s=`<rect x="${x+arm}" y="${y+back}" width="${w-2*arm}" height="${d-back-d*0.05}" rx="${Math.min(w,d)*0.06}"/>`;
  const n=Math.max(1,Math.round((w-2*arm)/65));
  for(let i=1;i<n;i++){const cx=x+arm+(w-2*arm)*i/n; s+=`<line x1="${cx}" y1="${y+back}" x2="${cx}" y2="${y+d*0.93}"/>`;}
  return s;
};
const table = (x,y,w,d) => `<rect x="${x+w*0.12}" y="${y+d*0.12}" width="${w*0.76}" height="${d*0.76}" rx="2"/>`;
const wardrobe = (x,y,w,d) => `<line x1="${x+w/2}" y1="${y+d*0.1}" x2="${x+w/2}" y2="${y+d*0.9}"/><circle cx="${x+w/2-w*0.06}" cy="${y+d/2}" r="${Math.min(w,d)*0.035}"/><circle cx="${x+w/2+w*0.06}" cy="${y+d/2}" r="${Math.min(w,d)*0.035}"/>`;
const fridge = (x,y,w,d) => `<line x1="${x+w*0.12}" y1="${y+d*0.36}" x2="${x+w*0.88}" y2="${y+d*0.36}"/><line x1="${x+w*0.8}" y1="${y+d*0.14}" x2="${x+w*0.8}" y2="${y+d*0.28}"/><line x1="${x+w*0.8}" y1="${y+d*0.46}" x2="${x+w*0.8}" y2="${y+d*0.78}"/>`;
const toilet = (x,y,w,d) => `<rect x="${x+w*0.12}" y="${y+d*0.03}" width="${w*0.76}" height="${d*0.22}" rx="2"/><ellipse cx="${x+w/2}" cy="${y+d*0.62}" rx="${w*0.33}" ry="${d*0.3}"/>`;
const bath = (x,y,w,d) => `<rect x="${x+w*0.08}" y="${y+d*0.12}" width="${w*0.84}" height="${d*0.76}" rx="${Math.min(w,d)*0.22}"/><circle cx="${x+w*0.85}" cy="${y+d/2}" r="${Math.min(w,d)*0.045}"/>`;
const counter = (x,y,w,d) => `<circle cx="${x+w*0.3}" cy="${y+d/2}" r="${Math.min(w,d)*0.24}"/><line x1="${x+w*0.3}" y1="${y+d*0.18}" x2="${x+w*0.3}" y2="${y+d*0.06}"/>`;
const cabinet = (x,y,w,d) => {let s='';const n=Math.max(2,Math.round(w/60));for(let i=1;i<n;i++){const cx=x+w*i/n;s+=`<line x1="${cx}" y1="${y+d*0.15}" x2="${cx}" y2="${y+d*0.85}"/>`;}return s;};
const shelf = (x,y,w,d) => {let s='';const n=Math.max(2,Math.round(d/30));for(let i=1;i<n;i++){const cy=y+d*i/n;s+=`<line x1="${x+w*0.1}" y1="${cy}" x2="${x+w*0.9}" y2="${cy}"/>`;}return s;};
const win = (x,y,w,d) => `<line x1="${x}" y1="${y+d/2}" x2="${x+w}" y2="${y+d/2}"/>`;
const winTall = (x,y,w,d) => `<line x1="${x}" y1="${y+d*0.32}" x2="${x+w}" y2="${y+d*0.32}"/><line x1="${x}" y1="${y+d*0.68}" x2="${x+w}" y2="${y+d*0.68}"/>`;
// 滑門：兩片錯開的門扇 + 滑動方向箭頭
const slide = (x,y,w,d) => {
  const my=y+d/2, a=(px,dir)=>`<path d="M ${px} ${my} l ${-6*dir} ${-d*0.28} M ${px} ${my} l ${-6*dir} ${d*0.28}"/>`;
  return `<line x1="${x+w/2}" y1="${y}" x2="${x+w/2}" y2="${y+d}"/>`
    + `<line x1="${x+w*0.12}" y1="${my}" x2="${x+w*0.44}" y2="${my}"/>` + a(x+w*0.12,-1)
    + `<line x1="${x+w*0.56}" y1="${my}" x2="${x+w*0.88}" y2="${my}"/>` + a(x+w*0.88,1);
};
const column = (x,y,w,d) => `<line x1="${x}" y1="${y}" x2="${x+w}" y2="${y+d}"/><line x1="${x+w}" y1="${y}" x2="${x}" y2="${y+d}"/>`;
const GLYPH = {
  '單人床':(x,y,w,d)=>bed(x,y,w,d,false), '雙人床':(x,y,w,d)=>bed(x,y,w,d,true), '加大雙人床':(x,y,w,d)=>bed(x,y,w,d,true),
  '沙發':sofa, '單人沙發':sofa, '扶手椅':sofa, '壁掛電視':win, '電腦桌':table, '茶几':table, '邊桌':table, '電視櫃':cabinet,
  '餐桌':table, '冰箱':fridge, '流理台':counter,
  '衣櫃':wardrobe, '書桌':table, '書櫃':shelf, '鞋櫃':cabinet, '斗櫃':cabinet, '化妝台':table,
  '馬桶':toilet, '浴缸':bath, '洗手台':counter, '窗':win, '落地窗':winTall, '滑門':slide, '柱子':column,
};
/* 水電符號：底邊＝牆線，符號往室內側畫。旋轉沿用家具的 rot。 */
const socket = (x,y,w,d) => {
  const cx=x+w/2, by=y+d*0.18, r=Math.min(w*0.42, d*0.72);
  return `<line x1="${x}" y1="${by}" x2="${x+w}" y2="${by}"/>`
    + `<path d="M ${cx-r} ${by} A ${r} ${r} 0 0 0 ${cx+r} ${by}"/>`
    + `<line x1="${cx-r*0.42}" y1="${by}" x2="${cx-r*0.42}" y2="${by+r*0.62}"/>`
    + `<line x1="${cx+r*0.42}" y1="${by}" x2="${cx+r*0.42}" y2="${by+r*0.62}"/>`;
};
const switchGlyph = (x,y,w,d) => {
  const cx=x+w/2, by=y+d*0.18, r=Math.min(w*0.16, d*0.26);
  return `<line x1="${x}" y1="${by}" x2="${x+w}" y2="${by}"/>`
    + `<circle cx="${cx}" cy="${by+r*1.6}" r="${r}"/>`
    + `<line x1="${cx+r*0.7}" y1="${by+r*1.1}" x2="${cx+r*3}" y2="${by+r*0.2}"/>`;
};
const dataJack = (x,y,w,d) => {
  const cx=x+w/2, by=y+d*0.18, h=d*0.6, hw=Math.min(w*0.3, h*0.75);
  return `<line x1="${x}" y1="${by}" x2="${x+w}" y2="${by}"/>`
    + `<path d="M ${cx-hw} ${by} L ${cx+hw} ${by} L ${cx} ${by+h} Z"/>`;
};
const FIXGLYPH = {'插座':socket, '專用插座':socket, '開關':switchGlyph, '網路孔':dataJack};
function fixtureSvg(f){
  const fs = Math.max(4, f.d*0.62), cx = f.x+f.w/2;
  const g = FIXGLYPH[f.type] || socket;
  return `<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.d}" fill="transparent"/>`
    + `<g stroke="#7C3AED" stroke-width="1.3" fill="${FIX_SOLID.has(f.type)?'#7C3AED':'none'}" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round">${g(f.x,f.y,f.w,f.d)}</g>`
    + `<text x="${cx}" y="${f.y+f.d+fs}" font-size="${fs}" text-anchor="middle" fill="#7C3AED">${esc(f.label||f.type)}</text>`;
}
function furnSvg(f){
  const cx=f.x+f.w/2, cy=f.y+f.d/2;
  const sel = isSel('furniture', f.id);
  let body;
  if(isDoor(f)){ body = doorSvg(f); }
  else if(isFixture(f)){ body = fixtureSvg(f); }
  else {
    const glyph = GLYPH[f.type];
    const rect = `<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.d}" rx="3" fill="${f.color||typeColor(f.type)}"
      stroke="${sel?'var(--canvas-accent)':'#475569'}" stroke-width="${sel?2.5:1}" vector-effect="non-scaling-stroke"/>`;
    if(glyph){
      const art = `<g stroke="#42566b" stroke-width="1.4" fill="none" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round">${glyph(f.x,f.y,f.w,f.d)}</g>`;
      const fs = Math.max(7, Math.min(11, Math.min(f.w,f.d)/6));
      const label = `<text x="${cx}" y="${f.y+f.d-fs*0.5}" font-size="${fs}" text-anchor="middle" fill="#46586b">${esc(f.label||f.type)}</text>`;
      body = rect + art + label;
    } else {
      const fs = Math.max(8, Math.min(14, Math.min(f.w,f.d)/5));
      body = rect + `<text x="${cx}" y="${cy}" font-size="${fs}" text-anchor="middle" dominant-baseline="middle" fill="#1e293b">${esc(f.label||f.type)}</text>`;
    }
  }
  const sh = (single() && single().kind==='furniture' && single().o.id===f.id) ? handlesSvg(f) : '';
  const dsel = ((isDoor(f)||isFixture(f)) && sel) ? `<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.d}" fill="none" stroke="var(--canvas-accent)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` : '';
  return `<g class="furn" data-id="${f.id}" transform="rotate(${f.rot} ${cx} ${cy})">${body}${dsel}${sh}</g>`;
}
function textSvg(t){
  const sel = isSel('text', t.id);
  return `<g class="txt" data-id="${t.id}">
    <text x="${t.x}" y="${t.y}" font-size="${t.size}" fill="${sel?'var(--canvas-accent)':'#0f172a'}" font-weight="500"
      paint-order="stroke" stroke="#fff" stroke-width="3">${esc(t.t)}</text></g>`;
}
/* ---------- ① 房間面積：格點 flood-fill ---------- */
function computeRooms(){
  const key = JSON.stringify({a:state.area, g:state.grid, w:state.walls});
  if(roomsCache.key === key) return roomsCache.rooms;
  const A=state.area, cell=Math.max(5, Math.min(state.grid, 20));
  const cols=Math.ceil(A.w/cell), rows=Math.ceil(A.h/cell), N=cols*rows;
  const blocked=new Uint8Array(N);
  state.walls.forEach(wl=>{
    const d=wallDisp(wl), t=d.t;
    const x0=Math.min(d.x1,d.x2)-t/2, x1=Math.max(d.x1,d.x2)+t/2;
    const y0=Math.min(d.y1,d.y2)-t/2, y1=Math.max(d.y1,d.y2)+t/2;
    const c0=Math.max(0,Math.floor(x0/cell)), c1=Math.min(cols-1,Math.floor(x1/cell));
    const r0=Math.max(0,Math.floor(y0/cell)), r1=Math.min(rows-1,Math.floor(y1/cell));
    for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++){
      const px=(c+0.5)*cell, py=(r+0.5)*cell;
      if(px>=x0&&px<=x1&&py>=y0&&py<=y1) blocked[r*cols+c]=1;
    }
  });
  // 房屋＝area 範圍（格邊界當外牆）；非阻擋的連通區即房間，不另淹外部
  const seen=new Uint8Array(N);
  const rooms=[];
  for(let i=0;i<N;i++){
    if(seen[i]||blocked[i]) continue;
    let cnt=0,sx=0,sy=0; const st=[i]; seen[i]=1;
    while(st.length){ const j=st.pop(); const c=j%cols, r=(j-c)/cols;
      cnt++; sx+=(c+0.5)*cell; sy+=(r+0.5)*cell;
      const nb=[j-1,j+1,j-cols,j+cols];
      if(c>0&&!seen[j-1]&&!blocked[j-1]){seen[j-1]=1;st.push(j-1);}
      if(c<cols-1&&!seen[j+1]&&!blocked[j+1]){seen[j+1]=1;st.push(j+1);}
      if(r>0&&!seen[j-cols]&&!blocked[j-cols]){seen[j-cols]=1;st.push(j-cols);}
      if(r<rows-1&&!seen[j+cols]&&!blocked[j+cols]){seen[j+cols]=1;st.push(j+cols);}
    }
    const area=cnt*cell*cell;
    if(area>=10000) rooms.push({cx:sx/cnt, cy:sy/cnt, area});  // >1 m²
  }
  roomsCache={key, rooms}; return rooms;
}
function roomsSvg(){
  return computeRooms().map(r=>{
    const py=(r.area/PYEONG_CM2).toFixed(1), m2=(r.area/10000).toFixed(1);
    return `<g class="roomlbl" pointer-events="none"><text class="dim" x="${r.cx}" y="${r.cy}" font-size="15" text-anchor="middle" fill="#0E7FB8" paint-order="stroke" stroke="#fff" stroke-width="4" font-weight="600">${py} 坪</text>`
      + `<text class="dim" x="${r.cx}" y="${r.cy+18}" font-size="11" text-anchor="middle" fill="#5A6B7B" paint-order="stroke" stroke="#fff" stroke-width="3">${m2} m²</text></g>`;
  }).join('');
}
// 標題欄（圖框 cartouche）：左下角多格製圖式；固定 cm 字級；pointer-events:none 不擋編輯
function titleBlockSvg(){
  const a=state.area, M=marginCm();
  const name=state.name||'未命名';
  const py=(a.w*a.h/PYEONG_CM2).toFixed(1);
  const dstr=state.date||todayStr();
  const NS=14, LS=8, VS=11, pad=4, gap=2;
  const SANS="'Noto Sans TC',system-ui,sans-serif", MONO="'JetBrains Mono',ui-monospace,monospace";
  const wpx=(str,sz)=>[...str].reduce((s,ch)=>s+(/[\x00-\xff]/.test(ch)?sz*0.6:sz),0); // CJK≈1em, ascii≈0.6em
  const cells=[['面積',`${py}坪`],['尺寸',`${a.w}×${a.h}`],['日期',dstr]];
  let colW=0; cells.forEach(([l,v])=>{ colW=Math.max(colW, wpx(v,VS), wpx(l,LS)); });
  const W=Math.max((colW+pad*2)*3, wpx(name,NS)+pad*2), cw=W/3;
  const nameH=NS+pad*2, cellH=LS+gap+VS+pad*2, H=nameH+cellH;   // 2 列：名稱橫幅 + 一排格，控制總高 ≤ 邊距
  const x1=-M+6, y2=a.h+M-6, y1=y2-H, x2=x1+W, r1=y1+nameH;
  const txt=(x,y,sz,fill,font,wt,str)=>`<text x="${x}" y="${y}" font-size="${sz}" fill="${fill}" font-family="${font}"${wt?` font-weight="${wt}"`:''}>${esc(str)}</text>`;
  const vline=(x)=>`<line x1="${x}" y1="${r1}" x2="${x}" y2="${y2}" stroke="#0E7FB8" stroke-width="0.6" vector-effect="non-scaling-stroke"/>`;
  const cell=(cx,label,value)=>txt(cx+pad,r1+pad+LS-1,LS,'#5A6B7B',MONO,0,label)
    +txt(cx+pad,r1+pad+LS+gap+VS-1,VS,'#15324A',MONO,0,value);
  let s=`<g class="titleblock" pointer-events="none">`
    +`<rect x="${x1}" y="${y1}" width="${W}" height="${H}" fill="#FBFAF7" fill-opacity="0.94" stroke="#0E7FB8" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`
    +txt(x1+pad,y1+pad+NS-2,NS,'#15324A',SANS,700,name)
    +`<line x1="${x1}" y1="${r1}" x2="${x2}" y2="${r1}" stroke="#0E7FB8" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  cells.forEach(([l,v],i)=>{ s+=cell(x1+cw*i,l,v); if(i>0) s+=vline(x1+cw*i); });
  return s+`</g>`;
}
// 圖形比例尺：以 cm 座標繪製 → 隨平面圖自動換算，列印/匯出仍正確。底部置中，交替黑白格
function scaleBarSvg(){
  const a=state.area, M=marginCm();
  const NICE=[10,20,25,50,100,200,250,500,1000,2000];
  const target=a.w/16; let seg=NICE[0]; for(const n of NICE){ if(n<=target) seg=n; }
  const segCount=4, total=seg*segCount;
  const barH=Math.max(6, a.w*0.01), fs=Math.max(9, a.w*0.013);
  const x0=(a.w-total)/2, y0=a.h+M*0.42;
  const mfmt=cm=>{ const m=cm/100; return Number.isInteger(m)?String(m):m.toFixed(1); };
  let s=`<g class="scalebar" pointer-events="none">`;
  for(let i=0;i<segCount;i++){ const sx=x0+i*seg, fill=i%2===0?'#15324A':'#FBFAF7';
    s+=`<rect x="${sx}" y="${y0}" width="${seg}" height="${barH}" fill="${fill}" stroke="#0E7FB8" stroke-width="1" vector-effect="non-scaling-stroke"/>`; }
  for(let i=0;i<=segCount;i++){ const tx=x0+i*seg, lbl=i===segCount?mfmt(total)+' m':mfmt(i*seg);
    s+=`<text x="${tx}" y="${y0+barH+fs+2}" font-size="${fs}" text-anchor="middle" fill="#5A6B7B" font-family="'JetBrains Mono',ui-monospace,monospace">${lbl}</text>`; }
  return s+`</g>`;
}
/* ---------- ② 量測線 + 家具間距 ---------- */
function measureSvg(){
  if(!measure) return '';
  const len=Math.round(Math.hypot(measure.x2-measure.x1, measure.y2-measure.y1));
  const mx=(measure.x1+measure.x2)/2, my=(measure.y1+measure.y2)/2;
  return `<g pointer-events="none"><line x1="${measure.x1}" y1="${measure.y1}" x2="${measure.x2}" y2="${measure.y2}" stroke="#0E7FB8" stroke-width="1.5" stroke-dasharray="8 5" vector-effect="non-scaling-stroke"/>`
    + `<circle cx="${measure.x1}" cy="${measure.y1}" r="${H_CM*0.7}" fill="#0E7FB8"/><circle cx="${measure.x2}" cy="${measure.y2}" r="${H_CM*0.7}" fill="#0E7FB8"/>`
    + `<text class="dim" x="${mx}" y="${my-6}" font-size="15" text-anchor="middle" fill="#0E7FB8" paint-order="stroke" stroke="#fff" stroke-width="4" font-weight="600">${len} cm</text></g>`;
}
/* 每件家具四面到最近障礙物（房界／牆／其他家具）的淨距。純函式，selftest.html 直接餵資料驗。
   ponytail: 這是「兩物之間的淨距」，不是動線連通分析——床頭與牆之間的死角凹槽也會被算進來。
   要真動線得拿 computeRooms() 那套 blocked grid 做距離轉換，目前不做。 */
function furnBox(f){                 // 旋轉後的視覺外框（rot 為 90 倍數時精確）
  const horiz = f.rot%180===0, fw = horiz?f.w:f.d, fh = horiz?f.d:f.w;
  const L = f.x+(f.w-fw)/2, T = f.y+(f.d-fh)/2;
  return {L, R:L+fw, T, B:T+fh};
}
function clearanceGaps(furniture, walls, area, grid){
  const boxes = furniture.filter(f => !CLEAR_SKIP.has(f.type) && f.rot%90===0)
    .map(f => Object.assign({id:f.id, type:f.type}, furnBox(f)));
  const BIG = 1e9;
  const vs = [{x:0,y0:-BIG,y1:BIG,id:'edge:L'}, {x:area.w,y0:-BIG,y1:BIG,id:'edge:R'}];   // 垂直障礙面
  const hs = [{y:0,x0:-BIG,x1:BIG,id:'edge:T'}, {y:area.h,x0:-BIG,x1:BIG,id:'edge:B'}];   // 水平障礙面
  walls.forEach(wl => {
    const d = wallBox(wl, grid, area), h = d.t/2, wid = 'w:'+wl.id;
    if(d.x1===d.x2){ const y0=Math.min(d.y1,d.y2), y1=Math.max(d.y1,d.y2);
      vs.push({x:d.x1-h,y0,y1,id:wid}, {x:d.x1+h,y0,y1,id:wid}); }
    else if(d.y1===d.y2){ const x0=Math.min(d.x1,d.x2), x1=Math.max(d.x1,d.x2);
      hs.push({y:d.y1-h,x0,x1,id:wid}, {y:d.y1+h,x0,x1,id:wid}); }
  });
  boxes.forEach(b => { const id='f:'+b.id;
    vs.push({x:b.L,y0:b.T,y1:b.B,id}, {x:b.R,y0:b.T,y1:b.B,id});
    hs.push({y:b.T,x0:b.L,x1:b.R,id}, {y:b.B,x0:b.L,x1:b.R,id});
  });
  const out = [];
  boxes.forEach(b => {
    const me = 'f:'+b.id, midX=(b.L+b.R)/2, midY=(b.T+b.B)/2;
    const vc = vs.filter(s => s.id!==me && s.y1>b.T+0.5 && s.y0<b.B-0.5);
    const hc = hs.filter(s => s.id!==me && s.x1>b.L+0.5 && s.x0<b.R-0.5);
    const push = (side,other,gap,x1,y1,x2,y2) => out.push({owner:b.id, type:b.type, side, other, gap, x1,y1,x2,y2,
      pair:[me,other].sort().join('|')+'|'+(side==='L'||side==='R'?'x':'y')});
    let best=null;
    vc.forEach(s => { if(s.x<=b.L+0.5 && (!best || s.x>best.x)) best=s; });
    if(best) push('L', best.id, b.L-best.x, best.x, midY, b.L, midY);
    best=null; vc.forEach(s => { if(s.x>=b.R-0.5 && (!best || s.x<best.x)) best=s; });
    if(best) push('R', best.id, best.x-b.R, b.R, midY, best.x, midY);
    best=null; hc.forEach(s => { if(s.y<=b.T+0.5 && (!best || s.y>best.y)) best=s; });
    if(best) push('T', best.id, b.T-best.y, midX, best.y, midX, b.T);
    best=null; hc.forEach(s => { if(s.y>=b.B-0.5 && (!best || s.y<best.y)) best=s; });
    if(best) push('B', best.id, best.y-b.B, midX, b.B, midX, best.y);
  });
  return out;
}
/* 違規＝ 1cm ≤ 淨距 < 門檻。淨距 0（貼牆／併排）是刻意配置，不報。
   同一道縫兩邊各報一次 → 用 pair 去重。 */
function checkClearance(furniture, walls, area, grid, minCm){
  const seen = new Set();
  return clearanceGaps(furniture, walls, area, grid)
    .filter(g => g.gap >= 1 && g.gap < minCm)
    .filter(g => seen.has(g.pair) ? false : (seen.add(g.pair), true));
}
function gapsNow(){                 // 同一份格局只算一次（同 computeRooms 的快取寫法）
  const key = JSON.stringify({f:state.furniture, w:state.walls, a:state.area, g:state.grid});
  if(gapsCache.key === key) return gapsCache.gaps;
  gapsCache = {key, gaps:clearanceGaps(state.furniture, state.walls, state.area, state.grid)};
  return gapsCache.gaps;
}
function gapDimSvg(g){
  const bad = g.gap < clearance.min, col = bad ? '#C2553F' : '#0E7FB8';
  const mx=(g.x1+g.x2)/2, my=(g.y1+g.y2)/2;
  return `<line x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}" stroke="${col}" stroke-width="${bad?1.6:1}" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>`
    + `<text class="dim" x="${mx}" y="${my-3}" font-size="11" text-anchor="middle" fill="${col}" paint-order="stroke" stroke="#fff" stroke-width="3"${bad?' font-weight="700"':''}>${Math.round(g.gap)}${bad?' !':''}</text>`;
}
function gapDimsSvg(f){             // 選取單一家具時顯示四周間距
  if(f.rot%90!==0 || CLEAR_SKIP.has(f.type)) return '';
  const gs = gapsNow().filter(g => g.owner===f.id && g.gap>1);
  return gs.length ? `<g pointer-events="none">${gs.map(gapDimSvg).join('')}</g>` : '';
}
function clearanceSvg(){            // 走道檢查開啟時，全圖標出過窄處
  if(!clearance.on) return '';
  const v = checkClearance(state.furniture, state.walls, state.area, state.grid, clearance.min);
  return v.length ? `<g pointer-events="none">${v.map(gapDimSvg).join('')}</g>` : '';
}

/* ---------- 空間健檢：走道 + 幾條常見尺寸規則 ---------- */
const FRONT_SIDE = ['B','L','T','R'];                      // rot 0/90/180/270 → 本地下緣（正面）朝向的世界方位
const FRONT_RULES = [                                      // 只看正面那一側
  {type:'馬桶',   min:60, msg:'馬桶前方淨空'},
  {type:'冰箱',   min:90, msg:'冰箱開門空間'},
  {type:'流理台', min:90, msg:'廚房走道'},
  {type:'衣櫃',   min:60, msg:'衣櫃開門空間'},
  {type:'書桌',   min:90, msg:'書桌椅子後退空間'},
  {type:'電腦桌', min:90, msg:'電腦桌椅子後退空間'},
];
const AROUND_RULES = [{type:'餐桌', min:75, msg:'餐桌旁拉椅空間'}];   // 看四周
function doorSwingBox(f){           // 門扇掃過的 L×L 方框（旋轉後取外接框）
  const L=f.w, down=(f.swing===0||f.swing===1), c=center(f);
  const x0=f.x, x1=f.x+L, y0=down?f.y:f.y-L, y1=down?f.y+L:f.y;
  const pts=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([px,py])=>{ const v=rot2(px-c.x,py-c.y,f.rot); return [c.x+v.x, c.y+v.y]; });
  const xs=pts.map(p=>p[0]), ys=pts.map(p=>p[1]);
  return {L:Math.min(...xs), R:Math.max(...xs), T:Math.min(...ys), B:Math.max(...ys)};
}
function healthCheck(){
  const gaps = gapsNow(), out = [], done = new Set();
  const add = (g,txt) => { if(done.has(g.pair)) return; done.add(g.pair);
    out.push({id:g.owner, txt, x:(g.x1+g.x2)/2, y:(g.y1+g.y2)/2, g}); };
  const typeOf = other => { const f = other.startsWith('f:') && state.furniture.find(o => 'f:'+o.id===other); return f ? f.type : ''; };
  // ① 門開啟範圍被家具擋（最具體，先報）
  state.furniture.filter(isDoor).forEach(dr => {
    const s = doorSwingBox(dr), need = dr.w*dr.w*0.15;
    state.furniture.forEach(f => {
      if(f.id===dr.id || CLEAR_SKIP.has(f.type) || f.rot%90!==0) return;
      const b = furnBox(f);
      const ov = Math.max(0, Math.min(s.R,b.R)-Math.max(s.L,b.L)) * Math.max(0, Math.min(s.B,b.B)-Math.max(s.T,b.T));
      if(ov > need) out.push({id:f.id, txt:`門開啟範圍被「${f.label||f.type}」擋住`, x:(s.L+s.R)/2, y:(s.T+s.B)/2, box:s});
    });
  });
  // ② 特定家具正面淨空
  state.furniture.forEach(f => {
    const r = FRONT_RULES.find(r => r.type===f.type); if(!r || f.rot%90!==0) return;
    const g = gaps.find(g => g.owner===f.id && g.side===FRONT_SIDE[((f.rot/90)%4+4)%4]);
    // 正面貼死（0 cm）就是擺錯方向，這裡不套用「0 = 刻意貼牆」的豁免
    if(g && g.gap<r.min) add(g, `${r.msg}僅 ${Math.round(g.gap)} cm（建議 ≥ ${r.min}）`);
  });
  // ③ 四周退距
  state.furniture.forEach(f => {
    const r = AROUND_RULES.find(r => r.type===f.type); if(!r) return;
    gaps.filter(g => g.owner===f.id && g.gap>=1 && g.gap<r.min)
        .forEach(g => add(g, `${r.msg}僅 ${Math.round(g.gap)} cm（建議 ≥ ${r.min}）`));
  });
  // ③-b 床側上下床（左右兩側，貼牆 0 cm 不報）、沙發到茶几（35–45 最順手，差太多才提醒）
  state.furniture.forEach(f => {
    if(f.rot%90!==0) return;
    if(f.type.includes('床')){ const sides = f.rot%180===0 ? ['L','R'] : ['T','B'];
      gaps.filter(g => g.owner===f.id && sides.includes(g.side) && g.gap>=1 && g.gap<60)
          .forEach(g => add(g, `床側上下床空間僅 ${Math.round(g.gap)} cm（建議 ≥ 60）`)); }
    if(f.type==='茶几'){ const sg = gaps.filter(g => g.owner===f.id && typeOf(g.other).includes('沙發')).sort((a,b) => a.gap-b.gap);
      const g = sg[0];   // 只看最近的那張沙發（對坐沙發、L 型扶手的其他縫交給走道檢查）
      if(g){ if(g.gap < 30) add(g, `茶几離沙發太近，僅 ${Math.round(g.gap)} cm（建議 35–45）`);
        else if(g.gap > 60) add(g, `茶几離沙發太遠，${Math.round(g.gap)} cm（建議 35–45）`);
        else done.add(g.pair); } }   // 距離剛好：這道縫是坐著伸腳的，不當走道
  });
  // ④ 一般走道（人肩寬約 50 cm，不到 60 cm 連一個人都難走）
  gaps.filter(g => g.gap>=1 && g.gap<clearance.min)
      .forEach(g => add(g, g.gap < 60 ? `走道僅 ${Math.round(g.gap)} cm，一人難通過（建議 ≥ ${clearance.min}）`
                                      : `走道僅 ${Math.round(g.gap)} cm（建議 ≥ ${clearance.min}）`));
  return out;
}
let healthList = [];
function renderHealth(){
  const box = $('healthOut'); if(!box) return;
  if(!clearance.on){ healthList=[]; box.innerHTML = '<p class="hint">勾選後檢查走道寬度與門前、馬桶前等常見淨空。</p>'; return; }
  healthList = healthCheck();
  if(!healthList.length){ box.innerHTML = `<p class="health-ok">✓ 走道皆 ≥ ${clearance.min} cm，未發現問題</p>`; return; }
  box.innerHTML = `<p class="health-warn">⚠ ${healthList.length} 項提醒（點一下跳過去看）</p>`
    + `<ul class="healthlist">${healthList.map((it,i)=>`<li><button type="button" data-i="${i}">${esc(it.txt)}</button></li>`).join('')}</ul>`;
  box.querySelectorAll('button').forEach(b => b.onclick = () => focusHit(healthList[+b.dataset.i]));
}
function focusHit(it){
  if(!it) return;
  if(it.id && state.furniture.some(f => f.id===it.id)) setSel([{kind:'furniture', id:it.id}]);
  const asp = view.h/view.w, z = Math.min(view.w, 500);
  view = {x:it.x-z/2, y:it.y-z*asp/2, w:z, h:z*asp};
  render(); applyView();
}
function innerSvg(){
  let s = '';
  if(state.bg) s += `<image href="${esc(state.bg.src)}" x="${state.bg.x}" y="${state.bg.y}" width="${state.bg.w}" height="${state.bg.h}" opacity="${state.bg.opacity}" preserveAspectRatio="none" pointer-events="none"/>`;
  s += gridSvg();
  state.walls.forEach(w => s += wallSvg(w));
  state.furniture.forEach(f => s += furnSvg(f));
  state.texts.forEach(t => s += textSvg(t));
  // 標註層（畫最上層，避免被牆/家具蓋住）
  s += gridLabelsSvg();
  state.walls.forEach(w => s += wallLabelSvg(w));
  if(showAreas) s += roomsSvg();
  if(showTitleBlock) s += titleBlockSvg();
  s += scaleBarSvg();
  s += clearanceSvg();
  const sg = single();
  if(sg && sg.kind==='furniture') s += gapDimsSvg(sg.o);
  s += measureSvg();
  return s;
}

/* ---------- 主渲染 ---------- */
function render(){
  clampArea();
  if(!view) fitView();
  calcHandleSize();
  svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  svg.className.baseVal = '';
  svg.classList.toggle('mode-wall', mode==='wall' || mode==='room');
  svg.classList.toggle('mode-measure', mode==='measure');
  svg.classList.toggle('mode-pan', mode==='pan' || spaceDown);
  svg.innerHTML = innerSvg();
  if(wallDraft) svg.appendChild(wallDraft.el);   // 重繪會清掉畫牆預覽，掛回去
  bindShapes();
  renderEditor();
  placeCtxBar();
  renderHealth();
  updatePyeong();
  const empty = !state.walls.length && !state.furniture.length && !state.texts.length && !state.bg;
  const eh = $('emptyHint'); if(eh) eh.hidden = !empty || mode!=='select';   // 開始畫了就讓出畫布
  const bc = $('bgCtl'); if(bc) bc.hidden = !state.bg;
  const bo = $('bgOpacity'); if(bo && state.bg) bo.value = state.bg.opacity;
  const lbl = $('zoomLabel'); if(lbl) lbl.textContent = Math.round((fitW||view.w)/view.w*100) + '%';
  sync3D();
}
function sync3D(){ if(viewMode!=='2d' && window.View3D) View3D.update(state, doc.active); }   // 3D 跟著改（下一格才重建）
function dragSync(){ if(viewMode==='split'){ renderHealth(); sync3D(); } }   // 並排時 2D 拖到一半，3D 位置與紅色提醒就跟著動
function updatePyeong(){
  const p = (state.area.w * state.area.h / PYEONG_CM2);
  const el = $('pyeong'); if(el) el.textContent = `${p.toFixed(1)} 坪 · ${(state.area.w*state.area.h/10000).toFixed(1)} m²`;
}

function bindShapes(){
  // 控制點（最高優先，stopPropagation）
  svg.querySelectorAll('.handle').forEach(el => el.addEventListener('pointerdown', e => {
    e.stopPropagation(); e.preventDefault();
    const f = state.furniture.find(o => o.id === el.dataset.id); if(!f) return;
    if(el.dataset.rot) startRotate(e, f); else startCornerResize(e, f, el.dataset.cn);
  }));
  svg.querySelectorAll('.wend').forEach(el => el.addEventListener('pointerdown', e => {
    e.stopPropagation(); e.preventDefault();
    const w = state.walls.find(o => o.id === el.dataset.id); if(!w) return;
    startWallEnd(e, w, el.dataset.end);
  }));
  if(mode !== 'select') return;
  svg.querySelectorAll('g.furn, g.txt, g.wall').forEach(g => {
    g.addEventListener('pointerdown', e => {
      if(spaceDown || e.button===1){ return; }   // 交給 svg 平移
      e.stopPropagation();
      const kind = g.classList.contains('furn') ? 'furniture' : g.classList.contains('txt') ? 'text' : 'wall';
      const s = {kind, id:g.dataset.id};
      if(e.shiftKey){ toggleSel(s); render(); return; }
      if(!isSel(kind, s.id)) setSel([s]);
      showInsp('sel'); render();
      if(selected.length===1 && kind!=='wall'){ const el=svg.querySelector(`g[data-id="${s.id}"]`); startSingleDrag(e, findObj(s), kind, el); }
      else startGroupDrag(e);
    });
  });
}

/* ---------- 平移 ---------- */
function startPan(e){
  e.preventDefault();
  const sx=e.clientX, sy=e.clientY, inv=svg.getScreenCTM().inverse(), vx0=view.x, vy0=view.y;
  function mv(ev){ if(pinching) return; const dx=ev.clientX-sx, dy=ev.clientY-sy;
    view.x = vx0-(inv.a*dx+inv.c*dy); view.y = vy0-(inv.b*dx+inv.d*dy); applyView(); }
  function up(){ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}

/* ---------- 框選 ---------- */
function startMarquee(e){
  const a = toSvg(e); const add = e.shiftKey;
  const NS='http://www.w3.org/2000/svg'; const r = document.createElementNS(NS,'rect');
  r.setAttribute('class','marquee'); svg.appendChild(r);
  function box(b){ return {x:Math.min(a.x,b.x), y:Math.min(a.y,b.y), w:Math.abs(b.x-a.x), h:Math.abs(b.y-a.y)}; }
  function mv(ev){ if(pinching) return; const bx=box(toSvg(ev)); r.setAttribute('x',bx.x); r.setAttribute('y',bx.y); r.setAttribute('width',bx.w); r.setAttribute('height',bx.h); }
  function up(ev){
    window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); r.remove();
    const bx = box(toSvg(ev));
    if(bx.w<2 && bx.h<2){ if(!add) clearSel(); render(); return; }   // 視為點空白
    const hits = [];
    const inBox = (x,y,w,h) => x < bx.x+bx.w && x+w > bx.x && y < bx.y+bx.h && y+h > bx.y;
    state.furniture.forEach(f => { if(inBox(f.x,f.y,f.w,f.d)) hits.push({kind:'furniture',id:f.id}); });
    state.texts.forEach(t => { if(t.x>=bx.x && t.x<=bx.x+bx.w && t.y>=bx.y && t.y<=bx.y+bx.h) hits.push({kind:'text',id:t.id}); });
    state.walls.forEach(w => { const x=Math.min(w.x1,w.x2),y=Math.min(w.y1,w.y2); if(inBox(x,y,Math.abs(w.x2-w.x1),Math.abs(w.y2-w.y1))) hits.push({kind:'wall',id:w.id}); });
    if(add) hits.forEach(addSel); else setSel(hits);
    render();
  }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}

/* ---------- 底圖描圖 ---------- */
function loadBg(file){
  const rd=new FileReader();
  rd.onload=()=>{ const im=new Image(); im.onload=()=>{
    const max=1400; let w=im.naturalWidth, h=im.naturalHeight; const sc=Math.min(1, max/Math.max(w,h));
    w=Math.round(w*sc); h=Math.round(h*sc);
    const cv=document.createElement('canvas'); cv.width=w; cv.height=h; cv.getContext('2d').drawImage(im,0,0,w,h);
    let src; try{ src=cv.toDataURL('image/jpeg',0.82); }catch(e){ showToast('圖片載入失敗'); return; }
    const prev=snapshot(); const aw=state.area.w;
    state.bg={src, x:0, y:0, w:aw, h:aw*h/w, opacity:0.5}; commit(prev); render(); showToast('底圖已載入，可校準比例後描圖');
  }; im.onerror=()=>showToast('圖片載入失敗'); im.src=rd.result; };
  rd.readAsDataURL(file);
}
function startCalibrate(e){
  if(!state.bg){ setMode('select'); return; }
  e.preventDefault(); const a=toSvg(e); measure={x1:a.x,y1:a.y,x2:a.x,y2:a.y}; render();
  function mv(ev){ const p=toSvg(ev); measure.x2=p.x; measure.y2=p.y; render(); }
  async function up(){ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up);
    const len=Math.hypot(measure.x2-measure.x1, measure.y2-measure.y1);
    if(len>3){ const r=await askForm('校準比例', [{id:'cm',label:'實際長度',type:'number',value:100,min:1,suffix:'cm'}]);
      if(r){ const real=parseFloat(r.cm); if(real>0){ const f=real/len; const prev=snapshot(); const b=state.bg; b.x*=f;b.y*=f;b.w*=f;b.h*=f; commit(prev); } } }
    measure=null; setMode('select');
  }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}

/* ---------- 量測：拖一條線 ---------- */
function startMeasure(e){
  e.preventDefault();
  const a=toSvg(e); measure={x1:a.x,y1:a.y,x2:a.x,y2:a.y}; render();
  function mv(ev){ const p=toSvg(ev); measure.x2=p.x; measure.y2=p.y; render(); }
  function up(){ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); render(); }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}

/* ---------- 對齊輔助線（單物件拖曳） ---------- */
function snapWithGuides(o, kind, nx, ny){
  const TH = Math.max(3, view.w/(svg.clientWidth||800)*7);
  let x=nx, y=ny; const gl=[];
  const useBox = kind==='furniture' && o.rot%360===0;
  const w = useBox?o.w:0, h = useBox?o.d:0;
  const xs=[0, state.area.w], ys=[0, state.area.h];
  state.furniture.forEach(f=>{ if(f.id===o.id || f.rot%360) return; xs.push(f.x, f.x+f.w, f.x+f.w/2); ys.push(f.y, f.y+f.d, f.y+f.d/2); });
  const mxs = useBox?[x, x+w, x+w/2]:[x];
  const mys = useBox?[y, y+h, y+h/2]:[y];
  let bx=null; mxs.forEach(m=>xs.forEach(v=>{const dd=Math.abs(m-v); if(dd<TH&&(!bx||dd<bx.dd)) bx={dd,off:v-m,line:v};}));
  let by=null; mys.forEach(m=>ys.forEach(v=>{const dd=Math.abs(m-v); if(dd<TH&&(!by||dd<by.dd)) by={dd,off:v-m,line:v};}));
  if(bx){ x+=bx.off; gl.push({x:bx.line}); } else if(state.snap){ x=Math.round(x/state.grid)*state.grid; }
  if(by){ y+=by.off; gl.push({y:by.line}); } else if(state.snap){ y=Math.round(y/state.grid)*state.grid; }
  return {x,y,guides:gl};
}
function drawGuides(gl){
  clearGuides();
  gl.forEach(g=>{ const L=document.createElementNS(NS,'line'); L.setAttribute('class','guide');
    if(g.x!=null){ L.setAttribute('x1',g.x); L.setAttribute('x2',g.x); L.setAttribute('y1',view.y); L.setAttribute('y2',view.y+view.h); }
    else { L.setAttribute('y1',g.y); L.setAttribute('y2',g.y); L.setAttribute('x1',view.x); L.setAttribute('x2',view.x+view.w); }
    svg.appendChild(L); });
}
function clearGuides(){ svg.querySelectorAll('.guide').forEach(e=>e.remove()); }
function startSingleDrag(e, o, kind, g){
  e.preventDefault(); const prev=snapshot(); const start=toSvg(e); const ox=o.x, oy=o.y;
  const base = kind==='furniture' ? `rotate(${o.rot} ${ox+o.w/2} ${oy+o.d/2})` : '';
  let moved=false;
  function mv(ev){ if(pinching) return; const p=toSvg(ev);
    const r=snapWithGuides(o,kind, ox+(p.x-start.x), oy+(p.y-start.y));
    o.x=r.x; o.y=r.y; moved=true; hideCtxBar();
    if(g) g.setAttribute('transform', `translate(${o.x-ox} ${o.y-oy}) ${base}`);
    drawGuides(r.guides); dragSync();
  }
  function up(){ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); clearGuides();
    if(moved){ if(kind==='furniture') snapToWalls(o); commit(prev); } render(); }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}

/* ---------- 群組拖移（家具/文字/牆，2D 只改 transform，放開才重繪） ---------- */
function startGroupDrag(e){
  e.preventDefault();
  const prev = snapshot(); const start = toSvg(e);
  const items = selected.map(s => {
    const o = findObj(s); if(!o) return null;
    const g = svg.querySelector(`g[data-id="${o.id}"]`);
    const base = (s.kind==='furniture') ? `rotate(${o.rot} ${o.x+o.w/2} ${o.y+o.d/2})` : '';
    const orig = s.kind==='wall' ? {x1:o.x1,y1:o.y1,x2:o.x2,y2:o.y2} : {x:o.x,y:o.y};
    return {s,o,g,base,orig};
  }).filter(Boolean);
  let moved = false;
  const place = (dx, dy) => items.forEach(it => {
    if(it.s.kind==='wall'){ it.o.x1=it.orig.x1+dx; it.o.y1=it.orig.y1+dy; it.o.x2=it.orig.x2+dx; it.o.y2=it.orig.y2+dy; }
    else { it.o.x=it.orig.x+dx; it.o.y=it.orig.y+dy; }
  });
  function mv(ev){
    if(pinching) return;
    const p = toSvg(ev); let dx=p.x-start.x, dy=p.y-start.y; moved = true; hideCtxBar();
    items.forEach(it => { if(it.g) it.g.setAttribute('transform', `translate(${dx} ${dy}) ${it.base}`); });
    place(dx, dy); dragSync();
  }
  function up(ev){
    window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up);
    if(!moved){ render(); return; }
    const p = toSvg(ev); let dx = snap(p.x-start.x) , dy = snap(p.y-start.y);
    if(!state.snap){ dx = Math.round(p.x-start.x); dy = Math.round(p.y-start.y); }
    else { dx = Math.round((p.x-start.x)/state.grid)*state.grid; dy = Math.round((p.y-start.y)/state.grid)*state.grid; }
    place(dx, dy);
    if(items.length===1 && items[0].s.kind==='furniture') snapToWalls(items[0].o);
    commit(prev); render();
  }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}

// 家具邊緣吸附牆內面（用 wallDisp 後的牆位＝外牆已外推，內面對齊房界）
function snapToWalls(f){
  const TH = 8; const horiz = (f.rot%180===0);
  const fw = horiz ? f.w : f.d, fd = horiz ? f.d : f.w;       // 視覺寬高
  const L=f.x+(f.w-fw)/2, R=L+fw, T=f.y+(f.d-fd)/2, B=T+fd;   // 視覺外框
  let dx=0, dy=0;
  state.walls.forEach(w => {
    const d = wallDisp(w), h = d.t/2;
    if(d.x1===d.x2){ // 垂直牆
      const wx=d.x1, y1=Math.min(d.y1,d.y2), y2=Math.max(d.y1,d.y2);
      if(B>y1 && T<y2){
        if(Math.abs(L-(wx+h))<TH) dx = (wx+h)-L;
        else if(Math.abs(R-(wx-h))<TH) dx = (wx-h)-R;
      }
    } else if(d.y1===d.y2){ // 水平牆
      const wy=d.y1, x1=Math.min(d.x1,d.x2), x2=Math.max(d.x1,d.x2);
      if(R>x1 && L<x2){
        if(Math.abs(T-(wy+h))<TH) dy = (wy+h)-T;
        else if(Math.abs(B-(wy-h))<TH) dy = (wy-h)-B;
      }
    }
  });
  f.x += dx; f.y += dy;
}

/* ---------- 四角縮放（支援旋轉角） ---------- */
function cornerWorld(o,cn){
  const off = {tl:[-o.w/2,-o.d/2], tr:[o.w/2,-o.d/2], br:[o.w/2,o.d/2], bl:[-o.w/2,o.d/2]}[cn];
  const c = center(o); const v = rot2(off[0],off[1],o.rot); return {x:c.x+v.x, y:c.y+v.y};
}
function startCornerResize(e, o, cn){
  const prev = snapshot();
  const opp = {tl:'br', tr:'bl', br:'tl', bl:'tr'}[cn];
  const fixed = cornerWorld(o, opp);
  function mv(ev){
    const p = toSvg(ev);
    const loc = rot2(p.x-fixed.x, p.y-fixed.y, -o.rot);
    let nw = Math.max(10, Math.abs(loc.x)), nd = Math.max(10, Math.abs(loc.y));
    if(state.snap){ nw = Math.max(state.grid, Math.round(nw/state.grid)*state.grid); nd = Math.max(state.grid, Math.round(nd/state.grid)*state.grid); }
    else { nw = Math.round(nw); nd = Math.round(nd); }
    o.w = nw; o.d = nd;
    const off = {tl:[-nw/2,-nd/2], tr:[nw/2,-nd/2], br:[nw/2,nd/2], bl:[-nw/2,nd/2]}[opp];
    const rv = rot2(off[0],off[1],o.rot);
    o.x = (fixed.x-rv.x) - nw/2; o.y = (fixed.y-rv.y) - nd/2;
    render();
  }
  function up(){ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); commit(prev); render(); }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}
function startRotate(e, o){
  const prev = snapshot(); const c = center(o);
  function mv(ev){
    const p = toSvg(ev);
    let ang = Math.atan2(p.y-c.y, p.x-c.x)*180/Math.PI + 90;   // 控制點在上方
    if(!ev.shiftKey) ang = Math.round(ang/15)*15;
    o.rot = ((ang%360)+360)%360; render();
  }
  function up(){ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); commit(prev); render(); }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}

/* ---------- 牆：畫 / 端點拖曳 ---------- */
/* 連續畫牆：點起點 → 每點一下接一道牆；點回起點自動封閉；同一點點兩下／Esc／右鍵結束。
   也可按住拖曳畫一段（觸控好用），放開後從終點繼續。預設鎖水平／垂直，Shift 自由角度。 */
let wallDraft = null;             // {a:目前起點, first:這串第一點, el:預覽 <g>}
function wallPoint(ev, a){
  const p = {x:snap(toSvg(ev).x), y:snap(toSvg(ev).y)};
  if(a && !ev.shiftKey){ if(Math.abs(p.x-a.x) < Math.abs(p.y-a.y)) p.x = a.x; else p.y = a.y; }
  return p;
}
function drawWallPreview(ev){
  if(!wallDraft) return;
  const a = wallDraft.a, f = wallDraft.first, b = ev ? wallPoint(ev, a) : a;
  const len = Math.round(Math.hypot(b.x-a.x, b.y-a.y));
  wallDraft.el.innerHTML = `<circle cx="${f.x}" cy="${f.y}" r="${H_CM*1.2}" fill="none" stroke="var(--canvas-accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>`
    + `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="var(--canvas-accent)" stroke-width="${state.grid}" stroke-linecap="round" stroke-dasharray="14 8" opacity="0.7"/>`
    + (len ? liveLabel((a.x+b.x)/2, (a.y+b.y)/2 - pxCm(12), `${len} cm`) : '');
}
function endWallDraft(){ if(!wallDraft) return; wallDraft.el.remove(); wallDraft = null; }
function addWallTo(b){
  const a = wallDraft.a;
  if(Math.hypot(b.x-a.x, b.y-a.y) < Math.max(5, pxCm(6))){ endWallDraft(); render(); return; }    // 同一點再點一次 = 結束
  const prev = snapshot(); state.walls.push({id:uid(), x1:a.x, y1:a.y, x2:b.x, y2:b.y, t:WALL_THICK}); commit(prev);
  if(b.x===wallDraft.first.x && b.y===wallDraft.first.y){ endWallDraft(); showToast('已封閉成房間'); }
  else wallDraft.a = b;
  render();
}
function startWallDraw(e){
  e.preventDefault();
  if(!e.isPrimary || pinching) return;              // 雙指縮放的第二指不算點牆
  if(e.button===2){ endWallDraft(); render(); return; }
  if(!wallDraft){ const a = wallPoint(e); wallDraft = {a, first:a, el:document.createElementNS(NS,'g')}; svg.appendChild(wallDraft.el); }
  else addWallTo(wallPoint(e, wallDraft.a));
  drawWallPreview(e);
  const down = toSvg(e);
  const id = e.pointerId;
  function up(ev){
    if(ev.pointerId !== id) return;
    window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    if(ev.type==='pointercancel' || pinching) return;
    const p = toSvg(ev);   // 按住拖過一段距離 → 放開點也算一下
    if(wallDraft && Math.hypot(p.x-down.x, p.y-down.y) > pxCm(8)) addWallTo(wallPoint(ev, wallDraft.a));
  }
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
function pushRoomWalls(x1, y1, x2, y2){
  const ws = [{x1,y1,x2,y2:y1}, {x1:x2,y1,x2,y2}, {x1,y1:y2,x2,y2}, {x1,y1,x2:x1,y2}]   // 上右下左
    .map(w => Object.assign({id:uid(), t:WALL_THICK}, w));
  state.walls.push(...ws); return ws;
}
/* 畫房間：拖一個方框，一次生成四面外牆 */
function startRoomDraw(e){
  e.preventDefault();
  const a = {x:snap(toSvg(e).x), y:snap(toSvg(e).y)};
  const g = document.createElementNS(NS,'g');
  svg.appendChild(g);
  const box = b => ({x:Math.min(a.x,b.x), y:Math.min(a.y,b.y), w:Math.abs(b.x-a.x), h:Math.abs(b.y-a.y)});
  function mv(ev){ const bx = box({x:snap(toSvg(ev).x), y:snap(toSvg(ev).y)});
    g.innerHTML = `<rect x="${bx.x}" y="${bx.y}" width="${bx.w}" height="${bx.h}" fill="var(--canvas-accent)" fill-opacity=".06" stroke="var(--canvas-accent)" stroke-width="${state.grid}" stroke-linejoin="round" stroke-dasharray="14 8" opacity="0.75"/>`
      + liveLabel(bx.x+bx.w/2, bx.y+bx.h/2, `${bx.w} × ${bx.h} cm`); }
  function up(ev){
    window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); g.remove();
    const bx = box({x:snap(toSvg(ev).x), y:snap(toSvg(ev).y)});
    if(bx.w >= state.grid && bx.h >= state.grid){
      const prev = snapshot(); pushRoomWalls(bx.x, bx.y, bx.x+bx.w, bx.y+bx.h);
      commit(prev); render(); showToast('已建立房間（四面牆）');
    } else render();
  }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}
/* 輸入長寬建房間：空白格局 → 房屋尺寸就是這間；已有牆 → 放在畫面中央，選取四面牆方便直接拖去定位 */
async function addRoomByForm(){
  const r = await askForm('輸入房間尺寸', [
    {id:'w', label:'寬', type:'number', value:400, min:50, step:10, suffix:'cm'},
    {id:'d', label:'深', type:'number', value:300, min:50, step:10, suffix:'cm'},
  ]);
  if(!r) return;
  const w = Math.round(+r.w), h = Math.round(+r.d);
  if(!(w>=50 && h>=50 && w<=3000 && h<=3000)){ showToast('尺寸需在 50～3000 cm'); return; }
  const prev = snapshot(); let ws;
  if(!state.walls.length && !state.furniture.length && !state.texts.length && !state.bg){   // 全空才用房間尺寸取代房屋尺寸
    state.area.w = w; state.area.h = h; ws = pushRoomWalls(0, 0, w, h); fitView(); syncInputs();
  } else {
    const x = Math.max(0, snap(view.x+view.w/2-w/2)), y = Math.max(0, snap(view.y+view.h/2-h/2));
    state.area.w = Math.max(state.area.w, x+w); state.area.h = Math.max(state.area.h, y+h); syncInputs();
    ws = pushRoomWalls(x, y, x+w, y+h);
  }
  setSel(ws.map(o => ({kind:'wall', id:o.id}))); setMode('select');
  commit(prev); render(); showToast(`已建立 ${w}×${h} 房間`);
}
function startWallEnd(e, w, end){
  const prev = snapshot();
  function mv(ev){ const p={x:snap(toSvg(ev).x),y:snap(toSvg(ev).y)};
    if(end==='1'){ w.x1=p.x; w.y1=p.y; } else { w.x2=p.x; w.y2=p.y; } render(); }
  function up(){ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); commit(prev); render(); }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
}

/* ---------- 新增 / 編輯動作 ---------- */
function addFurniture(type, cx, cy){
  const t = typeInfo(type); const prev = snapshot();
  const f = { id:uid(), type, x:snap(cx-t.w/2), y:snap(cy-t.d/2), w:t.w, d:t.d, rot:0, label:'' };
  if(type==='門') f.swing = 0;
  state.furniture.push(f); setSel([{kind:'furniture',id:f.id}]); commit(prev); render();
}
function addText(){
  const prev = snapshot();
  const t = { id:uid(), x:Math.round(view.x+view.w/2), y:Math.round(view.y+view.h/2), t:'文字', size:Math.max(12, Math.round(state.area.w/40)) };
  state.texts.push(t); setSel([{kind:'text',id:t.id}]); commit(prev); setMode('select'); render();
}
function deleteSel(){
  if(!selected.length) return; const prev = snapshot();
  selected.forEach(s => { const arr = s.kind==='furniture'?state.furniture:s.kind==='wall'?state.walls:state.texts;
    const o = arr.find(x=>x.id===s.id); if(o) arr.splice(arr.indexOf(o),1); });
  clearSel(); commit(prev); render();
}
function duplicateSel(){
  if(!selected.length) return; const prev=snapshot(); const g=state.grid; const ns=[];
  selObjs().forEach((src,i) => { const k=selected[i].kind; const o=JSON.parse(JSON.stringify(src)); o.id=uid();
    if(k==='wall'){ o.x1+=g;o.y1+=g;o.x2+=g;o.y2+=g; state.walls.push(o); }
    else { o.x+=g;o.y+=g; (k==='furniture'?state.furniture:state.texts).push(o); }
    ns.push({kind:k,id:o.id}); });
  setSel(ns); commit(prev); render();
}
function copySel(){ if(!selected.length) return; clip = selObjs().map((o,i)=>({kind:selected[i].kind, o:JSON.parse(JSON.stringify(o))})); showToast(`已複製 ${clip.length} 個`); }
function pasteClip(){
  if(!clip || !clip.length) return; const prev=snapshot(); const g=state.grid; const ns=[];
  clip.forEach(it => { const o=JSON.parse(JSON.stringify(it.o)); o.id=uid();
    if(it.kind==='wall'){ o.x1+=g;o.y1+=g;o.x2+=g;o.y2+=g; state.walls.push(o); }
    else { o.x+=g;o.y+=g; (it.kind==='furniture'?state.furniture:state.texts).push(o); }
    ns.push({kind:it.kind,id:o.id}); });
  setSel(ns); commit(prev); render();
}
function selectAll(){ setSel([...state.furniture.map(f=>({kind:'furniture',id:f.id})), ...state.walls.map(w=>({kind:'wall',id:w.id})), ...state.texts.map(t=>({kind:'text',id:t.id}))]); render(); }
function setColor(c){ const s=single(); if(!s||s.kind!=='furniture') return; const p=snapshot(); if(c) s.o.color=c; else delete s.o.color; commit(p); render(); }
function deleteCustomType(n){ const p=snapshot(); state.customTypes=state.customTypes.filter(c=>c.n!==n); commit(p); renderCatalog(); }
function rotateSel(){ const s=single(); if(!s||s.kind!=='furniture') return; const p=snapshot(); s.o.rot=(s.o.rot+90)%360; commit(p); render(); }
function cycleDoor(){ const s=single(); if(!s||s.kind!=='furniture'||!isDoor(s.o)) return; const p=snapshot(); s.o.swing=((s.o.swing||0)+1)%4; commit(p); render(); }
function setWallLen(o, v){         // 起點不動，終點沿原方向伸縮
  const len = Math.hypot(o.x2-o.x1, o.y2-o.y1), n = Math.max(10, Math.min(3000, Math.round(+v)));
  if(!len || !n){ render(); return; }
  const p = snapshot(), k = n/len;
  o.x2 = Math.round(o.x1+(o.x2-o.x1)*k); o.y2 = Math.round(o.y1+(o.y2-o.y1)*k); commit(p); render();
}
/* 選取浮動工具列：貼在選取物上方（放不下改下方），拖曳中隱藏、放開重新定位 */
function hideCtxBar(){ const b = $('ctxBar'); if(b) b.hidden = true; }
function placeCtxBar(){
  const bar = $('ctxBar'); if(!bar) return;
  if(!selected.length || mode!=='select'){ bar.hidden = true; return; }
  const s = single();
  const btn = (act, icon, label) => `<button type="button" data-act="${act}" title="${label}" aria-label="${label}"><span class="msr">${icon}</span></button>`;
  let h = selected.length > 1 ? `<span class="cnt">${selected.length} 個</span>` : '';
  if(s && s.kind==='wall') h += `<label class="len"><input type="number" id="ctxLen" value="${Math.round(Math.hypot(s.o.x2-s.o.x1, s.o.y2-s.o.y1))}" min="10" max="3000" step="5" aria-label="牆長度"><em>cm</em></label>`;
  if(s && s.kind==='furniture') h += btn('rot', 'rotate_right', '旋轉 90°（R）');
  if(s && s.kind==='furniture' && isDoor(s.o)) h += btn('door', 'door_open', '換開門方向');
  h += btn('dup', 'content_copy', '再製（Ctrl+D）') + btn('del', 'delete', '刪除（Delete）');
  bar.innerHTML = h;
  const acts = {rot:rotateSel, door:cycleDoor, dup:duplicateSel, del:deleteSel};
  bar.querySelectorAll('[data-act]').forEach(b => b.onclick = acts[b.dataset.act]);
  if(s && s.kind==='wall') $('ctxLen').onchange = e => setWallLen(s.o, e.target.value);
  positionCtxBar();
}
function positionCtxBar(){             // 縮放／平移只重新定位，不重建（避免打到一半的長度被清掉）
  const bar = $('ctxBar'); if(!bar || !selected.length || mode!=='select') return;
  let L=1e9, T=1e9, R=-1e9, B=-1e9;
  selected.forEach(x => { const el = svg.querySelector(`g[data-id="${x.id}"]`); if(!el) return;
    const r = el.getBoundingClientRect(); L=Math.min(L,r.left); T=Math.min(T,r.top); R=Math.max(R,r.right); B=Math.max(B,r.bottom); });
  if(L > R){ bar.hidden = true; return; }
  bar.hidden = false;
  const wrap = bar.parentElement.getBoundingClientRect(), bw = bar.offsetWidth, bh = bar.offsetHeight;
  let x = (L+R)/2 - wrap.left - bw/2, y = T - wrap.top - bh - 10;
  if(y < 8) y = B - wrap.top + 10;
  if(y + bh > wrap.height - 60) y = 8;   // 上下都放不下 → 釘在頂端，不壓到底部縮放列
  bar.style.left = Math.max(8, Math.min(wrap.width-bw-8, x)) + 'px';
  bar.style.top  = Math.max(8, Math.min(wrap.height-bh-8, y)) + 'px';
}
function nudge(dx,dy){
  if(!selected.length) return; const p=snapshot();
  selObjs().forEach((o,i) => { const k=selected[i].kind;
    if(k==='wall'){ o.x1+=dx; o.y1+=dy; o.x2+=dx; o.y2+=dy; } else { o.x+=dx; o.y+=dy; } });
  commit(p); render();
}

/* ---------- 左側編輯面板 ---------- */
// 即時編輯文字時只換畫布上那個 text 節點，不重繪整面板（避免輸入框重建→游標跳尾）
function liveEditText(sel, str){ const el=svg.querySelector(sel); if(el) el.textContent=str; $('btnUndo').setAttribute('aria-disabled', false); save(); }
function beginEdit(){ editPrev=snapshot(); }   // 每次 focus 都重抓：上次點進來沒改字時不會觸發 change，舊基準會殘留
function endEdit(){ if(editPrev!==null){ commit(editPrev); editPrev=null; render(); } }
function renderEditor(){
  const box = $('editor');
  if(!selected.length){ box.innerHTML = '<p class="hint">點選畫布上的家具／牆／文字來編輯。</p>'; return; }
  if(selected.length > 1){
    box.innerHTML = `<div class="selrow"><span class="seltitle">已選 ${selected.length} 個物件</span></div>
      <div class="selrow"><span class="hint">拖曳任一可一起移動</span></div>
      <div class="selrow"><button class="del" id="edDel">刪除全部</button></div>`;
    $('edDel').onclick = deleteSel; return;
  }
  const {kind, o} = single();
  if(kind==='wall'){
    const len = Math.round(Math.hypot(o.x2-o.x1,o.y2-o.y1));
    box.innerHTML = `<div class="selrow"><span class="seltitle">牆</span><span class="hint">厚 ${state.grid} cm</span></div>
      <div class="selrow"><label>長度 <input type="number" id="edLen" value="${len}" min="10" max="3000" step="5"> cm</label></div>
      <div class="selrow"><span class="hint">改長度時起點不動，從另一端伸縮。厚度＝格線，家具會自動貼齊。</span></div>
      <div class="selrow"><button class="del" id="edDel">刪除</button></div>`;
    $('edLen').onchange = e => setWallLen(o, e.target.value);
    $('edDel').onclick = deleteSel; return;
  }
  if(kind==='text'){
    box.innerHTML = `<div class="selrow"><span class="seltitle">文字</span></div>
      <div class="selrow"><input type="text" id="edTxt" value="${esc(o.t)}" placeholder="輸入文字"></div>
      <div class="selrow"><label>字級 <input type="number" id="edSize" value="${o.size}" min="6" max="200" step="2"> cm</label></div>
      <div class="selrow"><button class="del" id="edDel">刪除</button></div>`;
    $('edTxt').onfocus  = beginEdit;
    $('edTxt').oninput  = e => { o.t=e.target.value; liveEditText(`g.txt[data-id="${o.id}"] text`, o.t); };
    $('edTxt').onchange = endEdit;
    $('edSize').onchange= e => { const p=snapshot(); o.size=Math.max(6,+e.target.value||12); commit(p); render(); };
    $('edDel').onclick  = deleteSel; return;
  }
  // furniture
  const doorBtn = isDoor(o) ? `<div class="selrow"><button id="edDoor">開門方向（${(o.swing||0)+1}/4）</button></div>` : '';
  box.innerHTML = `<div class="selrow"><span class="seltitle">${esc(o.type)}</span><span class="hint">${o.w}×${o.d} cm・${Math.round(o.rot)}°</span></div>
    <div class="selrow"><label>寬 <input type="number" id="edW" value="${o.w}" min="10" max="3000" step="5"></label>
      <label>深 <input type="number" id="edD" value="${o.d}" min="10" max="3000" step="5"></label></div>
    <div class="selrow"><input type="text" id="edLbl" value="${esc(o.label)}" placeholder="自訂標籤（留空顯示名稱）"></div>
    <div class="selrow swatches">${FCOLORS.map(c=>`<button class="sw" data-c="${c}" title="${c}" style="background:${c}"></button>`).join('')}<button class="sw reset" data-c="" title="預設色">↺</button></div>
    <div class="selrow"><button id="edRot">旋轉 90°</button></div>
    ${doorBtn}
    <div class="selrow"><button class="del" id="edDel">刪除</button></div>`;
  $('edW').onchange  = e => { const p=snapshot(); o.w=Math.max(10,+e.target.value||10); commit(p); render(); };
  $('edD').onchange  = e => { const p=snapshot(); o.d=Math.max(10,+e.target.value||10); commit(p); render(); };
  $('edLbl').onfocus = beginEdit;
  $('edLbl').oninput = e => { o.label=e.target.value; liveEditText(`g.furn[data-id="${o.id}"] text`, o.label||o.type); };
  $('edLbl').onchange = endEdit;
  $('edRot').onclick = rotateSel;
  if(isDoor(o)) $('edDoor').onclick = cycleDoor;
  box.querySelectorAll('.sw').forEach(b => b.onclick = () => setColor(b.dataset.c));
  $('edDel').onclick = deleteSel;
}

/* ---------- 目錄（內建 + 自訂） ---------- */
function renderCatalog(){
  const box = $('catalog');
  const custom = state.customTypes.length
    ? `<div class="cat-group"><p class="cat-title">自訂</p><div class="cat-items">${state.customTypes.map(c =>
        `<div class="furn-chip" data-type="${esc(c.n)}" tabindex="0" role="button" aria-label="加入 ${esc(c.n)}"><button class="chipx" data-del="${esc(c.n)}" title="刪除" aria-label="刪除">×</button><div class="swatch" style="background:${CUSTOM_COLOR}"></div><span class="nm">${esc(c.n)}</span><span class="dim">${c.w}×${c.d}</span></div>`).join('')}</div></div>`
    : '';
  box.innerHTML = CATALOG.map(g => `<div class="cat-group"><p class="cat-title">${g.cat}</p>
    <div class="cat-items">${g.items.map(([n,w,d]) =>
      `<div class="furn-chip" data-type="${n}" tabindex="0" role="button" aria-label="加入 ${n}"><div class="swatch" style="background:${g.color}"></div><span class="nm">${n}</span><span class="dim">${w}×${d}</span></div>`).join('')}</div></div>`).join('')
    + custom
    + `<p class="hint" id="catNone" hidden>找不到符合的家具，可用下方「自訂家具」新增。</p>`
    + `<button class="toolwide" id="addCustom"><span class="msr">add</span><span>自訂家具</span></button>`;
  box.querySelectorAll('.furn-chip').forEach(chip => {
    chip.addEventListener('pointerdown', e => startPaletteDrag(e, chip));
    chip.addEventListener('keydown', e => { if(e.key==='Enter'||e.key===' '){ e.preventDefault(); addFurniture(chip.dataset.type, state.area.w/2, state.area.h/2); showToast('已加入 '+chip.dataset.type); } });
  });
  box.querySelectorAll('.chipx').forEach(b => { b.addEventListener('pointerdown', e => e.stopPropagation()); b.addEventListener('click', e => { e.stopPropagation(); deleteCustomType(b.dataset.del); }); });
  $('addCustom').onclick = addCustomType;
  filterCatalog();
}
function filterCatalog(){              // 名稱或分類含關鍵字就顯示；整組沒命中就收起
  const q = ($('catSearch') ? $('catSearch').value : '').trim();
  $('catalog').querySelectorAll('.cat-group').forEach(g => {
    const inCat = g.querySelector('.cat-title').textContent.includes(q); let any = false;
    g.querySelectorAll('.furn-chip').forEach(c => { const hit = !q || inCat || c.dataset.type.includes(q); c.hidden = !hit; any = any || hit; });
    g.hidden = !any;
  });
  $('catNone').hidden = !![...$('catalog').querySelectorAll('.cat-group')].some(g => !g.hidden);
}
async function addCustomType(){
  const r = await askForm('自訂家具', [
    {id:'n', label:'名稱', placeholder:'例如：書櫃'},
    {id:'w', label:'寬', type:'number', value:60, min:1, step:5, suffix:'cm'},
    {id:'d', label:'深', type:'number', value:60, min:1, step:5, suffix:'cm'},
  ]);
  if(!r) return;
  const n = (r.n||'').trim(); const w = parseInt(r.w,10), d = parseInt(r.d,10);
  if(!n){ showToast('請輸入名稱'); return; }
  if(!(w>0) || !(d>0)){ showToast('尺寸需為正整數'); return; }
  const prev = snapshot();
  state.customTypes = state.customTypes.filter(c => c.n !== n);
  state.customTypes.push({n, w, d}); commit(prev); renderCatalog(); showToast('已新增自訂家具');
}
function startPaletteDrag(e, chip){
  e.preventDefault();
  const type = chip.dataset.type;
  const ghost = chip.cloneNode(true); ghost.className = 'furn-chip drag-ghost'; document.body.appendChild(ghost);
  const place = (x,y) => { ghost.style.left=x+'px'; ghost.style.top=y+'px'; };
  place(e.clientX, e.clientY);
  function mv(ev){ place(ev.clientX, ev.clientY); }
  function up(ev){
    window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); window.removeEventListener('pointercancel',up); ghost.remove();
    if(ev.type==='pointercancel') return;   // 手機上變成捲動清單
    const r = svg.getBoundingClientRect();
    // 沒拖動＝點一下：與 Enter 相同，加到格局中央
    if(Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY) < 6){ const c = (viewMode!=='2d' && window.View3D && View3D.spot()) || {x:state.area.w/2, y:state.area.h/2};   // 3D 時放在人偶面前／畫面中心
      addFurniture(type, c.x, c.y); showToast('已加入 '+type); }
    else if(ev.clientX>=r.left && ev.clientX<=r.right && ev.clientY>=r.top && ev.clientY<=r.bottom){ const p=toSvg(ev); addFurniture(type, p.x, p.y); }
  }
  window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up); window.addEventListener('pointercancel',up);
}

/* ---------- 分頁 ---------- */
function renderTabs(){
  const bar = $('tabbar');
  const xIcon = '<span class="msr">close</span>';
  bar.innerHTML = doc.tabs.map((L,i) =>
    `<div class="tab ${i===doc.active?'active':''}" data-i="${i}"><span class="tabname" tabindex="0" role="tab" aria-selected="${i===doc.active}" title="雙擊可重新命名">${esc(L.name)}</span>${doc.tabs.length>1?`<button class="tabx" data-del="${i}" title="刪除分頁" aria-label="刪除分頁">${xIcon}</button>`:''}</div>`).join('')
    + `<button class="tabbtn" id="tabAdd" title="新增空白分頁" aria-label="新增分頁"><span class="msr">add</span></button>`
    + `<button class="tabbtn" id="tabDup" title="複製目前分頁"><span class="msr">content_copy</span>複製</button>`;
  bar.querySelectorAll('.tab').forEach(t => {
    t.querySelector('.tabname').addEventListener('click', () => switchTab(+t.dataset.i));
    t.querySelector('.tabname').addEventListener('dblclick', () => renameTab(+t.dataset.i));
    t.querySelector('.tabname').addEventListener('keydown', e => { if(e.key==='Enter'||e.key===' '){ e.preventDefault(); switchTab(+t.dataset.i); } });
    const x = t.querySelector('.tabx'); if(x) x.addEventListener('click', ev => { ev.stopPropagation(); delTab(+x.dataset.del); });
  });
  $('tabAdd').onclick = addTab;
  $('tabDup').onclick = dupTab;
}
function switchTab(i){ if(i===doc.active) return; setActive(i); clearSel(); fitView(); render(); renderTabs(); renderCatalog(); syncInputs(); save(); }
function addTab(){ const prev=snapshot(); doc.tabs.push(blankLayout('格局 '+(doc.tabs.length+1))); setActive(doc.tabs.length-1); clearSel(); fitView(); commit(prev); render(); renderTabs(); renderCatalog(); syncInputs(); }
function dupTab(){
  const prev=snapshot(); const copy = JSON.parse(JSON.stringify(state)); copy.name = state.name + ' 複本';
  doc.tabs.splice(doc.active+1, 0, copy); setActive(doc.active+1); fixIds();   // 重編 id 避免衝突
  clearSel(); fitView(); commit(prev); render(); renderTabs(); renderCatalog(); syncInputs();
}
async function renameTab(i){ const r=await askForm('分頁名稱',[{id:'name',label:'名稱',value:doc.tabs[i].name}]); if(!r) return; const n=(r.name||'').trim(); if(!n) return; const p=snapshot(); doc.tabs[i].name=n; commit(p); renderTabs(); }
function delTab(i){ if(doc.tabs.length<=1) return; if(!confirm(`刪除分頁「${doc.tabs[i].name}」？`)) return;
  const prev=snapshot(); doc.tabs.splice(i,1); setActive(Math.max(0, doc.active>=i?doc.active-1:doc.active));
  clearSel(); fitView(); commit(prev); render(); renderTabs(); renderCatalog(); syncInputs(); }

/* ---------- 模式 ---------- */
function setMode(m){
  if(m !== 'wall') endWallDraft();
  mode = m;
  ['Select','Pan','Room','Wall','Measure'].forEach(x => { const b=$('mode'+x); if(b) b.setAttribute('aria-pressed', String(mode===x.toLowerCase())); });  const hint = $('modeHint');
  hint.classList.toggle('act', m==='room');
  if(m==='room'){
    hint.innerHTML = '拖一個方框生成四面牆，或 <button type="button" id="roomForm">輸入長寬</button>';
    $('roomForm').onclick = addRoomByForm;
  } else hint.textContent = m==='wall' ? '點一下起點，再點下一點連續畫牆；點回起點自動封閉，Esc 結束。Shift 可畫斜牆。'
    : m==='pan' ? '拖曳畫布平移；滾輪縮放。'
    : m==='measure' ? '拖一條線量距離（cm）；Esc 清除。'
    : m==='calibrate' ? '在底圖上沿已知長度拖一條線，放開後輸入實際公分。'
    : '拖曳家具移動；拖空白處框選多個；Shift 點擊加選。';
  render();
}

/* ---------- 深淺色 ---------- */
const THEME_LS = 'roomplanner_theme';
function applyTheme(dark){
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const b = $('btnTheme'); if(b){ b.querySelector('.msr').textContent = dark ? 'light_mode' : 'dark_mode'; b.querySelector('.lbl').textContent = dark ? '淺色模式' : '深色模式'; }
  syncThemeColor();
}
function syncThemeColor(){
  const m = document.querySelector('meta[name=theme-color]');
  if(m) m.content = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#FFFFFF';
}
function initTheme(){
  const saved = localStorage.getItem(THEME_LS);
  const dark = saved ? saved==='dark' : matchMedia('(prefers-color-scheme:dark)').matches;
  applyTheme(dark);
}
function toggleTheme(){
  const dark = document.documentElement.dataset.theme !== 'dark';
  applyTheme(dark); localStorage.setItem(THEME_LS, dark ? 'dark' : 'light');
}
/* 配色（candy／rose／tiffany／lemon），值與收工共用；head 內已先套用避免閃色 */
const PALETTE_LS = 'roomplanner_palette';
function applyPalette(p){
  document.documentElement.dataset.palette = p;
  document.querySelectorAll('[data-pal]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.pal===p)));
  syncThemeColor();
}
/* 右側檢視面板分頁：sel／furn／house */
function showInsp(k){
  document.querySelectorAll('.itabs [data-insp]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.insp===k)));
  document.querySelectorAll('.ipane').forEach(p => p.hidden = p.dataset.pane!==k);
}

/* ---------- 存檔 / 讀取 / 輸出 ---------- */
function buildStandaloneSvg(forCanvas){
  const _sel = selected; selected = [];   // 不畫選取高亮/控制點
  const inner = innerSvg(); selected = _sel;
  const {w,h} = state.area, M = marginCm(), vw = w+2*M, vh = h+2*M;
  const size = forCanvas ? `width="${Math.round(vw*1.6)}" height="${Math.round(vh*1.6)}"` : 'width="100%" height="auto"';
  return `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="${-M} ${-M} ${vw} ${vh}"><rect x="${-M}" y="${-M}" width="${vw}" height="${vh}" fill="#ffffff"/>${inner}</svg>`;
}
function viewerHTML(){
  const blocks = doc.tabs.map((L,i) => {
    const _a = state; state = L;          // 暫切 state 讓片段函式用對的 layout
    const _sel = selected; selected = [];
    const inner = innerSvg(); selected = _sel; state = _a;
    const _g=state; state=L; const M=marginCm(); state=_g; const vw=L.area.w+2*M, vh=L.area.h+2*M;
    return `<section><h2>${esc(L.name)}（${L.area.w}×${L.area.h} cm ・ ${(L.area.w*L.area.h/PYEONG_CM2).toFixed(1)} 坪）</h2>
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="${-M} ${-M} ${vw} ${vh}"><rect x="${-M}" y="${-M}" width="${vw}" height="${vh}" fill="#fff"/>${inner}</svg></section>`;
  }).join('');
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>房屋家具配置</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>body{margin:0;background:#f1f5f9;font-family:"Noto Sans TC",system-ui,sans-serif}
.wrap{max-width:1000px;margin:0 auto;padding:18px}h1{font-size:18px}h2{font-size:14px;color:#334155;margin:18px 0 6px}
svg{width:100%;height:auto;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 4px 20px rgba(15,23,42,.06)}
.tip{font-size:12px;color:#64748b}</style></head>
<body><div class="wrap"><h1>🏠 房屋家具配置</h1>${blocks}
<p class="tip">此檔由「房屋家具配置工具」產生，可拖回工具讀取續編。</p></div>
<script type="application/json" id="floorplan-data">${snapshot().replace(/</g,'\\u003c')}</script></body></html>`;
}
function download(filename, text, mime){
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text],{type:mime})); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
}
function saveFile(){ download('房屋配置.html', viewerHTML(), 'text/html'); showToast('已存檔（自含 HTML，含所有分頁）'); }
function loadFromText(txt){
  let o = null;
  try{ o = JSON.parse(txt); }catch(e){
    const m = txt.match(/<script[^>]*id=["']floorplan-data["'][^>]*>([\s\S]*?)<\/script>/i);
    if(m){ try{ o = JSON.parse(m[1]); }catch(_){} }
  }
  if(!o){ showToast('檔案格式不符'); return; }
  if(!o.tabs){ o = migrate(o); }                       // 舊 v1 單一格局 → 包成分頁
  o = cleanDoc(o);
  if(o){ const prev = snapshot(); applyDoc(o, true); commit(prev); showToast('已讀取；按復原可回到原本的格局'); }
  else showToast('檔案格式不符');
}
/* 外來資料（分享連結／讀檔／暫存）一律重建成已知欄位：數字轉數字、id 與顏色驗格式。
   畫面用 innerHTML 組字串，不清理的話別人給的連結可以夾帶程式碼；grid 為 0 也會讓格線無限迴圈。 */
function cleanDoc(o){
  if(!o || !Array.isArray(o.tabs)) return null;
  const num = (v, def, lo=-1e5, hi=1e5) => { const n = v==null || v==='' ? NaN : +v; return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
  const str = (v, def='') => typeof v==='string' ? v : def;
  const list = v => (Array.isArray(v) ? v : []).filter(x => x && typeof x==='object');
  let n = 0; const id = v => /^[\w-]+$/.test(v) ? String(v) : 'z'+(++n);
  const tabs = list(o.tabs).filter(L => L.area).map((L,i) => {
    const r = { name:str(L.name, '格局 '+(i+1)), date:str(L.date, todayStr()),
      area:{w:num(L.area.w,600,100,3000), h:num(L.area.h,500,100,3000)}, grid:num(L.grid,10,1,100), snap:L.snap!==false,
      walls:list(L.walls).map(w => ({id:id(w.id), x1:num(w.x1,0), y1:num(w.y1,0), x2:num(w.x2,0), y2:num(w.y2,0), t:num(w.t,WALL_THICK)})),
      furniture:list(L.furniture).map(f => { const g = {id:id(f.id), type:str(f.type,'家具'), x:num(f.x,0), y:num(f.y,0), w:num(f.w,60,1,3000), d:num(f.d,60,1,3000), rot:num(f.rot,0), label:str(f.label)};
        if(f.swing!=null) g.swing = num(f.swing,0,0,3);
        if(/^#[0-9a-f]{3,8}$/i.test(f.color)) g.color = f.color;
        return g; }),
      texts:list(L.texts).map(t => ({id:id(t.id), x:num(t.x,0), y:num(t.y,0), t:str(t.t), size:num(t.size,20,1,500)})),
      customTypes:list(L.customTypes).filter(c => typeof c.n==='string').map(c => ({n:c.n, w:num(c.w,60,1,3000), d:num(c.d,60,1,3000)})) };
    const b = L.bg; if(b && /^data:image\//.test(b.src)) r.bg = {src:b.src, x:num(b.x,0), y:num(b.y,0), w:num(b.w,600), h:num(b.h,500), opacity:num(b.opacity,.5,0,1)};
    return r; });
  return tabs.length ? {version:2, active:num(o.active,0,0,tabs.length-1)|0, tabs} : null;
}
/* 分享連結併進自己的暫存：接在後面成新分頁，不覆蓋；同一份已經有了就直接切過去 */
function mergeShared(mine, shared){
  const used = L => L.walls.length || L.furniture.length || L.texts.length || L.bg;
  if(!mine || !mine.tabs.some(used)) return shared;
  const at = shared.tabs.map(L => { const k = JSON.stringify(L); let i = mine.tabs.findIndex(m => JSON.stringify(m)===k);
    if(i<0) i = mine.tabs.push(L)-1; return i; });
  mine.active = at[shared.active]; return mine;
}
function migrate(o){
  const L = blankLayout('格局 1');
  Object.assign(L, {area:o.area||L.area, grid:o.grid||10, snap:o.snap!==false, walls:o.walls||[], furniture:o.furniture||[], texts:o.texts||[], customTypes:o.customTypes||[]});
  return { version:2, active:0, tabs:[L] };
}
/* 3D：第一次按才從 CDN 載 three.js（0.147 仍附 examples/js 版 OrbitControls），平時不拖慢開啟 */
// 已載過就跳過；失敗的標籤移除，重試時才不會疊一堆。CDN 檔案加 SRI，被竄改就拒絕執行
const loadScript = (src, done, sri) => done ? Promise.resolve() : new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = src;
  if(sri){ s.integrity = sri; s.crossOrigin = 'anonymous'; }
  s.onload = ok; s.onerror = () => { s.remove(); no(); }; document.head.appendChild(s);
});
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.147.0/';
/* 3D 直接編輯：選取、復原、吸附全用 2D 同一套，3D 只負責換算座標 */
const edit3D = {
  on: false,   // 預設只檢視，免得轉視角時誤拖家具；回 2D 會重設
  selected: () => selected.filter(s => s.kind==='furniture').map(s => s.id),
  pick(id, add){
    if(!id) clearSel();
    else if(add) toggleSel({kind:'furniture', id});
    else { if(!isSel('furniture', id)) setSel([{kind:'furniture', id}]); showInsp('sel'); }
    render();
  },
  begin(id){ const o = state.furniture.find(f => f.id===id); if(!o) return null;
    const rest = state.furniture.filter(f => f!==o && isSel('furniture', f.id)).map(f => ({f, x:f.x, y:f.y}));   // 多選時整組一起動，和 2D 一致
    return {o, rest, prev:snapshot(), ox:o.x, oy:o.y, moved:false}; },
  move(d, dx, dy){ const r = d.rest.length ? {x:d.ox+dx, y:d.oy+dy} : snapWithGuides(d.o, 'furniture', d.ox+dx, d.oy+dy);
    d.o.x = r.x; d.o.y = r.y; d.rest.forEach(m => { m.f.x = m.x + r.x-d.ox; m.f.y = m.y + r.y-d.oy; }); d.moved = true; render(); },
  end(d){ if(d.moved){ if(!d.rest.length) snapToWalls(d.o); commit(d.prev); } render(); },
  warnings: () => healthList.map(it => {   // 3D 地板要塗紅的範圍（平面座標）
    if(it.box) return it.box;
    const g = it.g; if(!g) return null; const w = 25;   // 縫寬方向取 50 cm 一條帶
    return (g.side==='L'||g.side==='R') ? {L:Math.min(g.x1,g.x2), R:Math.max(g.x1,g.x2), T:g.y1-w, B:g.y1+w}
                                        : {L:g.x1-w, R:g.x1+w, T:Math.min(g.y1,g.y2), B:Math.max(g.y1,g.y2)};
  }).filter(Boolean),
};
let v3dReady = null, viewMode = '2d';   // viewMode：2d／3d／split（view 是 2D 的 viewBox，別混用）
async function setView(v){
  viewMode = v; document.body.dataset.view = v;
  document.querySelectorAll('.viewsw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view===v)));
  const msg = $('v3dMsg'); $('v3d').hidden = v==='2d';
  render();   // 畫布剛從隱藏變可見，重排工具列位置與控制點大小
  if(v==='2d'){ edit3D.on = false; if(window.View3D) View3D.hide(); return; }
  if(!window.View3D){ msg.textContent = '載入 3D…'; msg.hidden = false; }
  try{
    v3dReady = v3dReady || loadScript(THREE_CDN+'build/three.min.js', window.THREE, 'sha384-vV17nr/rMaJqmeZkFUzXLpHdQ+ME5QHKdydaqqN+3Ga39RJlNrTatJxHwGV4ml2C')
      .then(() => loadScript(THREE_CDN+'examples/js/controls/OrbitControls.js', THREE.OrbitControls, 'sha384-I0DMsfimAPIqWT8lF+oA997gRgdUi3jhidoTq3fN0zmn35smXZukD01FLnsPRU9i'))
      .then(() => loadScript('view3d.js?v=24', window.View3D));
    await v3dReady;
  }catch(e){
    v3dReady = null;   // 下次再按重試
    msg.textContent = '3D 需要網路連線才能載入，請連上網路後再試。'; msg.hidden = false; return;
  }
  if(viewMode==='2d') return;   // 載入途中已切回 2D
  try{ View3D.show(state, typeColor, doc.active, edit3D); msg.hidden = true; }
  catch(e){ msg.textContent = '這個瀏覽器無法顯示 3D（WebGL 未啟用）。'; msg.hidden = false; }
}

async function copyImage(){
  const url = URL.createObjectURL(new Blob([buildStandaloneSvg(true)],{type:'image/svg+xml;charset=utf-8'}));
  const img = new Image();
  img.onload = async () => {
    const cv = document.createElement('canvas'); const M=marginCm();
    cv.width=Math.round((state.area.w+2*M)*1.6); cv.height=Math.round((state.area.h+2*M)*1.6);
    const ctx = cv.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,cv.width,cv.height); ctx.drawImage(img,0,0); URL.revokeObjectURL(url);
    cv.toBlob(async blob => {
      try{ if(navigator.clipboard && window.ClipboardItem){ await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]); showToast('已複製圖片，可貼到 LINE／Discord'); } else throw 0; }
      catch(e){ download('房屋配置.png', blob, 'image/png'); showToast('瀏覽器不支援複製，已改下載 PNG'); }
    }, 'image/png');
  };
  img.onerror = () => { URL.revokeObjectURL(url); showToast('產生圖片失敗'); };
  img.src = url;
}

async function exportAllPNG(){
  const loaded = await Promise.all(doc.tabs.map(L => new Promise((res) => {
    const _s=state; state=L; const svgStr=buildStandaloneSvg(true); state=_s;
    const url=URL.createObjectURL(new Blob([svgStr],{type:'image/svg+xml;charset=utf-8'}));
    const im=new Image(); im.onload=()=>res({im,url}); im.onerror=()=>res(null); im.src=url;
  })));
  const imgs=loaded.filter(Boolean); if(!imgs.length){ showToast('產生失敗'); return; }
  const pad=40; let W=0,H=pad; imgs.forEach(({im})=>{ W=Math.max(W,im.naturalWidth); H+=im.naturalHeight+pad; });
  const cv=document.createElement('canvas'); cv.width=W; cv.height=H;
  const ctx=cv.getContext('2d'); ctx.fillStyle='#eef2f6'; ctx.fillRect(0,0,W,H);
  let y=pad; imgs.forEach(({im,url})=>{ ctx.drawImage(im,(W-im.naturalWidth)/2,y); y+=im.naturalHeight+pad; URL.revokeObjectURL(url); });
  cv.toBlob(b=>{ download('房屋配置_全分頁.png', b, 'image/png'); showToast('已下載全分頁長圖'); }, 'image/png');
}

/* ---------- ④ 分享連結 / 列印 ---------- */
async function gzipB64(str){
  if(!window.CompressionStream) return null;
  const cs=new CompressionStream('gzip');
  const blob=await new Response(new Blob([str]).stream().pipeThrough(cs)).blob();
  const buf=new Uint8Array(await blob.arrayBuffer()); let bin='';
  for(let i=0;i<buf.length;i++) bin+=String.fromCharCode(buf[i]);
  return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
async function ungzipB64(enc){
  const bin=atob(enc.replace(/-/g,'+').replace(/_/g,'/'));
  const buf=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) buf[i]=bin.charCodeAt(i);
  const ds=new DecompressionStream('gzip');
  const blob=await new Response(new Blob([buf]).stream().pipeThrough(ds)).blob();
  return await blob.text();
}
async function shareLink(){
  const enc=await gzipB64(snapshot());
  if(!enc){ showToast('瀏覽器不支援，請改用存檔分享'); return; }
  const url=location.origin+location.pathname+'#d='+enc;
  if(url.length>14000){ showToast('格局太大，請改用存檔分享'); return; }
  try{ await navigator.clipboard.writeText(url); showToast('已複製分享連結'); }
  catch(e){ prompt('複製此連結分享：', url); }
}
function printPlan(){
  const w=window.open('', '_blank');
  if(!w){ showToast('請允許彈出視窗後再試'); return; }
  w.document.write(viewerHTML()); w.document.close();
  setTimeout(()=>{ try{ w.focus(); w.print(); }catch(e){} }, 500);
}

/* ---------- 工具列輸入 ---------- */
function syncInputs(){ $('areaW').value=state.area.w; $('areaH').value=state.area.h; $('gridSel').value=state.grid; $('snapChk').checked=state.snap; syncClearInputs(); updatePyeong(); }
function syncClearInputs(){
  const chk=$('clearChk'), num=$('clearMin'), sel=$('clearPreset'); if(!chk) return;
  chk.checked = clearance.on; num.value = clearance.min;
  sel.value = [...sel.options].some(o => o.value === String(clearance.min)) ? String(clearance.min) : '';
}

function bindUI(){
  $('areaW').onchange = e => { const p=snapshot(); state.area.w=+e.target.value||600; clampArea(); fitView(); commit(p); render(); syncInputs(); };
  $('areaH').onchange = e => { const p=snapshot(); state.area.h=+e.target.value||500; clampArea(); fitView(); commit(p); render(); syncInputs(); };
  $('gridSel').onchange= e => { const p=snapshot(); state.grid=+e.target.value; commit(p); render(); };
  $('snapChk').onchange= e => { const p=snapshot(); state.snap=e.target.checked; commit(p); };

  $('modeSelect').onclick = () => setMode('select');
  $('modePan').onclick    = () => setMode('pan');
  $('modeRoom').onclick   = () => setMode('room');
  $('modeWall').onclick   = () => setMode('wall');
  $('modeMeasure').onclick= () => setMode('measure');
  $('addText').onclick    = addText;
  $('startRoom').onclick  = addRoomByForm;
  $('startExample').onclick = loadExample;
  $('startTrace').onclick = () => { showInsp('house'); $('bgInput').click(); };
  $('catSearch').oninput  = filterCatalog;
  $('areaChk').onchange   = e => { showAreas=e.target.checked; render(); };
  $('titleChk').onchange  = e => { showTitleBlock=e.target.checked; render(); };

  // 空間健檢
  $('clearChk').onchange   = e => { clearance.on = e.target.checked; saveClearance(); render(); };
  $('clearMin').onchange   = e => { clearance.min = Math.max(30, Math.min(300, +e.target.value || 70)); saveClearance(); syncClearInputs(); render(); };
  $('clearPreset').onchange= e => { if(!e.target.value) return; clearance.min = +e.target.value; saveClearance(); syncClearInputs(); render(); };

  $('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
  $('btnExample').onclick = loadExample; $('btnSave').onclick = saveFile; $('btnCopy').onclick = copyImage;
  document.querySelectorAll('.viewsw button').forEach(b => b.onclick = () => setView(b.dataset.view));
  $('btnShare').onclick = shareLink; $('btnPrint').onclick = printPlan; $('btnLong').onclick = exportAllPNG;
  $('btnTheme').onclick = toggleTheme;
  $('btnSidebar').onclick = () => document.body.classList.toggle('sidebar-hidden');
  document.querySelectorAll('[data-pal]').forEach(b => b.onclick = () => { applyPalette(b.dataset.pal); try{ localStorage.setItem(PALETTE_LS, b.dataset.pal); }catch(_){} });
  document.querySelectorAll('.itabs [data-insp]').forEach(b => b.onclick = () => showInsp(b.dataset.insp));

  // 下拉選單（存檔▾、外觀）
  [['btnMore','moreMenu'],['btnUser','userMenu']].forEach(([bid, mid]) => {
    const btn = $(bid), menu = $(mid);
    const close = () => { if(menu.hidden) return; menu.hidden = true; btn.setAttribute('aria-expanded','false'); };
    btn.onclick = e => { e.stopPropagation(); const willOpen = menu.hidden; menu.hidden = !willOpen; btn.setAttribute('aria-expanded', String(willOpen)); };
    menu.querySelectorAll('button:not([data-pal]):not(#btnTheme)').forEach(b => b.addEventListener('click', close));
    document.addEventListener('click', e => { if(!menu.hidden && !btn.parentElement.contains(e.target)) close(); });
  });

  // 說明
  const help=$('helpOverlay');
  const closeHelp = () => { help.hidden=true; $('btnHelp').focus(); };
  $('btnHelp').onclick = () => { help.hidden=false; $('helpClose').focus(); };
  $('helpClose').onclick = closeHelp;
  help.addEventListener('click', e => { if(e.target===help) closeHelp(); });
  // focus trap：modal 內唯一可聚焦是關閉鈕，Tab 不外漏到背景
  help.addEventListener('keydown', e => { if(e.key==='Tab'){ e.preventDefault(); $('helpClose').focus(); } });

  // 底圖
  $('bgUpload').onclick = () => $('bgInput').click();
  $('bgInput').onchange = e => { const f=e.target.files[0]; if(f) loadBg(f); e.target.value=''; };
  $('bgOpacity').oninput = e => { if(state.bg){ state.bg.opacity=+e.target.value; save(); render(); } };
  $('bgCalib').onclick = () => setMode('calibrate');
  $('bgRemove').onclick = () => { if(!state.bg) return; const p=snapshot(); delete state.bg; commit(p); render(); };
  $('btnLoad').onclick = () => $('fileInput').click();
  $('fileInput').onchange = e => { const f=e.target.files[0]; if(!f) return; const rd=new FileReader(); rd.onload=()=>loadFromText(String(rd.result||'')); rd.readAsText(f); e.target.value=''; };
  $('btnClear').onclick = () => {
    if(!confirm('確定清空目前分頁？')) return;
    const p=snapshot(); const L=blankLayout(state.name); L.area=state.area; L.grid=state.grid; L.snap=state.snap; L.customTypes=state.customTypes;
    doc.tabs[doc.active]=L; setActive(doc.active); clearSel(); fitView(); commit(p); render(); renderCatalog();
  };

  // 縮放
  svg.addEventListener('wheel', e => { e.preventDefault(); const c=toSvg(e); zoomBy(e.deltaY<0?1.15:1/1.15, c.x, c.y); }, {passive:false});
  $('zoomIn').onclick=()=>zoomBy(1.25); $('zoomOut').onclick=()=>zoomBy(1/1.25);
  $('zoomFit').onclick=()=>{fitView();applyView();}; $('zoomLabel').onclick=()=>{fitView();applyView();};

  // 觸控雙指縮放 / 平移
  let pinchPrev=null;
  const pair=e=>{const a=e.touches[0],b=e.touches[1]; return {dist:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY), mx:(a.clientX+b.clientX)/2, my:(a.clientY+b.clientY)/2};};
  svg.addEventListener('touchstart', e=>{ if(e.touches.length===2){ pinching=true; pinchPrev=pair(e); } }, {passive:false});
  svg.addEventListener('touchmove', e=>{ if(e.touches.length===2 && pinchPrev){ e.preventDefault();
    const t=pair(e); const pt=svg.createSVGPoint(); pt.x=t.mx; pt.y=t.my;
    const c=pt.matrixTransform(svg.getScreenCTM().inverse());
    const f=t.dist/pinchPrev.dist; if(f>0.2 && f<5) zoomBy(f, c.x, c.y);
    const inv=svg.getScreenCTM().inverse(), dx=t.mx-pinchPrev.mx, dy=t.my-pinchPrev.my;
    view.x -= inv.a*dx+inv.c*dy; view.y -= inv.b*dx+inv.d*dy; applyView();
    pinchPrev=t;
  } }, {passive:false});
  svg.addEventListener('touchend', e=>{ if(e.touches.length<2){ pinchPrev=null; setTimeout(()=>{pinching=false;},60); } });

  // 畫布背景 pointerdown
  svg.addEventListener('pointerdown', e => {
    if(spaceDown || e.button===1){ startPan(e); return; }
    if(mode==='room'){ startRoomDraw(e); return; }
    if(mode==='wall'){ startWallDraw(e); return; }
    if(mode==='measure'){ startMeasure(e); return; }
    if(mode==='calibrate'){ startCalibrate(e); return; }
    if(mode==='pan'){ startPan(e); return; }
    if(e.target===svg){ startMarquee(e); }
  });
  svg.addEventListener('pointermove', e => { if(wallDraft) drawWallPreview(e); });
  svg.addEventListener('contextmenu', e => { if(mode==='wall') e.preventDefault(); });

  // 鍵盤
  window.addEventListener('keydown', e => {
    if(e.code==='Space' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)){ spaceDown=true; svg.classList.add('mode-pan'); }
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
    if(e.key==='Escape'){
      const menu = document.querySelector('.menu:not([hidden])');
      if(menu){ menu.hidden = true; const b = menu.parentElement.querySelector('[aria-expanded]'); if(b){ b.setAttribute('aria-expanded','false'); b.focus(); } return; }
      const h=$('helpOverlay'); if(h && !h.hidden){ h.hidden=true; $('btnHelp').focus(); return; }
      if(wallDraft){ endWallDraft(); render(); return; }
      endEdit(); measure=null; clearSel(); render(); return; }
    if(typing) return;
    if((viewMode==='3d' || viewMode==='split' && window.View3D && View3D.focused()) && !edit3D.on && e.key!=='3' && !((e.ctrlKey||e.metaKey) && /^[zy]$/i.test(e.key))) return;   // 3D 只檢視：R／Delete／方向鍵不動到家具
    if(!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat){       // 工具快捷鍵（長按不連發）
      const t = {v:'select', h:'pan', b:'room', w:'wall', m:'measure'}[e.key.toLowerCase()];
      if(t){ setMode(t); return; }
      if(e.key.toLowerCase()==='t'){ addText(); return; }
      if(e.key==='3'){ setView(viewMode==='2d' ? '3d' : '2d'); return; }
    }
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z'){ e.preventDefault(); e.shiftKey?redo():undo(); return; }
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='y'){ e.preventDefault(); redo(); return; }
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='d'){ e.preventDefault(); duplicateSel(); return; }
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='c'){ copySel(); return; }
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='v'){ pasteClip(); return; }
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='a'){ e.preventDefault(); selectAll(); return; }
    if(e.key==='Delete'||e.key==='Backspace'){ e.preventDefault(); deleteSel(); return; }
    if(e.ctrlKey || e.metaKey) return;   // Ctrl+R 是重新整理，不要順便轉家具
    if(e.key.toLowerCase()==='r'){ rotateSel(); return; }
    const step = e.shiftKey ? 1 : state.grid;
    if(e.key==='ArrowLeft'){ e.preventDefault(); nudge(-step,0); }
    else if(e.key==='ArrowRight'){ e.preventDefault(); nudge(step,0); }
    else if(e.key==='ArrowUp'){ e.preventDefault(); nudge(0,-step); }
    else if(e.key==='ArrowDown'){ e.preventDefault(); nudge(0,step); }
  });
  window.addEventListener('keyup', e => { if(e.code==='Space'){ spaceDown=false; svg.classList.toggle('mode-pan', mode==='pan'); } });
  window.addEventListener('resize', () => { if(view) applyView(); });
  window.addEventListener('pagehide', () => { if(saveTimer) saveNow(); });   // 改完馬上關分頁也存得到
}

/* ---------- 範例：三房兩廳 ---------- */
function loadExample(){
  const prev = snapshot();
  const empty = !state.walls.length && !state.furniture.length && !state.texts.length && !state.bg;
  const idx = empty ? doc.active : doc.tabs.length;
  let name='三房兩廳', i=2;
  while(doc.tabs.some((t,ti)=>t.name===name && ti!==idx)) name='三房兩廳 '+(i++);
  const L = blankLayout(name); L.area = {w:1000, h:800};
  let n=1; const nid=()=>'x'+(n++);
  const W=(x1,y1,x2,y2)=>L.walls.push({id:nid(),x1,y1,x2,y2});
  const F=(type,x,y,rot,swing)=>{ const t=TYPE[type]; const f={id:nid(),type,x,y,w:t.w,d:t.d,rot:rot||0,label:''}; if(type==='門') f.swing=swing||0; L.furniture.push(f); };
  const T=(x,y,t,size)=>L.texts.push({id:nid(),x,y,t,size});
  W(0,0,1000,0); W(1000,0,1000,800); W(0,800,1000,800); W(0,0,0,800);
  W(0,350,1000,350); W(400,0,400,350); W(700,0,700,350); W(820,350,820,800);
  F('雙人床',0,0); F('衣櫃',280,0); T(160,235,'主臥',26);            // 床、衣櫃都靠牆（貼齊上牆內面 y=0）
  F('單人床',410,0); F('書桌',580,0); T(500,235,'次臥',24);
  F('單人床',710,0); F('衣櫃',880,0); T(800,235,'次臥',24);
  F('沙發',0,360); F('茶几',70,490); F('電視櫃',0,760); T(100,670,'客廳',26);   // 沙發靠牆、茶几離沙發 40（建議 35–45）
  F('餐桌',420,450); T(430,590,'餐廳',22);
  F('流理台',700,420,90); F('冰箱',750,650,180); T(700,590,'廚房',20); // 開放式廚房，不設門；冰箱轉 180 讓開門朝廚房內
  F('浴缸',830,360); L.furniture[L.furniture.length-1].w=170; F('馬桶',830,740,180); T(870,480,'衛浴',20);   // 浴缸做滿 170 寬兩側貼牆；馬桶正面朝室內
  F('門',150,350,0,3); F('門',440,350,0,3); F('門',720,350,0,3);   // 門厚度貼齊牆面，開向房內空地不擋家具
  F('門',780,645,90,3); F('門',300,790,0,3);                        // 衛浴門開向客廳、前門
  const Win=(type,x,y,w,rot)=>{ F(type,x,y,rot); if(w) L.furniture[L.furniture.length-1].w=w; };   // 窗貼外牆內面；轉 90° 時 x,y 是未旋轉的左上角
  Win('窗',155,0); Win('窗',500,0,80); Win('窗',935,205,0,90);       // 三間臥室
  Win('落地窗',-95,635,0,90); Win('窗',715,790,90); Win('窗',955,615,80,90);   // 客廳、廚房、衛浴
  if(empty){ doc.tabs[doc.active]=L; setActive(doc.active); } else { doc.tabs.push(L); setActive(doc.tabs.length-1); }
  fixIds(); clearSel(); fitView();
  commit(prev); render(); renderTabs(); renderCatalog(); syncInputs(); showToast('已新增「'+name+'」分頁');
}

/* ---------- 啟動 ---------- */
async function init(){
  if(!svg) return;               // 無畫布（如 selftest.html）→ 只載函式，不啟動 UI
  doc = null;
  loadClearance();
  try{ const o = JSON.parse(localStorage.getItem(LS)); doc = cleanDoc(o && !o.tabs && o.area ? migrate(o) : o); }catch(e){}
  let shared = null;
  if(location.hash.startsWith('#d=')){          // 分享連結
    try{ shared = cleanDoc(JSON.parse(await ungzipB64(location.hash.slice(3)))); }catch(e){}
    if(shared) doc = mergeShared(doc, shared);
    history.replaceState(null,'',location.pathname+location.search);
  }
  doc = doc || blankDoc();
  setActive(doc.active||0); fixIds(); fitView();
  initTheme(); applyPalette(document.documentElement.dataset.palette || 'candy'); bindUI(); renderTabs(); renderCatalog(); syncInputs(); setMode('select');
  if(shared){ save(); showToast('已開啟分享的格局'); }
}
init();
