'use strict';
/* 3D 檢視（只看不改）。按「3D」時才由 app.js 載入本檔與 three.js，平時不影響開啟速度。
   座標：平面 x → 3D x、平面 y → 3D z、y 軸朝上；單位沿用公分。包在 IIFE 裡，避免與 app.js 的全域名稱衝突。 */
(function(){
const OPENING = {'門':[0,210], '滑門':[0,210], '窗':[90,210], '落地窗':[0,230]};   // [窗台, 頂] cm
const FIXTURES = new Set(['插座','專用插座','開關','網路孔']);
const $ = id => document.getElementById(id);

/* 牆位規則同平面圖：牆厚＝格線，外牆往外推、內牆往 + 側填 */
function wallBox(wl, t, A){
  let {x1,y1,x2,y2} = wl; const h = t/2;
  if(x1===x2){ const cx = x1<=0 ? x1-h : x1+h; x1=x2=cx; }
  else if(y1===y2){ const cy = y1<=0 ? y1-h : y1+h; y1=y2=cy; }
  return {x1,y1,x2,y2,t};
}
function furnBox(f){
  const horiz = f.rot%180===0, fw = horiz?f.w:f.d, fh = horiz?f.d:f.w;
  const L = f.x+(f.w-fw)/2, T = f.y+(f.d-fh)/2;
  return {L, R:L+fw, T, B:T+fh};
}

let renderer, scene, camera, controls, world, labelsGroup, layout, colorOf, running = false, tween = null, wallH = 120;
const MAT = {};
function mat(hex, opts){ const k = hex+JSON.stringify(opts||{}); return MAT[k] || (MAT[k] = new THREE.MeshStandardMaterial(Object.assign({color:hex, roughness:.85}, opts))); }
let edgeLine, wallMat, cutMat;

function addBox(parent, w, h, d, x, y, z, m, edges=true){
  const g = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z);
  mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
  if(edges){ const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), edgeLine); e.position.copy(mesh.position); parent.add(e); }
  return mesh;
}
function tint(hex, k){ const c = new THREE.Color(hex); c.lerp(new THREE.Color(k>0?0xffffff:0x2b2028), Math.abs(k)); return c.getHex(); }

/* 家具：在局部座標建模，寬沿 x、深沿 z，-z 為靠牆的背面（與平面圖上緣一致） */
function buildFurniture(f){
  const w=f.w, d=f.d, c = new THREE.Color(colorOf(f.type)).getHex();
  const g = new THREE.Group(), t = f.type;
  const box = (bw,bh,bd,x,y,z,col,ed) => addBox(g,bw,bh,bd,x,y+bh/2,z,mat(col),ed);
  const cyl = (rt,rb,h,x,y,z,col) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,24), mat(col)); m.position.set(x,y+h/2,z); m.castShadow = true; g.add(m); return m; };
  if(t.includes('床')){
    box(w,28,d,0,0,0,tint(c,-.25));
    box(w-6,18,d-10,0,28,4,0xfbfaff);
    box(w-10,6,d*.62,0,46,d*.17,c,false);
    const pw = t==='單人床' ? w-24 : (w-30)/2;
    if(t==='單人床') box(pw,10,30,0,46,-d/2+26,0xffffff,false);
    else { box(pw,10,30,-(pw/2+5),46,-d/2+26,0xffffff,false); box(pw,10,30,pw/2+5,46,-d/2+26,0xffffff,false); }
    box(w,95,6,0,0,-d/2+3,tint(c,-.35));
  } else if(t.includes('沙發')){
    const back = Math.min(d*.26, 24), arm = Math.min(w*.08, 18);
    box(w,40,d,0,0,0,tint(c,-.15));
    box(w,45,back,0,40,-d/2+back/2,tint(c,-.25));
    box(arm,22,d-back,-w/2+arm/2,40,back/2,tint(c,-.25)); box(arm,22,d-back,w/2-arm/2,40,back/2,tint(c,-.25));
  } else if(['餐桌','書桌','茶几','邊桌','化妝台'].includes(t)){
    const H = {餐桌:75,書桌:75,茶几:45,邊桌:55,化妝台:75}[t], leg = 5;
    box(w,4,d,0,H-4,0,tint(c,-.1));
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([sx,sz]) => box(leg,H-4,leg,sx*(w/2-leg),0,sz*(d/2-leg),tint(c,-.35),false));
    if(t==='化妝台') box(w*.6,70,3,0,H,-d/2+2,0xdfe9f3);
  } else if(t==='餐椅' || t==='書桌椅'){
    box(w,6,d,0,42,0,tint(c,-.1));
    box(w,44,5,0,48,-d/2+2.5,tint(c,-.2));
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([sx,sz]) => box(4,42,4,sx*(w/2-3),0,sz*(d/2-3),tint(c,-.4),false));
  } else if(t==='辦公椅' || t==='電競椅'){
    const game = t==='電競椅', SH = game?47:45, r = Math.min(w,d)/2-2;
    for(let i=0;i<5;i++){ const a = i*Math.PI*2/5, leg = new THREE.Mesh(new THREE.BoxGeometry(4,3,r), mat(0x3a3f47)); leg.rotation.y = a; leg.position.set(Math.sin(a)*r/2, 4, Math.cos(a)*r/2); g.add(leg); }
    cyl(3,3,SH-12,0,6,0,0x6b7280);
    box(w*.8,8,d*.8,0,SH-8,0,game?0x2b2f36:tint(c,-.2));
    box(w*.8,game?80:52,7,0,SH+2,-d*.4+3.5,game?0x2b2f36:tint(c,-.25));
    if(game){ box(6,72,10,-w*.4,SH+4,-d*.4+5,0xe11d48,false); box(6,72,10,w*.4,SH+4,-d*.4+5,0xe11d48,false); box(w*.4,12,5,0,SH+64,-d*.4+8,0xe11d48,false); }
    [-1,1].forEach(sx => { box(4,20,4,sx*w*.42,SH,0,0x3a3f47,false); box(6,3,d*.45,sx*w*.42,SH+20,0,0x3a3f47,false); });
  } else if(t==='扶手椅'){
    const arm = 14, back = 16;
    box(w,42,d,0,0,0,tint(c,-.15));
    box(w,52,back,0,42,-d/2+back/2,tint(c,-.25));
    box(arm,24,d-back,-w/2+arm/2,42,back/2,tint(c,-.25)); box(arm,24,d-back,w/2-arm/2,42,back/2,tint(c,-.25));
  } else if(t==='吧檯椅'){
    const r = Math.min(w,d)/2;
    cyl(r*.8,r*.9,3,0,0,0,0x3a3f47); cyl(2.5,2.5,70,0,3,0,0x9aa3ad); cyl(r*.7,r*.7,1.5,0,28,0,0x9aa3ad);
    cyl(r,r,6,0,72,0,tint(c,-.15));
  } else if(t==='電腦桌'){
    box(w,4,d,0,71,0,tint(c,-.1));
    box(3,71,d-4,-w/2+1.5,0,0,tint(c,-.35)); box(3,71,d-4,w/2-1.5,0,0,tint(c,-.35));
    box(w-6,35,2,0,30,-d/2+4,tint(c,-.3),false);
    box(w*.35,14,d*.75,w/2-3-w*.175,57,0,tint(c,-.2));   // 抽屜
    box(20,45,45,-w/2+16,0,0,0x2b2f36);                  // 主機
  } else if(t==='電腦'){
    // shortcut: 固定擺在 75cm 桌面高度，單獨放地上會浮空；要改就得知道下面壓著哪張桌子
    const Y = 75;
    box(w*.3,1.5,12,0,Y,-d/2+8,0x2b2f36,false);
    box(4,14,3,0,Y+1.5,-d/2+6,0x2b2f36,false);
    box(w,34,3,0,Y+12,-d/2+4,0x1f2328);
    box(w-4,30,.5,0,Y+14,-d/2+5.8,0x3b5b8c,false);
    box(w*.7,2,14,0,Y,d/2-10,0x4b5058,false);
  } else if(t==='壁掛電視'){
    box(w,70,Math.min(d,5),0,95,-d/2+2.5,0x1f2328);
    box(w-4,66,.5,0,97,-d/2+5.2,0x2d3e57,false);
  } else if(t==='馬桶'){
    box(w*.9,40,d*.25,0,0,-d/2+d*.125,0xffffff);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(w*.4,w*.32,40,24), mat(0xffffff));
    bowl.scale.z = (d*.62)/(w*.8); bowl.position.set(0,20,d*.12); bowl.castShadow = true; g.add(bowl);
  } else if(t==='浴缸'){
    box(w,55,d,0,0,0,0xffffff);
    box(w-14,1,d-14,0,55,0,0x9fd6ea,false);
  } else if(t==='淋浴間'){
    box(w,6,d,0,0,0,0xffffff);
    addBox(g,w,200,d,0,106,0,mat(0xbfe3f2,{transparent:true,opacity:.28}),true);
  } else if(t==='洗手台'){
    box(w,82,d,0,0,0,tint(c,-.15)); box(w,4,d,0,82,0,0xffffff);
  } else if(t==='流理台'){
    box(w,86,d,0,0,0,tint(c,-.1)); box(w,4,d,0,86,0,0xe9e4e7);
    const sink = new THREE.Mesh(new THREE.BoxGeometry(Math.min(50,w*.3),2,d*.6), mat(0x9aa3ad)); sink.position.set(-w*.2,90.5,0); g.add(sink);
  } else {
    const H = {衣櫃:200,書櫃:180,鞋櫃:100,斗櫃:85,電視櫃:50,冰箱:180,洗衣機:85}[t] || 80;   // 自訂家具一律 80 cm
    box(w,H,d,0,0,0,t==='冰箱'||t==='洗衣機' ? 0xf1f3f5 : tint(c,-.05));
    if(t==='衣櫃'||t==='鞋櫃'||t==='斗櫃') box(1.5,H*.86,1,0,H*.07,d/2,tint(c,-.4),false);
    if(t==='洗衣機'){ const door = new THREE.Mesh(new THREE.CylinderGeometry(w*.3,w*.3,2,28), mat(0x8fa3b5)); door.rotation.x = Math.PI/2; door.position.set(0,H*.45,d/2+1); g.add(door); }
  }
  return g;
}
function buildDoor(f){
  const g = new THREE.Group(), L = f.w, sw = f.swing||0, DH = Math.min(205, wallH);   // 門扇跟牆一起切
  const left = (sw===0||sw===3), down = (sw===0||sw===1);
  if(f.type==='門'){
    const hx = left ? -f.w/2 : f.w/2, dir = down ? 1 : -1;
    addBox(g, 4, DH, L-2, hx + (left?2:-2), DH/2, -f.d/2 + dir*(L/2), mat(0xc9a27a));
  } else {
    addBox(g, f.w*.52, DH, 3, -f.w*.24, DH/2, -1.6, mat(0xc9a27a,{transparent:true,opacity:.85}));
    addBox(g, f.w*.52, DH, 3,  f.w*.24, DH/2,  1.6, mat(0xc9a27a,{transparent:true,opacity:.85}));
  }
  return g;
}

/* 牆：依門窗位置切出開口，窗下留窗台、開口上留過樑。斜牆整道不開洞。 */
function buildWalls(L, H){
  const t = L.grid||10, A = L.area, grp = new THREE.Group();
  const ops = L.furniture.filter(f => OPENING[f.type] && f.rot%90===0).map(f => Object.assign({f}, furnBox(f)));
  const used = new Set(), mats = [wallMat,wallMat,cutMat,wallMat,wallMat,wallMat];
  const glass = mat(0x9fd3f0,{transparent:true, opacity:.35, roughness:.1, metalness:.1});
  const seg = (a0, a1, y0, y1, vert, c) => {
    const len = a1-a0, h = Math.min(y1,H)-y0; if(len<=0.5 || h<=0.5) return;
    const mid = (a0+a1)/2;
    addBox(grp, vert?t:len, h, vert?len:t, vert?c:mid, y0+h/2, vert?mid:c, mats);
  };
  L.walls.forEach(wl => {
    const d = wallBox(wl, t, A), h = t/2;
    const vert = d.x1===d.x2, horiz = d.y1===d.y2;
    if(!vert && !horiz){
      const len = Math.hypot(d.x2-d.x1, d.y2-d.y1) + t, ang = Math.atan2(d.y2-d.y1, d.x2-d.x1);
      const m = addBox(grp, len, H, t, (d.x1+d.x2)/2, H/2, (d.y1+d.y2)/2, mats);
      m.rotation.y = -ang; grp.children[grp.children.length-1].rotation.y = -ang; return;
    }
    const c = vert ? d.x1 : d.y1;
    const a0 = (vert ? Math.min(d.y1,d.y2) : Math.min(d.x1,d.x2)) - h, a1 = (vert ? Math.max(d.y1,d.y2) : Math.max(d.x1,d.x2)) + h;
    const holes = ops.filter(o => vert
        ? (o.L < c+h+3 && o.R > c-h-3 && o.B > a0 && o.T < a1 && (o.B-o.T) > (o.R-o.L))
        : (o.T < c+h+3 && o.B > c-h-3 && o.R > a0 && o.L < a1 && (o.R-o.L) > (o.B-o.T)))
      .map(o => { used.add(o.f.id); const [s,top] = OPENING[o.f.type];
        return {s0:Math.max(a0, vert?o.T:o.L), s1:Math.min(a1, vert?o.B:o.R), sill:s, top, win:o.f.type.includes('窗')}; })
      .sort((p,q) => p.s0-q.s0);
    let cur = a0;
    holes.forEach(o => {
      seg(cur, o.s0, 0, H, vert, c);
      if(o.sill>0) seg(o.s0, o.s1, 0, o.sill, vert, c);
      if(o.top<H) seg(o.s0, o.s1, o.top, H, vert, c);
      if(o.win){ const gh = Math.min(o.top,H)-o.sill; if(gh>0){ const mid=(o.s0+o.s1)/2, len=o.s1-o.s0;
        const p = new THREE.Mesh(new THREE.BoxGeometry(vert?2:len, gh, vert?len:2), glass); p.position.set(vert?c:mid, o.sill+gh/2, vert?mid:c); grp.add(p); } }
      cur = Math.max(cur, o.s1);
    });
    seg(cur, a1, 0, H, vert, c);
  });
  L.furniture.filter(f => f.type==='柱子').forEach(f => { const b = furnBox(f);   // 柱子跟牆切到同一高度
    addBox(grp, b.R-b.L, H, b.B-b.T, (b.L+b.R)/2, H/2, (b.T+b.B)/2, mats); });
  return {grp, used};
}
function textLabel(t){
  const cv = document.createElement('canvas'), fs = 96, ctx = cv.getContext('2d');
  ctx.font = `700 ${fs}px 'Noto Sans TC',sans-serif`; cv.width = Math.ceil(ctx.measureText(t.t).width)+24; cv.height = fs+32;
  ctx.font = `700 ${fs}px 'Noto Sans TC',sans-serif`; ctx.fillStyle = '#8a3d5c'; ctx.textBaseline = 'middle'; ctx.fillText(t.t, 12, cv.height/2);
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 4; tex.encoding = THREE.sRGBEncoding;
  const h = (t.size||20)*2.2, w = h*cv.width/cv.height;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w,h), new THREE.MeshBasicMaterial({map:tex, transparent:true, depthWrite:false, toneMapped:false}));
  m.rotation.x = -Math.PI/2; m.position.set(t.x + w/2 - 12*h/cv.height, 1.2, t.y - h*.35); return m;
}

function build(){
  if(world){ scene.remove(world); world.traverse(o => { if(o.geometry) o.geometry.dispose(); if(o.material && o.material.isMaterial && o.material.map){ o.material.map.dispose(); o.material.dispose(); } }); }   // 地板文字的貼圖每次新建，一併釋放
  world = new THREE.Group(); scene.add(world);
  const L = layout, A = L.area;
  const base = new THREE.Mesh(new THREE.BoxGeometry(A.w+160, 6, A.h+160), mat(0xece4e8)); base.position.set(A.w/2,-3.5,A.h/2); base.receiveShadow = true; world.add(base);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(A.w, A.h), mat(0xe2cfb3,{roughness:.75})); floor.rotation.x = -Math.PI/2; floor.position.set(A.w/2,0.2,A.h/2); floor.receiveShadow = true; world.add(floor);
  const {grp, used} = buildWalls(L, wallH); world.add(grp);
  L.furniture.forEach(f => {
    if(FIXTURES.has(f.type) || f.type==='柱子') return;
    if((f.type==='窗'||f.type==='落地窗') && used.has(f.id)) return;
    const o = (f.type==='門'||f.type==='滑門') ? buildDoor(f)
      : (f.type==='窗'||f.type==='落地窗') ? (()=>{ const g=new THREE.Group(), [s,tp]=OPENING[f.type]; addBox(g,f.w,tp-s,4,0,s+(tp-s)/2,0,mat(0x9fd3f0,{transparent:true,opacity:.35})); return g; })()
      : buildFurniture(f);
    o.position.set(f.x+f.w/2, 0.5, f.y+f.d/2); o.rotation.y = -(f.rot||0)*Math.PI/180; world.add(o);
  });
  labelsGroup = new THREE.Group(); (L.texts||[]).forEach(t => t.t && labelsGroup.add(textLabel(t)));
  labelsGroup.visible = $('v3dLbl').checked; world.add(labelsGroup);
  const sun = scene.getObjectByName('sun'), S = Math.max(A.w,A.h)*.75;
  sun.position.set(A.w*.15, Math.max(A.w,A.h)*1.2, -A.h*.35); sun.target.position.set(A.w/2,0,A.h/2);
  Object.assign(sun.shadow.camera, {left:-S,right:S,top:S,bottom:-S,near:10,far:S*5}); sun.shadow.camera.updateProjectionMatrix();
}

function viewPreset(v){
  const A = layout.area, cx = A.w/2, cz = A.h/2, R = Math.max(A.w,A.h) * Math.max(1, 1.05/camera.aspect);   // 直向窄螢幕拉遠，左右才放得下
  // 人眼：站在「客廳」文字旁（沒有就挑字最大的），看向格局中央
  const texts = layout.texts||[], big = texts.find(t => (t.t||'').includes('客廳')) || texts.slice().sort((a,b)=>(b.size||0)-(a.size||0))[0];
  const P = {
    iso: {pos:[cx+R*.72, R*.9, cz+R*1.1], tgt:[cx,0,cz]},
    top: {pos:[cx, R*1.35, cz+0.01], tgt:[cx,0,cz]},
    eye: big ? {pos:[big.x+40, 160, big.y+60], tgt:[cx, 110, cz]} : {pos:[cx, 160, A.h*.9], tgt:[cx,110,cz]},
  }[v];
  controls.maxPolarAngle = v==='eye' ? Math.PI*.62 : Math.PI*.49;
  const from = {p:camera.position.clone(), t:controls.target.clone()}, to = {p:new THREE.Vector3(...P.pos), t:new THREE.Vector3(...P.tgt)};
  const dur = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 650, t0 = performance.now();
  tween = now => { const k = dur ? Math.min(1,(now-t0)/dur) : 1, e = 1-Math.pow(1-k,3);
    camera.position.lerpVectors(from.p, to.p, e); controls.target.lerpVectors(from.t, to.t, e); if(k>=1) tween = null; };
  document.querySelectorAll('#v3d .views button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v===v)));
  $('v3dHint').textContent = v==='eye' ? '眼高 160 cm・拖曳環顧・滾輪前後移動' : '拖曳旋轉・滾輪或雙指縮放・右鍵拖曳平移';
}

function resize(){
  const cv = $('v3dCanvas'), r = cv.getBoundingClientRect(); if(!r.width || !r.height) return;
  renderer.setSize(r.width, r.height, false); camera.aspect = r.width/r.height; camera.updateProjectionMatrix();
}
function init(){
  const cv = $('v3dCanvas');
  edgeLine = new THREE.LineBasicMaterial({color:0x4a3a43, transparent:true, opacity:.55});
  wallMat = new THREE.MeshStandardMaterial({color:0xf7f2f4, roughness:.92});
  cutMat = new THREE.MeshStandardMaterial({color:0x5b4651, roughness:.8});   // 牆頂切面，讀出牆厚
  renderer = new THREE.WebGLRenderer({canvas:cv, antialias:true, alpha:true});   // 透明底，舞台色交給 CSS 跟著配色走
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 5, 20000);
  scene.add(new THREE.HemisphereLight(0xfff7fa, 0x8a7480, .75));
  const sun = new THREE.DirectionalLight(0xffffff, .85); sun.name = 'sun'; sun.castShadow = true; sun.shadow.mapSize.set(2048,2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 1.5;
  scene.add(sun); scene.add(sun.target);
  controls = new THREE.OrbitControls(camera, cv); controls.enableDamping = true; controls.dampingFactor = .08; controls.screenSpacePanning = true;
  controls.minDistance = 60; controls.maxDistance = 6000;
  new ResizeObserver(resize).observe(cv);
  document.querySelectorAll('#v3d .views button').forEach(b => b.onclick = () => viewPreset(b.dataset.v));
  let pending = false;   // 拖滑桿時一個畫格最多重建一次
  $('v3dWall').oninput = e => { wallH = +e.target.value; $('v3dWallOut').textContent = wallH+' cm';
    if(!pending){ pending = true; requestAnimationFrame(() => { pending = false; build(); }); } };
  $('v3dLbl').onchange = e => { labelsGroup.visible = e.target.checked; };
  $('v3d').addEventListener('close', e => { if(!e.target.open) running = false; });   // close 事件是非同步的，關了馬上又開時別誤停
}
function loop(now){ if(!running) return; requestAnimationFrame(loop); if(tween) tween(now); controls.update(); renderer.render(scene, camera); }

/* L：目前分頁（只讀）；color(type)：平面圖同一套家具色 */
window.View3D = {
  show(L, color){
    if(!renderer) init();
    layout = L; colorOf = color;
    $('v3dName').textContent = L.name || '3D 檢視';
    build(); resize();
    camera.position.set(L.area.w/2, 900, L.area.h*2); controls.target.set(L.area.w/2, 0, L.area.h/2); viewPreset('iso');
    if(!running){ running = true; requestAnimationFrame(loop); }
  },
};
})();
