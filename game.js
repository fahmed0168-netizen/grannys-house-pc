'use strict';
// ===== Core setup =====
window.__errs=[]; addEventListener('error',e=>{ window.__errs.push((e.message||'?')+' @'+(e.lineno||'?')); const l=document.getElementById('ltxt'); if(l&&l.textContent.indexOf('uilding')>0) l.textContent='Error: '+e.message; });
const $=id=>document.getElementById(id);
const P=new URLSearchParams(location.search);
const CFG={};
// ---- Settings ----
const PRESETS={
 potato:{material:'simple',texres:128,normals:false,shadow:0,shadowSoft:false,aa:false,scale:0.6,dynres:true,aniso:1,dist:26,lights:3,grain:false,cull:true},
 low:{material:'simple',texres:512,normals:false,shadow:0,shadowSoft:false,aa:false,scale:0.85,dynres:true,aniso:2,dist:34,lights:4,grain:false,cull:true},
 medium:{material:'standard',texres:1024,normals:true,shadow:1024,shadowSoft:false,aa:true,scale:1,dynres:false,aniso:4,dist:48,lights:6,grain:true,cull:true},
 high:{material:'standard',texres:0,normals:true,shadow:2048,shadowSoft:true,aa:true,scale:1,dynres:false,aniso:8,dist:64,lights:6,grain:true,cull:true},
 ultra:{material:'standard',texres:0,normals:true,shadow:4096,shadowSoft:true,aa:true,scale:1.25,dynres:false,aniso:16,dist:90,lights:8,grain:true,cull:true}
};
const DEFSET=Object.assign({preset:'low',fpscap:0,fov:72,exposure:1.25,fog:1,vignette:true,bob:true,showfps:false,master:0.9,sfx:1,amb:1,sens:1,invertY:false,diff:'normal'},PRESETS.low);
const SET=Object.assign({},DEFSET);
try{ const s=JSON.parse(localStorage.getItem('granny_settings_v2')||'null'); if(s) for(const k in s) if(k in DEFSET||k==='binds') SET[k]=s[k]; }catch(e){}
const DEFBINDS={fwd:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD',sprint:'ShiftLeft',crouch:'KeyC',interact:'KeyE',flash:'KeyF',drop:'KeyQ',throw:'Space'};
SET.binds=Object.assign({},DEFBINDS,SET.binds||{});
function keyName(c){ if(!c) return '?'; const m={ShiftLeft:'Left Shift',ShiftRight:'Right Shift',ControlLeft:'Left Ctrl',ControlRight:'Right Ctrl',AltLeft:'Left Alt',AltRight:'Right Alt',Space:'Space',ArrowUp:'Up',ArrowDown:'Down',ArrowLeft:'Left',ArrowRight:'Right',CapsLock:'Caps Lock',Tab:'Tab',Backspace:'Backspace',Minus:'-',Equal:'=',BracketLeft:'[',BracketRight:']',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',Backslash:'\\',Backquote:'\`'};
  if(m[c]) return m[c]; if(c.startsWith('Key')) return c.slice(3); if(c.startsWith('Digit')) return c.slice(5); if(c.startsWith('Numpad')) return 'Num '+c.slice(6); return c; }
let captureBind=null;
function saveSet(){ try{ localStorage.setItem('granny_settings_v2',JSON.stringify(SET)); }catch(e){} }
const POT=()=>SET.material==='simple';
// Fast mode uses cheap Lambert materials and no normal maps
function MS(p){ if(!POT()) return new THREE.MeshStandardMaterial(p); const q={}; for(const k in p){ if(k==='roughness'||k==='metalness'||k==='normalMap'||k==='normalScale') continue; q[k]=p[k]; } return new THREE.MeshLambertMaterial(q); }
const LV={C:-6.4,B:-3.2,G:0,U:3.2,A:6.4}, WH=3.2;
let renderScale=1,fpsAcc=0,fpsN=0,fpsHold=0;
let renderer,scene,camera,flash,clock=new THREE.Clock();
const TEX={}, AUDB={}, MATS={};
const COL=[]; // colliders {x0,x1,z0,z1,y0,y1,t}
const interact=[]; // interactables
const updaters=[]; // per-frame fns
const rnd=(a,b)=>a+Math.random()*(b-a), pick=a=>a[(Math.random()*a.length)|0];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function b64ToBytes(b){const s=atob(b),n=s.length,u=new Uint8Array(n);for(let i=0;i<n;i++)u[i]=s.charCodeAt(i);return u;}
async function loadAssets(onp){
  const names=Object.keys(ASSETS);let done=0;
  const maxA=renderer.capabilities.getMaxAnisotropy(); const aniso=Math.min(SET.aniso,maxA); const rs=SET.texres;
  const prog=async()=>{ done++; if(onp&&(done%3==0||done==names.length)){onp(done/names.length); await new Promise(r=>setTimeout(r,0));} };
  for(const n of names){
    const mime=ASSETS[n].t, bytes=b64ToBytes(ASSETS[n].d);
    const kind=mime.split('/')[0]; const isN=n.endsWith('_n');
    if(kind==='image'&&isN&&(!SET.normals||POT())){ ASSETS[n]=null; await prog(); continue; }
    if(kind==='audio'){
      if(n.startsWith('amb_')){ AUDB[n]=URL.createObjectURL(new Blob([bytes],{type:mime})); }
      else { try{ AUDB[n]=await AC.decodeAudioData(bytes.buffer.slice(0)); }catch(e){console.warn('audio decode fail',n,e);} }
    } else {
      const blob=new Blob([bytes],{type:mime});
      const big=!isN&&!n.startsWith('paint')&&n!=='sky'&&!n.startsWith('blood');
      const opt={imageOrientation:'flipY',resizeQuality:'high'};
      if(rs){ if(big){opt.resizeWidth=rs;opt.resizeHeight=rs;} else if(isN){opt.resizeWidth=Math.min(1024,rs);opt.resizeHeight=Math.min(1024,rs);} else if(n==='sky') opt.resizeWidth=Math.min(1024,rs); else opt.resizeWidth=Math.min(512,rs); }
      const bmp=await createImageBitmap(blob,opt);
      const t=new THREE.Texture(bmp); t.flipY=false; t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=aniso;
      if(!isN) t.colorSpace=THREE.SRGBColorSpace; t.needsUpdate=true; TEX[n]=t;
    }
    ASSETS[n]=null; await prog();
  }
}
// material factory
function M(name,o={}){
  const key=name+JSON.stringify(o); if(MATS[key]) return MATS[key];
  const m=MS({roughness:o.r??0.88,metalness:o.m??0.0});
  if(TEX[name]) m.map=TEX[name]; if(!POT()&&TEX[name+'_n']){m.normalMap=TEX[name+'_n'];m.normalScale=new THREE.Vector2(o.n??1.0,o.n??1.0);}
  if(o.c!==undefined) m.color=new THREE.Color(o.c); if(o.e!==undefined){m.emissive=new THREE.Color(o.e);m.emissiveIntensity=o.ei??1;}
  if(o.side) m.side=o.side; MATS[key]=m; return m;
}
const flat=(c,o={})=>{const k='flat'+c+JSON.stringify(o); if(MATS[k]) return MATS[k]; const m=MS({color:c,roughness:o.r??0.8,metalness:o.m??0,emissive:o.e!==undefined?o.e:0x000000,emissiveIntensity:o.ei??1,transparent:!!o.tr,opacity:o.op??1});return MATS[k]=m;};
// world-uv box
function worldUV(g,ts,v0=0){
  const p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
  for(let i=0;i<p.count;i++){
    const ax=Math.abs(n.getX(i)),ay=Math.abs(n.getY(i)),az=Math.abs(n.getZ(i));
    let u,v; if(ax>=ay&&ax>=az){u=p.getZ(i);v=p.getY(i)-v0;} else if(ay>=az){u=p.getX(i);v=p.getZ(i);} else {u=p.getX(i);v=p.getY(i)-v0;}
    uv.setXY(i,u/ts,v/ts);
  }
}
function box(x0,y0,z0,x1,y1,z1,mat,o={}){
  const w=x1-x0,h=y1-y0,d=z1-z0; const g=new THREE.BoxGeometry(w,h,d);
  g.translate((x0+x1)/2,(y0+y1)/2,(z0+z1)/2); worldUV(g,o.ts||2,o.v0||0);
  const m=new THREE.Mesh(g,mat); m.castShadow=o.cast??false; m.receiveShadow=true; (o.parent||scene).add(m);
  if(o.col) COL.push({x0,x1,z0,z1,y0:o.cy0??y0,y1:o.cy1??y1,t:o.col===true?'wall':o.col,mesh:m});
  return m;
}
function col(x0,y0,z0,x1,y1,z1,t='furn'){const c={x0,x1,z0,z1,y0,y1,t};COL.push(c);return c;}
// local box for groups: centered dims, in group coordinates
function lbox(grp,w,h,d,x,y,z,mat,o={}){
  const g=new THREE.BoxGeometry(w,h,d); worldUVLocal(g,o.ts||1);
  const m=new THREE.Mesh(g,mat); m.position.set(x,y,z); m.castShadow=o.cast??true; m.receiveShadow=true; grp.add(m); return m;
}
function worldUVLocal(g,ts){ // uv by local pos
  worldUV(g,ts);
}
function cyl(grp,rt,rb,h,x,y,z,mat,seg=16,o={}){const m=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,seg),mat);m.position.set(x,y,z);m.castShadow=o.cast??true;m.receiveShadow=true;grp.add(m);return m;}
function sph(grp,r,x,y,z,mat,sx=1,sy=1,sz=1,seg=16){const m=new THREE.Mesh(new THREE.SphereGeometry(r,seg,seg),mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=true;grp.add(m);return m;}
// ===== Audio engine =====
let AC=null, master, sfxBus, ambBus, ambEl={}, ambGain={}, listenerPos=new THREE.Vector3();
function initAudio(){
  AC=new (window.AudioContext||window.webkitAudioContext)();
  master=AC.createGain(); master.gain.value=SET.master; master.connect(AC.destination);
  ambBus=AC.createGain(); ambBus.gain.value=SET.amb; ambBus.connect(master);
  sfxBus=AC.createGain(); sfxBus.gain.value=SET.sfx*1.4; 
  const comp=AC.createDynamicsCompressor(); sfxBus.connect(comp); comp.connect(master);
}
function sfx(name,o={}){
  const b=AUDB[name]; if(!b||!AC) return null;
  const s=AC.createBufferSource(); s.buffer=b; s.playbackRate.value=(o.rate||1)*(1+(o.jit??0.06)*(Math.random()*2-1));
  const g=AC.createGain(); g.gain.value=o.vol??1; let node=g; s.connect(g);
  if(o.pos){
    const d=Math.hypot(o.pos.x-listenerPos.x,(o.pos.y-listenerPos.y)*1.5,o.pos.z-listenerPos.z);
    const maxd=o.range||22; const att=clamp(1-d/maxd,0,1); g.gain.value*=att*att;
    if(att<=0) return null;
    // muffle through floors/walls by distance
    const lpf=AC.createBiquadFilter(); lpf.type='lowpass'; lpf.frequency.value=clamp(18000*Math.pow(att,1.5)+700,700,18000); g.disconnect(); g.connect(lpf); node=lpf;
    const pn=AC.createStereoPanner? AC.createStereoPanner():null;
    if(pn){ const dx=o.pos.x-listenerPos.x,dz=o.pos.z-listenerPos.z; const c=Math.cos(-camYaw),s=Math.sin(-camYaw); const rx=dx*c-dz*s; pn.pan.value=clamp(rx/(Math.hypot(dx,dz)+0.5),-0.9,0.9); node.connect(pn); node=pn; }
  }
  node.connect(sfxBus); s.start(0,0); return s;
}
function startAmbience(){
  for(const n of ['amb_house','amb_rain','amb_basement','amb_attic','amb_chase']){
    const a=new Audio(AUDB[n]); a.loop=true; a.preload='auto'; const src=AC.createMediaElementSource(a); const g=AC.createGain(); g.gain.value=0; src.connect(g); g.connect(ambBus);
    ambEl[n]=a; ambGain[n]=g; a.play().catch(()=>{});
  }
}
function ambTarget(t){ for(const n in ambGain){ const target=t[n]||0; ambGain[n].gain.value+= (target-ambGain[n].gain.value)*0.02; } }
let camYaw=0;

// ===== World: rooms, walls, doors =====
const ROOMS=[]; const DOORS=[]; const LAMPS=[]; const SPOTS=[]; const CREAKS=[]; const NODES=[]; 
function room(id,lvl,x0,x1,z0,z1,o){const r=Object.assign({id,lvl,y0:LV[lvl],x0,x1,z0,z1,cx:(x0+x1)/2,cz:(z0+z1)/2,floor:'floor_wood',wall:'plaster',surf:'wood',hole:[]},o);ROOMS.push(r);return r;}
function roomAt(x,z,y){let best=null;for(const r of ROOMS){ if(x>=r.x0&&x<=r.x1&&z>=r.z0&&z<=r.z1&&Math.abs(y-r.y0)<1.6){best=r;break;} }return best;}
function roomAtL(x,z,lvl){for(const r of ROOMS) if(r.lvl===lvl&&x>=r.x0&&x<=r.x1&&z>=r.z0&&z<=r.z1) return r; return null;}
function defineRooms(){
  // ===== Ground floor: house 0..16 x 0..12, backyard 12..20, shed + playhouse in the yard
  room('study','G',0,6.6,0,4.8,{floor:'floor_wood',wall:'wp_green',name:'Study'});
  room('foyer','G',6.6,11.6,0,2.4,{floor:'floor_wood',wall:'wp_damask',name:'Foyer'});
  room('kitchenW','G',6.6,11.6,2.4,4.8,{floor:'linoleum',wall:'wp_kitchen',surf:'tile',name:'Kitchen'});
  room('kitchen','G',11.6,16,0,4.8,{floor:'linoleum',wall:'wp_kitchen',surf:'tile',name:'Kitchen'});
  room('living','G',0,6.6,4.8,12,{floor:'carpet',wall:'wp_damask',surf:'carpet',name:'Living Room'});
  room('dining','G',6.6,11.6,4.8,12,{floor:'floor_wood',wall:'wp_damask',name:'Dining Room'});
  room('stairG','G',11.6,16,4.8,9.6,{floor:'floor_wood',wall:'plaster',name:'Stair Closet',hole:[[14.6,16,5.6,8.8]]});
  room('backHall','G',11.6,16,9.6,12,{floor:'floor_wood',wall:'plaster',name:'Back Hall'});
  room('porch','G',7.4,11.6,-2.8,0,{floor:'stone',wall:'plaster',name:'Front Porch'});
  room('shed','G',11,14.4,15,18.4,{floor:'attic_wood',wall:'attic_wood',name:'Shed'});
  room('playhouse','G',2,5,15,18,{floor:'floor_wood',wall:'attic_wood',name:'Playhouse'});
  room('yard','G',0,16,12,20,{floor:'concrete',floorC:0x53603c,wall:'attic_wood',surf:'dirt',name:'Backyard',noSlab:true,noCeil:true});
  // ===== Upper floor (2nd)
  room('bed1','U',0,6.6,0,4.8,{floor:'floor_wood',wall:'wp_green',name:'Bedroom 1'});
  room('closet','U',0,3.4,4.8,8.4,{floor:'carpet',wall:'wp_damask',surf:'carpet',name:'Walk-In Closet'});
  room('bookshelf','U',3.4,6.6,4.8,8.4,{floor:'floor_wood',wall:'wp_green',name:'Bookshelf Room'});
  room('bed2','U',0,6.6,8.4,12,{floor:'carpet',wall:'wp_damask',surf:'carpet',name:'Bedroom 2'});
  room('hallU','U',6.6,11.6,0,12,{floor:'floor_wood',wall:'wp_damask',name:'Upstairs Hall',hole:[[7.6,10.4,1.2,2.6]]});
  room('bedStart','U',11.6,16,0,4.8,{floor:'floor_wood',wall:'wp_green',name:'Starting Bedroom'});
  room('stairU','U',11.6,16,4.8,9.6,{floor:'floor_wood',wall:'plaster',name:'Stair Landing',hole:[[12.5,14.3,5.6,8.8]]});
  room('bathU','U',11.6,16,9.6,12,{floor:'tile',wall:'tile',surf:'tile',name:'Bathroom'});
  // ===== Attic (3rd)
  room('special','A',0,6.4,0,6,{floor:'attic_wood',wall:'attic_wood',surf:'wood',name:'Special Room'});
  room('jail','A',6.4,10.4,0,6,{floor:'attic_wood',wall:'attic_wood',surf:'wood',name:'Jail Cell',hole:[[7.6,10.4,1.2,2.6]]});
  room('atticHall','A',10.4,16,0,6,{floor:'attic_wood',wall:'attic_wood',surf:'wood',name:'Attic Landing'});
  room('atticMain','A',0,16,6,12,{floor:'attic_wood',wall:'attic_wood',surf:'wood',name:"Attic / Spider's Lair"});
  // ===== Basement (sub-1)
  room('basementMain','B',0,16,0,8.4,{floor:'concrete',wall:'brick',surf:'conc',name:'Basement'});
  room('hiddenRoom','B',0,4,8.4,12,{floor:'concrete2',wall:'stone',surf:'conc',name:'Hidden Room',noGranny:true});
  room('dirtRoom','B',4,9,8.4,12,{floor:'concrete2',floorC:0x6a5a44,wall:'stone',surf:'dirt',name:'Dirt Room'});
  room('basementStore','B',9,16,8.4,12,{floor:'concrete',wall:'brick',surf:'conc',name:'Basement Store',hole:[[10.4,13.6,10,11.2]]});
  // ===== Cellar / garage level (sub-2)
  room('cellar','C',0,16,0,12,{floor:'concrete2',wall:'brick',surf:'conc',name:'Cellar Garage'});
  room('sauna','C',0,3.6,0,3.6,{floor:'attic_wood',wall:'attic_wood',surf:'wood',name:'Sauna'});
  room('shotgunTunnel','C',12,16,0,2.4,{floor:'concrete',floorC:0x6a5a44,wall:'stone',surf:'dirt',name:'Shotgun Tunnel'});
  room('garageTunnel','C',0,4,9.6,12,{floor:'concrete',wall:'stone',surf:'conc',name:'Garage Tunnel'});
}

const EXT={wall:'plaster'};
function wallMat(r){return r?M(r.wall,{r:0.95,n:1.1}):M('plaster',{r:0.95,c:0x777777});}
const TRIM=()=>M('plaster',{r:0.95,c:0x555555});
// wall along Z at x (thin in x). ops: [{c,w,h}] openings
function wallZ(x,z0,z1,lvl,ops=[],o={}){
  recWall('z',x,lvl,ops);
  const y0=LV[lvl],y1=y0+WH,mid=(z0+z1)/2; 
  const rp=roomAtL(x+0.5,mid,lvl),rn=roomAtL(x-0.5,mid,lvl);
  const mats=[wallMat(rp),wallMat(rn),TRIM(),TRIM(),TRIM(),TRIM()];
  ops=ops.slice().sort((a,b)=>a.c-b.c); let cur=z0;
  const seg=(a,b,ya,yb,c)=>{ if(b-a<0.02) return; const m=box(x-0.1,ya,a,x+0.1,yb,b,mats,{col:c,cy0:ya,cy1:yb,ts:3.2,v0:y0}); };
  for(const op of ops){const h=op.h||2.2; seg(cur,op.c-op.w/2,y0,y1,true); if(h<(y1-y0)-0.01) seg(op.c-op.w/2,op.c+op.w/2,y0+h,y1,true); if(op.win){ seg(op.c-op.w/2,op.c+op.w/2,y0,y0+op.win,true); } cur=op.c+op.w/2;}
  seg(cur,z1,y0,y1,true);
}
function wallX(z,x0,x1,lvl,ops=[],o={}){
  recWall('x',z,lvl,ops);
  const y0=LV[lvl],y1=y0+WH,mid=(x0+x1)/2;
  const rp=roomAtL(mid,z+0.5,lvl),rn=roomAtL(mid,z-0.5,lvl);
  const mats=[TRIM(),TRIM(),TRIM(),TRIM(),wallMat(rp),wallMat(rn)];
  ops=ops.slice().sort((a,b)=>a.c-b.c); let cur=x0;
  const seg=(a,b,ya,yb)=>{ if(b-a<0.02) return; box(a,ya,z-0.1,b,yb,z+0.1,mats,{col:true,cy0:ya,cy1:yb,ts:3.2,v0:y0}); };
  for(const op of ops){const h=op.h||2.2; seg(cur,op.c-op.w/2,y0,y1); if(h<(y1-y0)-0.01) seg(op.c-op.w/2,op.c+op.w/2,y0+h,y1); if(op.win) seg(op.c-op.w/2,op.c+op.w/2,y0,y0+op.win); cur=op.c+op.w/2;}
  seg(cur,x1,y0,y1);
}
// windows: moon glass + boards, placed in exterior walls
function windowsFor(){
  const gl=new THREE.MeshBasicMaterial({color:0x2a3a66});
  const glassMat=M('sky',{e:0x6c80c0,ei:0.9,c:0x222a44,r:0.1}); glassMat.map=TEX.sky;
  function win(x,z,lvl,axis){
    const y=LV[lvl]+1.5; const g=new THREE.Group(); 
    const pane=new THREE.Mesh(new THREE.PlaneGeometry(1.2,1.3),glassMat); g.add(pane);
    for(let i=0;i<3;i++){ const b=new THREE.Mesh(new THREE.BoxGeometry(1.5,0.14,0.05),M('attic_wood',{r:1})); b.position.set(0,-0.45+i*0.42,0.03); b.rotation.z=rnd(-0.12,0.12); g.add(b);}
    g.position.set(x,y,z); if(axis==='x'){g.rotation.y=Math.PI/2;} scene.add(g);
    // frame
    return g;
  }
  return win;
}
const WIN=[];
function buildShell(){
  const win=windowsFor();
  const W1=c=>({c,w:1.2,h:2.2,win:0.9});        // window
  const DR=(c,w=1.2,h=2.3)=>({c,w,h});          // door opening
  const OP=(c,w=2.4,h=2.4)=>({c,w,h});          // open passage
  const VT=(c,w=1.0,h=1.18)=>({c,w,h});         // crawl vent
  const EXT_N={G:[DR(9.5,1.4,2.3),W1(3),W1(5.6),W1(13.6)], U:[W1(3),W1(5.6),W1(9.0),W1(13.6)], A:[W1(3),W1(13)]};
  const EXT_S={G:[DR(14,1.4,2.3),W1(3.4),W1(8),W1(10.4)], U:[W1(2),W1(5),W1(9),W1(13.6)], A:[W1(4),W1(12)]};
  const EXT_W={G:[W1(2.4),W1(7.6),W1(10.4)], U:[W1(2.4),W1(6.6),W1(10.4)], A:[W1(3),W1(9)]};
  const EXT_E={G:[W1(2.4),W1(10.6)], U:[W1(2.4),W1(10.8)], A:[W1(3),W1(9)]};
  for(const lvl of ['G','U','A']){
    wallX(0,0,16,lvl,EXT_N[lvl]); wallX(12,0,16,lvl,EXT_S[lvl]);
    wallZ(0,0,12,lvl,EXT_W[lvl]); wallZ(16,0,12,lvl,EXT_E[lvl]);
    for(const o of EXT_N[lvl]) if(o.win) win(o.c,0.12,lvl,'z');
    for(const o of EXT_S[lvl]) if(o.win) win(o.c,11.88,lvl,'z');
    for(const o of EXT_W[lvl]) if(o.win) win(0.12,o.c,lvl,'x');
    for(const o of EXT_E[lvl]) if(o.win) win(15.88,o.c,lvl,'x');
  }
  // basement + cellar shell (no windows)
  for(const lvl of ['B','C']){ wallX(0,0,16,lvl,[]); wallX(12,0,16,lvl,[]); wallZ(0,0,12,lvl,[]); wallZ(16,0,12,lvl,[]); }
  // ---- ground floor interior
  wallX(4.8,0,16,'G',[DR(2.5),OP(9.1,3.4,2.4)]);      // study|living, kitchenW|dining
  wallX(2.4,6.6,11.6,'G',[OP(9.1,3.4,2.4)]);          // foyer|kitchenW
  wallZ(6.6,0,4.8,'G',[DR(1.8)]);                     // study door
  wallZ(11.6,0,4.8,'G',[OP(1.2,1.6,2.4)]);            // foyer -> kitchen
  wallZ(6.6,4.8,12,'G',[OP(7.5,3.0,2.4)]);            // living|dining
  wallZ(11.6,4.8,9.6,'G',[DR(7.6)]);                  // dining -> stair closet
  wallX(9.6,11.6,16,'G',[]);                          // stair closet | back hall
  wallZ(11.6,9.6,12,'G',[OP(10.6,1.6,2.4)]);          // dining -> back hall
  // ---- upper floor interior
  wallX(4.8,0,6.6,'U',[DR(1.8)]);                     // bedroom1 -> closet
  wallX(4.8,11.6,16,'U',[]);                          // starting bedroom | stair landing
  wallX(8.4,0,6.6,'U',[]);                            // closet|bedroom2, bookshelf|bedroom2
  wallZ(3.4,4.8,8.4,'U',[DR(6.6)]);                   // closet|bookshelf
  wallZ(6.6,0,4.8,'U',[DR(1.8)]);                     // bedroom1 -> hall
  wallZ(6.6,4.8,8.4,'U',[DR(6.4)]);                   // bookshelf -> hall
  wallZ(6.6,8.4,12,'U',[DR(10.0),VT(11.35)]);         // bedroom2 -> hall + crawl vent
  wallZ(11.6,0,4.8,'U',[DR(1.8)]);                    // starting bedroom -> hall
  wallZ(11.6,4.8,9.6,'U',[OP(7.6,1.2,2.4)]);          // stair landing -> hall
  wallX(9.6,11.6,16,'U',[DR(13.8)]);                  // bathroom door
  // ---- attic interior
  wallZ(6.4,0,6,'A',[DR(2.6,1.2,2.2)]);               // special room | jail
  wallZ(10.4,0,6,'A',[DR(2.0,1.2,2.2)]);              // jail | attic landing
  wallX(6,0,16,'A',[DR(2.6,1.2,2.2),OP(13.2,2.4,2.4),VT(11.0)]); // special->attic, landing->attic + vent
  // ---- basement interior
  wallX(8.4,0,16,'B',[DR(2.0,1.2,2.2),DR(6.0,1.2,2.2),OP(11.0,2.0,2.4),{c:15.3,w:1.6,h:3.2}]);
  wallZ(4,8.4,12,'B',[]); wallZ(9,8.4,12,'B',[]);
  // ---- cellar interior
  wallZ(3.6,0,3.6,'C',[DR(1.8,1.2,2.1)]); wallX(3.6,0,3.6,'C',[]);
  wallX(2.4,12,16,'C',[OP(13.6,1.6,2.2)]); wallZ(12,0,2.4,'C',[]);
  wallX(9.6,0,4,'C',[OP(2.0,1.6,2.2)]); wallZ(4,9.6,12,'C',[]);
  // ---- backyard fence + shed + playhouse
  fence(0,12,0,20); fence(16,12,16,20); fence(0,20,16,20);
  wallZ(11,15,18.4,'G',[DR(16.8,1.2,2.2)]); wallZ(14.4,15,18.4,'G',[]);
  wallX(15,11,14.4,'G',[]); wallX(18.4,11,14.4,'G',[]);
  wallZ(2,15,18,'G',[]); wallZ(5,15,18,'G',[]);
  wallX(15,2,5,'G',[DR(3.6,1.2,2.2)]); wallX(18,2,5,'G',[]);
  // porch posts
  const pm=M('furn_wood',{r:0.9,c:0x6a5a48});
  for(const px of [7.6,11.4]) box(px-0.1,LV.G,-2.7,px+0.1,LV.G+2.5,-2.5,pm,{col:true});
  box(7.4,LV.G+2.5,-2.8,11.6,LV.G+2.75,0,pm,{ts:2});
}
function fence(x0,z0,x1,z1){
  const m=M('attic_wood',{r:1,c:0x5c4a38}); const h=1.6;
  if(Math.abs(x1-x0)<0.01){ box(x0-0.09,LV.G,z0,x0+0.09,LV.G+h,z1,m,{col:true,cy0:LV.G,cy1:LV.G+h,ts:1.6}); }
  else { box(x0,LV.G,z0-0.09,x1,LV.G+h,z0+0.09,m,{col:true,cy0:LV.G,cy1:LV.G+h,ts:1.6}); }
}

function rail(x0,y0,z0,x1,y1,z1){
  const m=M('furn_wood',{r:0.7}); box(x0,y0,z0,x1,y1,z1,m,{col:true,cast:true,cy0:y0,cy1:y1+0.3}); }
// floors & ceilings (slab per room with holes)
function buildFloors(){
  for(const r of ROOMS){
    if(r.noSlab) continue;
    const y=r.y0, t=0.28; const top=M(r.floor,{r:0.85,n:1.2,c:r.floorC}); const bot=M('ceiling',{r:1});
    const mats=[bot,bot,top,bot,bot,bot];
    const holes=r.hole||[];
    let rects=[[r.x0,r.x1,r.z0,r.z1]];
    for(const h of holes){ const out=[]; for(const [a,b,c,d] of rects){
      const ix0=Math.max(a,h[0]),ix1=Math.min(b,h[1]),iz0=Math.max(c,h[2]),iz1=Math.min(d,h[3]);
      if(ix0>=ix1||iz0>=iz1){out.push([a,b,c,d]);continue;}
      if(ix0>a) out.push([a,ix0,c,d]); if(ix1<b) out.push([ix1,b,c,d]); if(iz0>c) out.push([ix0,ix1,c,iz0]); if(iz1<d) out.push([ix0,ix1,iz1,d]);
    } rects=out; }
    for(const [a,b,c,d] of rects){ box(a,y-t,c,b,y,d,mats,{ts:r.floor==='carpet'?3:2.2}); }
  }
  // backyard ground (a step below the house floor)
  box(0,-0.34,12,16,-0.06,20,M('concrete',{r:1,n:0.6,c:0x53603c}),{ts:4});
  // outside ground plane
  const gm=new THREE.Mesh(new THREE.PlaneGeometry(400,400),flat(0x0a1208,{r:1})); gm.rotation.x=-Math.PI/2; gm.position.set(8,-0.36,10); scene.add(gm);
  // roofs
  box(-0.3,LV.A+WH,-0.3,16.3,LV.A+WH+0.3,12.3,M('attic_wood',{r:1,c:0x4a4038}),{ts:3});
  box(10.8,LV.G+WH,14.8,14.6,LV.G+WH+0.24,18.6,M('attic_wood',{r:1,c:0x3a3228}),{ts:2});
  box(1.8,LV.G+WH,14.8,5.2,LV.G+WH+0.24,18.2,M('attic_wood',{r:1,c:0x3a3228}),{ts:2});
}

// ===== Doors =====
const KEYNAMES={red:'Study Key',green:'Cellar Key',blue:'Bedroom Key',gold:'Front Door Key',silver:'Padlock Key',secret:'Hidden Catch',brass:'Crow Room Key'};
function makeDoor(o){
  // o:{x,z,lvl,axis:'z' (wall along z => door in plane x) | 'x', w, lock:[keys], a:roomA,b:roomB, swing:1|-1, hinge:-1|1}
  const y0=LV[o.lvl],w=o.w||1.2,h=o.h||2.2; const d={o,y0,w,h,open:false,ang:0,target:0,lock:(o.lock||[]).slice(),broken:false,id:DOORS.length};
  const pivot=new THREE.Group(); const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,0.07),M(o.mat||'door_wood',{r:0.8,n:1})); mesh.position.set(w/2,h/2,0); worldUV(mesh.geometry,1.6); mesh.castShadow=true; mesh.receiveShadow=true; pivot.add(mesh);
  const knob=new THREE.Mesh(new THREE.SphereGeometry(0.05,10,10),M('rust',{m:0.8,r:0.35,c:0xcfa84a})); knob.position.set(w-0.12,1.0,0.07); pivot.add(knob); const knob2=knob.clone(); knob2.position.z=-0.07; pivot.add(knob2);
  // frame
  const fm=M('furn_wood',{r:0.7,c:0x7a5a40}); 
  const fr=(ww,hh,dd,px,py,pz)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(ww,hh,dd),fm);b.position.set(px,py,pz);return b;};
  const grp=new THREE.Group();
  if(o.axis==='z'){ // wall along z at x, door spans z
    const hz=o.z-w/2*(o.hinge||1)*-1; 
    pivot.position.set(o.x,y0,o.z-w/2); pivot.rotation.y=-Math.PI/2; // local +x -> world +z? rotation.y=-90 maps local x -> world +z
    d.hinge={x:o.x,z:o.z-w/2}; d.center={x:o.x,z:o.z};
    grp.add(fr(0.08,h+0.08,w+0.16,o.x,y0+h/2,o.z)); 
  } else { pivot.position.set(o.x-w/2,y0,o.z); d.hinge={x:o.x-w/2,z:o.z}; d.center={x:o.x,z:o.z}; grp.add(fr(w+0.16,h+0.08,0.08,o.x,y0+h/2,o.z)); }
  grp.children[0].material=fm; grp.children[0].scale.set(1,1,1); 
  // frame is a solid block; shrink to jambs using scale hack: make thin frame via 3 pieces instead
  grp.clear();
  if(o.axis==='z'){ grp.add(fr(0.26,h,0.1,o.x,y0+h/2,o.z-w/2-0.05)); grp.add(fr(0.26,h,0.1,o.x,y0+h/2,o.z+w/2+0.05)); grp.add(fr(0.26,0.1,w+0.2,o.x,y0+h+0.05,o.z)); }
  else { grp.add(fr(0.1,h,0.26,o.x-w/2-0.05,y0+h/2,o.z)); grp.add(fr(0.1,h,0.26,o.x+w/2+0.05,y0+h/2,o.z)); grp.add(fr(w+0.2,0.1,0.26,o.x,y0+h+0.05,o.z)); }
  scene.add(grp); scene.add(pivot); pivot.userData.dyn=true; d.pivot=pivot;
  // collider (closed)
  d.col=o.axis==='z'? {x0:o.x-0.08,x1:o.x+0.08,z0:o.z-w/2,z1:o.z+w/2,y0,y1:y0+h,t:'door',door:d} : {x0:o.x-w/2,x1:o.x+w/2,z0:o.z-0.08,z1:o.z+0.08,y0,y1:y0+h,t:'door',door:d};
  COL.push(d.col);
  d.swing=o.swing||1; d.pos=new THREE.Vector3(o.x,y0+1.1,o.z);
  d.name=o.name||'Door';
  interact.push({pos:d.pos,r:2.1,prompt:()=>d.lock.length?('Locked: needs '+d.lock.map(k=>KEYNAMES[k]).join(' + ')+' ('+(d.lock.filter(k=>G.keys.has(k)).length?'[E] unlock':'no key')+')'):(d.open?'[E] Close door   |   hold click + drag mouse to swing it':'[E] Open door   |   hold click + drag mouse to swing it'),act:()=>doorUse(d),door:d});
  DOORS.push(d); return d;
}
function setDoorAngle(d){ const base=d.o.axis==='z'?-Math.PI/2:0; d.pivot.rotation.y=base+d.swing*d.ang; }
function doorUse(d,byGranny){
  if(d.plank){ if(byGranny) return false; sfx('locked',{vol:0.8}); G.msg('The door is barred with planks. Find a crowbar.'); return false; }
  if(d.lock.length){
    if(byGranny) return false;
    const have=d.lock.filter(k=>G.keys.has(k));
    if(have.length){ for(const k of have){ d.lock.splice(d.lock.indexOf(k),1); } sfx('unlock',{pos:null}); G.msg(have.map(k=>KEYNAMES[k]).join(', ')+' used'); noise(d.pos,5); if(d.lock.length) G.msg('Still locked: needs '+d.lock.map(k=>KEYNAMES[k]).join(' + ')); else {  } return true; }
    sfx('locked',{vol:0.9}); noise(d.pos,4); G.msg('Locked. You need: '+d.lock.map(k=>KEYNAMES[k]).join(' + ')); return false; }
  d.open=!d.open; d.target=d.open?1.85:0;
  if(d.open){ sfx('door_open'+((Math.random()*6)|0),{pos:d.pos,range:30,vol:0.8}); noise(d.pos,byGranny?3:5,d); } else { sfx('door_close'+((Math.random()*4)|0),{pos:d.pos,range:30}); noise(d.pos,byGranny?5:8,d); }
  return true;
}
function slamDoor(d){ d.open=false;d.target=0;d.ang=0;setDoorAngle(d);d.col.off=false; sfx('door_slam',{pos:d.pos,range:40}); noise(d.pos,16,d); }
updaters.push(dt=>{ for(const d of DOORS){ if(d.drag){ d.col.off=d.ang>0.55; continue; } if(Math.abs(d.ang-d.target)>0.001){ d.ang+=(d.target-d.ang)*Math.min(1,dt*(d.target>0?2.1:5)); setDoorAngle(d);} d.col.off=d.ang>0.55; } });

// ===== Props =====
const W3=(x,y,z)=>new THREE.Vector3(x,y,z); const BOOKC=[0x4a2a22,0x2a3a4a,0x3a4a2a,0x5a4a2a,0x3a2a4a,0x4a2a3a,0x22332a,0x55503f];
function G3(x,y,z,rot=0){const g=new THREE.Group();g.position.set(x,y,z);g.rotation.y=rot*Math.PI/2;scene.add(g);return g;}
function fcol(x,z,w,d,y0,h,rot=0){ if(rot%2){[w,d]=[d,w];} return col(x-w/2,y0,z-d/2,x+w/2,y0+h,z+d/2,'furn'); }
const WOOD=()=>M('furn_wood',{r:0.6,n:1}), DARKW=()=>M('furn_wood',{r:0.7,c:0x998877}), CLOTH=(c)=>M('fabric',{r:1,c}), METAL=()=>M('rust',{r:0.5,m:0.6,c:0xaaaaaa});
function lampAt(x,y,z,o={}){ // ceiling bulb
  const l={x,y,z,on:o.on??true,color:o.color||0xffd9a0,int:o.int||14,room:o.room,flick:o.flick||0,k:o.on??true?1:0};
  const m=new THREE.Mesh(new THREE.SphereGeometry(0.1,10,10),MS({color:0x222222,emissive:0xffd9a0,emissiveIntensity:l.on?2:0})); m.position.set(x,y,z); m.userData.dyn=true; scene.add(m); l.mesh=m;
  const cord=new THREE.Mesh(new THREE.CylinderGeometry(0.01,0.01,3.2-y%3.2<1?0.4:0.4),flat(0x111111)); cord.position.set(x,y+0.25,z); scene.add(cord);
  LAMPS.push(l); return l;
}
function switchFor(room,x,y,z,lamps){
  const m=new THREE.Mesh(new THREE.BoxGeometry(0.1,0.14,0.03),flat(0xcfc7a8)); m.position.set(x,y,z); scene.add(m);
  interact.push({pos:W3(x,y,z),r:1.7,prompt:()=>'[E] Light switch',act:()=>{ const on=!lamps[0].on; for(const l of lamps) l.on=on; sfx('switch',{pos:W3(x,y,z),range:15}); noise(W3(x,y,z),3); }});
}
function bed(x,z,y0,rot,o={}){ rec('bed',arguments);
  const g=G3(x,y0,z,rot); const w=1.7,d=2.1;
  lbox(g,w,0.35,d,0,0.45,0,WOOD()); lbox(g,w,0.12,0.12,0,0.95,-d/2+0.05,WOOD()); lbox(g,w,0.9,0.1,0,0.7,-d/2+0.05,WOOD()); lbox(g,w,0.55,0.08,0,0.45,d/2,WOOD());
  lbox(g,w-0.1,0.25,d-0.1,0,0.77,0.02,M('fabric',{r:1,c:o.c||0xbbaaaa}),{ts:1});
  lbox(g,0.65,0.16,0.4,-0.4,0.97,-d/2+0.35,CLOTH(0xdddddd)); lbox(g,0.65,0.16,0.4,0.4,0.97,-d/2+0.35,CLOTH(0xdddddd));
  fcol(x,z,w,d,y0,0.9,rot);
  return g;
}
function wardrobe(x,z,y0,rot,id,hideCam){ rec('wardrobe',arguments);
  const g=G3(x,y0,z,rot); const w=1.4,d=0.65,h=2.1;
  lbox(g,w,h,d,0,h/2,0,WOOD()); const dm=M('door_wood',{r:0.6,c:0xaa9988});
  const l=lbox(g,w/2-0.03,h-0.15,0.05,-w/4,h/2,d/2+0.01,dm),r=lbox(g,w/2-0.03,h-0.15,0.05,w/4,h/2,d/2+0.01,dm);
  lbox(g,0.04,0.2,0.04,-0.06,1.0,d/2+0.06,METAL()); lbox(g,0.04,0.2,0.04,0.06,1.0,d/2+0.06,METAL());
  fcol(x,z,w,d,y0,h,rot);
  const fwd=new THREE.Vector3(0,0,1).applyAxisAngle(new THREE.Vector3(0,1,0),rot*Math.PI/2);
  const spot={id,type:'wardrobe',pos:W3(x+fwd.x*0.9,y0+1.1,z+fwd.z*0.9),inside:W3(x,y0+1.55,z),look:Math.atan2(-fwd.x,-fwd.z)*0+Math.atan2(fwd.x,fwd.z)+Math.PI,exit:W3(x+fwd.x*1.1,y0,z+fwd.z*1.1),door:[l,r],room:null,y0};
  spot.lookYaw=Math.atan2(-fwd.x,-fwd.z)*-1; 
  // yaw convention: yaw=atan2(-dx,-dz) forward vector (-sin yaw,-cos yaw)
  spot.yaw=Math.atan2(-fwd.x,-fwd.z)+Math.PI*0; 
  SPOTS.push(spot); addHideInteract(spot); return spot;
}
function bedHide(x,z,y0,rot,id){ rec('bedHide',arguments); // under bed: low camera
  const fwd=new THREE.Vector3(1,0,0).applyAxisAngle(new THREE.Vector3(0,1,0),rot*Math.PI/2); // side of bed
  const spot={id,type:'bed',pos:W3(x+fwd.x*1.4,y0+0.6,z+fwd.z*1.4),inside:W3(x,y0+0.38,z),exit:W3(x+fwd.x*1.5,y0,z+fwd.z*1.5),y0,yaw:Math.atan2(fwd.x,fwd.z)+Math.PI*0};
  spot.yaw=Math.atan2(-fwd.x*1,-fwd.z*1)*-1+Math.PI; spot.yaw=Math.atan2(fwd.x,fwd.z)+Math.PI; spot.yaw=Math.atan2(-fwd.x,-fwd.z)*1; spot.yaw=Math.atan2(fwd.x,fwd.z); 
  // face outward from bed: forward = fwd; yaw so that (-sin yaw,-cos yaw)=fwd => yaw=atan2(-fwd.x,-fwd.z)
  spot.yaw=Math.atan2(-fwd.x,-fwd.z);
  SPOTS.push(spot); addHideInteract(spot); return spot;
}
function addHideInteract(spot){ interact.push({pos:spot.pos,r:1.6,prompt:()=>'[E] Hide',act:()=>enterHide(spot),narrow:true}); }
function table(x,z,y0,w,d,h=0.78,mat){ rec('table',arguments); const g=G3(x,y0,z,0); lbox(g,w,0.07,d,0,h,0,mat||WOOD()); for(const sx of[-1,1])for(const sz of[-1,1]) lbox(g,0.07,h,0.07,sx*(w/2-0.08),h/2,sz*(d/2-0.08),mat||WOOD()); col(x-w/2,y0,z-d/2,x+w/2,y0+h,z+d/2); return g;}
function chair(x,z,y0,rot){ rec('chair',arguments); const g=G3(x,y0,z,rot); lbox(g,0.45,0.05,0.45,0,0.45,0,WOOD()); lbox(g,0.45,0.5,0.05,0,0.72,-0.2,WOOD()); for(const sx of[-1,1])for(const sz of[-1,1]) lbox(g,0.05,0.45,0.05,sx*0.2,0.22,sz*0.2,WOOD()); fcol(x,z,0.45,0.45,y0,0.9,rot);}
function sofa(x,z,y0,rot,c=0x5a2a2a){ rec('sofa',arguments); const g=G3(x,y0,z,rot); const cm=CLOTH(c); lbox(g,2.2,0.45,0.9,0,0.3,0,cm); lbox(g,2.2,0.55,0.25,0,0.78,-0.35,cm); for(const s of[-1,1]) lbox(g,0.25,0.35,0.9,s*1.0,0.6,0,cm); fcol(x,z,2.2,0.9,y0,0.9,rot); }
function shelf(x,z,y0,rot,w=1.6,h=2.2,books=true){ rec('shelf',arguments); const g=G3(x,y0,z,rot); const d=0.35; lbox(g,w,h,0.04,0,h/2,-d/2,WOOD()); for(const s of[-1,1]) lbox(g,0.04,h,d,s*w/2,h/2,0,WOOD()); for(let i=0;i<=5;i++) lbox(g,w,0.04,d,0,0.05+i*(h-0.1)/5,0,WOOD());
  if(books) for(let i=0;i<5;i++){ let px=-w/2+0.1; while(px<w/2-0.15){ const bw=rnd(0.03,0.07),bh=rnd(0.22,0.34); lbox(g,bw,bh,0.22,px,0.08+i*(h-0.1)/5+bh/2,0.02,flat(BOOKC[(Math.random()*BOOKC.length)|0],{r:0.9}),{cast:false}); px+=bw+0.005; } }
  fcol(x,z,w,d,y0,h,rot); }
function counter(x,z,y0,rot,w=2.4,d=0.65){ rec('counter',arguments); const g=G3(x,y0,z,rot); lbox(g,w,0.88,d,0,0.44,0,M('wp_kitchen',{r:0.6,c:0xccbbaa})); lbox(g,w+0.04,0.05,d+0.04,0,0.9,0,M('tile',{r:0.4,c:0xdddddd})); fcol(x,z,w,d,y0,0.92,rot); return g;}
function fridge(x,z,y0,rot){ rec('fridge',arguments); const g=G3(x,y0,z,rot); lbox(g,0.8,1.8,0.75,0,0.9,0,M('rust',{r:0.4,m:0.4,c:0xe0e0d8})); lbox(g,0.04,0.5,0.04,0.3,1.2,0.4,METAL()); fcol(x,z,0.8,0.75,y0,1.8,rot);}
function crate(x,z,y0,s=0.7,rot=0){ rec('crate',arguments); const g=G3(x,y0,z,rot*0.3); lbox(g,s,s,s,0,s/2,0,M('attic_wood',{r:1,c:0xaa9977})); col(x-s/2,y0,z-s/2,x+s/2,y0+s,z+s/2); return g; }
function barrel(x,z,y0){ rec('barrel',arguments); const g=G3(x,y0,z,0); cyl(g,0.32,0.28,0.9,0,0.45,0,M('rust',{r:0.6,m:0.5,c:0x887766}),16); col(x-0.3,y0,z-0.3,x+0.3,y0+0.9,z+0.3); }
function rug(x,z,y0,w,d){ rec('rug',arguments); const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),M('carpet',{r:1,c:0xbb9988})); m.rotation.x=-Math.PI/2; m.position.set(x,y0+0.015,z); m.receiveShadow=true; scene.add(m); m.material.map.repeat.set(1,1); }
function painting(x,y,z,rotY,idx,w=0.9){ rec('painting',arguments); const g=G3(x,y,z,0); g.rotation.y=rotY; const m=new THREE.Mesh(new THREE.PlaneGeometry(w,w*1.25),MS({map:TEX['paint'+(idx%24)],roughness:0.8})); g.add(m); scene.add(g); }
function toilet(x,z,y0,rot){ rec('toilet',arguments); const g=G3(x,y0,z,rot); const pm=M('tile',{r:0.3,c:0xeeeeee}); lbox(g,0.4,0.4,0.55,0,0.2,0.1,pm); lbox(g,0.42,0.4,0.2,0,0.6,-0.25,pm); fcol(x,z,0.45,0.6,y0,0.8,rot);}
function tub(x,z,y0,rot){ rec('tub',arguments); const g=G3(x,y0,z,rot); const pm=M('tile',{r:0.3,c:0xdddddd}); lbox(g,1.7,0.55,0.75,0,0.28,0,pm); lbox(g,1.5,0.1,0.55,0,0.56,0,flat(0x2a3a2a,{r:0.2})); fcol(x,z,1.7,0.75,y0,0.6,rot);}
function sink(x,z,y0,rot){ rec('sink',arguments); const g=G3(x,y0,z,rot); lbox(g,0.55,0.12,0.4,0,0.85,0,M('tile',{c:0xeeeeee,r:0.3})); lbox(g,0.12,0.8,0.12,0,0.4,0.05,M('tile',{c:0xdddddd})); fcol(x,z,0.55,0.4,y0,0.9,rot); }
function mirrorFrame(x,y,z,rotY){ const g=G3(x,y,z,0); g.rotation.y=rotY; const m=new THREE.Mesh(new THREE.PlaneGeometry(0.6,0.8),MS({color:0x5a6870,roughness:0.08,metalness:0.9})); g.add(m);} 
function clockProp(x,z,y0,rot){ rec('clockProp',arguments); const g=G3(x,y0,z,rot); lbox(g,0.5,2.0,0.3,0,1.0,0,WOOD()); lbox(g,0.36,0.36,0.04,0,1.5,0.16,flat(0xddd0b0)); lbox(g,0.02,0.15,0.02,0,1.54,0.19,flat(0x111111)); lbox(g,0.1,0.02,0.02,0.04,1.5,0.19,flat(0x111111)); fcol(x,z,0.5,0.3,y0,2.0,rot); }
// container (drawer / cabinet) with items
const LOC=[];
function container(x,y,z,label,items,o={}){ rec('container',arguments);
  const st={open:false,looted:false,items:items.slice()};
  const pos=W3(x,y,z); LOC.push({pos,items:st.items,label,r:o.r||1.9}); const g=o.mesh;
  interact.push({pos,r:o.r||1.9,prompt:()=>st.open?('[E] Close '+label):('[E] Search '+label),act:()=>{
    st.open=!st.open; sfx(st.open?'drawer_open':'drawer_close',{pos,range:18,vol:0.8}); noise(pos,3.5);
    if(g){ g.userData.t=st.open?1:0; }
    if(st.open&&!st.looted){ st.looted=true; if(!st.items.length) G.msg('Empty.'); for(const it of st.items) giveItem(it); }
  }});
  if(g){ g.userData.dyn=true; g.userData.t=0; g.userData.base=g.position.clone(); g.userData.dir=o.dir||new THREE.Vector3(0,0,0.35); updaters.push(dt=>{ const a=g.userData; const cur=a.cur||0; const n=cur+(a.t-cur)*Math.min(1,dt*8); a.cur=n; g.position.copy(a.base).addScaledVector(a.dir,n);}); }
  return st;
}
function nightstand(x,z,y0,rot,items,label='nightstand'){ rec('nightstand',arguments); const g=G3(x,y0,z,rot); lbox(g,0.5,0.6,0.4,0,0.3,0,WOOD()); const dr=lbox(g,0.44,0.2,0.04,0,0.4,0.21,M('door_wood',{c:0xbb9977})); fcol(x,z,0.5,0.4,y0,0.6,rot);
  const fwd=new THREE.Vector3(0,0,1).applyAxisAngle(new THREE.Vector3(0,1,0),rot*Math.PI/2);
  container(x+fwd.x*0.3,y0+0.5,z+fwd.z*0.3,label,items,{mesh:dr,dir:new THREE.Vector3(0,0,0.28)});
  // make drawer move in world dir: dr is child of g (rotated), local dir ok
  return g; }
function cabinetBox(x,z,y0,rot,w,h,items,label,yHeight){ rec('cabinetBox',arguments); const g=G3(x,y0,z,rot); const d=0.4; lbox(g,w,h,d,0,yHeight+h/2,0,WOOD()); const dr=lbox(g,w-0.1,h-0.1,0.04,0,yHeight+h/2,d/2+0.02,M('door_wood',{c:0xbbaa99})); const fwd=new THREE.Vector3(0,0,1).applyAxisAngle(new THREE.Vector3(0,1,0),rot*Math.PI/2); container(x+fwd.x*0.5,y0+yHeight+h/2,z+fwd.z*0.5,label,items,{mesh:dr,dir:new THREE.Vector3(0,0,0.3)}); return g;}
// ===== Items =====
const ITEMS={
  red:{type:'key',name:'Study Key',col:0xc03030},green:{type:'key',name:'Cellar Key',col:0x30a050},blue:{type:'key',name:'Bedroom Key',col:0x3060d0},gold:{type:'key',name:'Front Door Key',col:0xffd040},silver:{type:'key',name:'Padlock Key',col:0xcfd8e0},secret:{type:'key',name:'Hidden Catch',col:0x999999},brass:{type:'key',name:'Crow Room Key',col:0xb5832a},
  crowbar:{type:'tool',name:'Crowbar'},pistol:{type:'gun',name:'Pistol'},ammo:{type:'ammo',name:'Ammo (+3)'},bottle:{type:'throw',name:'Bottle'},plate:{type:'throw',name:'Plate'},vase:{type:'throw',name:'Vase'}
};
function giveItem(id){
  const it=ITEMS[id]; if(!it) return;
  sfx(it.type==='key'?'key':'pick',{vol:0.9});
  if(it.type==='key'){ G.keys.add(id); G.msg('Found: '+it.name); }
  else if(it.type==='ammo'){ G.ammo+=3; G.msg('Found: 3 bullets'); }
  else if(it.type==='gun'){ G.hasGun=true; G.ammo+=2; G.held=null; G.msg('Found: Pistol (stuns Granny). Click to shoot'); }
  else if(it.type==='tool'){ G.held=id; G.msg('Holding: '+it.name); G.tools.add(id); }
  else { if(G.held&&G.held!=='crowbar') {} G.held=id; G.msg('Holding: '+it.name+'  (Space to throw, Q to drop)'); }
  hudUpdate();
}
function pickup(id,x,y,z,rot=0){ rec('pickup',arguments);
  const it=ITEMS[id]; let mesh;
  const g=new THREE.Group(); g.position.set(x,y,z); g.rotation.y=rot;
  if(it.type==='key'){ const m=MS({color:it.col,metalness:0.9,roughness:0.3,emissive:it.col,emissiveIntensity:0.25}); const r=new THREE.Mesh(new THREE.TorusGeometry(0.04,0.012,8,16),m); g.add(r); const s=new THREE.Mesh(new THREE.CylinderGeometry(0.01,0.01,0.12,8),m); s.rotation.z=Math.PI/2; s.position.x=0.09; g.add(s); }
  else if(id==='crowbar'){ const m=METAL(); const s=new THREE.Mesh(new THREE.CylinderGeometry(0.015,0.015,0.6,8),m); s.rotation.z=Math.PI/2; g.add(s); }
  else if(id==='bottle'){ cyl(g,0.04,0.04,0.22,0,0.11,0,MS({color:0x2a5a30,transparent:true,opacity:0.8,roughness:0.1}),10); cyl(g,0.015,0.02,0.1,0,0.27,0,MS({color:0x2a5a30,roughness:0.1}),10);}
  else if(id==='plate'){ cyl(g,0.15,0.1,0.03,0,0.015,0,flat(0xddddcc,{r:0.2}),16); }
  else if(id==='vase'){ cyl(g,0.08,0.12,0.3,0,0.15,0,M('stone',{c:0x6a8aaa,r:0.3}),14); }
  else if(id==='pistol'){ lbox(g,0.2,0.07,0.03,0,0.04,0,flat(0x222222,{m:0.8,r:0.3})); lbox(g,0.05,0.12,0.03,-0.07,-0.02,0,flat(0x442211)); }
  else if(id==='ammo'){ lbox(g,0.1,0.05,0.07,0,0.025,0,flat(0xb08830,{m:0.7,r:0.3})); }
  g.traverse(o=>{o.castShadow=false}); g.userData.dyn=true; scene.add(g);
  const pos=W3(x,y+0.05,z); LOC.push({pos,items:[id],label:'pickup '+id,r:1.8}); const e={pos,r:1.8,prompt:()=>'[E] Pick up '+it.name,act:()=>{ if(it.type==='throw'&&G.held&&G.held!=='crowbar'){ } giveItem(id); scene.remove(g); interact.splice(interact.indexOf(e),1); },small:true};
  interact.push(e); updaters.push(dt=>{ if(it.type==='key'){ g.rotation.y+=dt*1.5; } }); return e;
}
// glow sprite for keys so they can be found
function glint(x,y,z,color){ const l=new THREE.PointLight(color,0.6,2.2,2); l.position.set(x,y+0.1,z); scene.add(l); }

// ===== Level population =====
// ===== Level population =====
const RAMPS=[
  {axis:'z',x0:12.5,x1:14.3,z0:5.6,z1:8.8,yTop:LV.U,yBot:LV.G,top:5.6,bot:8.8},    // ground -> upper floor
  {axis:'z',x0:14.6,x1:16.0,z0:5.6,z1:8.8,yTop:LV.G,yBot:LV.B,top:8.8,bot:5.6},    // ground -> basement (down)
  {axis:'x',x0:7.6,x1:10.4,z0:1.2,z1:2.6,yTop:LV.A,yBot:LV.U,top:10.4,bot:7.6},    // upper floor -> attic
  {axis:'x',x0:10.4,x1:13.6,z0:10.0,z1:11.2,yTop:LV.B,yBot:LV.C,top:10.4,bot:13.6} // basement -> cellar (down)
];
function rampT(r,x,z){ const v=(r.axis==='x')?x:z; return clamp((v-r.bot)/(r.top-r.bot),0,1); }
function rampY(r,x,z){ const t=rampT(r,x===undefined?r.x0:x,z===undefined?r.z0:z); return r.yBot+(r.yTop-r.yBot)*t; }
function groundY(x,z,y){
  for(const r of RAMPS){ if(x>=r.x0&&x<=r.x1&&z>=r.z0-0.01&&z<=r.z1+0.01){ const ry=rampY(r,x,z); if(Math.abs(ry-y)<=0.65) return ry; } }
  let best=LV.G,bd=1e9; for(const k in LV){ const d=Math.abs(LV[k]-y); if(d<bd){bd=d;best=LV[k];} } return best;
}
function stairsVis(r){
  const n=16; const mat=M('floor_wood',{r:0.8,n:1,c:0xaa9988});
  for(let i=0;i<n;i++){ const t0=i/n,t1=(i+1)/n; const a=r.bot+(r.top-r.bot)*t0, b=r.bot+(r.top-r.bot)*t1; const y=r.yBot+(r.yTop-r.yBot)*t1;
    const lo=Math.min(a,b), hi=Math.max(a,b);
    if(r.axis==='x') box(lo,r.yBot-0.06,r.z0,hi,y,r.z1,mat,{ts:1.2});
    else box(r.x0,r.yBot-0.06,lo,r.x1,y,hi,mat,{ts:1.2});
  }
}

function hideSpot(id,x,z,y0,yaw,ex,ez){ const spot={id,type:'nook',pos:W3(x,y0+1.0,z),inside:W3(x,y0+1.45,z),exit:W3(ex===undefined?x:ex,y0,ez===undefined?z:ez),y0,yaw:yaw||0}; SPOTS.push(spot); addHideInteract(spot); return spot; }
function furnish(){
  const G0=LV.G,U0=LV.U,B0=LV.B,C0=LV.C,A0=LV.A;
  // ================= GROUND FLOOR =================
  // ---- Study (locked with the Study Key; holds the Cellar Key and the Hidden Catch)
  table(2.6,2.2,G0,1.8,0.9,0.78,DARKW()); chair(2.6,3.2,G0,0);
  { const g=G3(2.6,G0,2.2,0); const dr=lbox(g,0.8,0.18,0.04,0.3,0.6,-0.47,M('door_wood',{c:0xbb9977})); container(2.9,G0+0.6,1.75,'desk drawer',['green'],{mesh:dr,dir:new THREE.Vector3(0,0,-0.3)}); }
  shelf(0.3,2.0,G0,1,1.8,2.2); shelf(5.4,0.35,G0,0,1.6,2.2); clockProp(0.35,4.2,G0,1);
  wardrobe(5.9,3.4,G0,3,'w_study'); rug(3.0,3.6,G0,3,2.4);
  container(0.55,G0+1.35,2.6,'strange book',['secret'],{r:1.9});
  painting(0.12,G0+1.8,3.6,Math.PI/2,3,0.9); painting(2.6,G0+1.8,0.12,0,4,1.0);
  const ls=lampAt(3.3,G0+2.6,2.4,{room:'study',on:false}); switchFor('study',6.5,G0+1.3,3.0,[ls]);
  // ---- Living Room (fireplace side)
  sofa(2.6,11.2,G0,0,0x5a2a2a); armchair(0.9,8.6,G0,1); armchair(0.9,10.4,G0,1,0x2a3a4a);
  table(2.8,9.4,G0,1.6,1.0,0.45); rug(2.8,9.6,G0,4.2,3.4); tvSet(4.6,5.35,G0,2);
  shelf(0.3,6.6,G0,1,1.6,2.0); clockProp(0.35,11.2,G0,1); wardrobe(6.2,11.0,G0,3,'w_liv');
  nightstand(4.9,11.5,G0,0,['ammo'],'side table'); pickup('bottle',2.8,G0+0.52,9.4);
  painting(2.6,G0+1.8,11.88,Math.PI,8,1.2); painting(0.12,G0+1.8,8.0,Math.PI/2,1);
  const ll=lampAt(3.0,G0+2.6,9.0,{room:'living'}); switchFor('living',6.5,G0+1.3,5.4,[ll]);
  // ---- Foyer (front door)
  table(7.4,0.5,G0,1.2,0.45,0.8); clockProp(11.2,0.5,G0,3); rug(9.1,1.5,G0,3.6,1.2);
  painting(8.1,G0+1.8,0.12,0,5,1.0);
  const lf=lampAt(9.1,G0+2.6,1.2,{room:'foyer'}); switchFor('foyer',6.75,G0+1.3,1.0,[lf]);
  // ---- Kitchen (breakfast corner + the main kitchen)
  table(8.4,3.6,G0,1.4,0.9,0.78,DARKW()); chair(7.2,3.6,G0,1); chair(9.6,3.6,G0,3);
  cabinetBox(11.2,3.9,G0,3,1.0,0.6,['red'],'kitchen cupboard',1.5);
  const lk0=lampAt(9.0,G0+2.6,3.6,{room:'kitchenW'}); switchFor('kitchen',6.75,G0+1.3,4.2,[lk0]);
  counter(13.6,0.45,G0,0,3.0); fridge(15.6,0.5,G0,0); stove(12.1,2.6,G0,3); counter(15.55,3.2,G0,3,2.4,0.65);
  container(13.6,G0+0.95,0.95,'kitchen drawer',['ammo'],{r:1.9}); pickup('plate',13.6,G0+0.82,0.45);
  const lk=lampAt(13.8,G0+2.6,2.6,{room:'kitchen'}); switchFor('kitchen',11.75,G0+1.3,3.6,[lk]);
  // ---- Dining Room (holds the Bedroom Key)
  table(9.1,8.4,G0,2.6,1.1,0.78,DARKW());
  for(const cx of [7.9,9.1,10.3]){ chair(cx,7.35,G0,0); chair(cx,9.45,G0,2); }
  rug(9.1,8.4,G0,4.4,3.4); cabinetBox(7.1,11.6,G0,2,1.6,0.9,['blue'],'sideboard',0.0);
  clockProp(11.35,11.5,G0,3); shelf(11.35,5.6,G0,3,1.6,2.0); pickup('plate',9.1,G0+0.82,8.4);
  painting(9.1,G0+1.8,4.92,0,9,1.2);
  const ld=lampAt(9.1,G0+2.6,8.4,{room:'dining'}); switchFor('dining',6.75,G0+1.3,10.6,[ld]);
  // ---- Stair closet + back hall
  const lst=lampAt(12.3,G0+2.6,9.2,{room:'stairG'}); switchFor('stairG',11.75,G0+1.3,9.0,[lst]); crate(15.5,9.35,G0,0.5,1);
  shelf(15.7,10.8,G0,3,1.2,2.0); crate(12.2,11.55,G0,0.6,0);
  const lbh=lampAt(13.8,G0+2.6,10.8,{room:'backHall'}); switchFor('backHall',11.75,G0+1.3,9.75,[lbh]);
  // ---- Porch
  lampAt(9.5,G0+2.5,-1.4,{room:'porch',int:8}); rug(9.5,-0.8,G0,2.0,1.2); crate(8.0,-2.0,G0,0.7,0);
  // ---- Backyard
  { const g=G3(8.0,G0,13.8,0); cyl(g,0.9,0.9,0.9,0,0.45,0,M('stone',{c:0x8a8a80}),14); col(7.1,G0,12.9,8.9,G0+0.9,14.7); }
  barrel(2.0,13.0,G0); barrel(14.8,19.2,G0); crate(10.0,12.8,G0,0.8,1); crate(9.2,17.6,G0,0.7,2);
  lampAt(5.5,G0+2.4,12.6,{room:'yard',int:6,on:false});
  hideSpot('n_yard',13.2,13.4,G0,0,12.4,13.4);
  // ---- Shed
  toolChest(12.7,15.5,G0,0,['ammo']); crate(13.9,17.8,G0,0.7,1); barrel(11.6,17.9,G0); shelf(14.1,16.6,G0,3,1.4,1.8);
  lampAt(12.7,G0+2.6,16.8,{room:'shed',on:false,int:8});
  // ---- Playhouse (hiding spot inside)
  toyChest(3.4,17.4,G0,0); teddy(2.6,G0+0.4,16.0); toyBlocks(4.0,16.2,G0); rug(3.5,16.6,G0,2,1.6);
  hideSpot('n_play',4.2,17.2,G0,0,3.6,16.2);
  // ================= UPPER FLOOR =================
  // ---- Bedroom 1
  bed(1.4,2.6,U0,1,{c:0x8899aa}); bedHide(1.4,2.6,U0,1,'bed_1'); nightstand(0.4,0.9,U0,0,['ammo'],'nightstand');
  wardrobe(5.9,0.45,U0,0,'w_bed1'); table(4.9,3.9,U0,1.0,0.6,0.7); rug(3.6,2.6,U0,2.8,2.8);
  painting(1.4,U0+1.8,0.12,0,12,1.0); painting(0.12,U0+1.8,3.9,Math.PI/2,13);
  const l1=lampAt(3.0,U0+2.6,2.4,{room:'bed1',int:9}); switchFor('bed1',6.5,U0+1.3,3.2,[l1]);
  // ---- Walk-In Closet (hiding spot)
  shelf(0.3,6.6,U0,1,2.4,2.0); shelf(1.7,8.15,U0,2,1.8,2.0); rug(2.2,6.4,U0,1.8,2.0);
  hideSpot('n_closet',2.6,7.4,U0,0,2.2,6.6);
  const l2=lampAt(1.7,U0+2.6,6.4,{room:'closet',on:false,int:7}); switchFor('closet',3.2,U0+1.3,5.2,[l2]);
  // ---- Bookshelf Room
  shelf(4.2,5.15,U0,0,1.8,2.2); shelf(5.6,5.15,U0,0,1.6,2.2); table(4.9,7.6,U0,1.0,0.6,0.7); rug(5.0,6.8,U0,2,1.6);
  const l3=lampAt(5.0,U0+2.6,6.6,{room:'bookshelf',on:false,int:8}); switchFor('bookshelf',6.5,U0+1.3,7.8,[l3]);
  // ---- Bedroom 2 (holds the Front Door Key)
  bed(1.4,10.6,U0,1,{c:0x887788}); bedHide(1.4,10.6,U0,1,'bed_2'); nightstand(0.4,9.0,U0,0,['gold'],'nightstand');
  wardrobe(3.2,11.4,U0,0,'w_bed2'); table(4.4,9.2,U0,1.0,0.6,0.7); rug(3.4,10.4,U0,2.6,2.6);
  const l4=lampAt(3.0,U0+2.6,9.6,{room:'bed2',int:9}); switchFor('bed2',6.5,U0+1.3,9.0,[l4]);
  // ---- Upstairs hall (attic stair opening + crawl vent to Bedroom 2)
  clockProp(6.9,0.5,U0,0); painting(6.72,U0+1.8,4.0,Math.PI/2,5); painting(6.72,U0+1.8,8.6,Math.PI/2,6);
  rug(9.0,6.0,U0,2.0,4.0);
  const l5=lampAt(9.1,U0+2.6,6.0,{room:'hallU',int:9}); switchFor('hallU',6.75,U0+1.3,3.6,[l5]);
  // ---- Starting bedroom (the player wakes here)
  bed(14.2,1.6,U0,1,{c:0x6a7a8a}); bedHide(14.2,1.6,U0,1,'bed_start'); nightstand(15.6,0.6,U0,0,['bottle'],'nightstand');
  wardrobe(12.4,4.35,U0,2,'w_start'); table(13.2,3.6,U0,0.9,0.5,0.7); rug(14.4,3.4,U0,2.4,2.2);
  painting(13.6,U0+1.8,0.12,0,14,1.0);
  const l6=lampAt(13.6,U0+2.6,2.6,{room:'bedStart',int:9}); switchFor('bedStart',11.75,U0+1.3,3.4,[l6]);
  // ---- Stair landing
  const l7=lampAt(15.0,U0+2.6,7.2,{room:'stairU'}); painting(15.88,U0+1.8,6.0,-Math.PI/2,4);
  // ---- Bathroom (holds the Padlock Key)
  tub(12.8,11.2,U0,0); toilet(15.3,10.2,U0,3); sink(15.4,11.5,U0,3); mirrorFrame(15.55,U0+1.7,11.5,Math.PI/2);
  container(15.4,U0+1.6,11.5,'medicine cabinet',['silver'],{r:2.0});
  { const mc=new THREE.Mesh(new THREE.BoxGeometry(0.5,0.6,0.12),flat(0xcccccc,{m:0.3,r:0.4})); mc.position.set(15.5,U0+1.6,11.5); scene.add(mc); }
  interact.push({pos:W3(15.3,U0+0.6,10.2),r:1.8,prompt:()=>'[E] Flush',act:()=>{sfx('flush',{pos:W3(15.3,U0+0.5,10.2),range:22,vol:0.9}); noise(W3(15.3,U0+0.5,10.2),10);}});
  wardrobe(11.9,10.6,U0,1,'w_bath');
  const l8=lampAt(13.8,U0+2.6,10.8,{room:'bathU',on:false}); switchFor('bathU',11.75,U0+1.3,10.2,[l8]);
  // ================= ATTIC =================
  beams(A0+WH,0,16,0,12);
  // ---- Attic landing (stairs arrive here)
  crate(11.0,0.6,A0,0.7,1); crate(15.4,0.6,A0,0.6,2); painting(12.0,A0+1.8,0.12,0,15,1.0);
  const la=lampAt(13.0,A0+2.7,3.0,{room:'atticHall',on:false,int:9}); switchFor('attic',10.55,A0+1.3,5.0,[la]);
  // ---- Special Room (mannequins)
  mannequin(2.0,2.0,A0); mannequin(4.8,1.6,A0); mannequin(1.6,4.4,A0);
  trunk(4.6,4.6,A0,1,['vase'],'old trunk'); crate(5.6,0.6,A0,0.7,0); rug(3.2,3.0,A0,3.4,2.6);
  const lsp=lampAt(3.2,A0+2.7,3.0,{room:'special',on:false,int:7}); switchFor('special',6.2,A0+1.3,4.6,[lsp]);
  // ---- Jail Cell
  crowCage(7.0,0.9,A0); bed(7.3,4.6,A0,0,{c:0x777766}); teddy(9.6,A0+0.4,4.4); toyBlocks(6.8,3.1,A0); crate(8.9,3.7,A0,0.5,1);
  const lj=lampAt(8.4,A0+2.7,3.0,{room:'jail',on:false,int:6}); switchFor('jail',6.55,A0+1.3,5.0,[lj]);
  // ---- Attic main / spider's lair
  spider(12.4,9.4,A0); web(12.0,A0+2.6,7.0,2.6,2,0); web(15.9,A0+2.3,9.5,2.4,2,Math.PI/2);
  crate(2.0,7.0,A0,0.8,1); crate(3.2,7.6,A0,0.7,2); crate(9.0,11.2,A0,0.9,0);
  barrel(1.2,10.8,A0); barrel(5.4,11.4,A0); trunk(4.0,10.6,A0,0,['ammo'],'steamer trunk'); mannequin(7.0,9.0,A0); rug(8.0,8.0,A0,4,3);
  lampAt(4.0,A0+2.7,9.0,{room:'atticMain',on:false,int:8}); lampAt(13.5,A0+2.7,10.5,{room:'atticMain',on:false,int:7});
  // ================= BASEMENT =================
  boiler(2.2,2.2,B0); shelf(0.3,5.6,B0,1,1.8,2.2); shelf(6.0,0.35,B0,0,1.8,2.2);
  { const g=G3(12.6,B0,2.4,0); lbox(g,3,0.92,0.7,0,0.46,0,M('furn_wood',{c:0x998877})); fcol(12.6,2.4,3,0.7,B0,0.92); container(12.6,B0+0.95,2.9,'workbench',['crowbar'],{r:2.2}); }
  table(6.4,4.4,B0,1.6,0.9,0.78,DARKW()); crate(11.0,7.5,B0,0.9,1); barrel(13.2,7.6,B0); barrel(9.6,7.8,B0);
  pickup('bottle',6.4,B0+0.82,4.4); pickup('ammo',14.6,B0+0.95,2.4);
  for(let i=0;i<4;i++){ const p=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,16,10),METAL()); p.rotation.z=Math.PI/2; p.position.set(8,B0+2.7-i*0.03,1.5+i*2.2); scene.add(p); }
  const lb1=lampAt(5.0,B0+2.5,3.0,{room:'basementMain',on:false}); const lb2=lampAt(13.0,B0+2.5,6.0,{room:'basementMain',on:false});
  switchFor('basement',8.0,B0+1.3,1.0,[lb1,lb2]);
  // ---- Hidden Room (behind the bookcase; holds the pistol)
  crate(3.2,9.7,B0,0.8,1); crate(1.0,10.8,B0,0.7,2); barrel(3.3,11.4,B0); toolChest(1.4,11.0,B0,0,['pistol']);
  lampAt(2.0,B0+2.5,10.2,{room:'hiddenRoom',on:true,int:6,color:0xaa7766});
  // ---- Dirt Room
  crate(5.0,11.4,B0,0.8,1); crate(8.2,9.0,B0,0.7,0); barrel(7.4,11.6,B0);
  { crate(8.4,10.8,B0,0.9,1); container(8.4,B0+0.5,10.8,'old crate',['ammo'],{r:2.0}); }
  lampAt(6.5,B0+2.5,10.4,{room:'dirtRoom',on:false,int:5});
  // ---- Basement store (cellar stairs go down from here)
  shelf(15.6,9.95,B0,3,1.6,2.0); crate(9.5,11.6,B0,0.7,1); toolChest(14.8,11.4,B0,2,['ammo']);
  lampAt(15.0,B0+2.5,10.8,{room:'basementStore',on:false});
  // ================= CELLAR / GARAGE =================
  car(7.6,4.0,C0); tyres(2.0,7.0,C0); tyres(13.4,6.6,C0); toolChest(12.0,8.0,C0,0,['ammo']);
  barrel(15.2,2.0,C0); barrel(15.6,3.0,C0); shelf(0.35,6.4,C0,1,1.8,2.2);
  for(let i=0;i<4;i++){ const p=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,16,10),METAL()); p.rotation.z=Math.PI/2; p.position.set(8,C0+2.7-i*0.03,2.0+i*2.4); scene.add(p); }
  const lc1=lampAt(7.0,C0+2.5,4.0,{room:'cellar',on:false}); const lc2=lampAt(13.0,C0+2.5,9.0,{room:'cellar',on:false});
  switchFor('cellar',4.4,C0+1.3,9.9,[lc1,lc2]);
  // ---- Sauna (hiding spot)
  shelf(0.3,1.8,C0,1,1.6,0.5,false); shelf(2.4,0.3,C0,0,1.4,0.5,false);
  { const g=G3(1.2,C0,3.1,0); cyl(g,0.3,0.35,0.7,0,0.35,0,M('rust',{r:0.7,m:0.4,c:0x776655}),10); col(0.85,C0,2.75,1.55,C0+0.7,3.45); }
  hideSpot('n_sauna',2.6,2.6,C0,0,2.6,1.6);
  lampAt(1.8,C0+2.4,1.8,{room:'sauna',on:false,int:5});
  // ---- Shotgun tunnel + garage tunnel
  toolChest(14.6,0.7,C0,0,['ammo']); crate(12.6,0.7,C0,0.6,1); barrel(15.5,1.9,C0);
  lampAt(14.0,C0+2.4,1.2,{room:'shotgunTunnel',on:false,int:4});
  crate(0.7,10.4,C0,0.7,1); crate(3.3,11.4,C0,0.8,2); barrel(1.2,11.6,C0);
  lampAt(2.0,C0+2.4,10.8,{room:'garageTunnel',on:false,int:4});
  // ================= STAIR VISUALS + DOORS =================
  for(const r of RAMPS) stairsVis(r);
  const fd=makeDoor({x:9.5,z:0,axis:'x',lvl:'G',w:1.4,h:2.3,lock:['gold','silver'],name:'Front door',swing:-1,mat:'door_wood'});
  fd.plank=true;
  { const bm=M('attic_wood',{r:1,c:0x9a8866}); const pg=new THREE.Group();
    for(let i=0;i<3;i++){ const b=new THREE.Mesh(new THREE.BoxGeometry(1.9,0.18,0.06),bm); b.position.set(9.5,G0+0.7+i*0.6,0.14); b.rotation.z=rnd(-0.14,0.14); b.castShadow=true; pg.add(b); }
    pg.userData.dyn=true; scene.add(pg); fd.plankMesh=pg; }
  interact.push({pos:W3(9.5,G0+1.2,0.7),r:2.0,prompt:()=>fd.plank?(G.held==='crowbar'?'[E] Pry off the planks':'The door is barred with planks (needs Crowbar)'):null,act:()=>{ if(!fd.plank) return; if(G.held==='crowbar'){ fd.plank=false; scene.remove(fd.plankMesh); sfx('thud0',{vol:1}); sfx('clang0',{vol:0.8}); noise(W3(9.5,G0,0.7),14); G.msg('You pry the planks off the front door.'); } else { sfx('thud1',{vol:0.6}); G.msg('Nailed planks bar the door. Find a crowbar.'); } },checkNull:true,door:fd});
  makeDoor({x:6.6,z:1.8,axis:'z',lvl:'G',lock:['red'],name:'Study door',swing:1});
  makeDoor({x:2.5,z:4.8,axis:'x',lvl:'G',swing:1});
  makeDoor({x:11.6,z:7.6,axis:'z',lvl:'G',swing:1});
  makeDoor({x:14,z:12,axis:'x',lvl:'G',w:1.4,h:2.3,swing:1,name:'Back door'});
  makeDoor({x:11,z:16.8,axis:'z',lvl:'G',swing:-1});
  makeDoor({x:3.6,z:15,axis:'x',lvl:'G',swing:1});
  makeDoor({x:6.6,z:1.8,axis:'z',lvl:'U',swing:1});
  makeDoor({x:1.8,z:4.8,axis:'x',lvl:'U',swing:1});
  makeDoor({x:3.4,z:6.6,axis:'z',lvl:'U',swing:-1});
  makeDoor({x:6.6,z:6.4,axis:'z',lvl:'U',swing:-1});
  makeDoor({x:6.6,z:10.0,axis:'z',lvl:'U',lock:['blue'],name:'Bedroom 2 door',swing:1});
  makeDoor({x:11.6,z:1.8,axis:'z',lvl:'U',swing:-1});
  makeDoor({x:13.8,z:9.6,axis:'x',lvl:'U',swing:1});
  makeDoor({x:2.6,z:6,axis:'x',lvl:'A',swing:1});
  makeDoor({x:10.4,z:2.0,axis:'z',lvl:'A',swing:1});
  const hd=makeDoor({x:2.0,z:8.4,axis:'x',lvl:'B',lock:['secret'],name:'Hidden Room door',swing:1,mat:'furn_wood'});
  makeDoor({x:6.0,z:8.4,axis:'x',lvl:'B',swing:1});
  makeDoor({x:3.6,z:1.8,axis:'z',lvl:'C',swing:-1});
  // the hidden room door is a bookcase
  { const bd=DOORS.find(d=>d.name==='Hidden Room door');
    if(bd&&bd.pivot){ const p=bd.pivot, w=bd.w, h=bd.h; const shelfM=M('attic_wood',{r:1,c:0x4a3a28});
      for(let i=0;i<5;i++) lbox(p,w-0.04,0.05,0.22,w/2,0.22+i*0.42,0.12,shelfM,{cast:false});
      for(const sx of [0.04,w-0.04]) lbox(p,0.05,h-0.06,0.22,sx,h/2,0.12,shelfM,{cast:false});
      const cols=[0x4a2a22,0x2a3a4a,0x3a4a2a,0x5a4a2a,0x3a2a4a,0x22332a];
      for(let r=0;r<4;r++){ let px=0.10; while(px<w-0.14){ const bw=0.04+Math.random()*0.03, bh=0.22+Math.random()*0.1; lbox(p,bw,bh,0.16,px,0.25+r*0.42+bh/2,0.12,flat(cols[(Math.random()*cols.length)|0],{r:0.9}),{cast:false}); px+=bw+0.006; } }
    } }
}
function furnishV4(){}

// ===== v4 additions: living room, kitchen, kids room, garage, attic, crow room, secret spider room =====
function seg3(g,a,b,r,mat){ const d=new THREE.Vector3().subVectors(b,a),L=d.length(); const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,L,6),mat); m.position.copy(a).addScaledVector(d,0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()); m.castShadow=false; g.add(m); return m; }
function armchair(x,z,y0,rot,c=0x4a3a2a){ rec('armchair',arguments); const g=G3(x,y0,z,rot); const cm=CLOTH(c); lbox(g,0.9,0.4,0.9,0,0.25,0,cm); lbox(g,0.9,0.6,0.2,0,0.7,-0.35,cm); for(const s of[-1,1]) lbox(g,0.15,0.35,0.9,s*0.4,0.55,0,cm); fcol(x,z,0.9,0.9,y0,0.9,rot); }
function tvSet(x,z,y0,rot){ rec('tvSet',arguments); const g=G3(x,y0,z,rot); lbox(g,1.3,0.5,0.5,0,0.25,0,WOOD()); lbox(g,0.9,0.55,0.12,0,0.8,0,flat(0x111111)); lbox(g,0.78,0.43,0.02,0,0.8,0.07,MS({color:0x223344,emissive:0x1a2a3a,emissiveIntensity:0.6})); fcol(x,z,1.3,0.5,y0,1.1,rot); }
function stove(x,z,y0,rot){ rec('stove',arguments); const g=G3(x,y0,z,rot); lbox(g,0.9,0.9,0.75,0,0.45,0,flat(0xcfcfcf,{m:0.3,r:0.4})); for(const a of[-1,1])for(const b of[-1,1]) cyl(g,0.12,0.12,0.02,a*0.2,0.92,b*0.17,flat(0x111111),12); lbox(g,0.8,0.4,0.04,0,0.5,0.38,flat(0x222222)); fcol(x,z,0.9,0.75,y0,0.95,rot); }
function toyChest(x,z,y0,rot){ rec('toyChest',arguments); const g=G3(x,y0,z,rot); lbox(g,1.0,0.5,0.5,0,0.25,0,M('attic_wood',{r:1,c:0xaa6644})); const lid=lbox(g,1.04,0.06,0.54,0,0.53,0,M('attic_wood',{r:1,c:0x884433})); fcol(x,z,1.0,0.5,y0,0.55,rot); container(x,y0+0.6,z,'toy chest',['bottle'],{r:1.9}); }
function toyBlocks(x,z,y0){ rec('toyBlocks',arguments); const cs=[0xcc3333,0x3366cc,0xddbb33]; cs.forEach((c,i)=>{ const g=G3(x+i*0.18,y0+0.015,z+(i%2)*0.12,i); lbox(g,0.14,0.14,0.14,0,0.07,0,flat(c)); g.userData.dyn=false; }); }
function teddy(x,y,z){ rec('teddy',arguments); const g=G3(x,y,z,0); const m=flat(0x8a5a3a); sph(g,0.1,0,0.12,0,m); sph(g,0.07,0,0.26,0,m); sph(g,0.03,-0.05,0.31,0,m); sph(g,0.03,0.05,0.31,0,m); }
function car(x,z,y0){ rec('car',arguments); const g=G3(x,y0,z,0); const body=flat(0x6a2a24,{m:0.4,r:0.5}), gl=flat(0x1a2230,{r:0.1});
  lbox(g,4.2,0.55,1.9,0,0.6,0,body); lbox(g,2.2,0.5,1.7,-0.2,1.12,0,body); lbox(g,2.0,0.36,1.72,-0.2,1.12,0,gl);
  for(const sx of[-1,1])for(const sz of[-1,1]){ const w=cyl(g,0.32,0.32,0.22,sx*1.3,0.32,sz*0.95,flat(0x111111),14); w.rotation.x=Math.PI/2; }
  for(const sz of[-1,1]){ lbox(g,0.05,0.14,0.3,2.1,0.65,sz*0.65,flat(0xffeeaa,{e:0xffeeaa,ei:0.5})); lbox(g,0.05,0.14,0.3,-2.1,0.65,sz*0.65,flat(0xaa1111)); }
  col(x-2.1,y0,z-0.95,x+2.1,y0+1.45,z+0.95,'furn'); }
function toolChest(x,z,y0,rot,items){ rec('toolChest',arguments); const g=G3(x,y0,z,rot); lbox(g,1.0,1.0,0.5,0,0.5,0,flat(0xaa2222,{m:0.3})); for(let i=0;i<4;i++) lbox(g,0.9,0.02,0.02,0,0.2+i*0.22,0.26,flat(0x222222)); fcol(x,z,1.0,0.5,y0,1.0,rot); const f=new THREE.Vector3(0,0,1).applyAxisAngle(new THREE.Vector3(0,1,0),rot*Math.PI/2); container(x+f.x*0.45,y0+0.7,z+f.z*0.45,'tool chest',items,{r:1.9}); }
function tyres(x,z,y0){ rec('tyres',arguments); for(let i=0;i<3;i++){ const g=G3(x,y0+i*0.24,z,0); const t=new THREE.Mesh(new THREE.TorusGeometry(0.28,0.12,8,14),flat(0x111111)); t.rotation.x=Math.PI/2; t.position.y=0.12; g.add(t);} col(x-0.42,y0,z-0.42,x+0.42,y0+0.75,z+0.42); }
function beams(y,x0,x1,z0,z1){ const m=M('attic_wood',{r:1,c:0x5a4a38}); for(let x=x0;x<=x1;x+=2.5){ box(x-0.1,y-0.35,z0,x+0.1,y,z1,m,{ts:2}); } }
function trunk(x,z,y0,rot,items,label){ rec('trunk',arguments); const g=G3(x,y0,z,rot); lbox(g,1.1,0.55,0.6,0,0.28,0,M('attic_wood',{r:1,c:0x5a3a22})); lbox(g,1.14,0.1,0.64,0,0.58,0,M('attic_wood',{r:1,c:0x4a2e1a})); lbox(g,0.12,0.14,0.04,0,0.45,0.32,METAL()); fcol(x,z,1.1,0.6,y0,0.62,rot); if(items) container(x,y0+0.75,z,label||'old trunk',items,{r:1.9}); }
function web(x,y,z,w,h,ry){ rec('web',arguments); const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),MS({color:0xeeeeee,transparent:true,opacity:0.22,side:THREE.DoubleSide,depthWrite:false})); m.position.set(x,y,z); m.rotation.y=ry; m.rotation.z=0.4; scene.add(m); }
const SPIDERS=[];
function spider(x,z,y0){ rec('spider',arguments); const g=G3(x,y0,z,0.5); const bm=flat(0x1a1410,{r:0.6}), lm=flat(0x2a1e16,{r:0.6});
  g.userData.dyn=true; // animated: keep it out of the merged static chunks
  const body=new THREE.Group(); g.add(body);
  sph(body,0.5,0,1.15,0.2,bm,1,0.8,1.1,12); sph(body,0.85,0,1.25,-0.9,bm,1,0.9,1.25,12); sph(body,0.3,0,1.2,0.75,bm,1,0.9,1,10);
  const em=MS({color:0xff2222,emissive:0xff2222,emissiveIntensity:0.85,roughness:0.4});
  const eyes=[]; for(const sx of[-1,1]){ eyes.push(sph(body,0.06,sx*0.12,1.3,1.02,em,1,1,1,6)); eyes.push(sph(body,0.04,sx*0.25,1.25,0.98,em,1,1,1,6)); }
  const legs=[]; for(let i=0;i<8;i++){ const side=i<4?-1:1, k=i%4; const a=(k-1.5)*0.55; const hip=new THREE.Vector3(side*0.35,1.2,0.4-k*0.28); const knee=new THREE.Vector3(side*1.3,2.0,hip.z+a*1.1); const foot=new THREE.Vector3(side*2.1,0,hip.z+a*2.0);
    const lg=new THREE.Group(); seg3(lg,hip,knee,0.05,lm); seg3(lg,knee,foot,0.035,lm); body.add(lg); legs.push(lg); }
  // solid footprint: the body and the legs you can see are the wall, not decoration
  const colc=col(x-1.35,y0,z-1.55,x+1.35,y0+2.0,z+1.35,'furn');
  const S={x,z,y0,g,body,legs,eyes,em,colc,state:'idle',t:0,yaw:0.5,alertT:0,stT:0,cd:0,hit:false,lean:0,rear:0};
  g.rotation.y=S.yaw; SPIDERS.push(S);
  updaters.push(dt=>{
    S.t+=dt; S.cd-=dt;
    const dx=player.x-S.x, dz=player.z-S.z, d=Math.hypot(dx,dz);
    const same=Math.abs(player.y-S.y0)<1.7;
    const awake=!G.hidden&&!G.over&&same&&d<4.8;
    if(S.state==='idle'&&awake){ S.state='alert'; S.alertT=0.6; sfx('scratch'+((Math.random()*6)|0),{pos:W3(S.x,S.y0+1.3,S.z),range:26,vol:0.85,rate:1.7}); }
    else if(S.state!=='idle'&&!awake&&S.state!=='strike'){ S.state='idle'; }
    if(S.state==='alert'){ S.alertT-=dt; if(S.alertT<=0){ S.state='strike'; S.stT=0; S.hit=false; sfx('scratch'+((Math.random()*6)|0),{pos:W3(S.x,S.y0+1.3,S.z),range:30,vol:1,rate:2.2}); } }
    if(S.state==='strike'){ S.stT+=dt; if(S.stT>0.26&&!S.hit){ S.hit=true; if(d<3.2&&same&&!G.hidden&&S.cd<=0){ S.cd=3.0; spiderBite(S,d); } } if(S.stT>0.95){ S.state=awake?'alert':'idle'; S.alertT=0.9; } }
    // face the player, rear up when awake, strike forward
    if(awake||S.state==='strike'){ const want=Math.atan2(dx,dz); let da=((want-S.yaw+Math.PI*3)%(Math.PI*2))-Math.PI; S.yaw+=da*Math.min(1,dt*4); }
    const rearT=S.state==='idle'?0:(S.state==='alert'?0.42:0.55);
    S.rear+=(rearT-S.rear)*Math.min(1,dt*7);
    const leanT=S.state==='strike'?Math.sin(clamp(S.stT/0.26,0,1)*Math.PI*0.5)*0.85:0;
    S.lean+=(leanT-S.lean)*Math.min(1,dt*14);
    g.rotation.y=S.yaw; body.rotation.x=-S.rear*0.5; body.position.z=S.lean;
    const spd=S.state==='idle'?0.55:S.state==='alert'?2.4:5.5;
    legs.forEach((l,i)=>{ l.rotation.z=Math.sin(S.t*spd+i*0.9)*(S.state==='idle'?0.03:0.075); });
    g.position.y=S.y0+Math.sin(S.t*(S.state==='idle'?0.9:3.4))*0.02;
    S.em.emissiveIntensity=0.7+Math.sin(S.t*2.2)*0.15+(S.state==='idle'?0:0.9);
  });
  return g; }
function spiderBite(S,d){
  G.hitShake=0.55; const rf=$('redflash'); if(rf){ rf.style.opacity=0.85; setTimeout(()=>{ rf.style.opacity=0; },260); }
  sfx('stinger',{vol:0.9}); sfx('scratch'+((Math.random()*6)|0),{pos:W3(S.x,S.y0+1.2,S.z),range:22,vol:1,rate:1.3});
  noise(W3(S.x,S.y0,S.z),26);
  const dx=player.x-S.x, dz=player.z-S.z, dd=Math.hypot(dx,dz)||1;
  const nx=player.x+dx/dd*1.15, nz=player.z+dz/dd*1.15;
  let free=true; for(const c of COL){ if(c===S.colc) continue; if(overlapsC(nx,nz,player.y,0.34,c,false)){ free=false; break; } }
  if(free){ player.x=nx; player.z=nz; }
  G.msg('The spider bites you. The noise will bring Granny.',3.4);
}
function crowCage(x,z,y0){ rec('crowCage',arguments); const g=G3(x,y0,z,0); const st=M('attic_wood',{r:1,c:0x4a3a2a}); cyl(g,0.18,0.22,0.8,0,0.4,0,st,10); const bar=flat(0x777777,{m:0.7,r:0.4});
  for(let i=0;i<14;i++){ const a=i/14*Math.PI*2; cyl(g,0.012,0.012,0.8,Math.cos(a)*0.42,1.2,Math.sin(a)*0.42,bar,5,{cast:false}); }
  cyl(g,0.44,0.44,0.03,0,0.8,0,bar,18); cyl(g,0.44,0.1,0.15,0,1.67,0,bar,18); cyl(g,0.014,0.014,0.8,0,0.8,0,bar,5);
  const crow=new THREE.Group(); crow.position.set(0,0.98,0); g.add(crow); crow.userData.dyn=true; const bk=flat(0x08080c,{r:0.3,m:0.2});
  sph(crow,0.12,0,0.12,0,bk,0.9,0.85,1.5,10); sph(crow,0.075,0,0.24,0.17,bk,1,1,1,10); const beak=new THREE.Mesh(new THREE.ConeGeometry(0.03,0.13,6),flat(0x222222)); beak.rotation.x=Math.PI/2; beak.position.set(0,0.23,0.3); crow.add(beak); sph(crow,0.012,0.04,0.27,0.27,flat(0xffcc00,{e:0xffcc00,ei:0.8}),1,1,1,6); sph(crow,0.012,-0.04,0.27,0.27,flat(0xffcc00,{e:0xffcc00,ei:0.8}),1,1,1,6); lbox(crow,0.1,0.02,0.25,0,0.08,-0.28,bk);
  let t=0; updaters.push(dt=>{ t+=dt; crow.rotation.y=Math.sin(t*0.7)*0.5; crow.position.y=0.98+Math.max(0,Math.sin(t*3.1))*0.02; });
  col(x-0.5,y0,z-0.5,x+0.5,y0+1.7,z+0.5,'furn'); }
function furnishV4(){
  const G0=LV.G,U0=LV.U,B0=LV.B,A0=LV.A;
  // living room
  armchair(6.6,3.0,G0,3); armchair(6.6,4.8,G0,3,0x2a3a4a); tvSet(1.8,8.5,G0,2);
  // kitchen
  stove(19.0,0.5,G0,0); cabinetBox(13.4,0.3,G0,0,1.0,0.6,['plate'],'cupboard',1.5); cabinetBox(18.0,0.3,G0,0,1.0,0.6,['bottle'],'cupboard',1.5);
  // children's bedroom
  toyChest(18.6,1.1,U0,0); cabinetBox(19.75,7.0,U0,3,0.9,0.6,['ammo'],'toy cabinet',1.2); toyBlocks(15.6,3.4,U0); teddy(13.2,U0+0.62,2.0); shelf(15,8.9,U0,2,1.4,1.6);
  // study: hidden catch in a strange book
  container(4.6,G0+1.35,13.55,'strange book',['secret'],{r:1.9});
  // dining room: the bookcase is the door leaf itself, so it swings away and the passage is clear
  { const bd=DOORS.find(d=>d.name==='Hidden bookcase door');
    if(bd&&bd.pivot){ const p=bd.pivot, w=bd.w, h=bd.h; const shelf=M('attic_wood',{r:1,c:0x4a3a28});
      for(let i=0;i<5;i++) lbox(p,w-0.04,0.05,0.22,w/2,0.22+i*0.42,0.12,shelf,{cast:false});
      for(const sx of [0.04,w-0.04]) lbox(p,0.05,h-0.06,0.22,sx,h/2,0.12,shelf,{cast:false});
      const cols=[0x4a2a22,0x2a3a4a,0x3a4a2a,0x5a4a2a,0x3a2a4a,0x22332a];
      for(let r=0;r<4;r++){ let px=0.10; while(px<w-0.14){ const bw=0.04+Math.random()*0.03, bh=0.22+Math.random()*0.1; lbox(p,bw,bh,0.16,px,0.25+r*0.42+bh/2,0.12,flat(cols[(Math.random()*cols.length)|0],{r:0.9}),{cast:false}); px+=bw+0.006; } }
    } }
  // garage
  car(15.2,10.8,B0); toolChest(11.4,13.5,B0,2,['ammo']); tyres(18.6,13.3,B0); tyres(11.0,9.2,B0); barrel(19.3,12.2,B0);
  shelf(11.6,8.3,B0,0,1.8,2.2); shelf(18,8.3,B0,0,1.8,2.2);
  { const g=G3(19.86,B0,12,0); for(let i=0;i<10;i++) lbox(g,0.08,0.24,3.6,0,0.14+i*0.25,0,M('rust',{r:0.6,m:0.5,c:0x8899aa})); lbox(g,0.1,0.15,3.8,0,2.6,0,flat(0x333333)); }
  const jack=G3(13,B0,11.9,0); lbox(jack,0.5,0.15,0.3,0,0.08,0,flat(0x2255aa)); // floor jack
  // attic
  beams(A0+WH,1,19,0,14);
  for(const [x,z,r] of [[1.2,1.2,0],[1.2,3.2,0],[2.6,12.8,1],[6.5,1,2]]) crate(x,z,A0,rnd(0.7,0.9),r);
  trunk(1.2,6,A0,1,['vase'],'old trunk'); trunk(5,13.3,A0,0,null); trunk(12.4,1.0,A0,2,['bottle'],'dusty trunk');
  { const g=G3(0.5,A0,9.5,1); lbox(g,1.6,1.9,0.5,0,0.95,0,WOOD()); lbox(g,1.4,0.9,0.04,0,1.0,0.27,M('door_wood',{c:0xbbaa99})); fcol(0.5,9.5,1.6,0.5,A0,1.9,1); container(1.0,A0+1.0,9.5,'old cabinet',['ammo'],{r:2.0}); }
  mannequin(4.5,4.5,A0); mannequin(10.5,5.2,A0); mannequin(15.5,9,A0); crate(18.8,13.2,A0,0.9,1); trunk(16,12.8,A0,0,['bottle'],'steamer trunk'); 
  rug(6,8,A0,4,3);
  const la=lampAt(6,A0+2.7,6,{room:'attic',on:false,int:9}); const lb=lampAt(17,A0+2.7,10,{room:'atticE',on:false,int:9}); const lc=lampAt(17,A0+2.7,3,{room:'crow',on:false,int:9});
  switchFor('attic',9.0,A0+1.3,7.6,[la,lb]); switchFor('crow',15.0,A0+1.3,5.8,[lc]);
  // crow room
  crowCage(17,2.4,A0); container(19.2,A0+0.5,1.0,'feed box',['ammo'],{r:2.0}); crate(19.2,1.0,A0,0.8,0);
  // secret spider room
  spider(23.4,11.6,G0);
  web(21,2.6,10,2.6,2,0); web(25.8,2.3,10,2.4,2,Math.PI/2); web(21.1,2.4,13.2,2.0,1.8,Math.PI/2); web(25.9,2.4,13,2.2,1.8,0); web(23.5,3.0,9.2,3.5,1.2,Math.PI/2);
  for(const [x,z,it] of [[21.6,13.2,['brass']],[25.4,9.8,['vase']],[25.4,13.3,['ammo']]]){ const g=G3(x,G0,z,0); cyl(g,0.01,0.01,1.4,0,2.5,0,flat(0xdddddd),4); sph(g,0.3,0,1.7,0,flat(0xe8e4d8,{r:0.9}),0.8,1.5,0.8,10); container(x,G0+1.5,z,'cocoon',it,{r:2.0}); }
  { const g=G3(21.0,G0,10.0,0); lbox(g,0.9,0.5,0.5,0,0.25,0,M('attic_wood',{r:1,c:0x3a2a1a})); fcol(21,10,0.9,0.5,G0,0.5,0); container(21,G0+0.7,10.4,'hidden storage chest',['bottle'],{r:1.9}); }
  lampAt(23.2,G0+2.7,11.5,{room:'spider',on:true,int:7,color:0xaa7766});
}
function mannequin(x,z,y0){ rec('mannequin',arguments); const g=G3(x,y0,z,Math.random()*6); const m=M('fabric',{c:0xbbaa99,r:0.8}); cyl(g,0.18,0.14,0.7,0,1.05,0,m,12); sph(g,0.11,0,1.5,0,m); cyl(g,0.02,0.02,1.0,0,0.5,0,METAL(),6); cyl(g,0.2,0.2,0.04,0,0.02,0,METAL(),12); col(x-0.25,y0,z-0.25,x+0.25,y0+1.6,z+0.25); }
function boiler(x,z,y0){ rec('boiler',arguments); const g=G3(x,y0,z,0); cyl(g,0.7,0.7,1.8,0,0.9,0,M('rust',{r:0.5,m:0.6,c:0xbbaa99}),20); cyl(g,0.08,0.08,1.2,0.6,2.2,0,METAL(),8); col(x-0.75,y0,z-0.75,x+0.75,y0+2,z+0.75); }

// ===== Player, collision, noise, Granny =====
const G={keys:new Set(),tools:new Set(),held:null,ammo:0,hasGun:false,day:1,msgT:0,over:false,won:false,paused:true,time:0,hidden:null,barricade:null,
 msg(t,d=3.2){ const e=$('msg'); e.textContent=t; e.style.opacity=1; G.msgT=d; }};
const player={x:4,y:LV.U,z:3.2,yaw:0,pitch:0,vy:0,crouch:false,stam:1,stepT:0,eye:1.62,bob:0,moving:false,sprint:false,speed:0,alive:true,flash:true,hitT:0};
function overlapsC(x,z,y,r,c,ignoreFurn,hgt){
  if(c.off) return false; if(ignoreFurn&&c.t==='furn') return false;
  if(y+(hgt||1.75)<=c.y0+0.04||y+0.3>=c.y1) return false;
  return x>c.x0-r&&x<c.x1+r&&z>c.z0-r&&z<c.z1+r;
}
function moveEnt(e,dx,dz,r,ig,gdoors,hgt){
  let nx=e.x+dx; let blocked=false;
  for(const c of COL){ if(gdoors&&c.t==='door') continue; if(overlapsC(nx,e.z,e.y,r,c,ig,hgt)){blocked=true;break;} }
  if(!blocked) e.x=nx;
  let nz=e.z+dz; blocked=false;
  for(const c of COL){ if(gdoors&&c.t==='door') continue; if(overlapsC(e.x,nz,e.y,r,c,ig,hgt)){blocked=true;break;} }
  if(!blocked) e.z=nz;
}
function segHit(ax,az,bx,bz,c){ // 2D segment vs rect
  let t0=0,t1=1; const dx=bx-ax,dz=bz-az;
  for(const [p,q,mn,mx] of [[dx,ax,c.x0,c.x1],[dz,az,c.z0,c.z1]]){
    if(Math.abs(p)<1e-9){ if(q<mn||q>mx) return false; } else { let a=(mn-q)/p,b=(mx-q)/p; if(a>b){const t=a;a=b;b=t;} t0=Math.max(t0,a);t1=Math.min(t1,b); if(t0>t1) return false; }
  } return true;
}
function los(ax,ay,az,bx,by,bz){ const y=(ay+by)/2+0.9;
  for(const c of COL){ if(c.off||c.t==='furn'||c.t==='barricade') continue; if(y<c.y0||y>c.y1) continue; if(c.t==='door'&&c.door.open) continue; if(segHit(ax,az,bx,bz,c)) return false; } return true; }
// ===== Noise =====
function noise(pos,radius,src){
  if(typeof player!=='undefined'&&player){ const near=Math.hypot(pos.x-player.x,pos.z-player.z)<3.5&&Math.abs(pos.y-player.y)<3.5; if(near||(radius>=14&&!(src&&src.o))) G.snd=Math.max(G.snd||0,Math.min(1,radius/16)); }
  if(!granny||granny.disabled) return; granny.hear(pos,radius); }
// ===== Nav graph =====
const NAV=[]; 
function addNode(x,z,lvl,tag){ const n={id:NAV.length,x,z,lvl,y:LV[lvl],adj:[],tag}; NAV.push(n); return n; }
function buildNav(){
  for(const r of ROOMS) addNode(r.cx,r.cz,r.lvl,'room:'+r.id);
  for(const d of DOORS){ const o=d.o; const nx=o.axis==='z'?1:0,nz=o.axis==='z'?0:1;
    addNode(o.x-nx*0.9,o.z-nz*0.9,o.lvl,'dA'); addNode(o.x,o.z,o.lvl,'door'); addNode(o.x+nx*0.9,o.z+nz*0.9,o.lvl,'dB'); }
  const lvlOfY=y=>{ for(const k in LV) if(Math.abs(LV[k]-y)<0.01) return k; return 'G'; };
  const mid=(a,b)=>(a+b)/2;
  for(const r of RAMPS){
    const lowY=Math.min(r.yTop,r.yBot), highY=Math.max(r.yTop,r.yBot);
    const lowC=(lowY===r.yTop)?r.top:r.bot, highC=(lowY===r.yTop)?r.bot:r.top;
    const fixedX=r.axis==='x'?0:mid(r.x0,r.x1), fixedZ=r.axis==='x'?mid(r.z0,r.z1):0;
    const a=addNode(r.axis==='x'?lowC:fixedX, r.axis==='x'?fixedZ:lowC, lvlOfY(lowY),'stB');
    const b=addNode(r.axis==='x'?highC:fixedX, r.axis==='x'?fixedZ:highC, lvlOfY(highY),'stT');
    link(a,b,[],true);
  }
  // auto-link same-level nodes with clear LOS
  for(let i=0;i<NAV.length;i++) for(let j=i+1;j<NAV.length;j++){ const a=NAV[i],b=NAV[j]; if(a.lvl!==b.lvl) continue; if(a.stairOnly||b.stairOnly) continue;
    const d=Math.hypot(a.x-b.x,a.z-b.z); if(d>13||d<0.01) continue;
    let ok=true; const gates=[]; const y=a.y+0.9;
    for(const c of COL){ if(c.t==='furn') continue; if(y<c.y0||y>c.y1) continue; if(!segHit(a.x,a.z,b.x,b.z,c)) continue; if(c.t==='door') gates.push(c.door); else if(c.t==='barricade') gates.push('barr'); else {ok=false;break;} }
    if(ok) link(a,b,gates);
  }
}

function link(a,b,gates=[],stair){ if(a.adj.find(e=>e.n===b)) return; const w=Math.hypot(a.x-b.x,a.z-b.z)+Math.abs(a.y-b.y)*2; a.adj.push({n:b,w,gates,stair}); b.adj.push({n:a,w,gates,stair}); }
function gateOpen(g){ return g==='barr'?G.barricade.removed:!g.lock.length; }
function nearestNode(x,z,y){ let best=null,bd=1e9; for(const n of NAV){ if(Math.abs(n.y-y)>1.7&&!(n.tag==='stB'||n.tag==='stT')) continue; const d=Math.hypot(n.x-x,n.z-z)+(los(x,y,z,n.x,n.y,n.z)?0:3); if(d<bd){bd=d;best=n;} } return best||NAV[0]; }
function astar(s,g){ const open=[s],came=new Map(),gs=new Map([[s,0]]); const closed=new Set();
  while(open.length){ open.sort((a,b)=>(gs.get(a)+Math.hypot(a.x-g.x,a.z-g.z))-(gs.get(b)+Math.hypot(b.x-g.x,b.z-g.z))); const cur=open.shift(); if(cur===g){ const p=[cur]; let c=cur; while(came.has(c)){c=came.get(c);p.unshift(c);} return p; } closed.add(cur);
    for(const e of cur.adj){ if(closed.has(e.n)) continue; if(e.gates.some(x=>!gateOpen(x))) continue; const ng=gs.get(cur)+e.w; if(!gs.has(e.n)||ng<gs.get(e.n)){ gs.set(e.n,ng); came.set(e.n,cur); if(!open.includes(e.n)) open.push(e.n);} } }
  return null; }
// ===== Granny =====
let granny=null; const GSP={x:3.5,z:8.0,y:LV.G};
const DIFF={free:{sp:0,hear:0,sight:0,stun:0,creak:0},easy:{sp:2.1,hear:0.65,sight:9,stun:60,creak:0.06},normal:{sp:2.6,hear:0.9,sight:12,stun:40,creak:0.16},hard:{sp:3.3,hear:1.2,sight:15,stun:25,creak:0.34}};
function faceTexture(){ const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');
  const g=x.createRadialGradient(128,130,20,128,130,120); g.addColorStop(0,'#c9b4a0'); g.addColorStop(1,'#7e6a5c'); x.fillStyle=g; x.fillRect(0,0,256,256);
  x.strokeStyle='rgba(40,25,20,0.5)'; for(let i=0;i<40;i++){ x.lineWidth=1; x.beginPath(); const yy=40+Math.random()*180; x.moveTo(30+Math.random()*40,yy); x.bezierCurveTo(80,yy+rnd(-6,6),170,yy+rnd(-6,6),220-Math.random()*40,yy+rnd(-3,3)); x.stroke(); }
  for(const sx of[-1,1]){ x.fillStyle='rgba(30,10,20,0.55)'; x.beginPath(); x.ellipse(128+sx*45,100,32,22,0,0,6.3); x.fill(); x.fillStyle='#ece3c8'; x.beginPath(); x.ellipse(128+sx*45,100,20,11,0,0,6.3); x.fill(); x.fillStyle='#3a0808'; x.beginPath(); x.arc(128+sx*45,100,7,0,6.3); x.fill(); x.fillStyle='#000'; x.beginPath(); x.arc(128+sx*45,100,3.5,0,6.3); x.fill(); x.strokeStyle='#2a1810'; x.lineWidth=4; x.beginPath(); x.moveTo(128+sx*22,78); x.lineTo(128+sx*70,70+sx*8); x.stroke(); }
  x.strokeStyle='#5a3a30'; x.lineWidth=5; x.beginPath(); x.moveTo(128,110); x.quadraticCurveTo(114,150,126,168); x.quadraticCurveTo(136,172,142,166); x.stroke();
  x.fillStyle='#3a1010'; x.beginPath(); x.moveTo(94,196); x.quadraticCurveTo(128,212,162,194); x.quadraticCurveTo(128,200,94,196); x.fill(); x.strokeStyle='#1a0808'; x.lineWidth=3; x.beginPath(); x.moveTo(98,196); x.quadraticCurveTo(128,208,158,195); x.stroke();
  for(let i=0;i<9;i++){ x.fillStyle='#d8d0b8'; x.fillRect(104+i*6,196-Math.abs(i-4)*0.3,3,5); }
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; return t; }
class Granny{
  constructor(){
    this.x=GSP.x;this.z=GSP.z;this.y=GSP.y;this.yaw=0;this.state='patrol';this.path=[];this.pi=0;this.tx=0;this.tz=0;this.wait=22;this.speedMul=1;this.stun=0;this.lastSeen=99;this.lastPos=null;this.walkP=0;this.atk=0;this.atkCd=0;this.known=null;this.searchT=0;this.repath=0;this.coughT=rnd(8,16);this.sT=0;this.alert=0;this.seeing=false;this.speedNow=0;this.invT=0;
    const g=this.g=new THREE.Group(); scene.add(g);
    const robe=M('wp_damask',{r:0.9,c:0x6a5560}); const dk=flat(0x201820,{r:0.9});
    this.body=new THREE.Group(); g.add(this.body);
    const rb=new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.42,1.0,18),robe); rb.position.y=0.55; rb.castShadow=true; this.body.add(rb);
    const tor=new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.21,0.5,16),robe); tor.position.y=1.2; tor.castShadow=true; this.body.add(tor);
    const shawl=new THREE.Mesh(new THREE.SphereGeometry(0.27,16,12,0,6.3,0,1.2),flat(0x3a2a38,{r:1})); shawl.position.y=1.35; shawl.scale.set(1,0.7,1); this.body.add(shawl);
    this.head=new THREE.Group(); this.head.position.set(0,1.62,0.06); this.body.add(this.head);
    const skin=flat(0xb09c88,{r:0.8}); const hs=new THREE.Mesh(new THREE.SphereGeometry(0.15,20,16),skin); hs.scale.set(1,1.15,1); hs.castShadow=true; this.head.add(hs);
    const face=new THREE.Mesh(new THREE.CircleGeometry(0.135,24),MS({map:faceTexture(),roughness:0.85,emissive:0x1a1210,emissiveIntensity:0.6})); face.position.set(0,0,0.141); face.scale.set(1,1.15,1); this.head.add(face);
    const hair=new THREE.Mesh(new THREE.SphereGeometry(0.155,16,12,0,6.3,0,1.35),flat(0xb8b8bc,{r:1})); hair.position.set(0,0.03,-0.02); hair.rotation.x=-0.35; this.head.add(hair); const bun=new THREE.Mesh(new THREE.SphereGeometry(0.07,10,10),flat(0xa0a0a6,{r:1})); bun.position.set(0,0.12,-0.16); this.head.add(bun);
    const nose=new THREE.Mesh(new THREE.ConeGeometry(0.025,0.07,8),skin); nose.position.set(0,-0.02,0.17); nose.rotation.x=Math.PI/2; this.head.add(nose);
    this.armL=new THREE.Group(); this.armL.position.set(-0.26,1.4,0); this.armR=new THREE.Group(); this.armR.position.set(0.26,1.4,0); this.body.add(this.armL,this.armR);
    for(const a of[this.armL,this.armR]){ const m=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.04,0.6,8),robe); m.position.y=-0.3; m.castShadow=true; a.add(m); const h=new THREE.Mesh(new THREE.SphereGeometry(0.05,8,8),skin); h.position.y=-0.62; a.add(h); }
    const bat=new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.055,0.8,8),M('furn_wood',{c:0xaa8866})); bat.position.set(0,-0.62,0.25); bat.rotation.x=Math.PI/2*0.9; this.armR.add(bat);
    this.legL=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.14,0.28),dk); this.legR=this.legL.clone(); this.legL.position.set(-0.12,0.07,0); this.legR.position.set(0.12,0.07,0); g.add(this.legL,this.legR);
    this.setSpeed();
  }
  setSpeed(){ const d=DIFF[SET.diff]; this.base=d.sp*(1+0.04*(G.day-1)); }
  pos(){return W3(this.x,this.y,this.z);}
  hear(p,r){ if(this.disabled||this.stun>0||G.over) return; if(this.state==='chase'||this.state==='attack') return; const d=DIFF[SET.diff]; const dy=Math.abs(p.y-this.y); let dist=Math.hypot(p.x-this.x,p.z-this.z)+dy*2.2; if(dist<=r*d.hear){ this.investigate(p.x,p.z,p.y); this.alert=3; } }
  levelOf(y){ let b='G',bd=9; for(const k in LV){ const dd=Math.abs(LV[k]-y); if(dd<bd){bd=dd;b=k;} } return b; }
  goto(x,z,y){ const s=nearestNode(this.x,this.z,this.y), g=nearestNode(x,z,y); const p=astar(s,g); if(!p){ this.path=[]; return false; } this.path=p; this.pi=0; this.tx=x;this.tz=z;this.ty=y; this.finalLos=true; return true; }
  investigate(x,z,y){ this.state='investigate'; if(this.goto(x,z,y)){ this.wait=0; this.investT=0; } else { this.state='patrol'; } if(Math.random()<0.5) sfx('growl'+((Math.random()*6)|0),{pos:this.pos().setY(this.y+1.3),range:24,vol:0.5}); }
  newPatrol(){ let cand=ROOMS.filter(r=>!r.noGranny&&(r.lvl!=='A'||Math.random()<0.2)); if(player&&Math.random()<0.8){ const far=cand.filter(r=>Math.hypot(r.cx-player.x,r.cz-player.z)+Math.abs(r.y0-player.y)*3>10); if(far.length) cand=far; } for(let i=0;i<8;i++){ const r=pick(cand); const rn=nearestNode(r.cx,r.cz,r.y0); if(this.goto(r.cx,r.cz,r.y0)){ this.state='patrol'; return; } } this.wait=3; }
  canSee(){ const dx=player.x-this.x,dz=player.z-this.z; const d=Math.hypot(dx,dz); const dy=Math.abs(player.y-this.y); if(dy>1.8&&d>3) return false; const range=DIFF[SET.diff].sight*(player.crouch?0.6:1)*(G.hidden?0.0:1)*(player.flash?1.15:0.85); if(d>range) return false; const fy=Math.atan2(-dx,-dz)*-1; // forward is (sin yaw, cos yaw) for granny
    const ang=Math.atan2(dx,dz); let da=Math.abs(((ang-this.yaw+Math.PI*3)%(Math.PI*2))-Math.PI); if(da>1.1&&d>2.2) return false; return los(this.x,this.y,this.z,player.x,player.y,player.z); }
  update(dt){
    if(this.disabled||G.over) return; this.atkCd-=dt; this.sT+=dt;
    if(this.stun>0){ this.stun-=dt; this.body.rotation.x+= (-1.45-this.body.rotation.x)*Math.min(1,dt*6); this.g.position.y=this.y-0.5+0.0; this.head.rotation.x=0; if(this.stun<=0){ this.body.rotation.x=0; this.setSpeed(); this.speedMul*=1.12; this.investigate(player.x,player.z,player.y); sfx('growl2',{pos:this.pos(),range:30}); } this.syncMesh(0); return; }
    const sees=this.canSee(); this.seeing=sees;
    if(sees){ this.lastSeen=0; this.lastPos={x:player.x,z:player.z,y:player.y}; if(this.state!=='chase'&&this.state!=='attack'){ this.state='chase'; this.alert=10; sfx('growl'+((Math.random()*6)|0),{pos:this.pos().setY(this.y+1.3),range:40,vol:1}); sfx('gasp',{pos:this.pos(),range:30}); } }
    else this.lastSeen+=dt;
    if(G.hidden&&this.state==='chase'&&!this.known){ if(this.lastSeen>1.5) {} }
    // states
    let speed=0;
    if(this.state==='chase'||this.state==='attack'){
      speed=this.base*this.speedMul*1.0;
      const dpx=player.x-this.x,dpz=player.z-this.z,dist=Math.hypot(dpx,dpz); const sameLvl=Math.abs(player.y-this.y)<1.4;
      if(G.hidden&&this.known){ this.goto(G.hidden.exit.x,G.hidden.exit.z,G.hidden.y0); this.state='huntHide'; }
      else if(this.lastSeen>8||(!sees&&this.lastSeen>3.5&&G.hidden)){ this.state='search'; this.searchT=14; this.goto(this.lastPos.x,this.lastPos.z,this.lastPos.y); }
      else if(sees&&sameLvl&&los(this.x,this.y,this.z,player.x,player.y,player.z)&&dist<14){ this.path=[]; this.moveToward(player.x,player.z,speed,dt); if(dist<1.55&&this.atkCd<=0&&this.state!=='attack'){ this.state='attack'; this.atk=0; sfx('growl'+((Math.random()*6)|0),{pos:this.pos(),range:20}); } }
      else { this.repath-=dt; if(this.repath<=0){ this.repath=0.35; const tgt=sees?{x:player.x,z:player.z,y:player.y}:this.lastPos; if(tgt) this.goto(tgt.x,tgt.z,tgt.y); } speed=this.followPath(speed,dt); }
      if(this.state==='attack'){ this.atk+=dt; speed=0; this.armR.rotation.x=-2.3+clamp(this.atk/0.55,0,1)*3.0; if(this.atk>0.55&&!this.hitDone){ this.hitDone=true; const dd=Math.hypot(player.x-this.x,player.z-this.z); if(dd<2.2&&Math.abs(player.y-this.y)<1.6&&!G.hidden) { G.catch('hit'); } sfx('stun',{pos:this.pos(),range:20,vol:0.5}); }
        if(this.atk>1.1){ this.state='chase'; this.atkCd=1.2; this.hitDone=false; this.atk=0; } }
    } else if(this.state==='huntHide'){
      speed=this.base*this.speedMul*0.9; speed=this.followPath(speed,dt);
      if(!G.hidden){ this.state='search'; this.searchT=10; } else if(Math.hypot(this.x-G.hidden.exit.x,this.z-G.hidden.exit.z)<1.1){ sfx('door_slam',{pos:this.pos(),range:30,vol:0.6}); G.catch('found'); }
    } else if(this.state==='investigate'){
      speed=this.base*this.speedMul*0.62; speed=this.followPath(speed,dt,true); this.investT=(this.investT||0)+dt;
      if(!this.path.length||this.pi>=this.path.length){ if(this.wait<=0&&!this.looking){ this.looking=true; this.wait=rnd(2,4);} }
      if(this.looking){ this.wait-=dt; this.yaw+=Math.sin(this.sT*1.6)*dt*1.2; if(this.wait<=0){ this.looking=false; this.state='patrol'; this.wait=0.5; this.newPatrol(); } }
    } else if(this.state==='search'){
      speed=this.base*this.speedMul*0.8; this.searchT-=dt; speed=this.followPath(speed,dt,true);
      if(!this.path.length||this.pi>=this.path.length){ this.wait-=dt; if(this.wait<=0){ this.wait=rnd(0.6,1.5);
          if(this.searchT<=0){ this.state='patrol'; this.newPatrol(); } else { const r=pick(ROOMS.filter(r=>r.lvl===this.levelOf(this.y)&&!r.noGranny)); if(r) this.goto(r.cx+rnd(-1.5,1.5),r.cz+rnd(-1.5,1.5),r.y0); } } }
    } else { // patrol
      speed=this.base*this.speedMul*0.55; speed=this.followPath(speed,dt,true);
      if(!this.path.length||this.pi>=this.path.length){ this.wait-=dt; this.yaw+=Math.sin(this.sT*1.3)*dt*0.9; if(this.wait<=0){ this.wait=rnd(2,5); this.newPatrol(); } }
    }
    // vocal
    this.coughT-=dt; if(this.coughT<=0&&this.state==='patrol'){ this.coughT=rnd(10,22); sfx(pick(['cough0','cough1','wheeze','scratch','growl1']),{pos:this.pos().setY(this.y+1.3),range:28,vol:0.8}); }
    if(this.state==='chase') this.chaseV=(this.chaseV||0)-dt;
    this.speedNow=speed; this.syncMesh(speed,dt);
    // footsteps
    if(speed>0.2){ this.walkP+=dt*speed*2.3; const ph=Math.floor(this.walkP/Math.PI); if(ph!==this.lastPh){ this.lastPh=ph; if(ph%2===0){ sfx('cane'+((Math.random()*6)|0),{pos:this.pos(),range:20,vol:0.55}); } sfx('shuffle'+((Math.random()*6)|0),{pos:this.pos(),range:22,vol:0.7}); } }
  }
  followPath(speed,dt,doorOK){ if(!this.path.length||this.pi>=this.path.length){ // final approach
      if(this.tx!==undefined&&this.path.length&&Math.hypot(this.tx-this.x,this.tz-this.z)>0.5){ this.moveToward(this.tx,this.tz,speed,dt); return speed; } return 0; }
    const n=this.path[this.pi]; const d=Math.hypot(n.x-this.x,n.z-this.z); 
    if(d<0.45){ this.pi++; return speed; }
    this.moveToward(n.x,n.z,speed,dt); return speed; }
  moveToward(x,z,speed,dt){
    const dx=x-this.x,dz=z-this.z,d=Math.hypot(dx,dz)||1; const ty=Math.atan2(dx,dz); let da=((ty-this.yaw+Math.PI*3)%(Math.PI*2))-Math.PI; this.yaw+=da*Math.min(1,dt*(this.state==='chase'?9:5));
    const sx=dx/d*speed*dt,sz=dz/d*speed*dt;
    // open doors ahead
    for(const dr of DOORS){ if(dr.open||dr.lock.length) continue; if(Math.abs(dr.y0-this.y)>1.5) continue; if(Math.hypot(dr.center.x-this.x,dr.center.z-this.z)<1.5){ const ahead=(dr.center.x-this.x)*dx+(dr.center.z-this.z)*dz; if(ahead>0) doorUse(dr,true); } }
    const ox=this.x,oz=this.z; moveEnt(this,sx,sz,0.3,true,false); 
    if(Math.hypot(this.x-ox,this.z-oz)<speed*dt*0.2){ this.stuck=(this.stuck||0)+dt; if(this.stuck>1.2){ this.stuck=0; // nudge toward player or retarget
        this.repath=0; if(this.state==='patrol') this.newPatrol(); } } else this.stuck=0;
    const gy=groundY(this.x,this.z,this.y); this.y+=(gy-this.y)*Math.min(1,dt*10);
  }
  syncMesh(speed,dt=0.016){
    this.g.position.set(this.x,this.stun>0?this.y-0.35:this.y,this.z); this.g.rotation.y=this.yaw;
    if(this.stun>0) return; const w=Math.sin(this.walkP*1.0); const sp=clamp(speed/this.base,0,1.6);
    this.body.rotation.x=0.18+sp*0.12; this.body.position.y=Math.abs(Math.sin(this.walkP))*0.03*sp;
    this.legL.position.z=w*0.2*sp; this.legR.position.z=-w*0.2*sp; this.legL.position.y=0.07+Math.max(0,w)*0.05; this.legR.position.y=0.07+Math.max(0,-w)*0.05;
    this.armL.rotation.x=-w*0.5*sp-0.3; if(this.state!=='attack') this.armR.rotation.x=-0.8+(this.state==='chase'?-0.8:0)+w*0.15*sp;
    this.head.rotation.y=this.state==='patrol'||this.state==='search'||this.state==='investigate'?Math.sin(this.sT*0.9)*0.6:0; this.head.rotation.z=Math.sin(this.sT*0.5)*0.05;
  }
}

// ===== Main =====
const keys={}; let started=false, lampPool=[], projectiles=[], flashMesh;
function hudUpdate(){
  const ks=['red','green','blue','gold','silver']; const names={red:'Study',green:'Cellar',blue:'Bedroom',gold:'Front',silver:'Padlock'};
  $('keys').innerHTML=ks.map(k=>`<span class="k ${G.keys.has(k)?'on':''}" style="--c:${'#'+ITEMS[k].col.toString(16).padStart(6,'0')}">${names[k]}</span>`).join('');
  $('held').textContent=(G.held?('Holding: '+ITEMS[G.held].name):'Hands empty')+(G.hasGun?('   |   Pistol: '+G.ammo+' bullets'):'');
  $('day').textContent='Day '+G.day+' / 5';
}
function setup3D(){
  renderer=new THREE.WebGLRenderer({antialias:SET.aa,powerPreference:'high-performance',precision:POT()?'mediump':'highp',stencil:false,alpha:false});
  renderScale=SET.scale; renderer.shadowMap.enabled=SET.shadow>0; renderer.shadowMap.type=SET.shadowSoft?THREE.PCFSoftShadowMap:THREE.PCFShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=SET.exposure; renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.max(0.25,Math.min(devicePixelRatio,2)*renderScale)); renderer.setSize(innerWidth,innerHeight);
  $('stage').appendChild(renderer.domElement);
  scene=new THREE.Scene(); scene.background=new THREE.Color(0x020306); scene.fog=new THREE.FogExp2(0x030408,0.055*SET.fog);
  camera=new THREE.PerspectiveCamera(SET.fov,innerWidth/innerHeight,0.1,Math.max(30,SET.dist+20)); scene.add(camera);
  scene.add(new THREE.HemisphereLight(0x6a7aa8,0x201810,0.62));
  flash=new THREE.SpotLight(0xfff0d0,62,30,0.46,0.55,1.6); flash.position.set(0,0,0); flash.target.position.set(0,0,-1); camera.add(flash); camera.add(flash.target);
  flash.shadow.bias=-0.0004; flash.shadow.normalBias=0.03; flash.shadow.camera.near=0.1; flash.shadow.camera.far=25;
  flash.castShadow=SET.shadow>0; if(SET.shadow>0) flash.shadow.mapSize.set(SET.shadow,SET.shadow);
  lampPool=[]; for(let i=0;i<SET.lights;i++){ const l=new THREE.PointLight(0xffd9a0,0,12,1.6); scene.add(l); lampPool.push(l); }
  window.ED3BASE=new Set(scene.children);
  addEventListener('resize',()=>{renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();});
}
let _shadowPrev=null;
function applyLive(){
  if(!renderer) return;
  renderScale=SET.scale; renderer.setPixelRatio(Math.max(0.25,Math.min(devicePixelRatio,2)*renderScale)); renderer.setSize(innerWidth,innerHeight);
  camera.fov=SET.fov; camera.far=Math.max(30,SET.dist+20); camera.updateProjectionMatrix();
  renderer.toneMappingExposure=SET.exposure; scene.fog.density=0.055*SET.fog;
  const on=SET.shadow>0;
  if(on!==renderer.shadowMap.enabled){ renderer.shadowMap.enabled=on; scene.traverse(o=>{ if(o.material) [].concat(o.material).forEach(m=>m.needsUpdate=true); }); }
  flash.castShadow=on;
  if(on&&flash.shadow.mapSize.x!==SET.shadow){ flash.shadow.mapSize.set(SET.shadow,SET.shadow); if(flash.shadow.map){ flash.shadow.map.dispose(); flash.shadow.map=null; } }
  $('vig').style.display=SET.vignette?'block':'none'; const gc=$('grain'); gc.style.display=SET.grain?'block':'none';
  $('fps').style.display=SET.showfps?'block':'none';
  CULLTICK=0;
}
function updateLamps(dt){
  const cand=LAMPS.map(l=>({l,d:Math.hypot(l.x-player.x,l.z-player.z)+Math.abs(l.y-player.y)*1.2})).filter(o=>o.l.on||o.l.k>0.02).sort((a,b)=>a.d-b.d).slice(0,lampPool.length);
  for(const l of LAMPS){ l.k+=((l.on?1:0)-l.k)*Math.min(1,dt*10); l.mesh.material.emissiveIntensity=l.k*2.2; }
  lampPool.forEach((p,i)=>{ const c=cand[i]; if(!c){p.intensity=0;return;} const l=c.l; p.position.set(l.x,l.y-0.1,l.z); const fl=l.flick?1-Math.random()*0.35:1; p.intensity=l.int*l.k*fl*(1-clamp((c.d-12)/6,0,1)); });
}
// ===== Player =====
let pl=false;
let nolock=false,dragging=false,dragMoved=0,dragT=0;
function lockPointer(){ if(nolock){ pause(false); return; } try{ const r=renderer.domElement.requestPointerLock(); if(r&&r.catch) r.catch(()=>{ nolock=true; pause(false); G.msg('Mouse lock unavailable here: drag the mouse to look, click to act. Arrow keys also turn. For full mouse look use the offline copy.',8); }); }catch(e){ nolock=true; pause(false); } }
document.addEventListener('pointerlockerror',()=>{ nolock=true; pause(false); G.msg('Mouse lock unavailable here: drag the mouse to look, click to act. Arrow keys also turn. For full mouse look use the offline copy.',8); });
document.addEventListener('pointerlockchange',()=>{ pl=document.pointerLockElement===renderer?.domElement; if(started&&!G.over&&!G.won&&!nolock){ if(!pl){ pause(true); } else pause(false);} });
function pause(p){ G.paused=p; $('pause').style.display=p?'flex':'none'; if(AC){ if(p) AC.suspend(); else AC.resume(); } }
addEventListener('mousemove',e=>{ if(window.ED3&&ED3.on) return; if(G.dragDoor&&!G.paused){ dragDoorMove(e); return; } if(nolock){ if(!dragging||G.paused) return; dragMoved+=Math.abs(e.movementX)+Math.abs(e.movementY); } else if(!pl||G.paused) return; const s=0.0022*SET.sens; player.yaw-=e.movementX*s; player.pitch=clamp(player.pitch-e.movementY*s*(SET.invertY?-1:1),-1.45,1.45); if(G.hidden){ const d=((player.yaw-G.hidden.yaw+Math.PI*3)%(Math.PI*2))-Math.PI; if(Math.abs(d)>0.9) player.yaw=G.hidden.yaw+Math.sign(d)*0.9; player.pitch=clamp(player.pitch,-0.5,0.5);} });
addEventListener('keydown',e=>{
  if(window.ED3&&ED3.on) return;
  if(captureBind){ e.preventDefault(); if(e.code!=='Escape'){ SET.binds[captureBind]=e.code; saveSet(); } captureBind=null; renderSettings(); renderHow(); return; }
  if(e.repeat) return; keys[e.code]=true; if(started&&nolock&&e.code==='Escape'){ pause(!G.paused); return; } if(!started||G.paused) return;
  const B=SET.binds;
  if(e.code===B.interact) useKey(); if(e.code===B.flash){ player.flash=!player.flash; sfx('switch',{vol:0.5}); } if(e.code===B.crouch||e.code==='ControlLeft') { if(!G.hidden) player.crouch=!player.crouch; } if(e.code===B.drop) dropHeld(); if(e.code===B.throw) throwHeld();
  if(e.code==='Space'||e.code==='Tab') e.preventDefault(); });
addEventListener('keyup',e=>{ if(window.ED3&&ED3.on) return; keys[e.code]=false; });
addEventListener('mousedown',e=>{ if(window.ED3&&ED3.on) return; if(!started||G.paused) return; if(nolock){ if(e.target.closest&&e.target.closest('#pause,#menu,#end')) return; if(e.button===0&&tryGrabDoor()) return; dragging=true; dragMoved=0; dragT=performance.now(); return; } if(!pl) return; if(e.button===0){ if(!tryGrabDoor()) primary(); } });
addEventListener('mouseup',e=>{ if(window.ED3&&ED3.on) return; if(G.dragDoor) releaseDoor(); if(nolock&&dragging){ dragging=false; if(dragMoved<6&&performance.now()-dragT<350&&!G.paused) primary(); } });
// ---- hold-and-drag doors ----
function tryGrabDoor(){
  const it=bestInteract(); if(!it||!it.door) return false; const d=it.door;
  if(d.lock.length||d.plank){ doorUse(d); return true; }
  // does the open leaf sit on the player's side? then pulling (mouse down) opens, else pushing (mouse up) opens
  const r=(d.o.axis==='z'?-Math.PI/2:0)+d.swing*1.85; const ex=d.hinge.x+d.w*Math.cos(r), ez=d.hinge.z-d.w*Math.sin(r);
  const toLeaf=(ex-d.center.x)*(player.x-d.center.x)+(ez-d.center.z)*(player.z-d.center.z);
  d.dragSign=toLeaf>0?1:-1; d.drag=true; d.dragT=0; d.dragN=0; G.dragDoor=d; return true;
}
function dragDoorMove(e){
  const d=G.dragDoor; if(!d) return; const delta=(e.movementY*d.dragSign+e.movementX*d.dragSign*0.35)*0.0075; if(!delta) return;
  let a=clamp(d.ang+delta,0,1.85);
  if(Math.hypot(player.x-d.center.x,player.z-d.center.z)<0.75&&a<0.7) a=Math.max(a,Math.min(d.ang,0.7)); // never close it on yourself
  const moved=Math.abs(a-d.ang); d.ang=a; d.target=a; d.open=a>0.1; setDoorAngle(d); d.col.off=a>0.55;
  const now=performance.now(); if(moved>0.004&&now-d.dragN>170){ d.dragN=now; const v=Math.min(1,moved*40);
    sfx('door_open'+((Math.random()*6)|0),{pos:d.pos,range:20+v*10,vol:0.12+v*0.6}); noise(d.pos,1.2+v*7,d); }
}
function releaseDoor(){
  const d=G.dragDoor; if(!d) return; G.dragDoor=null; d.drag=false;
  if(d.ang<0.1){ d.ang=0; d.target=0; d.open=false; setDoorAngle(d); d.col.off=false; sfx('door_close'+((Math.random()*4)|0),{pos:d.pos,range:16,vol:0.35}); noise(d.pos,2.5,d); }
  else { d.target=d.ang; d.open=true; }
}
function bestInteract(){
  const eye=new THREE.Vector3(player.x,player.y+player.eye,player.z); const fwd=new THREE.Vector3(-Math.sin(player.yaw)*Math.cos(player.pitch),Math.sin(player.pitch),-Math.cos(player.yaw)*Math.cos(player.pitch));
  let best=null,bs=-1;
  for(const it of interact){ const v=it.pos.clone().sub(eye); const d=v.length(); if(d>it.r) continue; v.normalize(); const dot=v.dot(fwd); const min=d<0.9?0:(it.small?0.82:0.72); if(dot<min) continue; if(it.prompt()===null) continue; if(!los(eye.x,eye.y-0.9,eye.z,it.pos.x,it.pos.y-0.9,it.pos.z)&&d>1.0&&!it.door) continue; const s=dot*2-d*0.3+(it.small?0.2:0); if(s>bs){bs=s;best=it;} }
  return best;
}
function useKey(){ if(G.hidden){ exitHide(); return; } const it=bestInteract(); if(it) it.act(); }
function enterHide(spot){
  if(G.hidden) return; G.hidden=spot; player.hideFrom={x:player.x,z:player.z}; player.x=spot.inside.x; player.z=spot.inside.z; player.y=spot.y0; player.crouch=false; player.yaw=spot.yaw; player.pitch=0; sfx('hide',{vol:0.9}); $('hidefx').style.opacity=1;
  if(granny&&(granny.state==='chase'||granny.state==='attack')&&granny.lastSeen<1.4&&Math.hypot(granny.x-player.x,granny.z-player.z)<9) granny.known=spot; else granny.known=null;
  G.msg('Hidden. Stay quiet. [E] to leave',4);
}
function exitHide(){ const s=G.hidden; player.x=s.exit.x; player.z=s.exit.z; player.y=s.y0; G.hidden=null; granny.known=null; sfx('hide',{vol:0.6}); $('hidefx').style.opacity=0; }
function dropHeld(){ if(!G.held) return; const id=G.held; G.held=null; const it=ITEMS[id]; const f=camDir(); const p=W3(player.x+f.x*0.6,player.y+1.2,player.z+f.z*0.6); spawnProjectile(id,p,f.clone().multiplyScalar(0.9),false,true); hudUpdate(); }
function throwHeld(){ if(G.hidden||!G.held||G.held==='crowbar') return; const id=G.held; G.held=null; const f=camDir(); spawnProjectile(id,W3(player.x+f.x*0.5,player.y+player.eye-0.1,player.z+f.z*0.5),f.clone().multiplyScalar(10).add(W3(0,1.2,0)),true); hudUpdate(); }
function camDir(){ return new THREE.Vector3(-Math.sin(player.yaw)*Math.cos(player.pitch),Math.sin(player.pitch),-Math.cos(player.yaw)*Math.cos(player.pitch)); }
function primary(){
  if(G.hidden) return;
  if(G.hasGun&&!G.held){ shoot(); return; }
  if(G.held&&G.held!=='crowbar'){ G.msg('Space throws it, Q drops it quietly',2); }
  else if(G.held==='crowbar'){ // swing
    sfx('stun',{vol:0.2,rate:1.6}); }
}
function shoot(){
  if(G.ammo<=0){ sfx('gunclick'); G.msg('Out of bullets'); return; }
  G.ammo--; hudUpdate(); sfx('gunshot',{vol:1,jit:0.02}); noise(W3(player.x,player.y,player.z),34); flashT=0.12; player.pitch+=0.05;
  if(granny&&granny.stun<=0){ const o=new THREE.Vector3(player.x,player.y+player.eye,player.z),d=camDir(); const c=new THREE.Vector3(granny.x,granny.y+1.0,granny.z); const v=c.clone().sub(o); const t=v.dot(d); if(t>0&&t<30){ const perp=v.clone().sub(d.clone().multiplyScalar(t)).length(); if(perp<0.7&&los(player.x,player.y,player.z,granny.x,granny.y,granny.z)){ granny.stun=DIFF[SET.diff].stun; granny.state='patrol'; granny.path=[]; sfx('stun',{pos:granny.pos(),range:40,vol:1}); sfx('growl2',{pos:granny.pos(),range:40,vol:0.8}); G.msg('Granny is down! She will stay down for a while.'); } } }
}
let flashT=0;
function spawnProjectile(id,p,v,thrown,soft){
  const it=ITEMS[id]; const m=new THREE.Mesh(id==='plate'?new THREE.CylinderGeometry(0.15,0.1,0.03,12):id==='vase'?new THREE.CylinderGeometry(0.08,0.12,0.3,10):id==='crowbar'?new THREE.CylinderGeometry(0.015,0.015,0.6,6):new THREE.CylinderGeometry(0.04,0.04,0.25,8),id==='bottle'?MS({color:0x2a5a30,transparent:true,opacity:0.85}):id==='crowbar'?METAL():flat(0xddddcc)); m.position.copy(p); m.castShadow=true; scene.add(m);
  projectiles.push({id,m,p:p.clone(),v:v.clone(),thrown,soft,t:0});
}
function updateProjectiles(dt){
  for(let i=projectiles.length-1;i>=0;i--){ const q=projectiles[i]; q.t+=dt; q.v.y-=9.8*dt; const np=q.p.clone().addScaledVector(q.v,dt);
    let hit=false; for(const c of COL){ if(c.off||c.t==='door'&&c.door.open) continue; if(np.x>c.x0&&np.x<c.x1&&np.z>c.z0&&np.z<c.z1&&np.y>c.y0&&np.y<c.y1){ hit=true; break; } }
    const gy=groundY(np.x,np.z,q.p.y); if(np.y<gy+0.05){ hit=true; np.y=gy+0.05; }
    if(hit){ if(q.v.length()>2.5||true){ const fr=q.id==='bottle'||q.id==='plate'||q.id==='vase'; if(fr&&q.v.length()>3&&!q.soft){ sfx('glass'+((Math.random()*4)|0),{pos:np,range:32,vol:0.9}); noise(np,20); scene.remove(q.m); projectiles.splice(i,1); continue; } else { sfx('thud'+((Math.random()*6)|0),{pos:np,range:q.soft?10:25,vol:q.soft?0.22:0.7}); noise(np,q.soft?1.6:q.thrown?12:7); } }
      // settle as pickup
      scene.remove(q.m); projectiles.splice(i,1); pickup(q.id,np.x,np.y,np.z); continue; }
    q.p.copy(np); q.m.position.copy(np); q.m.rotation.x+=dt*8; }
}
let lastCreak=0;
function updatePlayer(dt){
  const B=SET.binds; const f=(keys[B.fwd]?1:0)-(keys[B.back]?1:0), s=(keys[B.right]?1:0)-(keys[B.left]?1:0);
  if(keys.ArrowLeft) player.yaw+=1.9*dt; if(keys.ArrowRight) player.yaw-=1.9*dt; if(keys.ArrowUp) player.pitch=clamp(player.pitch+1.2*dt,-1.45,1.45); if(keys.ArrowDown) player.pitch=clamp(player.pitch-1.2*dt,-1.45,1.45);
  if(G.hidden){ player.moving=false; player.speed=0; return; }
  const wantSprint=(keys[B.sprint]||(B.sprint==='ShiftLeft'&&keys.ShiftRight))&&f>0&&!player.crouch&&player.stam>0.05; player.sprint=wantSprint&&(f||s);
  let sp=player.crouch?1.35:(player.sprint?4.7:2.75); const mv=Math.hypot(f,s); 
  if(player.sprint) player.stam=Math.max(0,player.stam-dt*0.22); else player.stam=Math.min(1,player.stam+dt*(f||s?0.1:0.2));
  if(mv>0){ const nx=(-Math.sin(player.yaw)*f+Math.cos(player.yaw)*s)/mv,nz=(-Math.cos(player.yaw)*f-Math.sin(player.yaw)*s)/mv; moveEnt(player,nx*sp*dt,nz*sp*dt,0.34,false,false,player.crouch?1.05:1.75); }
  player.moving=mv>0; player.speed=mv>0?sp:0;
  const gy=groundY(player.x,player.z,player.y); player.y+=(gy-player.y)*Math.min(1,dt*14);
  // push doors open by walking into them
  if(mv>0){ const fx=-Math.sin(player.yaw),fz=-Math.cos(player.yaw);
    for(const d of DOORS){ if(d.open||d.lock.length||d.plank) continue; if(Math.abs(d.y0-player.y)>1.5) continue;
      const ddx=d.center.x-player.x,ddz=d.center.z-player.z; const dd=Math.hypot(ddx,ddz);
      if(dd<1.05&&(ddx*fx+ddz*fz)/Math.max(dd,0.01)>0.35){ doorUse(d); } } }
  // steps
  if(mv>0){ player.stepT-=dt; const iv=player.crouch?0.8:player.sprint?0.33:0.52; if(player.stepT<=0){ player.stepT=iv; const r=roomAt(player.x,player.z,player.y); const sk=r?r.surf:'wood'; const n=sk==='wood'?8:6; sfx('step_'+(sk==='conc'?'conc':sk)+((Math.random()*n)|0),{vol:player.crouch?0.35:player.sprint?0.95:0.65}); noise(W3(player.x,player.y,player.z),player.crouch?1.2:player.sprint?8:3.4);
      for(const c of CREAKS){ if(!player.crouch&&c.lvl&&Math.abs(LV[c.lvl]-player.y)<1&&player.x>c.x0&&player.x<c.x1&&player.z>c.z0&&player.z<c.z1&&Math.random()<(DIFF[SET.diff]||DIFF.normal).creak){ sfx('creak'+((Math.random()*8)|0),{vol:0.9}); noise(W3(player.x,player.y,player.z),11); G.msg('The floorboard creaks...',1.5); } } } }
  else player.stepT=0.12;
  player.bob+=dt*(mv>0?(player.sprint?11:player.crouch?5:7.5):0);
  const eyeT=player.crouch?0.95:1.62; player.eye+=(eyeT-player.eye)*Math.min(1,dt*9);
  // win: exit front door
  if(player.z<-0.9&&player.y<1&&!G.won) win();
}
function placeCamera(dt){
  if(window.ED3&&ED3.on){ ed3Cam(dt); return; }
  const bob=SET.bob?Math.sin(player.bob)*0.035*(player.sprint?1.6:1):0, sway=Math.cos(player.bob*0.5)*0.02;
  let ex=player.x,ey=player.y+player.eye+(player.moving?bob:0),ez=player.z;
  if(G.hidden){ ex=G.hidden.inside.x; ey=G.hidden.inside.y; ez=G.hidden.inside.z; }
  camera.position.set(ex+Math.cos(player.yaw)*sway,ey,ez-Math.sin(player.yaw)*sway); camera.rotation.set(player.pitch,player.yaw,Math.sin(player.bob*0.5)*0.006*(player.moving?1:0),'YXZ');
  listenerPos.set(ex,ey,ez); camYaw=player.yaw;
  if(G.hitShake>0){ G.hitShake-=dt; camera.rotation.z+=Math.sin(G.hitShake*60)*G.hitShake*0.3; }
  flash.visible=player.flash; flash.intensity=(62*(0.93+Math.random()*0.07))+(flashT>0?900:0); if(flashT>0) flashT-=dt;
  // flashlight flicker when granny near
  if(granny&&granny.seeing&&Math.random()<0.05) flash.intensity*=0.3;
}
G.catch=function(kind){
  if(G.over||G.catching) return; G.catching=true; G.hitShake=0.6; sfx('stinger',{vol:1}); sfx('scream',{vol:0.6}); $('redflash').style.opacity=1; if(G.hidden){ exitHide(); }
  setTimeout(()=>{ $('black').style.opacity=1; },700);
  setTimeout(()=>{
    G.day++; if(G.day>5){ gameOver(); return; }
    $('daytxt').textContent='Day '+G.day; $('daysub').textContent=['','','Granny is a little faster now.','She is angrier. She hears more.','Almost out of time.','Last day. Get out or you stay forever.'][G.day]||'';
    $('dayscreen').style.display='flex';
    player.x=12.3;player.z=2.6;player.y=LV.U;player.yaw=Math.PI/2;player.pitch=0.1; player.crouch=false; G.held=null; hudUpdate();
    granny.x=GSP.x;granny.z=GSP.z;granny.y=GSP.y;granny.state='patrol';granny.path=[];granny.stun=0;granny.setSpeed();granny.speedMul=1; granny.wait=22; granny.known=null; granny.hitDone=false;
    setTimeout(()=>{ $('dayscreen').style.display='none'; $('black').style.opacity=0; $('redflash').style.opacity=0; G.catching=false; },2800);
  },1800);
};
function gameOver(){ G.over=true; $('end').style.display='flex'; $('endt').textContent='YOU STAYED FOREVER'; $('endt').style.color='#a22'; $('endp').textContent='Five days passed. Granny never let you leave. Refresh the page to try again.'; document.exitPointerLock&&document.exitPointerLock(); $('black').style.opacity=0; }
function win(){ G.won=true; sfx('exit',{vol:1}); $('end').style.display='flex'; $('endt').textContent='YOU ESCAPED!'; $('endt').style.color='#7d7'; $('endp').textContent='You got out on Day '+G.day+'. Refresh the page to play again, maybe on Hard.'; document.exitPointerLock&&document.exitPointerLock(); }
// ===== Ambience =====
function updateAmbience(dt){
  const r=roomAt(player.x,player.z,player.y); const lvl=player.y<-5?'C':player.y<-1?'B':player.y>5.6?'A':player.y>2.2?'U':'G';
  const chase=granny&&(granny.state==='chase'||granny.state==='attack'||granny.state==='huntHide');
  const t={amb_house:lvl==='G'||lvl==='U'?0.8:0.15,amb_rain:lvl==='A'?0.7:lvl==='B'?0.12:0.32,amb_basement:lvl==='B'?0.95:0,amb_attic:lvl==='A'?0.9:0,amb_chase:chase?0.8:0};
  if(chase) t.amb_house*=0.5; ambTarget(t);
  // heartbeat
  const dist=granny?Math.hypot(granny.x-player.x,granny.z-player.z)+Math.abs(granny.y-player.y):99;
  G.fear=chase?1:(granny&&granny.seeing?0.8:clamp(1-dist/12,0,0.6));
  G.hbT=(G.hbT||0)-dt; if(G.fear>0.25&&G.hbT<=0){ G.hbT=1.1-G.fear*0.55; sfx('heartbeat',{vol:0.4+G.fear*0.6,jit:0}); }
  $('vig').style.opacity=0.35+G.fear*0.5;
}
// ===== Loop =====
let _lf=0,_fpsT=0,_fpsC=0;
function frame(){
  requestAnimationFrame(frame); if(SET.fpscap){ const now=performance.now(); if(now-_lf<1000/SET.fpscap-1.5) return; _lf=now; } const dt=Math.min(clock.getDelta(),0.05); if(!started) return;
  _fpsT+=dt; _fpsC++; if(_fpsT>=0.5){ if(SET.showfps) $('fps').textContent=Math.round(_fpsC/_fpsT)+' FPS'; _fpsT=0; _fpsC=0; }
  if(CULLING) updateCulling();
  if(!G.paused&&!G.over||G.won){ if(G.catching){ granny.update(dt*0.2);} else { updatePlayer(dt); granny.update(dt);} for(const u of updaters) u(dt); updateProjectiles(dt); updateLamps(dt); updateAmbience(dt); G.time+=dt; }
  placeCamera(dt);
  if(G.msgT>0){ G.msgT-=dt; if(G.msgT<=0) $('msg').style.opacity=0; }
  const it=(!G.paused&&!G.over&&!G.catching)?(G.hidden?null:bestInteract()):null; const pr=G.hidden?'[E] Leave hiding spot':(it?it.prompt():''); $('prompt').textContent=pr||''; $('cross').className=(it&&pr)?'on':'';
  $('stamina').style.width=(player.stam*100)+'%'; $('stamwrap').style.opacity=player.stam<0.98?1:0;
  if(SET.dynres&&!G.paused){ fpsAcc+=dt; fpsN++; if(fpsN>=45){ const avg=fpsAcc/fpsN; fpsAcc=0; fpsN=0; if(fpsHold>0) fpsHold--; else { let ns=renderScale; if(avg>0.04) ns=Math.max(0.35,renderScale-0.1); else if(avg<0.024) ns=Math.min(SET.scale,renderScale+0.05); if(Math.abs(ns-renderScale)>0.001){ renderScale=ns; renderer.setPixelRatio(Math.max(0.25,Math.min(devicePixelRatio,2)*renderScale)); renderer.setSize(innerWidth,innerHeight); fpsHold=1; } } } }
  renderer.render(scene,camera);
  if(P.get('dbg')) $('dbg').textContent=`x${player.x.toFixed(1)} y${player.y.toFixed(1)} z${player.z.toFixed(1)} | granny ${granny.state} ${granny.x.toFixed(1)},${granny.z.toFixed(1)} y${granny.y.toFixed(1)}`;
  if(!G.paused&&started){ grainTick(); }
}
let gc,gx,gcount=0; function grainTick(){ if(!SET.grain){ return; } if((gcount++)%3) return; if(!gc){ gc=$('grain'); gc.width=gc.height=160; gx=gc.getContext('2d'); } const id=gx.createImageData(160,160); const d=id.data; for(let i=0;i<d.length;i+=4){ const v=Math.random()*255; d[i]=d[i+1]=d[i+2]=v; d[i+3]=255; } gx.putImageData(id,0,0); }
// ===== Room culling: merge static geometry per room set, show only rooms that can be seen =====
let CULLING=false, CULLTICK=0, CHUNKS=[], DYNS=[]; const RADJ={};
function roomsForBox(b){ const out=[]; for(const r of ROOMS){ if(b.max.y<r.y0-0.35||b.min.y>r.y0+WH+0.05) continue; if(b.max.x<r.x0-0.12||b.min.x>r.x1+0.12||b.max.z<r.z0-0.12||b.min.z>r.z1+0.12) continue; out.push(r.id);} return out; }
function worldBox(o){ const b=new THREE.Box3(); o.updateWorldMatrix(true,true); b.setFromObject(o); return b; }
function hasDyn(o){ for(let p=o;p;p=p.parent) if(p.userData&&p.userData.dyn) return true; return false; }
function buildCulling(){
  for(const r of ROOMS) RADJ[r.id]=[];
  const edge=(a,b,door)=>{ if(!a||!b||a===b) return; RADJ[a].push([b,door]); RADJ[b].push([a,door]); };
  for(const d of DOORS){ const o=d.o; const nx=o.axis==='z'?0.6:0,nz=o.axis==='z'?0:0.6; const a=roomAtL(o.x-nx,o.z-nz,o.lvl),b=roomAtL(o.x+nx,o.z+nz,o.lvl); edge(a&&a.id,b&&b.id,d); }
  for(const [a,b] of [['foyer','kitchenW'],['kitchenW','dining'],['foyer','kitchen'],['living','dining'],['dining','backHall'],['stairU','hallU'],['atticHall','atticMain'],['basementMain','basementStore'],['cellar','shotgunTunnel'],['cellar','garageTunnel']]) edge(a,b,null);
  scene.updateMatrixWorld(true);
  const statics=[],dyn=[];
  (function walk(o){ for(const c of o.children){ if(c.userData&&c.userData.dyn){ dyn.push(c); continue; } if(c.isMesh) statics.push(c); else if(c.children.length) walk(c); } })(scene);
  const buckets=new Map(); const mid=new Map(); let mc=0; const matId=m=>{ if(!mid.has(m)) mid.set(m,mc++); return mid.get(m); };
  // tag per triangle, so big slabs, the roof and the ground split by room instead of being always drawn
  const roomAtPoint=(x,y,z)=>{ let best=null,bd=1e9; for(const r of ROOMS){ if(x<r.x0-0.15||x>r.x1+0.15||z<r.z0-0.15||z>r.z1+0.15) continue; const dy=Math.abs(y-(r.y0+0.08)); if(dy>WH+0.7) continue; if(dy<bd){ bd=dy; best=r; } } if(best) return [best.id]; let br=null,bd2=1e9; for(const r of ROOMS){ if(x<r.x0-0.5||x>r.x1+0.5||z<r.z0-0.5||z>r.z1+0.5) continue; const d=Math.min(Math.abs(y-(r.y0+WH)),Math.abs(y-r.y0)); if(d<1.5&&d<bd2){ bd2=d; br=r; } } return br?[br.id]:[]; };
  for(const mesh of statics){
    const g=mesh.geometry; if(!g.attributes.position||!g.attributes.normal||!g.attributes.uv){ continue; }
    const pos=g.attributes.position,nor=g.attributes.normal,uv=g.attributes.uv; const idx=g.index; const nv=pos.count;
    const groups=g.groups&&g.groups.length?g.groups:[{start:0,count:idx?idx.count:nv,materialIndex:0}];
    const nm=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld); const v=new THREE.Vector3(); const wp=[];
    for(let i=0;i<nv;i++) wp.push(new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld));
    for(const gr of groups){
      const mat=Array.isArray(mesh.material)?mesh.material[gr.materialIndex]:mesh.material; if(!mat) continue;
      for(let k=gr.start;k+2<gr.start+gr.count;k+=3){
        const ia=idx?idx.getX(k):k, ib=idx?idx.getX(k+1):k+1, ic=idx?idx.getX(k+2):k+2;
        const A=wp[ia],Bv=wp[ib],C=wp[ic];
        const cx=(A.x+Bv.x+C.x)/3, cy=(A.y+Bv.y+C.y)/3, cz=(A.z+Bv.z+C.z)/3;
        const rooms=roomAtPoint(cx,cy,cz); const key=rooms.join(',');
        const bk=key+'|'+matId(mat); let B=buckets.get(bk); if(!B){ B={key,rooms:rooms.slice(),mat,P:[],N:[],U:[],I:[],n:0,cast:false}; buckets.set(bk,B); }
        const remap=new Map();
        const add=(i)=>{ let r=remap.get(i); if(r===undefined){ r=B.n++; remap.set(i,r); v.copy(wp[i]); B.P.push(v.x,v.y,v.z); v.fromBufferAttribute(nor,i).applyMatrix3(nm).normalize(); B.N.push(v.x,v.y,v.z); B.U.push(uv.getX(i),uv.getY(i)); } B.I.push(r); };
        add(ia); add(ib); add(ic);
        if(mesh.castShadow) B.cast=true;
      }
    }
    mesh.parent.remove(mesh);
  }
  for(const B of buckets.values()){
    const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.Float32BufferAttribute(B.P,3)); geo.setAttribute('normal',new THREE.Float32BufferAttribute(B.N,3)); geo.setAttribute('uv',new THREE.Float32BufferAttribute(B.U,2));
    geo.setIndex(B.n>65000?new THREE.Uint32BufferAttribute(B.I,1):new THREE.Uint16BufferAttribute(B.I,1)); geo.computeBoundingBox(); geo.computeBoundingSphere();
    const m=new THREE.Mesh(geo,B.mat); m.castShadow=B.cast; m.receiveShadow=true; m.matrixAutoUpdate=false; scene.add(m);
    CHUNKS.push({obj:m,rooms:B.rooms,box:geo.boundingBox});
  }
  for(const o of dyn){ const b=worldBox(o); let rooms=roomsForBox(b); DYNS.push({obj:o,rooms,box:b}); }
  CULLING=true; console.log('culling: chunks',CHUNKS.length,'dyn',DYNS.length);
}
function boxDist(b,x,y,z){ const dx=Math.max(b.min.x-x,0,x-b.max.x),dy=Math.max(b.min.y-y,0,y-b.max.y),dz=Math.max(b.min.z-z,0,z-b.max.z); return Math.hypot(dx,dy*0.6,dz); }
function updateCulling(){
  if((CULLTICK++)%4) return;
  if(!SET.cull){ if(CULLING!==2){ for(const c of CHUNKS) c.obj.visible=true; for(const c of DYNS) c.obj.visible=true; CULLING=2; } CULLING=SET.cull?true:CULLING; if(!SET.cull) return; }
  CULLING=true;
  const S=new Set(); const px=player.x,py=player.y,pz=player.z;
  const cur=ROOMS.filter(r=>px>=r.x0-0.1&&px<=r.x1+0.1&&pz>=r.z0-0.1&&pz<=r.z1+0.1&&Math.abs(py-r.y0)<2.6);
  for(const r of cur){ S.add(r.id); for(const [n,d] of RADJ[r.id]){ S.add(n); const open1=!d||d.open||d.ang>0.2; if(open1) for(const [n2,d2] of RADJ[n]){ if(!d2||d2.open||d2.ang>0.2) S.add(n2); } } }
  if(!cur.length) return;
  const D=SET.dist;
  const vis=(c)=>{ if(c.rooms.length){ let ok=false; for(const r of c.rooms) if(S.has(r)){ok=true;break;} if(!ok) return false; if(boxDist(c.box,px,py,pz)>D) return false; } return true; };
  for(const c of CHUNKS) c.obj.visible=vis(c);
  for(const c of DYNS) c.obj.visible=vis(c);
}
// ===== Settings UI =====
const SCHEMA={
 Graphics:[
  {k:'preset',t:'sel',l:'Preset',o:[['potato','Potato (old PC)'],['low','Low'],['medium','Medium'],['high','High'],['ultra','Ultra'],['custom','Custom']]},
  {k:'scale',t:'rng',l:'Render resolution',h:'Lower is faster. Above 100% is supersampling.',min:0.3,max:1.5,step:0.05,f:v=>Math.round(v*100)+'%'},
  {k:'dynres',t:'tog',l:'Auto-lower resolution to hold FPS'},
  {k:'fpscap',t:'sel',l:'FPS limit',o:[[0,'Unlimited'],[30,'30'],[45,'45'],[60,'60'],[90,'90'],[120,'120'],[144,'144']]},
  {k:'cull',t:'tog',l:'Room culling',h:'Only draws the rooms you can see. Big FPS boost.'},
  {k:'dist',t:'rng',l:'View distance',min:15,max:120,step:1,f:v=>v+' m'},
  {k:'shadow',t:'sel',l:'Flashlight shadows',o:[[0,'Off'],[512,'Low'],[1024,'Medium'],[2048,'High'],[4096,'Ultra']]},
  {k:'shadowSoft',t:'tog',l:'Soft shadow edges',r:1},
  {k:'aa',t:'tog',l:'Anti-aliasing',r:1},
  {k:'texres',t:'sel',l:'Texture size',o:[[0,'Original (4K)'],[2048,'2048'],[1024,'1024'],[512,'512'],[256,'256'],[128,'128']],r:1},
  {k:'normals',t:'tog',l:'Normal maps (surface detail)',r:1},
  {k:'aniso',t:'sel',l:'Texture filtering',o:[[1,'Off'],[2,'2x'],[4,'4x'],[8,'8x'],[16,'16x']],r:1},
  {k:'material',t:'sel',l:'Lighting model',o:[['standard','Realistic (PBR)'],['simple','Fast (Lambert)']],r:1},
  {k:'lights',t:'rng',l:'Dynamic lights',min:1,max:8,step:1,f:v=>v,r:1},
  {k:'fov',t:'rng',l:'Field of view',min:55,max:110,step:1,f:v=>v+'°',live:1},
  {k:'exposure',t:'rng',l:'Brightness',min:0.6,max:2.4,step:0.05,f:v=>v.toFixed(2),live:1},
  {k:'fog',t:'rng',l:'Fog density',min:0.2,max:2,step:0.05,f:v=>Math.round(v*100)+'%',live:1},
  {k:'grain',t:'tog',l:'Film grain'},
  {k:'vignette',t:'tog',l:'Vignette',live:1},
  {k:'bob',t:'tog',l:'Camera bob',live:1},
  {k:'showfps',t:'tog',l:'Show FPS counter',live:1}
 ],
 Audio:[
  {k:'master',t:'rng',l:'Master volume',min:0,max:1,step:0.05,f:v=>Math.round(v*100)+'%'},
  {k:'sfx',t:'rng',l:'Sound effects',min:0,max:1.5,step:0.05,f:v=>Math.round(v*100)+'%'},
  {k:'amb',t:'rng',l:'Ambience (rain, wind, house)',min:0,max:1.5,step:0.05,f:v=>Math.round(v*100)+'%'}
 ],
 Controls:[
  {k:'sens',t:'rng',l:'Mouse sensitivity',min:0.3,max:3,step:0.1,f:v=>v.toFixed(1)+'x'},
  {k:'invertY',t:'tog',l:'Invert vertical look'},
  {k:'fwd',t:'bind',l:'Move forward'},{k:'back',t:'bind',l:'Move back'},{k:'left',t:'bind',l:'Move left'},{k:'right',t:'bind',l:'Move right'},
  {k:'sprint',t:'bind',l:'Sprint'},{k:'crouch',t:'bind',l:'Crouch'},{k:'interact',t:'bind',l:'Interact / hide / search'},{k:'flash',t:'bind',l:'Flashlight'},{k:'drop',t:'bind',l:'Drop item'},{k:'throw',t:'bind',l:'Throw item'}
 ],
 Gameplay:[
  {k:'diff',t:'sel',l:'Difficulty',h:'Applies from the next day or run.',o:[['easy','Easy'],['normal','Normal'],['hard','Hard']]}
 ]
};
let sTab='Graphics', sFrom='menu';
function applyAudio(){ if(!AC) return; master.gain.value=SET.master; sfxBus.gain.value=SET.sfx*1.4; ambBus.gain.value=SET.amb; }
function renderSettings(){
  const tabs=$('stabs'); tabs.innerHTML=''; for(const t in SCHEMA){ const b=document.createElement('button'); b.textContent=t.toUpperCase(); if(t===sTab) b.className='on'; b.onclick=()=>{ sTab=t; renderSettings(); }; tabs.appendChild(b); }
  const body=$('sbody'); body.innerHTML='';
  for(const it of SCHEMA[sTab]){
    const row=document.createElement('div'); row.className='srow'; const lab=document.createElement('label'); lab.textContent=it.l; if(it.r&&started){ const sp=document.createElement('span'); sp.className='rst'; sp.textContent='NEXT START'; lab.appendChild(sp); } if(it.h){ const sm=document.createElement('small'); sm.textContent=it.h; lab.appendChild(sm); } row.appendChild(lab);
    const change=(v)=>{ SET[it.k]=v; if(sTab==='Graphics'&&!it.live&&it.k!=='preset'&&it.k!=='grain'&&it.k!=='showfps') SET.preset='custom'; saveSet(); applyLive(); applyAudio(); if(it.k==='preset'||(sTab==='Graphics'&&SET.preset==='custom'&&it.k!=='preset')) { if(it.t!=='rng') renderSettings(); else syncPreset(); } };
    if(it.t==='sel'){ const s=document.createElement('select'); for(const [v,n] of it.o){ const o=document.createElement('option'); o.value=v; o.textContent=n; if(String(SET[it.k])===String(v)) o.selected=true; s.appendChild(o); }
      s.onchange=()=>{ const raw=s.value; if(it.k==='preset'){ if(raw!=='custom'){ Object.assign(SET,PRESETS[raw]); } SET.preset=raw; saveSet(); applyLive(); renderSettings(); return; } change(typeof DEFSET[it.k]==='number'?Number(raw):raw); }; row.appendChild(s); }
    else if(it.t==='rng'){ const r=document.createElement('input'); r.type='range'; r.min=it.min; r.max=it.max; r.step=it.step; r.value=SET[it.k]; const val=document.createElement('span'); val.className='val'; val.textContent=it.f(SET[it.k]); r.oninput=()=>{ const v=parseFloat(r.value); val.textContent=it.f(v); change(v); }; row.appendChild(r); row.appendChild(val); }
    else if(it.t==='bind'){ const b=document.createElement('button'); b.className='mb ghost'; b.style.minWidth='130px'; b.textContent=captureBind===it.k?'Press a key... (Esc cancels)':keyName(SET.binds[it.k]); b.onclick=()=>{ captureBind=(captureBind===it.k?null:it.k); renderSettings(); }; row.appendChild(b); }
    else { const t=document.createElement('div'); t.className='tog'+(SET[it.k]?' on':''); t.onclick=()=>{ t.classList.toggle('on'); change(t.classList.contains('on')); }; row.appendChild(t); }
    body.appendChild(row);
  }
}
function syncPreset(){ const s=document.querySelector('#sbody select'); if(s&&SCHEMA[sTab][0].k==='preset') s.value=SET.preset; }
function openSettings(from){ sFrom=from; $('settings').style.display='flex'; renderSettings(); }
function closeSettings(){ $('settings').style.display='none'; saveSet(); }
updaters.push(dt=>{ G.snd=Math.max(0,(G.snd||0)-dt*0.55); const f=$('smfill'); if(f){ f.style.width=(Math.min(1,G.snd)*100)+'%'; } });
const TIPS=['Crouch to move quietly. Floorboards still creak.','Walk into a door to push it open, slowly and loudly.','She cannot open locked doors. She can open every other one.','Hold click and drag the mouse to swing a door slowly and quietly. Space throws what you hold.','The wardrobes are not safe if she saw you go in.','Lights draw her eyes. Flashlights too.','Granny starts far from you. Use the time.'];

function renderHow(){ const g=$('howgrid'); if(!g) return; const B=SET.binds;
  const rows=[[keyName(B.fwd)+' '+keyName(B.left)+' '+keyName(B.back)+' '+keyName(B.right),'Move'],[keyName(B.sprint),'Sprint (loud)'],[keyName(B.crouch),'Crouch (quiet)'],[keyName(B.interact),'Interact, search, hide'],[keyName(B.flash),'Flashlight'],[keyName(B.throw),'Throw item'],[keyName(B.drop),'Drop item quietly'],['Hold click + move mouse','Swing a door open or shut'],['Click','Shoot the pistol'],['Arrows','Turn (when mouse is not locked)'],['Esc','Pause and settings']];
  g.innerHTML=rows.map(r=>'<b>'+r[0]+'</b><span>'+r[1]+'</span>').join(''); }
function initUI(){
  $('tip').textContent=pick(TIPS); renderHow();
  const showMain=()=>{ $('mainbtns').classList.remove('hide'); $('playpanel').classList.add('hide'); $('howpanel').classList.add('hide'); };
  $('bPlay').onclick=()=>{ $('mainbtns').classList.add('hide'); $('playpanel').classList.remove('hide'); };
  $('bHow').onclick=()=>{ $('mainbtns').classList.add('hide'); $('howpanel').classList.remove('hide'); };
  $('bSet').onclick=()=>openSettings('menu');
  document.querySelectorAll('[data-back]').forEach(b=>b.onclick=showMain);
  document.querySelectorAll('.dcard').forEach(c=>{ c.classList.toggle('on',c.dataset.d===SET.diff); c.onclick=()=>{ SET.diff=c.dataset.d; saveSet(); document.querySelectorAll('.dcard').forEach(x=>x.classList.toggle('on',x===c)); }; });
  $('sBack').onclick=closeSettings;
  $('sReset').onclick=()=>{ Object.assign(SET,DEFSET); SET.binds=Object.assign({},DEFBINDS); captureBind=null; saveSet(); renderHow(); applyLive(); applyAudio(); renderSettings(); document.querySelectorAll('.dcard').forEach(c=>c.classList.toggle('on',c.dataset.d===SET.diff)); };
  $('bPSet').onclick=()=>openSettings('pause');
  $('bQuit').onclick=()=>{ location.reload(); };
  $('go').onclick=startGame; $('resume').onclick=()=>lockPointer();
}
// ===================== Custom map layouts (map editor) =====================
const MAPREC={walls:[],props:[]}; let RECORDING=false;
function cleanArgs(a){ const o=[]; for(let i=0;i<a.length;i++){ const v=a[i];
  if(typeof v==='number') o.push(+v.toFixed(3)); else if(typeof v==='string'||typeof v==='boolean') o.push(v);
  else if(Array.isArray(v)&&v.every(x=>typeof x==='string')) o.push(v.slice()); else o.push(null); }
  while(o.length&&o[o.length-1]===null) o.pop(); return o; }
function rec(k,a){ if(!RECORDING) return; MAPREC.props.push({k,a:cleanArgs(a)}); }
function recWall(ax,line,lvl,ops){ if(!RECORDING) return; MAPREC.walls.push({ax,line:+line.toFixed(2),lvl,ops:(ops||[]).map(o=>({c:+o.c.toFixed(2),w:o.w,h:o.h||2.2,win:o.win||0}))}); }
function lvlOfY(y){ let b='G',bd=9; for(const k in LV){ const d=Math.abs(LV[k]-y); if(d<bd){bd=d;b=k;} } return b; }
const PROP_FNS={crate,barrel,table,chair,sofa,shelf,counter,fridge,rug,painting,toilet,tub,sink,clockProp,nightstand,cabinetBox,armchair,tvSet,stove,toyChest,toyBlocks,teddy,car,toolChest,tyres,trunk,mannequin,boiler,crowCage,wardrobe,bed,bedHide,spider,web,container,pickup,armchair,toyChest};
const MAPKEY='granny_custom_map_v1';
const ED_PRESET={"v":1,"name":"Granny house","rooms":[{"id":"study","n":"Study","lvl":"G","x0":0,"x1":6.6,"z0":0,"z1":4.8,"floor":"floor_wood","wall":"wp_green","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"foyer","n":"Foyer","lvl":"G","x0":6.6,"x1":11.6,"z0":0,"z1":2.4,"floor":"floor_wood","wall":"wp_damask","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"kitchenW","n":"Kitchen","lvl":"G","x0":6.6,"x1":11.6,"z0":2.4,"z1":4.8,"floor":"linoleum","wall":"wp_kitchen","surf":"tile","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"kitchen","n":"Kitchen","lvl":"G","x0":11.6,"x1":16,"z0":0,"z1":4.8,"floor":"linoleum","wall":"wp_kitchen","surf":"tile","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"living","n":"Living Room","lvl":"G","x0":0,"x1":6.6,"z0":4.8,"z1":12,"floor":"carpet","wall":"wp_damask","surf":"carpet","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"dining","n":"Dining Room","lvl":"G","x0":6.6,"x1":11.6,"z0":4.8,"z1":12,"floor":"floor_wood","wall":"wp_damask","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"stairG","n":"Stair Closet","lvl":"G","x0":11.6,"x1":16,"z0":4.8,"z1":9.6,"floor":"floor_wood","wall":"plaster","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"backHall","n":"Back Hall","lvl":"G","x0":11.6,"x1":16,"z0":9.6,"z1":12,"floor":"floor_wood","wall":"plaster","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"porch","n":"Front Porch","lvl":"G","x0":7.4,"x1":11.6,"z0":-2.8,"z1":0,"floor":"stone","wall":"plaster","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"shed","n":"Shed","lvl":"G","x0":11,"x1":14.4,"z0":15,"z1":18.4,"floor":"attic_wood","wall":"attic_wood","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"playhouse","n":"Playhouse","lvl":"G","x0":2,"x1":5,"z0":15,"z1":18,"floor":"floor_wood","wall":"attic_wood","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"yard","n":"Backyard","lvl":"G","x0":0,"x1":16,"z0":12,"z1":20,"floor":"concrete","wall":"attic_wood","surf":"dirt","noSlab":true,"noCeil":true,"floorC":5464124,"keepOut":false},{"id":"bed1","n":"Bedroom 1","lvl":"U","x0":0,"x1":6.6,"z0":0,"z1":4.8,"floor":"floor_wood","wall":"wp_green","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"closet","n":"Walk-In Closet","lvl":"U","x0":0,"x1":3.4,"z0":4.8,"z1":8.4,"floor":"carpet","wall":"wp_damask","surf":"carpet","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"bookshelf","n":"Bookshelf Room","lvl":"U","x0":3.4,"x1":6.6,"z0":4.8,"z1":8.4,"floor":"floor_wood","wall":"wp_green","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"bed2","n":"Bedroom 2","lvl":"U","x0":0,"x1":6.6,"z0":8.4,"z1":12,"floor":"carpet","wall":"wp_damask","surf":"carpet","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"hallU","n":"Upstairs Hall","lvl":"U","x0":6.6,"x1":11.6,"z0":0,"z1":12,"floor":"floor_wood","wall":"wp_damask","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"bedStart","n":"Starting Bedroom","lvl":"U","x0":11.6,"x1":16,"z0":0,"z1":4.8,"floor":"floor_wood","wall":"wp_green","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"stairU","n":"Stair Landing","lvl":"U","x0":11.6,"x1":16,"z0":4.8,"z1":9.6,"floor":"floor_wood","wall":"plaster","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"bathU","n":"Bathroom","lvl":"U","x0":11.6,"x1":16,"z0":9.6,"z1":12,"floor":"tile","wall":"tile","surf":"tile","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"special","n":"Special Room","lvl":"A","x0":0,"x1":6.4,"z0":0,"z1":6,"floor":"attic_wood","wall":"attic_wood","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"jail","n":"Jail Cell","lvl":"A","x0":6.4,"x1":10.4,"z0":0,"z1":6,"floor":"attic_wood","wall":"attic_wood","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"atticHall","n":"Attic Landing","lvl":"A","x0":10.4,"x1":16,"z0":0,"z1":6,"floor":"attic_wood","wall":"attic_wood","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"atticMain","n":"Attic / Spider's Lair","lvl":"A","x0":0,"x1":16,"z0":6,"z1":12,"floor":"attic_wood","wall":"attic_wood","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"basementMain","n":"Basement","lvl":"B","x0":0,"x1":16,"z0":0,"z1":8.4,"floor":"concrete","wall":"brick","surf":"conc","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"hiddenRoom","n":"Hidden Room","lvl":"B","x0":0,"x1":4,"z0":8.4,"z1":12,"floor":"concrete2","wall":"stone","surf":"conc","noSlab":false,"noCeil":false,"floorC":null,"keepOut":true},{"id":"dirtRoom","n":"Dirt Room","lvl":"B","x0":4,"x1":9,"z0":8.4,"z1":12,"floor":"concrete2","wall":"stone","surf":"dirt","noSlab":false,"noCeil":false,"floorC":6969924,"keepOut":false},{"id":"basementStore","n":"Basement Store","lvl":"B","x0":9,"x1":16,"z0":8.4,"z1":12,"floor":"concrete","wall":"brick","surf":"conc","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"cellar","n":"Cellar Garage","lvl":"C","x0":0,"x1":16,"z0":0,"z1":12,"floor":"concrete2","wall":"brick","surf":"conc","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"sauna","n":"Sauna","lvl":"C","x0":0,"x1":3.6,"z0":0,"z1":3.6,"floor":"attic_wood","wall":"attic_wood","surf":"wood","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false},{"id":"shotgunTunnel","n":"Shotgun Tunnel","lvl":"C","x0":12,"x1":16,"z0":0,"z1":2.4,"floor":"concrete","wall":"stone","surf":"dirt","noSlab":false,"noCeil":false,"floorC":6969924,"keepOut":false},{"id":"garageTunnel","n":"Garage Tunnel","lvl":"C","x0":0,"x1":4,"z0":9.6,"z1":12,"floor":"concrete","wall":"stone","surf":"conc","noSlab":false,"noCeil":false,"floorC":null,"keepOut":false}],"openings":[{"k":"open","ax":"x","line":0,"lvl":"G","c":9.5,"w":1.4,"h":2.3},{"k":"open","ax":"x","line":0,"lvl":"G","c":3,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":0,"lvl":"G","c":5.6,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":0,"lvl":"G","c":13.6,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"G","c":14,"w":1.4,"h":2.3},{"k":"open","ax":"x","line":12,"lvl":"G","c":3.4,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"G","c":8,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"G","c":10.4,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":0,"lvl":"G","c":2.4,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":0,"lvl":"G","c":7.6,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":0,"lvl":"G","c":10.4,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":16,"lvl":"G","c":2.4,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":16,"lvl":"G","c":10.6,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":0,"lvl":"U","c":3,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":0,"lvl":"U","c":5.6,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":0,"lvl":"U","c":9,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":0,"lvl":"U","c":13.6,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"U","c":2,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"U","c":5,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"U","c":9,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"U","c":13.6,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":0,"lvl":"U","c":2.4,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":0,"lvl":"U","c":6.6,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":0,"lvl":"U","c":10.4,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":16,"lvl":"U","c":2.4,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":16,"lvl":"U","c":10.8,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":0,"lvl":"A","c":3,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":0,"lvl":"A","c":13,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"A","c":4,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":12,"lvl":"A","c":12,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":0,"lvl":"A","c":3,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":0,"lvl":"A","c":9,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":16,"lvl":"A","c":3,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":16,"lvl":"A","c":9,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":4.8,"lvl":"G","c":2.5,"w":1.2,"h":2.3},{"k":"open","ax":"x","line":4.8,"lvl":"G","c":9.1,"w":3.4,"h":2.4},{"k":"open","ax":"x","line":2.4,"lvl":"G","c":9.1,"w":3.4,"h":2.4},{"k":"open","ax":"z","line":6.6,"lvl":"G","c":1.8,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":11.6,"lvl":"G","c":1.2,"w":1.6,"h":2.4},{"k":"open","ax":"z","line":6.6,"lvl":"G","c":7.5,"w":3,"h":2.4},{"k":"open","ax":"z","line":11.6,"lvl":"G","c":7.6,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":11.6,"lvl":"G","c":10.6,"w":1.6,"h":2.4},{"k":"open","ax":"x","line":4.8,"lvl":"U","c":1.8,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":3.4,"lvl":"U","c":6.6,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":6.6,"lvl":"U","c":1.8,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":6.6,"lvl":"U","c":6.4,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":6.6,"lvl":"U","c":10,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":6.6,"lvl":"U","c":11.35,"w":1,"h":1.18},{"k":"open","ax":"z","line":11.6,"lvl":"U","c":1.8,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":11.6,"lvl":"U","c":7.6,"w":1.2,"h":2.4},{"k":"open","ax":"x","line":9.6,"lvl":"U","c":13.8,"w":1.2,"h":2.3},{"k":"open","ax":"z","line":6.4,"lvl":"A","c":2.6,"w":1.2,"h":2.2},{"k":"open","ax":"z","line":10.4,"lvl":"A","c":2,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":6,"lvl":"A","c":2.6,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":6,"lvl":"A","c":13.2,"w":2.4,"h":2.4},{"k":"open","ax":"x","line":6,"lvl":"A","c":11,"w":1,"h":1.18},{"k":"open","ax":"x","line":8.4,"lvl":"B","c":2,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":8.4,"lvl":"B","c":6,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":8.4,"lvl":"B","c":11,"w":2,"h":2.4},{"k":"open","ax":"x","line":8.4,"lvl":"B","c":15.3,"w":1.6,"h":3.2},{"k":"open","ax":"z","line":3.6,"lvl":"C","c":1.8,"w":1.2,"h":2.1},{"k":"open","ax":"x","line":2.4,"lvl":"C","c":13.6,"w":1.6,"h":2.2},{"k":"open","ax":"x","line":9.6,"lvl":"C","c":2,"w":1.6,"h":2.2},{"k":"open","ax":"z","line":11,"lvl":"G","c":16.8,"w":1.2,"h":2.2},{"k":"open","ax":"x","line":15,"lvl":"G","c":3.6,"w":1.2,"h":2.2},{"k":"door","ax":"x","line":0,"lvl":"G","c":9.5,"w":1.4,"h":2.3,"lock":["gold","silver"],"plank":true,"swing":-1,"name":"Front door"},{"k":"door","ax":"z","line":6.6,"lvl":"G","c":1.8,"w":1.2,"h":2.2,"lock":["red"],"plank":false,"swing":1,"name":"Study door"},{"k":"door","ax":"x","line":4.8,"lvl":"G","c":2.5,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"z","line":11.6,"lvl":"G","c":7.6,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"x","line":12,"lvl":"G","c":14,"w":1.4,"h":2.3,"lock":[],"plank":false,"swing":1,"name":"Back door"},{"k":"door","ax":"z","line":11,"lvl":"G","c":16.8,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":-1,"name":"Door"},{"k":"door","ax":"x","line":15,"lvl":"G","c":3.6,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"z","line":6.6,"lvl":"U","c":1.8,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"x","line":4.8,"lvl":"U","c":1.8,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"z","line":3.4,"lvl":"U","c":6.6,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":-1,"name":"Door"},{"k":"door","ax":"z","line":6.6,"lvl":"U","c":6.4,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":-1,"name":"Door"},{"k":"door","ax":"z","line":6.6,"lvl":"U","c":10,"w":1.2,"h":2.2,"lock":["blue"],"plank":false,"swing":1,"name":"Bedroom 2 door"},{"k":"door","ax":"z","line":11.6,"lvl":"U","c":1.8,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":-1,"name":"Door"},{"k":"door","ax":"x","line":9.6,"lvl":"U","c":13.8,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"x","line":6,"lvl":"A","c":2.6,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"z","line":10.4,"lvl":"A","c":2,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"x","line":8.4,"lvl":"B","c":2,"w":1.2,"h":2.2,"lock":["secret"],"plank":false,"swing":1,"name":"Hidden Room door"},{"k":"door","ax":"x","line":8.4,"lvl":"B","c":6,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":1,"name":"Door"},{"k":"door","ax":"z","line":3.6,"lvl":"C","c":1.8,"w":1.2,"h":2.2,"lock":[],"plank":false,"swing":-1,"name":"Door"}],"ramps":[{"axis":"z","x0":12.5,"x1":14.3,"z0":5.6,"z1":8.8,"topLvl":"U","botLvl":"G","top":5.6,"bot":8.8},{"axis":"z","x0":14.6,"x1":16,"z0":5.6,"z1":8.8,"topLvl":"G","botLvl":"B","top":8.8,"bot":5.6},{"axis":"x","x0":7.6,"x1":10.4,"z0":1.2,"z1":2.6,"topLvl":"A","botLvl":"U","top":10.4,"bot":7.6},{"axis":"x","x0":10.4,"x1":13.6,"z0":10,"z1":11.2,"topLvl":"B","botLvl":"C","top":10.4,"bot":13.6}],"props":[{"k":"table","a":[2.6,2.2,0,1.8,0.9,0.78]},{"k":"chair","a":[2.6,3.2,0,0]},{"k":"container","a":[2.9,0.6,1.75,"desk drawer",["green"]]},{"k":"shelf","a":[0.3,2,0,1,1.8,2.2]},{"k":"shelf","a":[5.4,0.35,0,0,1.6,2.2]},{"k":"clockProp","a":[0.35,4.2,0,1]},{"k":"wardrobe","a":[5.9,3.4,0,3,"w_study"]},{"k":"rug","a":[3,3.6,0,3,2.4]},{"k":"container","a":[0.55,1.35,2.6,"strange book",["secret"]]},{"k":"painting","a":[0.12,1.8,3.6,1.571,3,0.9]},{"k":"painting","a":[2.6,1.8,0.12,0,4,1]},{"k":"sofa","a":[2.6,11.2,0,0,5909034]},{"k":"armchair","a":[0.9,8.6,0,1]},{"k":"armchair","a":[0.9,10.4,0,1,2767434]},{"k":"table","a":[2.8,9.4,0,1.6,1,0.45]},{"k":"rug","a":[2.8,9.6,0,4.2,3.4]},{"k":"tvSet","a":[4.6,5.35,0,2]},{"k":"shelf","a":[0.3,6.6,0,1,1.6,2]},{"k":"clockProp","a":[0.35,11.2,0,1]},{"k":"wardrobe","a":[6.2,11,0,3,"w_liv"]},{"k":"nightstand","a":[4.9,11.5,0,0,["ammo"],"side table"]},{"k":"container","a":[4.9,0.5,11.8,"side table",["ammo"]]},{"k":"pickup","a":["bottle",2.8,0.52,9.4]},{"k":"painting","a":[2.6,1.8,11.88,3.142,8,1.2]},{"k":"painting","a":[0.12,1.8,8,1.571,1]},{"k":"table","a":[7.4,0.5,0,1.2,0.45,0.8]},{"k":"clockProp","a":[11.2,0.5,0,3]},{"k":"rug","a":[9.1,1.5,0,3.6,1.2]},{"k":"painting","a":[8.1,1.8,0.12,0,5,1]},{"k":"table","a":[8.4,3.6,0,1.4,0.9,0.78]},{"k":"chair","a":[7.2,3.6,0,1]},{"k":"chair","a":[9.6,3.6,0,3]},{"k":"cabinetBox","a":[11.2,3.9,0,3,1,0.6,["red"],"kitchen cupboard",1.5]},{"k":"container","a":[10.7,1.8,3.9,"kitchen cupboard",["red"]]},{"k":"counter","a":[13.6,0.45,0,0,3]},{"k":"fridge","a":[15.6,0.5,0,0]},{"k":"stove","a":[12.1,2.6,0,3]},{"k":"counter","a":[15.55,3.2,0,3,2.4,0.65]},{"k":"container","a":[13.6,0.95,0.95,"kitchen drawer",["ammo"]]},{"k":"pickup","a":["plate",13.6,0.82,0.45]},{"k":"table","a":[9.1,8.4,0,2.6,1.1,0.78]},{"k":"chair","a":[7.9,7.35,0,0]},{"k":"chair","a":[7.9,9.45,0,2]},{"k":"chair","a":[9.1,7.35,0,0]},{"k":"chair","a":[9.1,9.45,0,2]},{"k":"chair","a":[10.3,7.35,0,0]},{"k":"chair","a":[10.3,9.45,0,2]},{"k":"rug","a":[9.1,8.4,0,4.4,3.4]},{"k":"cabinetBox","a":[7.1,11.6,0,2,1.6,0.9,["blue"],"sideboard",0]},{"k":"container","a":[7.1,0.45,11.1,"sideboard",["blue"]]},{"k":"clockProp","a":[11.35,11.5,0,3]},{"k":"shelf","a":[11.35,5.6,0,3,1.6,2]},{"k":"pickup","a":["plate",9.1,0.82,8.4]},{"k":"painting","a":[9.1,1.8,4.92,0,9,1.2]},{"k":"crate","a":[15.5,9.35,0,0.5,1]},{"k":"shelf","a":[15.7,10.8,0,3,1.2,2]},{"k":"crate","a":[12.2,11.55,0,0.6,0]},{"k":"rug","a":[9.5,-0.8,0,2,1.2]},{"k":"crate","a":[8,-2,0,0.7,0]},{"k":"barrel","a":[2,13,0]},{"k":"barrel","a":[14.8,19.2,0]},{"k":"crate","a":[10,12.8,0,0.8,1]},{"k":"crate","a":[9.2,17.6,0,0.7,2]},{"k":"toolChest","a":[12.7,15.5,0,0,["ammo"]]},{"k":"container","a":[12.7,0.7,15.95,"tool chest",["ammo"]]},{"k":"crate","a":[13.9,17.8,0,0.7,1]},{"k":"barrel","a":[11.6,17.9,0]},{"k":"shelf","a":[14.1,16.6,0,3,1.4,1.8]},{"k":"toyChest","a":[3.4,17.4,0,0]},{"k":"container","a":[3.4,0.6,17.4,"toy chest",["bottle"]]},{"k":"teddy","a":[2.6,0.4,16]},{"k":"toyBlocks","a":[4,16.2,0]},{"k":"rug","a":[3.5,16.6,0,2,1.6]},{"k":"bed","a":[1.4,2.6,3.2,1]},{"k":"bedHide","a":[1.4,2.6,3.2,1,"bed_1"]},{"k":"nightstand","a":[0.4,0.9,3.2,0,["ammo"],"nightstand"]},{"k":"container","a":[0.4,3.7,1.2,"nightstand",["ammo"]]},{"k":"wardrobe","a":[5.9,0.45,3.2,0,"w_bed1"]},{"k":"table","a":[4.9,3.9,3.2,1,0.6,0.7]},{"k":"rug","a":[3.6,2.6,3.2,2.8,2.8]},{"k":"painting","a":[1.4,5,0.12,0,12,1]},{"k":"painting","a":[0.12,5,3.9,1.571,13]},{"k":"shelf","a":[0.3,6.6,3.2,1,2.4,2]},{"k":"shelf","a":[1.7,8.15,3.2,2,1.8,2]},{"k":"rug","a":[2.2,6.4,3.2,1.8,2]},{"k":"shelf","a":[4.2,5.15,3.2,0,1.8,2.2]},{"k":"shelf","a":[5.6,5.15,3.2,0,1.6,2.2]},{"k":"table","a":[4.9,7.6,3.2,1,0.6,0.7]},{"k":"rug","a":[5,6.8,3.2,2,1.6]},{"k":"bed","a":[1.4,10.6,3.2,1]},{"k":"bedHide","a":[1.4,10.6,3.2,1,"bed_2"]},{"k":"nightstand","a":[0.4,9,3.2,0,["gold"],"nightstand"]},{"k":"container","a":[0.4,3.7,9.3,"nightstand",["gold"]]},{"k":"wardrobe","a":[3.2,11.4,3.2,0,"w_bed2"]},{"k":"table","a":[4.4,9.2,3.2,1,0.6,0.7]},{"k":"rug","a":[3.4,10.4,3.2,2.6,2.6]},{"k":"clockProp","a":[6.9,0.5,3.2,0]},{"k":"painting","a":[6.72,5,4,1.571,5]},{"k":"painting","a":[6.72,5,8.6,1.571,6]},{"k":"rug","a":[9,6,3.2,2,4]},{"k":"bed","a":[14.2,1.6,3.2,1]},{"k":"bedHide","a":[14.2,1.6,3.2,1,"bed_start"]},{"k":"nightstand","a":[15.6,0.6,3.2,0,["bottle"],"nightstand"]},{"k":"container","a":[15.6,3.7,0.9,"nightstand",["bottle"]]},{"k":"wardrobe","a":[12.4,4.35,3.2,2,"w_start"]},{"k":"table","a":[13.2,3.6,3.2,0.9,0.5,0.7]},{"k":"rug","a":[14.4,3.4,3.2,2.4,2.2]},{"k":"painting","a":[13.6,5,0.12,0,14,1]},{"k":"painting","a":[15.88,5,6,-1.571,4]},{"k":"tub","a":[12.8,11.2,3.2,0]},{"k":"toilet","a":[15.3,10.2,3.2,3]},{"k":"sink","a":[15.4,11.5,3.2,3]},{"k":"container","a":[15.4,4.8,11.5,"medicine cabinet",["silver"]]},{"k":"wardrobe","a":[11.9,10.6,3.2,1,"w_bath"]},{"k":"crate","a":[11,0.6,6.4,0.7,1]},{"k":"crate","a":[15.4,0.6,6.4,0.6,2]},{"k":"painting","a":[12,8.2,0.12,0,15,1]},{"k":"mannequin","a":[2,2,6.4]},{"k":"mannequin","a":[4.8,1.6,6.4]},{"k":"mannequin","a":[1.6,4.4,6.4]},{"k":"trunk","a":[4.6,4.6,6.4,1,["vase"],"old trunk"]},{"k":"container","a":[4.6,7.15,4.6,"old trunk",["vase"]]},{"k":"crate","a":[5.6,0.6,6.4,0.7,0]},{"k":"rug","a":[3.2,3,6.4,3.4,2.6]},{"k":"crowCage","a":[7,0.9,6.4]},{"k":"bed","a":[7.3,4.6,6.4,0]},{"k":"teddy","a":[9.6,6.8,4.4]},{"k":"toyBlocks","a":[6.8,3.1,6.4]},{"k":"crate","a":[8.9,3.7,6.4,0.5,1]},{"k":"spider","a":[12.4,9.4,6.4]},{"k":"web","a":[12,9,7,2.6,2,0]},{"k":"web","a":[15.9,8.7,9.5,2.4,2,1.571]},{"k":"crate","a":[2,7,6.4,0.8,1]},{"k":"crate","a":[3.2,7.6,6.4,0.7,2]},{"k":"crate","a":[9,11.2,6.4,0.9,0]},{"k":"barrel","a":[1.2,10.8,6.4]},{"k":"barrel","a":[5.4,11.4,6.4]},{"k":"trunk","a":[4,10.6,6.4,0,["ammo"],"steamer trunk"]},{"k":"container","a":[4,7.15,10.6,"steamer trunk",["ammo"]]},{"k":"mannequin","a":[7,9,6.4]},{"k":"rug","a":[8,8,6.4,4,3]},{"k":"boiler","a":[2.2,2.2,-3.2]},{"k":"shelf","a":[0.3,5.6,-3.2,1,1.8,2.2]},{"k":"shelf","a":[6,0.35,-3.2,0,1.8,2.2]},{"k":"container","a":[12.6,-2.25,2.9,"workbench",["crowbar"]]},{"k":"table","a":[6.4,4.4,-3.2,1.6,0.9,0.78]},{"k":"crate","a":[11,7.5,-3.2,0.9,1]},{"k":"barrel","a":[13.2,7.6,-3.2]},{"k":"barrel","a":[9.6,7.8,-3.2]},{"k":"pickup","a":["bottle",6.4,-2.38,4.4]},{"k":"pickup","a":["ammo",14.6,-2.25,2.4]},{"k":"crate","a":[3.2,9.7,-3.2,0.8,1]},{"k":"crate","a":[1,10.8,-3.2,0.7,2]},{"k":"barrel","a":[3.3,11.4,-3.2]},{"k":"toolChest","a":[1.4,11,-3.2,0,["pistol"]]},{"k":"container","a":[1.4,-2.5,11.45,"tool chest",["pistol"]]},{"k":"crate","a":[5,11.4,-3.2,0.8,1]},{"k":"crate","a":[8.2,9,-3.2,0.7,0]},{"k":"barrel","a":[7.4,11.6,-3.2]},{"k":"crate","a":[8.4,10.8,-3.2,0.9,1]},{"k":"container","a":[8.4,-2.7,10.8,"old crate",["ammo"]]},{"k":"shelf","a":[15.6,9.95,-3.2,3,1.6,2]},{"k":"crate","a":[9.5,11.6,-3.2,0.7,1]},{"k":"toolChest","a":[14.8,11.4,-3.2,2,["ammo"]]},{"k":"container","a":[14.8,-2.5,10.95,"tool chest",["ammo"]]},{"k":"car","a":[7.6,4,-6.4]},{"k":"tyres","a":[2,7,-6.4]},{"k":"tyres","a":[13.4,6.6,-6.4]},{"k":"toolChest","a":[12,8,-6.4,0,["ammo"]]},{"k":"container","a":[12,-5.7,8.45,"tool chest",["ammo"]]},{"k":"barrel","a":[15.2,2,-6.4]},{"k":"barrel","a":[15.6,3,-6.4]},{"k":"shelf","a":[0.35,6.4,-6.4,1,1.8,2.2]},{"k":"shelf","a":[0.3,1.8,-6.4,1,1.6,0.5,false]},{"k":"shelf","a":[2.4,0.3,-6.4,0,1.4,0.5,false]},{"k":"toolChest","a":[14.6,0.7,-6.4,0,["ammo"]]},{"k":"container","a":[14.6,-5.7,1.15,"tool chest",["ammo"]]},{"k":"crate","a":[12.6,0.7,-6.4,0.6,1]},{"k":"barrel","a":[15.5,1.9,-6.4]},{"k":"crate","a":[0.7,10.4,-6.4,0.7,1]},{"k":"crate","a":[3.3,11.4,-6.4,0.8,2]},{"k":"barrel","a":[1.2,11.6,-6.4]}],"spots":[{"id":"w_study","x":5,"z":3.4,"lvl":"G","type":"wardrobe"},{"id":"w_liv","x":5.3,"z":11,"lvl":"G","type":"wardrobe"},{"id":"n_yard","x":13.2,"z":13.4,"lvl":"G","type":"nook"},{"id":"n_play","x":4.2,"z":17.2,"lvl":"G","type":"nook"},{"id":"bed_1","x":1.4,"z":1.2,"lvl":"U","type":"bed"},{"id":"w_bed1","x":5.9,"z":1.35,"lvl":"U","type":"wardrobe"},{"id":"n_closet","x":2.6,"z":7.4,"lvl":"U","type":"nook"},{"id":"bed_2","x":1.4,"z":9.2,"lvl":"U","type":"bed"},{"id":"w_bed2","x":3.2,"z":12.3,"lvl":"U","type":"wardrobe"},{"id":"bed_start","x":14.2,"z":0.2,"lvl":"U","type":"bed"},{"id":"w_start","x":12.4,"z":3.45,"lvl":"U","type":"wardrobe"},{"id":"w_bath","x":12.8,"z":10.6,"lvl":"U","type":"wardrobe"},{"id":"n_sauna","x":2.6,"z":2.6,"lvl":"C","type":"nook"}],"spawn":{"x":12.3,"z":2.6,"lvl":"U"}};
function storeMap(str){ try{ localStorage.setItem(MAPKEY,str); return 'browser storage'; }catch(e){} try{ window.name='grannyMap:'+str; return 'this tab'; }catch(e){} return null; }
function readMap(){ try{ const v=localStorage.getItem(MAPKEY); if(v) return v; }catch(e){} try{ if(typeof window.name==='string'&&window.name.indexOf('grannyMap:')===0) return window.name.slice(10); }catch(e){} return null; }
function loadCustomLayout(){ try{ if(!P.get('map')) return null; const s=readMap(); return s?JSON.parse(s):null; }catch(e){ return null; } }
function exportLayout(){
  const L={v:1,name:'Granny house',rooms:[],openings:[],ramps:[],props:[],spots:[],spawn:{x:12.3,z:2.6,lvl:'U'}};
  for(const r of ROOMS) L.rooms.push({id:r.id,n:r.name,lvl:r.lvl,x0:r.x0,x1:r.x1,z0:r.z0,z1:r.z1,floor:r.floor,wall:r.wall,surf:r.surf,noSlab:!!r.noSlab,noCeil:!!r.noCeil,floorC:r.floorC||null,keepOut:!!r.noGranny});
  for(const w of MAPREC.walls) for(const o of w.ops) L.openings.push({k:'open',ax:w.ax,line:w.line,lvl:w.lvl,c:o.c,w:o.w,h:o.h});
  for(const d of DOORS) L.openings.push({k:'door',ax:d.o.axis,line:d.o.axis==='z'?d.o.x:d.o.z,lvl:d.o.lvl,c:d.o.axis==='z'?d.o.z:d.o.x,w:d.w,h:d.h,lock:(d.o.lock||[]).slice(),plank:!!d.plank,swing:d.o.swing||1,name:d.name});
  for(const r of RAMPS) L.ramps.push({axis:r.axis,x0:r.x0,x1:r.x1,z0:r.z0,z1:r.z1,topLvl:lvlOfY(r.yTop),botLvl:lvlOfY(r.yBot),top:r.top,bot:r.bot});
  for(const p of MAPREC.props) L.props.push({k:p.k,a:p.a});
  for(const s of SPOTS) L.spots.push({id:s.id,x:+s.pos.x.toFixed(2),z:+s.pos.z.toFixed(2),lvl:lvlOfY(s.y0),type:s.type});
  return L;
}
function buildWallsFromRooms(L){
  const S=0.2, seen=new Set(), lines={};
  const add=(ax,lvl,line,a,b)=>{ const i0=Math.round(Math.min(a,b)/S), i1=Math.round(Math.max(a,b)/S);
    const lk=ax+'|'+lvl+'|'+line.toFixed(2); const Ln=lines[lk]||(lines[lk]={ax,lvl,line,set:new Set()});
    for(let i=i0;i<i1;i++){ const k=lk+'|'+i; if(seen.has(k)) continue; seen.add(k); Ln.set.add(i); } };
  for(const r of ROOMS){ if(r.noWalls||r.id==='yard') continue;
    add('x',r.lvl,r.z0,r.x0,r.x1); add('x',r.lvl,r.z1,r.x0,r.x1);
    add('z',r.lvl,r.x0,r.z0,r.z1); add('z',r.lvl,r.x1,r.z0,r.z1); }
  for(const k in lines){ const Ln=lines[k];
    const ops=L.openings.filter(o=>o.ax===Ln.ax&&o.lvl===Ln.lvl&&Math.abs(o.line-Ln.line)<0.011).map(o=>({c:o.c,w:o.w,h:o.h||2.2}));
    const idx=[...Ln.set].sort((a,b)=>a-b); let st=null, pv=null;
    const flush=()=>{ if(st===null) return; const a=st*S,b=(pv+1)*S;
      const myOps=ops.filter(o=>o.c-o.w/2>=a-0.001&&o.c+o.w/2<=b+0.001).sort((x,y)=>x.c-y.c);
      if(Ln.ax==='x') wallX(Ln.line,a,b,Ln.lvl,myOps); else wallZ(Ln.line,a,b,Ln.lvl,myOps); st=null; };
    for(const i of idx){ if(st===null){ st=i; pv=i; continue; } if(i===pv+1){ pv=i; continue; } flush(); st=i; pv=i; }
    flush();
  }
}
function buildFromLayout(L){
  RAMPS.length=0;
  for(const r of L.rooms) room(r.id,r.lvl,r.x0,r.x1,r.z0,r.z1,{name:r.n||r.id,floor:r.floor||'floor_wood',wall:r.wall||'plaster',surf:r.surf||'wood',noSlab:!!r.noSlab,noCeil:!!r.noCeil,floorC:r.floorC||undefined,noGranny:!!r.keepOut});
  for(const rp of L.ramps){ const yT=LV[rp.topLvl],yB=LV[rp.botLvl];
    RAMPS.push({axis:rp.axis,x0:rp.x0,x1:rp.x1,z0:rp.z0,z1:rp.z1,yTop:yT,yBot:yB,top:rp.top,bot:rp.bot});
    const z0=Math.min(rp.z0,rp.z1),z1=Math.max(rp.z0,rp.z1);
    for(const r of ROOMS){ if(r.lvl!==rp.topLvl) continue;
      if(r.x1>rp.x0&&r.x0<rp.x1&&r.z1>z0&&r.z0<z1) r.hole.push([rp.x0,rp.x1,z0,z1]); }
  }
  buildFloors();
  buildWallsFromRooms(L);
  for(const o of L.openings){ if(o.k!=='door') continue;
    makeDoor({x:o.ax==='z'?o.line:o.c, z:o.ax==='z'?o.c:o.line, axis:o.ax, lvl:o.lvl, w:o.w, h:o.h||2.2, lock:(o.lock||[]).slice(), swing:o.swing||1, name:o.name||'Door'}); }
  for(const o of L.openings){ if(o.k!=='door'||!o.plank) continue;
    for(const d of DOORS){ const dx=d.o.axis==='z'?d.o.x:d.o.z, dc=d.o.axis==='z'?d.o.z:d.o.x;
      if(d.o.axis===o.ax&&d.o.lvl===o.lvl&&Math.abs(dx-o.line)<0.01&&Math.abs(dc-o.c)<0.01) d.plank=true; } }
  for(const rp of RAMPS) stairsVis(rp);
  for(const p of L.props){ const f=PROP_FNS[p.k]; if(f){ try{ f.apply(null,p.a.slice()); }catch(e){} } }
  for(const s of L.spots){ if(!SPOTS.find(x=>x.id===s.id)) hideSpot(s.id,s.x,s.z,LV[s.lvl]||0,0); }
  for(const r of ROOMS){ if(r.noCeil) continue; lampAt(r.cx,r.y0+2.6,r.cz,{room:r.id,on:true,int:8}); }
}

async function startGame(){
  $('menu').style.display='none'; $('loading').style.display='flex';
  initAudio(); setup3D();
  await loadAssets(p=>{ $('bar').style.width=(p*100)+'%'; $('ltxt').textContent='Loading house... '+Math.round(p*100)+'%'; });
  $('ltxt').textContent='Building house...'; await new Promise(r=>setTimeout(r,30));
  const CUSTOM=loadCustomLayout();
  G.barricade={removed:false};
  if(CUSTOM){ buildFromLayout(CUSTOM); }
  else { RECORDING=true; defineRooms(); buildShell(); buildFloors(); furnish(); RECORDING=false; }
  buildNav(); buildCulling(); startAmbience();
  granny=new Granny(); if(SET.diff==='free'){ granny.disabled=true; granny.g.visible=false; granny.x=granny.z=-300; granny.y=-50; } hudUpdate(); applyLive();
  const SP0=(CUSTOM&&CUSTOM.spawn)||{x:12.3,z:2.6,lvl:'U'};
  player.x=SP0.x;player.z=SP0.z;player.y=LV[SP0.lvl]||0;player.yaw=Math.PI/2;player.pitch=0.05;
  if(P.get('dbg')){ $('dbg').style.display='block'; }
  $('loading').style.display='none'; started=true; G.paused=false; $('hud').style.display='block';
  G.msg('You wake up in a locked-in nightmare. Find the keys and escape before Day 5 ends. Granny is far away. For now.',7);
  if(ED3BOOT){ ED3BOOT=false; setTimeout(()=>{ openED3(); },80); return; }
  if(!P.get('nolock')) lockPointer(); else nolock=true;
  window.GAME={G,player,granny,COL,DOORS,SPOTS,NAV,ROOMS,keys,SET,CHUNKS,DYNS,LOC,RAMPS,LV,interact,overlapsC,KEYNAMES,SPIDERS,MAPREC,exportLayout,buildFromLayout,PROP_FNS,loadCustomLayout,MAPKEY};
}
window.startGame=startGame;
if(document.readyState!=='loading'){ initUI(); frame(); } else addEventListener('DOMContentLoaded',()=>{ initUI(); frame(); });

// ===================== In-game map editor =====================
const ED={L:null,lvl:'G',tool:'select',kind:'crate',item:'red',sel:null,drag:null,sc:20,ox:40,oy:40,dir:'up',msg:'',problems:null};
const ED_LV=['G','U','A','B','C'];
const ED_LVN={G:'Ground floor',U:'Upper floor',A:'Attic',B:'Basement',C:'Cellar'};
const ED_PAL=['crate','barrel','table','chair','sofa','shelf','counter','fridge','rug','clockProp','nightstand','armchair','tvSet','stove','wardrobe','bed','trunk','toolChest','toyChest','mannequin','boiler','tyres','car','crowCage','cabinetBox'];
const ED_ARGS={crate:[0.7,1],barrel:[],table:[1.6,0.9,0.78],chair:[0],sofa:[0],shelf:[0,1.6,2.2],counter:[0,2.4,0.65],fridge:[0],rug:[3,2],clockProp:[0],nightstand:[0],armchair:[0],tvSet:[0],stove:[0],wardrobe:[0],bed:[0],trunk:[0,[],'old trunk'],toolChest:[0,['ammo']],toyChest:[0],mannequin:[],boiler:[],tyres:[],car:[],crowCage:[],cabinetBox:[2,1.0,0.6,['ammo'],'cupboard',1.5]};
const ED_IDX={pickup:{x:1,y:2,z:3},container:{x:0,y:1,z:2},painting:{x:0,y:1,z:2},teddy:{x:0,y:1,z:2},web:{x:0,y:1,z:2},D:{x:0,y:2,z:1}};
const ED_KEYS=['red','green','blue','gold','silver','secret','brass'];
function edIx(k){ return ED_IDX[k]||ED_IDX.D; }
function edPos(p){ const I=edIx(p.k); return {x:p.a[I.x]||0,y:p.a[I.y]||0,z:p.a[I.z]||0}; }
function edSetPos(p,x,z,lvl){ const I=edIx(p.k); p.a[I.x]=+x.toFixed(2); p.a[I.y]=LV[lvl]; p.a[I.z]=+z.toFixed(2); }
function edNewLayout(){ return JSON.parse(JSON.stringify(ED_PRESET)); }
function edLoad(){ try{ const s=readMap(); if(s){ const L=JSON.parse(s); if(L&&L.rooms&&L.rooms.length) return L; } }catch(e){} return edNewLayout(); }
function edSave(){ const where=storeMap(JSON.stringify(ED.L)); ED.msg= where?('Map saved in '+where+'.'):'Could not save here. Use Export to keep the map as a file.'; return !!where; }
function edSnap(v){ return Math.round(v/0.2)*0.2; }
function edRoomAt(L,x,z,lvl){ for(let i=L.rooms.length-1;i>=0;i--){ const r=L.rooms[i]; if(r.lvl===lvl&&x>=r.x0&&x<=r.x1&&z>=r.z0&&z<=r.z1) return r; } return null; }
function edWallRuns(L,lvl){
  const S=0.2, seen=new Set(), lines={};
  const add=(ax,line,a,b)=>{ const i0=Math.round(Math.min(a,b)/S), i1=Math.round(Math.max(a,b)/S);
    const lk=ax+'|'+line.toFixed(2); const Ln=lines[lk]||(lines[lk]={ax,line,set:new Set()});
    for(let i=i0;i<i1;i++){ const k=lk+'|'+i; if(seen.has(k)) continue; seen.add(k); Ln.set.add(i); } };
  for(const r of L.rooms){ if(r.lvl!==lvl||r.noSlab&&r.id==='yard'||r.id==='yard') continue;
    add('x',r.z0,r.x0,r.x1); add('x',r.z1,r.x0,r.x1); add('z',r.x0,r.z0,r.z1); add('z',r.x1,r.z0,r.z1); }
  const out=[];
  for(const k in lines){ const Ln=lines[k]; const idx=[...Ln.set].sort((a,b)=>a-b); let st=null,pv=null;
    const flush=()=>{ if(st!==null) out.push({ax:Ln.ax,line:Ln.line,a:st*S,b:(pv+1)*S}); st=null; };
    for(const i of idx){ if(st===null){ st=i; pv=i; continue; } if(i===pv+1){ pv=i; continue; } flush(); st=i; pv=i; }
    flush(); }
  return out;
}
function mapCheck(L){
  const S=0.4, probs=[]; const cells={};
  const key=(l,x,z)=>l+'|'+x.toFixed(1)+'|'+z.toFixed(1);
  for(const r of L.rooms){ cells[r.lvl]=cells[r.lvl]||new Set();
    for(let x=Math.round(r.x0/S)*S;x<r.x1-0.001;x+=S) for(let z=Math.round(r.z0/S)*S;z<r.z1-0.001;z+=S) cells[r.lvl].add(key(r.lvl,x+S/2,z+S/2)); }
  const openOn=(l,ax,line,c,w)=>{ for(const o of L.openings){ if(o.lvl!==l||o.ax!==ax) continue; if(Math.abs(o.line-line)>0.31) continue; if(Math.abs(o.c-c)<=Math.max(w,o.w)/2+0.05) return true; } return false; };
  const nb=(l,x,z)=>{ const out=[]; const st=cells[l]||new Set();
    const dirs=[[S,0],[-S,0],[0,S],[0,-S]];
    for(const [dx,dz] of dirs){ const nx=x+dx,nz=z+dz; if(!st.has(key(l,nx,nz))) continue;
      const bx=x+dx/2, bz=z+dz/2;
      const sameRoom=(()=>{ const A=edRoomAt(L,x,z,l),B=edRoomAt(L,nx,nz,l); return A&&B&&A.id===B.id; })();
      if(!sameRoom){ const ax=dx!==0?'z':'x'; const line=dx!==0?bx:bz; const c=dx!==0?z:x; if(!openOn(l,ax,line,c,S)) continue; }
      out.push([nx,nz]); }
    return out; };
  for(const rp of L.ramps){ const lo=Math.min(rp.z0,rp.z1),hi=Math.max(rp.z0,rp.z1);
    if(rp.axis==='z'){ const lat=(rp.x0+rp.x1)/2; const zLo=rp.botLvl===rp.topLvl?lo:(Math.abs(LV[rp.botLvl]-LV[rp.topLvl])>0?0:0);
      const zb=rp.bot, zt=rp.top; const n=8; for(let i=0;i<=n;i++){ const t=i/n; const x=rp.axis==='z'?rp.x0+(rp.x1-rp.x0)*t:lat; } } }
  const sp=L.spawn||{x:12.3,z:2.6,lvl:'U'};
  const st0=key(sp.lvl,Math.round(sp.x/S)*S+S/2,Math.round(sp.z/S)*S+S/2);
  const seen=new Set([st0]); const q=[[sp.lvl,Math.round(sp.x/S)*S+S/2,Math.round(sp.z/S)*S+S/2]];
  // ramp links
  const rampsByLvl={};
  for(const rp of L.ramps){ (rampsByLvl[rp.botLvl]=rampsByLvl[rp.botLvl]||[]).push(rp); (rampsByLvl[rp.topLvl]=rampsByLvl[rp.topLvl]||[]).push(rp); }
  const rampLink=(l,x,z)=>{ const out=[]; for(const rp of (rampsByLvl[l]||[])){ const inX=x>=rp.x0-0.4&&x<=rp.x1+0.4, inZ=z>=Math.min(rp.z0,rp.z1)-0.4&&z<=Math.max(rp.z0,rp.z1)+0.4; if(!inX||!inZ) continue;
      const other=rp.botLvl===l?rp.topLvl:rp.botLvl; const ox=clamp(x,rp.x0+0.2,rp.x1-0.2), oz=clamp(z,Math.min(rp.z0,rp.z1)+0.2,Math.max(rp.z0,rp.z1)-0.2);
      out.push([other,Math.round(ox/S)*S+S/2,Math.round(oz/S)*S+S/2]); } return out; };
  while(q.length){ const [l,x,z]=q.pop();
    const nbs=nb(l,x,z).map(([a,b])=>[l,a,b]).concat(rampLink(l,x,z));
    for(const [l2,x2,z2] of nbs){ const k=key(l2,x2,z2); if(seen.has(k)) continue; if(!(cells[l2]||new Set()).has(k)) continue; seen.add(k); q.push([l2,x2,z2]); } }
  for(const r of L.rooms){ const st=cells[r.lvl]||new Set(); let tot=0,got=0;
    for(let x=Math.round(r.x0/S)*S;x<r.x1-0.001;x+=S) for(let z=Math.round(r.z0/S)*S;z<r.z1-0.001;z+=S){ tot++; if(seen.has(key(r.lvl,x+S/2,z+S/2))) got++; }
    if(tot&&got===0) probs.push({t:'room',msg:(r.n||r.id)+' on '+ED_LVN[r.lvl]+' cannot be reached',x:(r.x0+r.x1)/2,z:(r.z0+r.z1)/2,lvl:r.lvl});
    else if(tot&&got/tot<0.35) probs.push({t:'room',msg:(r.n||r.id)+' on '+ED_LVN[r.lvl]+' is only '+Math.round(100*got/tot)+'% reachable',x:(r.x0+r.x1)/2,z:(r.z0+r.z1)/2,lvl:r.lvl}); }
  for(const o of L.openings){ if(o.k!=='door') continue;
    const ax=o.ax, line=o.line, c=o.c, w=o.w; const off=0.8;
    const A=ax==='z'?[line-off,c]:[c,line-off], B=ax==='z'?[line+off,c]:[c,line+off];
    const ka=key(o.lvl,Math.round(A[0]/S)*S+S/2,Math.round(A[1]/S)*S+S/2), kb=key(o.lvl,Math.round(B[0]/S)*S+S/2,Math.round(B[1]/S)*S+S/2);
    const ca=(cells[o.lvl]||new Set()).has(ka), cb=(cells[o.lvl]||new Set()).has(kb);
    if(!ca||!cb) probs.push({t:'door',msg:'A door on '+ED_LVN[o.lvl]+' is not on a wall between two rooms',x:ax==='z'?line:c,z:ax==='z'?c:line,lvl:o.lvl});
    else if(seen.has(ka)!==seen.has(kb)) probs.push({t:'door',msg:'A door on '+ED_LVN[o.lvl]+' joins a reachable room to an unreachable one',x:ax==='z'?line:c,z:ax==='z'?c:line,lvl:o.lvl}); }
  return probs;
}
// ---------- editor UI ----------
const ED_CSS="#groot{position:relative}\n#edwrap{position:absolute;inset:0;z-index:100000;background:#0a0a0c;color:#ddd;font-family:Georgia,serif;display:none;flex-direction:column}"+
"#edbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px 10px;background:#15100f;border-bottom:1px solid #3a2a22}"+
"#edbar button{background:#241a16;color:#d8c8c0;border:1px solid #4a3228;padding:6px 10px;font-size:13px;letter-spacing:1px;font-family:inherit}"+
"#edbar button.on{background:#8a1414;color:#fff;border-color:#c33}"+
"#edmain{flex:1;display:flex;min-height:0}#edcv{flex:1;display:block;background:#101014;cursor:crosshair}"+
"#edside{width:250px;background:#15100f;border-left:1px solid #3a2a22;overflow:auto;padding:8px;font-size:13px}"+
"#edside h4{margin:8px 0 4px;font-size:12px;letter-spacing:2px;color:#a08a7a;text-transform:uppercase}"+
"#edside .pl{display:inline-block;margin:2px;padding:4px 6px;border:1px solid #3a2a22;background:#1c1512;cursor:pointer;font-size:11px}"+
"#edside .pl.on{background:#8a1414;border-color:#c33;color:#fff}"+
"#edmsg{padding:6px 10px;font-size:12px;color:#c8a878;min-height:22px;background:#0f0b0a;border-top:1px solid #2a1e1a}"+
"#edprobs div{padding:3px 0;border-bottom:1px solid #241a16;font-size:12px;color:#e0a0a0}"+
"#edprobs div.ok{color:#90d090}";
function edUI(){
  if($('edwrap')) return;
  const st=document.createElement('style'); st.textContent=ED_CSS; document.head.appendChild(st);
  const w=document.createElement('div'); w.id='edwrap';
  w.innerHTML='<div id="edbar"></div><div id="edmain"><canvas id="edcv"></canvas><div id="edside"></div></div><div id="edmsg"></div>';
  document.body.appendChild(w);
  const bar=$('edbar');
  const mk=(t,fn,id)=>{ const b=document.createElement('button'); b.textContent=t; if(id) b.id=id; b.onclick=fn; bar.appendChild(b); return b; };
  ED_LV.forEach(l=>{ const b=mk(ED_LVN[l].split(' ')[0],()=>{ ED.lvl=l; ED.sel=null; edDraw(); }); b.dataset.lvl=l; });
  const sep=()=>{ const s=document.createElement('span'); s.style.width='10px'; bar.appendChild(s); };
  sep();
  const TOOLS=[['Select','select'],['Room','room'],['Door','door'],['Opening','open'],['Vent','vent'],['Stairs','stairs'],['Furniture','prop'],['Hiding spot','spot'],['Item','item'],['Erase','erase']];
  for(const t of TOOLS){ const b=mk(t[0],()=>{ ED.tool=t[1]; edDraw(); }); b.dataset.tool=t[1]; }
  sep();
  mk('Save',()=>{ edSave(); edMsg(ED.msg); });
  mk('Test map',()=>{ if(!edSave()) return; const u=new URL(location.href); u.searchParams.set('map','1'); u.searchParams.set('nolock','1'); u.hash=location.hash; location.href=u.href; });
  mk('Check',()=>{ ED.problems=mapCheck(ED.L); edDraw(); edMsg(ED.problems.length?ED.problems.length+' problem(s) found.':'No problems found: every room can be reached from the spawn point.'); });
  mk('Export',()=>edExport());
  mk('Import',()=>edImport());
  mk('New from preset',()=>{ if(confirm('Replace the map with the built-in house?')){ ED.L=edNewLayout(); ED.sel=null; edDraw(); } });
  mk('Close',()=>closeEditor());
  const cv=$('edcv');
  cv.addEventListener('mousedown',edDown); cv.addEventListener('mousemove',edMove); addEventListener('mouseup',edUp);
  cv.addEventListener('contextmenu',e=>{ e.preventDefault(); edEraseAt(ED.mx,ED.mz); });
  addEventListener('resize',()=>{ if($('edwrap').style.display==='flex') edDraw(); });
}
function edMsg(t){ ED.msg=t; const m=$('edmsg'); if(m) m.textContent=t; }
function openEditor(){ edUI(); ED.L=ED.L||edLoad(); ED.problems=null; $('edwrap').style.display='flex'; if($('menu')) $('menu').style.display='none'; try{ const fb=$('edwrap').querySelector('button'); if(fb) fb.focus(); }catch(e){} edDraw(); }
function closeEditor(){ const w=$('edwrap'); if(w) w.style.display='none'; if($('menu')) $('menu').style.display='flex'; }
function edW2S(x,z){ return [ED.ox+x*ED.sc, ED.oy+z*ED.sc]; }
function edS2W(px,py){ return [(px-ED.ox)/ED.sc, (py-ED.oy)/ED.sc]; }
function edDraw(){
  const cv=$('edcv'); if(!cv) return; const dpr=Math.min(devicePixelRatio||1,2);
  const W=cv.clientWidth||800, H=cv.clientHeight||600; cv.width=W*dpr; cv.height=H*dpr;
  const g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  const deep=(ED.lvl==='G')?20:12; ED.sc=Math.min((W-60)/16,(H-60)/deep); ED.ox=(W-16*ED.sc)/2; ED.oy=30;
  const S=ED.sc;
  for(const b of $('edbar').querySelectorAll('button')){ if(b.dataset.lvl) b.className=(b.dataset.lvl===ED.lvl?'on':''); if(b.dataset.tool) b.className=(b.dataset.tool===ED.tool?'on':''); }
  g.fillStyle='#0d0d11'; g.fillRect(0,0,W,H);
  g.strokeStyle='#1c1c22'; g.lineWidth=1;
  for(let x=0;x<=16;x++){ const p=edW2S(x,0); g.beginPath(); g.moveTo(p[0],ED.oy); g.lineTo(p[0],ED.oy+deep*S); g.stroke(); }
  for(let z=0;z<=deep;z++){ const p=edW2S(0,z); g.beginPath(); g.moveTo(ED.ox,p[1]); g.lineTo(ED.ox+16*S,p[1]); g.stroke(); }
  g.fillStyle='#7a6a60'; g.font='12px Georgia'; g.fillText(ED_LVN[ED.lvl]+'  -  pick a tool, then draw. Right-click erases.',ED.ox,18);
  for(const r of ED.L.rooms){ if(r.lvl!==ED.lvl) continue;
    const a=edW2S(r.x0,r.z0), b=edW2S(r.x1,r.z1);
    g.fillStyle=(r.id==='yard')?'#16241a':'#1e2430'; g.fillRect(a[0],a[1],b[0]-a[0],b[1]-a[1]);
    g.strokeStyle=(ED.sel&&ED.sel.t==='room'&&ED.sel.o===r)?'#e0c060':'#3a4a5a'; g.lineWidth=1; g.strokeRect(a[0],a[1],b[0]-a[0],b[1]-a[1]);
    g.fillStyle='#8fa0b0'; g.font='12px Georgia'; g.fillText(r.n||r.id,a[0]+5,a[1]+15);
    if(r.noSlab){ g.fillStyle='#5a7a5a'; g.font='10px Georgia'; g.fillText('open air',a[0]+5,a[1]+27); } }
  const runs=edWallRuns(ED.L,ED.lvl);
  g.strokeStyle='#c8c0b0'; g.lineWidth=3;
  for(const r of runs){ const a=r.ax==='x'?edW2S(r.a,r.line):edW2S(r.line,r.a); const b=r.ax==='x'?edW2S(r.b,r.line):edW2S(r.line,r.b);
    g.beginPath(); g.moveTo(a[0],a[1]); g.lineTo(b[0],b[1]); g.stroke(); }
  for(const o of ED.L.openings){ if(o.lvl!==ED.lvl) continue;
    const a=o.ax==='z'?[o.line,o.c-o.w/2]:[o.c-o.w/2,o.line], b=o.ax==='z'?[o.line,o.c+o.w/2]:[o.c+o.w/2,o.line];
    const s0=edW2S(a[0],a[1]), s1=edW2S(b[0],b[1]);
    g.strokeStyle=o.k==='door'?'#e04040':(o.k==='vent'?'#40c8e0':'#40e080'); g.lineWidth=5;
    g.beginPath(); g.moveTo(s0[0],s0[1]); g.lineTo(s1[0],s1[1]); g.stroke();
    if(o.k==='door'&&o.lock&&o.lock.length){ g.fillStyle='#e0c060'; g.font='10px Georgia'; g.fillText(o.lock.join('+'),(s0[0]+s1[0])/2+4,(s0[1]+s1[1])/2-4); } }
  for(const rp of ED.L.ramps){ if(rp.topLvl!==ED.lvl&&rp.botLvl!==ED.lvl) continue;
    const a=edW2S(rp.x0,Math.min(rp.z0,rp.z1)), b=edW2S(rp.x1,Math.max(rp.z0,rp.z1));
    g.strokeStyle='#4080e0'; g.lineWidth=2; g.strokeRect(a[0],a[1],b[0]-a[0],b[1]-a[1]);
    g.fillStyle='#6090e0'; g.font='10px Georgia';
    g.fillText((rp.topLvl===ED.lvl?'up to ':'down to ')+ED_LVN[rp.topLvl===ED.lvl?rp.botLvl:rp.topLvl],a[0]+3,a[1]+12); }
  for(const p of ED.L.props){ const pos=edPos(p); if(lvlOfY(pos.y)!==ED.lvl) continue;
    const s=edW2S(pos.x,pos.z);
    g.fillStyle=(ED.sel&&ED.sel.t==='prop'&&ED.sel.o===p)?'#e0c060':'#8a6ad0'; g.beginPath(); g.arc(s[0],s[1],3.2,0,7); g.fill();
    g.fillStyle='#a08ac0'; g.font='9px Georgia'; g.fillText(p.k.slice(0,4),s[0]+4,s[1]-3); }
  for(const s of ED.L.spots){ if(s.lvl!==ED.lvl) continue; const q=edW2S(s.x,s.z); g.fillStyle='#b060c0'; g.fillRect(q[0]-3,q[1]-3,6,6); }
  const sp=ED.L.spawn||{x:12.3,z:2.6,lvl:'U'};
  if(sp.lvl===ED.lvl){ const q=edW2S(sp.x,sp.z); g.strokeStyle='#60e060'; g.lineWidth=2; g.beginPath(); g.arc(q[0],q[1],7,0,7); g.stroke(); g.fillStyle='#60e060'; g.font='10px Georgia'; g.fillText('spawn',q[0]+9,q[1]+3); }
  const sd=$('edside');
  let h='<h4>Problems</h4><div id="edprobs">'+((ED.problems&&ED.problems.length)?ED.problems.map(p=>'<div>'+p.msg+'</div>').join(''):'<div class="ok">'+(ED.problems?'No problems.':'Press Check to test the map.')+'</div>')+'</div>';
  if(ED.tool==='prop') h+='<h4>Furniture</h4>'+ED_PAL.map(k=>'<span class="pl'+(k===ED.kind?' on':'')+'" data-k="'+k+'">'+k+'</span>').join('');
  if(ED.tool==='item') h+='<h4>Item</h4>'+ED_KEYS.map(k=>'<span class="pl'+(ED.item===k?' on':'')+'" data-i="'+k+'">'+KEYNAMES[k]+'</span>').join('')+'<span class="pl'+(ED.item==='crowbar'?' on':'')+'" data-i="crowbar">Crowbar</span><span class="pl'+(ED.item==='ammo'?' on':'')+'" data-i="ammo">Ammo</span><span class="pl" data-i="bottle">Bottle</span>';
  if(ED.tool==='stairs'){ const up=ED_LV[Math.min(4,ED_LV.indexOf(ED.lvl)+1)], dn=ED_LV[Math.max(0,ED_LV.indexOf(ED.lvl)-1)];
    h+='<h4>Stairs go</h4><span class="pl'+(ED.dir==='up'?' on':'')+'" data-d="up">Up to '+ED_LVN[up]+'</span><span class="pl'+(ED.dir==='down'?' on':'')+'" data-d="down">Down to '+ED_LVN[dn]+'</span>'; }
  const sel=ED.sel;
  if(sel&&sel.t==='room'){ h+='<h4>Room</h4><input id="edname" value="'+((sel.o.n||'').replace(/"/g,'&quot;'))+'" style="width:100%;background:#1c1512;color:#ddd;border:1px solid #3a2a22;padding:4px"><div style="margin-top:6px">'+sel.o.x0.toFixed(1)+' x '+sel.o.z0.toFixed(1)+' to '+sel.o.x1.toFixed(1)+' x '+sel.o.z1.toFixed(1)+'</div><div style="margin-top:6px"><span class="pl" data-del="1">Delete room</span></div>'; }
  if(sel&&sel.t==='open'&&sel.o.k==='door'){ h+='<h4>Door locks</h4>'+ED_KEYS.map(k=>'<span class="pl'+(((sel.o.lock||[]).indexOf(k)>=0)?' on':'')+'" data-lock="'+k+'">'+KEYNAMES[k]+'</span>').join('')+'<div style="margin-top:6px"><span class="pl" data-del="1">Delete door</span></div>'; }
  if(sel&&(sel.t==='prop'||sel.t==='spot'||sel.t==='ramp')) h+='<h4>'+sel.t+'</h4><span class="pl" data-del="1">Delete</span>';
  h+='<h4>Map</h4><div><span class="pl" data-spawn="1">Set spawn point (then click)</span></div>';
  sd.innerHTML=h;
  sd.querySelectorAll('[data-k]').forEach(e=>e.onclick=()=>{ ED.kind=e.dataset.k; edDraw(); });
  sd.querySelectorAll('[data-i]').forEach(e=>e.onclick=()=>{ ED.item=e.dataset.i; edDraw(); });
  sd.querySelectorAll('[data-d]').forEach(e=>e.onclick=()=>{ ED.dir=e.dataset.d; edDraw(); });
  sd.querySelectorAll('[data-lock]').forEach(e=>e.onclick=()=>{ const o=ED.sel.o; o.lock=o.lock||[]; const i=o.lock.indexOf(e.dataset.lock); if(i<0) o.lock.push(e.dataset.lock); else o.lock.splice(i,1); edDraw(); });
  sd.querySelectorAll('[data-del]').forEach(e=>e.onclick=()=>edDeleteSel());
  sd.querySelectorAll('[data-spawn]').forEach(e=>e.onclick=()=>{ ED.spawnNext=true; edMsg('Click where the player should start.'); });
  const nm=$('edname'); if(nm) nm.oninput=()=>{ if(ED.sel&&ED.sel.t==='room') ED.sel.o.n=nm.value; };
}
// ---------- editor input ----------
function edHit(x,z){
  const L=ED.L;
  for(let i=L.props.length-1;i>=0;i--){ const p=L.props[i]; const q=edPos(p); if(lvlOfY(q.y)!==ED.lvl) continue; if(Math.hypot(q.x-x,q.z-z)<0.55) return {t:'prop',o:p}; }
  for(let i=L.spots.length-1;i>=0;i--){ const s=L.spots[i]; if(s.lvl!==ED.lvl) continue; if(Math.hypot(s.x-x,s.z-z)<0.55) return {t:'spot',o:s}; }
  for(let i=L.openings.length-1;i>=0;i--){ const o=L.openings[i]; if(o.lvl!==ED.lvl) continue;
    const a=o.ax==='z'?[o.line,o.c-o.w/2]:[o.c-o.w/2,o.line], b=o.ax==='z'?[o.line,o.c+o.w/2]:[o.c+o.w/2,o.line];
    const dx=b[0]-a[0],dz=b[1]-a[1],L2=dx*dx+dz*dz; let t=((x-a[0])*dx+(z-a[1])*dz)/(L2||1); t=Math.max(0,Math.min(1,t));
    if(Math.hypot(a[0]+dx*t-x,a[1]+dz*t-z)<0.35) return {t:'open',o:o}; }
  for(let i=L.ramps.length-1;i>=0;i--){ const r=L.ramps[i]; if(r.topLvl!==ED.lvl&&r.botLvl!==ED.lvl) continue;
    if(x>=r.x0-0.2&&x<=r.x1+0.2&&z>=Math.min(r.z0,r.z1)-0.2&&z<=Math.max(r.z0,r.z1)+0.2) return {t:'ramp',o:r}; }
  const r=edRoomAt(L,x,z,ED.lvl); if(r) return {t:'room',o:r};
  return null;
}
function edNearestEdge(x,z){
  let best=null,bd=0.9;
  for(const r of ED.L.rooms){ if(r.lvl!==ED.lvl||r.id==='yard') continue;
    const cand=[[ 'x',r.z0,clamp(x,r.x0,r.x1),Math.abs(z-r.z0)],[ 'x',r.z1,clamp(x,r.x0,r.x1),Math.abs(z-r.z1)],
                [ 'z',r.x0,clamp(z,r.z0,r.z1),Math.abs(x-r.x0)],[ 'z',r.x1,clamp(z,r.z0,r.z1),Math.abs(x-r.x1)]];
    for(const c of cand){ if(c[3]<bd){ bd=c[3]; best={ax:c[0],line:+c[1].toFixed(2),c:+c[2].toFixed(2)}; } } }
  return best;
}
function edPlaceOpening(x,z,kind){
  const e=edNearestEdge(x,z); if(!e){ edMsg('Click nearer a wall to place a '+kind+'.'); return; }
  const w=kind==='door'?1.2:(kind==='vent'?1.0:2.4), h=kind==='door'?2.2:(kind==='vent'?1.18:2.4);
  const L=ED.L;
  for(const o of L.openings) if(o.lvl===ED.lvl&&o.ax===e.ax&&Math.abs(o.line-e.line)<0.05&&Math.abs(o.c-e.c)<0.6){ edMsg('There is already an opening there.'); return; }
  L.openings.push({k:kind,ax:e.ax,line:e.line,lvl:ED.lvl,c:+edSnap(e.c).toFixed(2),w,h,lock:[],plank:false,swing:1,name:kind==='door'?'Door':kind});
  ED.sel={t:'open',o:L.openings[L.openings.length-1]}; edDraw(); edMsg(kind+' added.');
}
function edPlaceProp(x,z){
  const k=ED.kind, extra=(ED_ARGS[k]||[]).slice();
  if(k==='wardrobe') extra[1]='w'+((Date.now()%100000)|0);
  const a=k==='pickup'?[ED.item,+x.toFixed(2),LV[ED.lvl],+z.toFixed(2),0]:[+x.toFixed(2),+z.toFixed(2),LV[ED.lvl]].concat(extra);
  ED.L.props.push({k,a}); edDraw(); edMsg(k+' added.');
}
function edEraseAt(x,z){
  const hit=edHit(x,z); if(!hit){ edMsg('Nothing there.'); return; }
  ED.sel=hit; edDeleteSel();
}
function edDeleteSel(){
  const s=ED.sel; if(!s){ return; }
  const L=ED.L;
  if(s.t==='prop') L.props.splice(L.props.indexOf(s.o),1);
  else if(s.t==='spot') L.spots.splice(L.spots.indexOf(s.o),1);
  else if(s.t==='open') L.openings.splice(L.openings.indexOf(s.o),1);
  else if(s.t==='ramp') L.ramps.splice(L.ramps.indexOf(s.o),1);
  else if(s.t==='room'){ const r=s.o; L.rooms.splice(L.rooms.indexOf(r),1); for(let i=L.openings.length-1;i>=0;i--){ const o=L.openings[i]; const onEdge=(o.ax==='z'?Math.abs(o.line-r.x0)<0.05||Math.abs(o.line-r.x1)<0.05:Math.abs(o.line-r.z0)<0.05||Math.abs(o.line-r.z1)<0.05); if(onEdge&&o.lvl===r.lvl) L.openings.splice(i,1); } }
  ED.sel=null; edDraw(); edMsg('Deleted.');
}
function edDown(ev){
  const cv=$('edcv'), r=cv.getBoundingClientRect(); const w=edS2W(ev.clientX-r.left,ev.clientY-r.top);
  ED.mx=w[0]; ED.mz=w[1];
  if(ED.spawnNext){ ED.L.spawn={x:+w[0].toFixed(2),z:+w[1].toFixed(2),lvl:ED.lvl}; ED.spawnNext=false; edDraw(); edMsg('Spawn point set on '+ED_LVN[ED.lvl]+'.'); return; }
  const x=edSnap(w[0]), z=edSnap(w[1]);
  const T=ED.tool;
  if(T==='select'){ const hit=edHit(w[0],w[1]); ED.sel=hit; ED.drag=(hit&&hit.t!=='open')?{t:hit.t,o:hit.o,px:w[0],pz:w[1],orig:JSON.parse(JSON.stringify(hit.o))}:null; edDraw(); return; }
  if(T==='room'){ ED.drag={t:'newroom',x0:x,z0:z,x1:x,z1:z}; return; }
  if(T==='stairs'){ ED.drag={t:'newramp',x0:x,z0:z,x1:x,z1:z}; return; }
  if(T==='door'||T==='open'||T==='vent'){ edPlaceOpening(w[0],w[1],T==='open'?'open':(T==='vent'?'vent':'door')); return; }
  if(T==='prop'){ edPlaceProp(x,z); return; }
  if(T==='spot'){ ED.L.spots.push({id:'spot'+((Date.now()%100000)|0),x:+x.toFixed(2),z:+z.toFixed(2),lvl:ED.lvl,type:'nook'}); edDraw(); edMsg('Hiding spot added.'); return; }
  if(T==='item'){ ED.L.props.push({k:'pickup',a:[ED.item,+x.toFixed(2),LV[ED.lvl],+z.toFixed(2),0]}); edDraw(); edMsg(ED.item+' placed.'); return; }
  if(T==='erase'){ edEraseAt(w[0],w[1]); return; }
}
function edMove(ev){
  const cv=$('edcv'), r=cv.getBoundingClientRect(); const w=edS2W(ev.clientX-r.left,ev.clientY-r.top);
  ED.mx=w[0]; ED.mz=w[1];
  const d=ED.drag; if(!d) return;
  const x=edSnap(w[0]), z=edSnap(w[1]);
  if(d.t==='newroom'||d.t==='newramp'){ d.x1=x; d.z1=z; const cv2=cv.getContext('2d');
    const a=edW2S(Math.min(d.x0,d.x1),Math.min(d.z0,d.z1)), b=edW2S(Math.max(d.x0,d.x1),Math.max(d.z0,d.z1));
    cv2.strokeStyle=d.t==='newroom'?'#e0c060':'#4080e0'; cv2.lineWidth=2; cv2.strokeRect(a[0],a[1],b[0]-a[0],b[1]-a[1]); return; }
  if(d.t==='room'){ const o=d.o; const w2=o.x1-o.x0, h2=o.z1-o.z0; const nx=edSnap(o.x0+(x-d.px)), nz=edSnap(o.z0+(z-d.pz)); d.px=x; d.pz=z; o.x0=+nx.toFixed(2); o.x1=+(nx+w2).toFixed(2); o.z0=+nz.toFixed(2); o.z1=+(nz+h2).toFixed(2); edDraw(); return; }
  if(d.t==='prop'){ const p=d.o; edSetPos(p,x,z,ED.lvl); edDraw(); return; }
  if(d.t==='spot'){ d.o.x=+x.toFixed(2); d.o.z=+z.toFixed(2); edDraw(); return; }
}
function edUp(){
  const d=ED.drag; if(!d){ return; }
  if(d.t==='newroom'){ const x0=Math.min(d.x0,d.x1),x1=Math.max(d.x0,d.x1),z0=Math.min(d.z0,d.z1),z1=Math.max(d.z0,d.z1);
    if(x1-x0>=0.8&&z1-z0>=0.8){ const id='r'+((Date.now()%100000)|0); ED.L.rooms.push({id,lvl:ED.lvl,x0:+x0.toFixed(2),x1:+x1.toFixed(2),z0:+z0.toFixed(2),z1:+z1.toFixed(2),n:'Room',floor:'floor_wood',wall:'wp_damask',surf:'wood'}); ED.msg='Room added.'; } else ED.msg='Room too small (drag at least 0.8 x 0.8).'; }
  if(d.t==='newramp'){ const x0=Math.min(d.x0,d.x1),x1=Math.max(d.x0,d.x1),z0=Math.min(d.z0,d.z1),z1=Math.max(d.z0,d.z1);
    if(x1-x0>=0.8&&z1-z0>=0.8){ const i=ED_LV.indexOf(ED.lvl); const other=ED.dir==='up'?ED_LV[Math.min(4,i+1)]:ED_LV[Math.max(0,i-1)];
      const axis=(x1-x0)>=(z1-z0)?'x':'z';
      const rp={axis,x0:+x0.toFixed(2),x1:+x1.toFixed(2),z0:+z0.toFixed(2),z1:+z1.toFixed(2),topLvl:ED.dir==='up'?other:ED.lvl,botLvl:ED.dir==='up'?ED.lvl:other};
      rp.top=axis==='x'?(ED.dir==='up'?x1:x0):(ED.dir==='up'?z1:z0);
      rp.bot=axis==='x'?(ED.dir==='up'?x0:x1):(ED.dir==='up'?z0:z1);
      ED.L.ramps.push(rp); ED.msg='Stairs added.'; } else ED.msg='Stairs too small.'; }
  ED.drag=null; edDraw(); if(ED.msg) edMsg(ED.msg);
}
function edSay(t){ if(window.ED3&&ED3.on) ed3Msg(t); else edMsg(t); }
function edExport(txt){
  try{ const body=JSON.stringify(ED.L); const b=new Blob([body],{type:txt?'text/plain':'application/json'}); const a=document.createElement('a');
    a.href=URL.createObjectURL(b); a.download=txt?'granny-map.txt':'granny-map.json'; document.body.appendChild(a); a.click(); a.remove();
    edSay(txt?'Map saved as granny-map.txt (send this one in chat).':'Map saved as granny-map.json.'); }
  catch(e){ edSay('Could not save the file: '+e); }
}
function edImport(){
  const inp=document.createElement('input'); inp.type='file'; inp.accept='.json,.txt,application/json,text/plain';
  inp.onchange=()=>{ const f=inp.files&&inp.files[0]; if(!f) return; const r=new FileReader();
    r.onload=()=>{ try{ let t=String(r.result||''); const i=t.indexOf('{'); if(i>0) t=t.slice(i); const L=JSON.parse(t); if(!L.rooms) throw new Error('no rooms');
      ED.L=L; ED.sel=null;
      if(window.ED3&&ED3.on){ ED3.L=L; ED3.tool='select'; ed3Apply('Map loaded: '+L.rooms.length+' rooms, '+L.props.length+' pieces.'); return; }
      edDraw(); edSay('Map loaded: '+L.rooms.length+' rooms.'); }catch(e){ edSay('Not a map file: '+e.message); } };
    r.readAsText(f); };
  inp.click();
}
window.openEditor=openEditor; window.mapCheck=mapCheck; window.edLoad=edLoad; window.ED=ED;
addEventListener('keydown',e=>{ if(e.code==='F10'){ e.preventDefault(); if($('edwrap')&&$('edwrap').style.display==='flex') closeEditor(); else openEditor(); } });
document.addEventListener('click',e=>{ const t=e.target; if(t&&t.id==='mbedit'){ e.preventDefault(); openED3(); } });
if(typeof MOBILE!=='undefined'&&MOBILE){ const mb=document.getElementById('mbedit'); if(mb) mb.style.display='none'; }

// ===================== Build mode 3D: fly through the house and change it =====================
const ED3={on:false,L:null,sel:null,tool:'select',piece:'crate',cam:{x:12.3,y:4.8,z:2.6,yaw:Math.PI/2,pitch:-0.05},keys:{},drag:null,moved:0,corner:null,ghost:null,lamp:null,msg:''};
let ED3BOOT=false;
const ED3_LVN=ED_LVN;
const ED3_NAMES={crate:'Crate',barrel:'Barrel',table:'Table',chair:'Chair',sofa:'Sofa',shelf:'Shelf',counter:'Counter',fridge:'Fridge',rug:'Rug',clockProp:'Clock',nightstand:'Nightstand',armchair:'Armchair',tvSet:'TV',stove:'Stove',wardrobe:'Wardrobe',bed:'Bed',trunk:'Trunk',toolChest:'Tool chest',toyChest:'Toy chest',mannequin:'Mannequin',boiler:'Boiler',tyres:'Tyres',car:'Car',crowCage:'Crow cage',cabinetBox:'Cupboard'};
const ED3_ROT={crate:4,pickup:4,table:-1,barrel:-1,rug:-1,mannequin:-1,boiler:-1,tyres:-1,car:-1,crowCage:-1};
const ED3_HH={rug:0.12,painting:0.7,table:0.45,chair:0.6,sofa:0.5,bed:0.55,bedHide:0.55,wardrobe:1.1,shelf:1.1,counter:0.5,fridge:0.9,tvSet:0.6,stove:0.5,trunk:0.4,toolChest:0.5,toyChest:0.3,nightstand:0.35,armchair:0.5,clockProp:1.0,mannequin:0.9,boiler:1.0,car:0.8,tyres:0.4,crowCage:0.5,crate:0.4,barrel:0.5,cabinetBox:0.6};
const ED3_RAD={sofa:1.15,table:1.0,bed:1.3,bedHide:1.3,counter:1.3,shelf:0.9,rug:2.4,wardrobe:0.6,tvSet:0.8,cabinetBox:0.9,car:1.6,trunk:0.7,boiler:0.8,mannequin:0.4,crowCage:0.5,nightstand:0.35,fridge:0.5,stove:0.5,toolChest:0.6,toyChest:0.6,tyres:0.5,crate:0.5,barrel:0.4,chair:0.35,armchair:0.5,clockProp:0.3};
function ed3LvlAt(y){ let b='G',bd=1e9; for(const k in LV){ const d=Math.abs(LV[k]-y); if(d<bd){bd=d;b=k;} } return b; }
function ed3Clear(){
  const base=window.ED3BASE||new Set();
  for(const o of scene.children.slice()){ if(base.has(o)||o===ED3.ghost||o===ED3.lamp||o===ED3.arrows) continue; scene.remove(o); }
  ROOMS.length=0; DOORS.length=0; LAMPS.length=0; SPOTS.length=0; COL.length=0; RAMPS.length=0; CHUNKS.length=0; DYNS.length=0; interact.length=0; SPIDERS.length=0; CULLING=false;
}
function ed3Build(){
  ED.L=ED3.L;
  ed3Clear();
  buildFromLayout(ED3.L);
  if(ED3.ghost) scene.add(ED3.ghost);
  if(ED3.lamp) scene.add(ED3.lamp);
  if(ED3.arrows) scene.add(ED3.arrows);
}
function ed3GhostBox(cx,cy,cz,sx,sy,sz){
  if(!ED3.ghost) return;
  ED3.ghost.visible=true; ED3.ghost.position.set(cx,cy,cz);
  ED3.ghost.scale.set(Math.max(sx,0.08),Math.max(sy,0.08),Math.max(sz,0.08));
}
function ed3ShowSel(){
  const s=ED3.sel; if(!ED3.ghost) return;
  if(!s){ ED3.ghost.visible=false; if(ED3.arrows) ED3.arrows.visible=false; return; }
  const y0=LV[s.lvl]||0;
  if(s.t==='prop'){ const I=edIx(s.o.k); const x=+s.o.a[I.x]||0,z=+s.o.a[I.z]||0,y=+s.o.a[I.y]||0; const r=ED3_RAD[s.o.k]||0.6; ed3GhostBox(x,y+1.0,z,r*2,2.0,r*2); }
  else if(s.t==='door'){ const o=s.o,x=o.ax==='z'?o.line:o.c,z=o.ax==='z'?o.c:o.line,w=o.w||1.2,h=o.h||2.2;
    ed3GhostBox(x,y0+h/2,z,o.ax==='x'?w:0.3,h,o.ax==='x'?0.3:w); }
  else if(s.t==='room'){ const r=s.o; ed3GhostBox((r.x0+r.x1)/2,y0+0.07,(r.z0+r.z1)/2,Math.max(r.x1-r.x0,0.1),0.14,Math.max(r.z1-r.z0,0.1)); }
  else if(s.t==='wall'){ const w=s.o; if(w.ax==='x') ed3GhostBox(w.at,y0+1.6,w.line,1.6,3.2,0.12); else ed3GhostBox(w.line,y0+1.6,w.at,0.12,3.2,1.6); }
  const _f=ED3.ghost.getObjectByName('fill'); if(_f) _f.visible=!!ED3.grab;
  ed3ShowArrows();
}
function ed3Msg(t){ ED3.msg=t||''; const m=$('e3msg'); if(m) m.textContent=ED3.msg; }
function ed3Panel(){
  const s=ED3.sel, info=$('e3sel'), acts=$('e3acts'); if(!info||!acts) return;
  let title='Nothing selected. Click a wall, a door, furniture or a floor.';
  let btns=[];
  if(s){ const lv=ED3_LVN[s.lvl]||s.lvl;
    if(s.t==='prop'){ title=(ED3_NAMES[s.o.k]||s.o.k)+'  ('+lv+')'; btns=[['move','Move'],['turn','Turn'],['del','Delete']]; }
    else if(s.t==='door'){ const d=s.o;
      title=(d.k==='door'?(d.name||'Door'):((d.h||2.2)<1.5?'Window':'Opening'))+'  ('+lv+')';
      btns=(d.k==='door')?[['move','Slide'],['turn','Flip swing'],['lock',(d.lock&&d.lock.length)?'Unlock':'Lock'],['del','Delete']]:[['move','Slide'],['del','Delete']]; }
    else if(s.t==='room'){ title='Room: '+(s.o.n||s.o.id)+'  ('+lv+')'; btns=[['move','Move room'],['del','Delete room']]; }
    else if(s.t==='wall'){ title='Wall  ('+lv+')'; btns=[['door','Door here'],['open','Opening here'],['window','Window here']]; }
  }
  info.textContent=title;
  acts.innerHTML=btns.map(b=>'<button data-x="'+b[0]+'">'+b[1]+'</button>').join('');
}
const _ed3ray=new THREE.Raycaster(), _ed3v2=new THREE.Vector2();
function ed3Hit(nx,ny){
  if(!camera||!scene) return null;
  _ed3ray.setFromCamera(_ed3v2.set(nx,ny),camera);
  let hits=[];
  try{ hits=_ed3ray.intersectObjects(scene.children,true); }catch(e){ return null; }
  for(const h of hits){ if(!h.object||h.object===ED3.ghost||!h.object.visible) continue; if(h.object.isLine||h.object.isLight) continue; if(h.distance<0.03) continue; return h; }
  return null;
}
function ed3CamLvl(){ return ed3LvlAt(ED3.cam.y-1.0); }
function ed3FloorPoint(nx,ny){
  const lvl=ed3CamLvl(), y=LV[lvl];
  _ed3ray.setFromCamera(_ed3v2.set(nx,ny),camera);
  const o=_ed3ray.ray.origin, d=_ed3ray.ray.direction;
  if(Math.abs(d.y)<1e-4) return null;
  const t=(y-o.y)/d.y; if(t<=0.05||t>90) return null;
  return {x:o.x+d.x*t, y, z:o.z+d.z*t, lvl};
}
function ed3NearestWall(p,lvl){
  let bw=null,bd=0.6;
  for(const r of ED3.L.rooms){ if(r.lvl!==lvl) continue;
    const cands=[['x',r.z0],['x',r.z1],['z',r.x0],['z',r.x1]];
    for(const c of cands){ const ax=c[0],line=c[1];
      const d=ax==='x'?Math.abs(p.z-line):Math.abs(p.x-line);
      const inside=ax==='x'?(p.x>=r.x0-0.5&&p.x<=r.x1+0.5):(p.z>=r.z0-0.5&&p.z<=r.z1+0.5);
      if(inside&&d<bd){ bd=d; bw={ax,line:+line.toFixed(2),lvl,at:(ax==='x'?p.x:p.z)}; } } }
  return bw;
}
function ed3Classify(h){
  const L=ED3.L,p=h.point;
  const nrm=h.face?h.face.normal.clone().transformDirection(h.object.matrixWorld):new THREE.Vector3(0,1,0);
  const lvl=ed3LvlAt(p.y);
  let bp=null,bd=1e9;
  for(const pr of L.props){ const I=edIx(pr.k); const px=+pr.a[I.x]||0,py=+pr.a[I.y]||0,pz=+pr.a[I.z]||0;
    if(Math.abs(py-LV[lvl])>1.8) continue;
    if(p.y<py-0.4||p.y>py+2.6) continue;
    const r=ED3_RAD[pr.k]||0.6, hh=ED3_HH[pr.k]||0.8;
    const dx=Math.max(Math.abs(p.x-px)-r,0), dz=Math.max(Math.abs(p.z-pz)-r,0);
    const dy=Math.max(Math.abs(p.y-(py+hh))-hh,0);
    const d=Math.hypot(dx,dy,dz);
    if(d<bd){ bd=d; bp=pr; } }
  if(bp&&bd<0.4) return {t:'prop',o:bp,lvl};
  let bo=null,bod=1e9;
  for(const o of L.openings){ if(o.lvl!==lvl) continue;
    const ox=o.ax==='z'?o.line:o.c, oz=o.ax==='z'?o.c:o.line, hh=o.h||2.2;
    if(p.y<LV[lvl]-0.35||p.y>LV[lvl]+hh+0.35) continue;
    const d=Math.hypot(p.x-ox,p.z-oz)-(o.w||1.2)/2;
    if(d<bod){ bod=d; bo=o; } }
  if(bo&&bod<0.5) return {t:'door',o:bo,lvl};
  if(Math.abs(nrm.y)>0.6){ const r=edRoomAt(L,p.x,p.z,lvl); if(r) return {t:'room',o:r,lvl}; }
  const w=ed3NearestWall(p,lvl); if(w) return {t:'wall',o:w,lvl};
  const r2=edRoomAt(L,p.x,p.z,lvl); if(r2) return {t:'room',o:r2,lvl};
  return null;
}
function ed3Apply(msg){
  ed3Build();
  try{ storeMap(JSON.stringify(ED3.L)); }catch(e){}
  ed3ShowSel(); ed3Panel(); ed3Msg(msg||'Done.');
  const c=$('e3count'); if(c) c.textContent=ED3.L.rooms.length+' rooms · '+ED3.L.props.length+' pieces · '+ED3.L.openings.length+' doors and openings';
}
function ed3Turn(){
  const s=ED3.sel; if(!s){ ed3Msg('Select something first.'); return; }
  if(s.t==='prop'){ const k=s.o.k, idx=(ED3_ROT[k]===undefined?3:ED3_ROT[k]);
    if(idx<0){ ed3Msg('This piece cannot turn.'); return; }
    s.o.a[idx]=((((+s.o.a[idx])||0)+1)%4+4)%4; ed3Apply('Turned.'); return; }
  if(s.t==='door'){ s.o.swing=(s.o.swing||1)*-1; ed3Apply('Door swing flipped.'); return; }
  ed3Msg('A room cannot turn. Move it, or delete it and draw a new one.');
}
function ed3Delete(){
  const s=ED3.sel; if(!s){ ed3Msg('Select something first.'); return; }
  const L=ED3.L;
  if(s.t==='prop'){ const i=L.props.indexOf(s.o); if(i>=0) L.props.splice(i,1); }
  else if(s.t==='door'){ const i=L.openings.indexOf(s.o); if(i>=0) L.openings.splice(i,1); }
  else if(s.t==='room'){ const i=L.rooms.indexOf(s.o); if(i>=0) L.rooms.splice(i,1); }
  else { ed3Msg('Click the wall you want to change, then pick door, opening or window.'); return; }
  ED3.sel=null; ED3.tool='select'; ed3Apply('Deleted.');
}
function ed3Check(){
  let pr=[]; try{ pr=mapCheck(ED3.L)||[]; }catch(e){ pr=['Check failed: '+e]; }
  if(!pr.length){ ed3Msg('Check: no problems. Every room can be reached.'); return; }
  ed3Msg('Check found '+pr.length+': '+pr.slice(0,4).map(x=>typeof x==='string'?x:(x.msg||x.t||JSON.stringify(x))).join(' · '));
}
function ed3Click(nx,ny){
  const h=ed3Hit(nx,ny), tool=ED3.tool, L=ED3.L;
  if(tool==='room'){
    const fp=ed3FloorPoint(nx,ny);
    const p=fp||(h?h.point:null); if(!p){ ed3Msg('Point at the floor first.'); return; }
    const lvl=fp?fp.lvl:ed3LvlAt(p.y);
    if(!ED3.corner){ ED3.corner={x:edSnap(p.x),z:edSnap(p.z),lvl}; ed3Msg('First corner set on '+(ED3_LVN[lvl]||lvl)+'. Click the opposite corner.'); return; }
    const c=ED3.corner; ED3.corner=null;
    const x0=Math.min(c.x,edSnap(p.x)),x1=Math.max(c.x,edSnap(p.x)),z0=Math.min(c.z,edSnap(p.z)),z1=Math.max(c.z,edSnap(p.z));
    ED3.tool='select';
    if(x1-x0<1||z1-z0<1){ ed3Msg('Too small. A room needs at least 1 x 1 metre.'); ed3Panel(); return; }
    L.rooms.push({id:'r'+((Date.now()%100000)|0),lvl:c.lvl,x0:+x0.toFixed(2),x1:+x1.toFixed(2),z0:+z0.toFixed(2),z1:+z1.toFixed(2),n:'New room',floor:'floor_wood',wall:'wp_damask',surf:'wood'});
    ed3Apply('Room added on '+(ED3_LVN[c.lvl]||c.lvl)+'.');
    return;
  }
  if(tool==='door'||tool==='open'||tool==='window'){
    if(!h){ ed3Msg('Click on a wall.'); return; }
    const p=h.point, lvl=ed3LvlAt(p.y), w=ed3NearestWall(p,lvl);
    if(!w){ ed3Msg('That is not a wall. Click the side of a wall.'); return; }
    const c=+(w.ax==='x'?p.x:p.z).toFixed(2);
    let op;
    if(tool==='door') op={k:'door',ax:w.ax,line:w.line,lvl,c,w:1.2,h:2.2,lock:[],plank:false,swing:1,name:'Door'};
    else if(tool==='window') op={k:'open',ax:w.ax,line:w.line,lvl,c,w:1.2,h:1.1};
    else op={k:'open',ax:w.ax,line:w.line,lvl,c,w:1.2,h:2.2};
    L.openings.push(op);
    ED3.tool='select'; ED3.sel={t:'door',o:op,lvl};
    ed3Apply(tool==='door'?'Door added.':(tool==='window'?'Window added.':'Opening added.'));
    return;
  }
  if(tool==='piece'){
    const fp=ed3FloorPoint(nx,ny);
    const p=fp||(h?h.point:null); if(!p){ ed3Msg('Click the floor to place it.'); return; }
    const lvl=fp?fp.lvl:ed3LvlAt(p.y);
    const a=[edSnap(p.x),edSnap(p.z),LV[lvl]].concat((ED_ARGS[ED3.piece]||[]).slice());
    L.props.push({k:ED3.piece,a});
    ed3Apply((ED3_NAMES[ED3.piece]||ED3.piece)+' added.');
    return;
  }
  if(tool==='move'){
    const s=ED3.sel;
    if(!s||!h){ ed3Msg('Click where it should go.'); return; }
    const p=h.point, lvl=ed3LvlAt(p.y);
    if(s.t==='prop') edSetPos(s.o,edSnap(p.x),edSnap(p.z),lvl);
    else if(s.t==='room'){ const r=s.o,w=r.x1-r.x0,d=r.z1-r.z0; const cx=edSnap(p.x),cz=edSnap(p.z);
      r.x0=+(cx-w/2).toFixed(2); r.x1=+(cx+w/2).toFixed(2); r.z0=+(cz-d/2).toFixed(2); r.z1=+(cz+d/2).toFixed(2); s.lvl=lvl; }
    else if(s.t==='door'){ s.o.c=+(s.o.ax==='x'?p.x:p.z).toFixed(2); }
    ED3.tool='select'; ed3Apply('Moved.');
    return;
  }
  const sel=h?ed3Classify(h):null;
  ED3.sel=sel; ed3ShowSel(); ed3Panel();
  if(!sel) ed3Msg('Nothing there. Click a wall, a door, furniture or a floor.');
  else ed3Msg('Selected. Use the buttons below, or R to turn and X to delete.');
}
function ed3Cam(dt){
  const c=ED3.cam,k=ED3.keys;
  const sp=((k.ShiftLeft||k.ShiftRight)?15:6.5)*Math.min(dt,0.05);
  const cp=Math.cos(c.pitch);
  const fx=-Math.sin(c.yaw)*cp, fy=Math.sin(c.pitch), fz=-Math.cos(c.yaw)*cp;
  const rx=Math.cos(c.yaw), rz=-Math.sin(c.yaw);
  let mx=0,my=0,mz=0;
  if(k.KeyW||k.ArrowUp){ mx+=fx;my+=fy;mz+=fz; } if(k.KeyS||k.ArrowDown){ mx-=fx;my-=fy;mz-=fz; }
  if(k.KeyD){ mx+=rx;mz+=rz; } if(k.KeyA){ mx-=rx;mz-=rz; }
  if(k.KeyE||k.Space){ my+=1; } if(k.KeyQ){ my-=1; }
  const len=Math.hypot(mx,my,mz);
  if(len>0.0001){ c.x+=mx/len*sp; c.y+=my/len*sp; c.z+=mz/len*sp; }
  c.x=clamp(c.x,-16,32); c.z=clamp(c.z,-14,34); c.y=clamp(c.y,-9.5,11);
  camera.position.set(c.x,c.y,c.z); camera.rotation.set(c.pitch,c.yaw,0,'YXZ');
  camera.updateMatrixWorld(true); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  if(ED3.lamp) ED3.lamp.position.set(c.x,c.y+0.4,c.z);
  if(ED3.grab&&renderer&&renderer.shadowMap){ const k=c.x.toFixed(2)+','+c.y.toFixed(2)+','+c.z.toFixed(2)+','+c.yaw.toFixed(3)+','+c.pitch.toFixed(3);
    if(k!==ED3.camKey){ ED3.camKey=k; renderer.shadowMap.needsUpdate=true; } }
  player.x=c.x; player.y=c.y-1.6; player.z=c.z;
  if(flash) flash.intensity=0;
}
let ed3RAF=0, ed3Last=0, ed3Frames=0;
function ed3Loop(){
  if(!ED3.on){ ed3RAF=0; return; }
  ed3RAF=requestAnimationFrame(ed3Loop);
  const now=performance.now(); const dt=ed3Last?Math.min((now-ed3Last)/1000,0.05):0.016; ed3Last=now;
  ed3Frames++; ed3Cam(dt);
}
function ed3StartLoop(){ if(ed3RAF) return; ed3Last=0; ed3RAF=requestAnimationFrame(ed3Loop); }
function ed3UI(){
  if($('ed3wrap')) return;
  const st=document.createElement('style');
  st.textContent='#ed3wrap{position:absolute;inset:0;z-index:100001;display:none;font-family:Georgia,serif;color:#f0e8d8}'+
  '#ed3wrap .e3p{position:absolute;background:rgba(14,13,16,.9);border:1px solid #4a4438;border-radius:10px;padding:8px 10px;box-shadow:0 6px 24px rgba(0,0,0,.5)}'+
  '#e3top{top:10px;left:50%;transform:translateX(-50%);display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:96%}'+
  '#e3top b{font-size:13px;letter-spacing:.14em;color:#e8c87a;margin-right:4px}'+
  '#e3pal{top:64px;left:10px;width:172px;max-height:70%;overflow:auto}'+
  '#e3pal .h{font-size:11px;letter-spacing:.12em;color:#9a927e;margin:6px 0 4px}'+
  '#ed3wrap button{font-family:inherit;font-size:13px;background:#26232a;color:#f0e8d8;border:1px solid #5a5142;border-radius:7px;padding:6px 9px;cursor:pointer}'+
  '#ed3wrap button:hover{background:#3a3440;border-color:#c8a85a}'+
  '#ed3wrap button.on{background:#8a6a20;border-color:#e8c87a}'+
  '#e3pal button{display:block;width:100%;text-align:left;margin:3px 0}'+
  '#e3bot{bottom:12px;left:50%;transform:translateX(-50%);min-width:420px;max-width:94%;text-align:center}'+
  '#e3sel{font-size:15px;color:#f5edd8;margin-bottom:6px}'+
  '#e3acts{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}'+
  '#e3msg{position:absolute;bottom:96px;left:50%;transform:translateX(-50%);font-size:14px;color:#e8d8a8;text-shadow:0 2px 6px #000;text-align:center;max-width:80%}'+
  '#e3hint{position:absolute;bottom:12px;left:10px;font-size:12px;color:#cfc6b2;background:rgba(14,13,16,.82);border:1px solid #4a4438;border-radius:10px;padding:8px 10px;line-height:1.55;max-width:190px}'+
  '#e3count{position:absolute;top:10px;right:10px;font-size:12px;color:#b8ae9a;text-shadow:0 2px 5px #000}'+
  '#e3cross{position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;pointer-events:none}'+
  '#e3cross:before,#e3cross:after{content:"";position:absolute;background:rgba(255,220,120,.8)}'+
  '#e3cross:before{left:6px;top:0;width:2px;height:14px}#e3cross:after{top:6px;left:0;height:2px;width:14px}'+
  '#ed3wrap .e3p,#e3msg,#e3hint,#e3count{pointer-events:auto}';
  document.head.appendChild(st);
  const w=document.createElement('div'); w.id='ed3wrap';
  const pal=ED_PAL.map(k=>'<button data-piece="'+k+'">'+(ED3_NAMES[k]||k)+'</button>').join('');
  w.innerHTML='<div id="e3hint">Fly: W A S D<br>Up / down: E Q<br>Look: drag the mouse<br>Fast: hold Shift</div>'+
   '<div id="e3count"></div>'+
   '<div class="e3p" id="e3top"><b>BUILD MODE</b>'+
    '<button data-a="check">Check</button><button data-a="test">Test map</button><button data-a="save">Save</button>'+
    '<button data-a="export">Export</button><button data-a="exporttxt">Export .txt</button><button data-a="import">Import</button><button data-a="preset">Start over</button>'+
    '<button data-a="plan2d">2D plan</button><button data-a="exit">Exit</button></div>'+
   '<div class="e3p" id="e3pal"><div class="h">ADD</div>'+
    '<button data-p="room">+ Room</button><button data-p="door">+ Door</button><button data-p="open">+ Opening</button><button data-p="window">+ Window</button>'+
    '<div class="h">FURNITURE</div><div id="e3pieces">'+pal+'</div></div>'+
   '<div class="e3p" id="e3bot"><div id="e3sel"></div><div id="e3acts"></div></div>'+
   '<div id="e3msg"></div><div id="e3cross"></div>';
  ($('groot')||document.body).appendChild(w);
  w.addEventListener('mousedown',e=>{ if(e.target.closest('.e3p')||e.target.id==='e3msg') return; if(e.button!==0) return;
    const gnx=(e.clientX/innerWidth)*2-1, gny=-(e.clientY/innerHeight)*2+1;
    const ah=ed3ArrowHit(gnx,gny);
    if(ah){ ED3.grab=ed3BeginGrab(ah.axis,gnx,gny); if(ED3.grab){ ed3Msg('Drag to slide along '+ah.axis.toUpperCase()+'. Release to drop.'); e.preventDefault(); return; } }
    ED3.drag={x:e.clientX,y:e.clientY}; ED3.moved=0; e.preventDefault(); });
  addEventListener('mousemove',e=>{ if(!ED3.on) return;
    if(ED3.grab){ ed3DragMove((e.clientX/innerWidth)*2-1,-(e.clientY/innerHeight)*2+1); return; }
    if(!ED3.drag) return; const dx=e.clientX-ED3.drag.x, dy=e.clientY-ED3.drag.y;
    ED3.drag.x=e.clientX; ED3.drag.y=e.clientY; ED3.moved+=Math.abs(dx)+Math.abs(dy);
    ED3.cam.yaw-=dx*0.0032; ED3.cam.pitch=clamp(ED3.cam.pitch-dy*0.0032,-1.45,1.45); });
  addEventListener('mouseup',e=>{ if(!ED3.on) return;
    if(ED3.grab){ ed3EndGrab(); return; }
    if(!ED3.drag) return; const moved=ED3.moved; ED3.drag=null;
    if(moved<7&&e.button===0&&!e.target.closest('.e3p')){ const nx=(e.clientX/innerWidth)*2-1, ny=-(e.clientY/innerHeight)*2+1; ed3Click(nx,ny); } });
  w.addEventListener('wheel',e=>{ if(!ED3.on) return; e.preventDefault(); const s=(e.deltaY>0?-1:1)*0.8;
    ED3.cam.x+=-Math.sin(ED3.cam.yaw)*Math.cos(ED3.cam.pitch)*s; ED3.cam.y+=Math.sin(ED3.cam.pitch)*s; ED3.cam.z+=-Math.cos(ED3.cam.yaw)*Math.cos(ED3.cam.pitch)*s; },{passive:false});
  w.addEventListener('contextmenu',e=>e.preventDefault());
  w.addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b) return;
    if(b.dataset.a) ed3Bar(b.dataset.a);
    else if(b.dataset.p){ ED3.tool=b.dataset.p; ED3.corner=null;
      const t={room:'Click two corners on the floor to make a room.',door:'Click a wall to put a door in it.',open:'Click a wall to cut an opening.',window:'Click a wall to put a window in it.'}[b.dataset.p];
      ed3Msg(t||''); ed3Panel(); ed3Mark(); }
    else if(b.dataset.piece){ ED3.tool='piece'; ED3.piece=b.dataset.piece; ED3.corner=null;
      ed3Msg('Click the floor to place a '+(ED3_NAMES[ED3.piece]||ED3.piece)+'.'); ed3Mark(); }
  });
}
function ed3Mark(){
  const w=$('ed3wrap'); if(!w) return;
  for(const b of w.querySelectorAll('[data-p]')) b.classList.toggle('on',ED3.tool===b.dataset.p);
  for(const b of w.querySelectorAll('[data-piece]')) b.classList.toggle('on',ED3.tool==='piece'&&ED3.piece===b.dataset.piece);
}
function ed3Bar(a){
  const L=ED3.L;
  if(a==='check'){ ed3Check(); return; }
  if(a==='test'){ if(!edSave()) return; const u=new URL(location.href); u.searchParams.set('map','1'); u.searchParams.set('nolock','1'); location.href=u.href; return; }
  if(a==='save'){ ed3Msg(edSave()?('Saved in '+edSaveWhere()+'.'):'Could not save here. Use Export.'); return; }
  if(a==='export'){ edExport(false); return; }
  if(a==='exporttxt'){ edExport(true); return; }
  if(a==='import'){ edImport(); return; }
  if(a==='preset'){ ED3.L=edNewLayout(); ED.L=ED3.L; ED3.sel=null; ED3.tool='select'; ed3Apply('Back to the original house.'); return; }
  if(a==='plan2d'){ ED3.on=false; $('ed3wrap').style.display='none'; openEditor(); return; }
  if(a==='exit'){ ED3.on=false; $('ed3wrap').style.display='none'; location.reload(); return; }
  if(a==='move'){ ED3.tool='move'; ed3Msg('Click where it should go.'); return; }
  if(a==='turn'){ ed3Turn(); return; }
  if(a==='del'){ ed3Delete(); return; }
  if(a==='lock'){ const s=ED3.sel; if(s&&s.t==='door'){ s.o.lock=(s.o.lock&&s.o.lock.length)?[]:['silver']; ed3Apply(s.o.lock.length?'Locked with the padlock key.':'Unlocked.'); } return; }
  if(a==='door'||a==='open'||a==='window'){ ED3.tool=a; ed3Msg('Click the wall where it should go.'); return; }
}
function edSaveWhere(){ try{ localStorage.setItem('granny_probe','1'); localStorage.removeItem('granny_probe'); return 'browser storage'; }catch(e){ return 'this tab'; } }
function openED3(){
  if(typeof MOBILE!=='undefined'&&MOBILE){ return; }
  if(!started){ ED3BOOT=true; startGame(); return; }
  ed3UI();
  ED3.L=edLoad(); ED.L=ED3.L;
  if(!ED3.ghost){ const g=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1,1,1)),new THREE.LineBasicMaterial({color:0xffd34d,transparent:true,opacity:0.95,depthTest:false})); g.renderOrder=999; g.visible=false;
    const fill=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial({color:0xffd34d,transparent:true,opacity:0.22,depthWrite:false,depthTest:false})); fill.renderOrder=998; fill.name='fill'; fill.visible=false; g.add(fill);
    ED3.ghost=g; }
  if(!ED3.lamp){ ED3.lamp=new THREE.PointLight(0xfff0d8,9,26,1.6); }
  ED3.on=true; G.paused=true; ED3.tool='select'; ED3.sel=null; ED3.corner=null;
  $('menu').style.display='none'; $('hud').style.display='none'; $('pause').style.display='none';
  const sp=ED3.L.spawn||{x:12.3,z:2.6,lvl:'U'};
  const sr=edRoomAt(ED3.L,sp.x,sp.z,sp.lvl)||null;
  if(sr){ ED3.cam.x=(sr.x0+sr.x1)/2; ED3.cam.z=(sr.z0+sr.z1)/2; }
  else { ED3.cam.x=sp.x; ED3.cam.z=sp.z; }
  ED3.cam.y=(LV[sp.lvl]||0)+1.6; ED3.cam.yaw=Math.PI/2; ED3.cam.pitch=-0.06;
  ed3Build(); $('ed3wrap').style.display='block'; ed3StartLoop();
  ed3Panel(); ed3Mark(); ed3ShowSel();
  ed3Apply('This is your house. Fly with W A S D, drag the mouse to look, click anything to change it.');
  try{ document.exitPointerLock&&document.exitPointerLock(); }catch(e){}
  if(AC){ try{ AC.suspend(); }catch(e){} }
}
window.openED3=openED3; window.ED3=ED3;
window.ed3Click=ed3Click; window.ed3Turn=ed3Turn; window.ed3Delete=ed3Delete; window.ed3Apply=ed3Apply;
window.ed3Check=ed3Check; window.ed3Bar=ed3Bar; window.ed3Build=ed3Build; window.ed3Panel=ed3Panel;
window.ed3FrameCount=()=>ed3Frames;
window.ed3ToScreen=(x,y,z)=>{ camera.updateMatrixWorld(true); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); const v=new THREE.Vector3(x,y,z).project(camera); return [(v.x*0.5+0.5)*innerWidth,(-v.y*0.5+0.5)*innerHeight]; };
window.ed3ArrowPts=()=>{ const p=ed3Pivot(); if(!p) return null; return {p:[p.x,p.y,p.z],vis:ED3.arrows?ED3.arrows.visible:false}; };
window.ed3ArrowTip=(ax)=>{ const p=ed3Pivot(); if(!p) return null; const q=p.clone(); if(ax==='x') q.x+=1.2; else if(ax==='y') q.y+=1.2; else q.z+=1.2; return q.toArray(); };
window.ed3Step=(dt)=>{ ed3Cam(dt||0.016); try{ renderer.render(scene,camera); }catch(e){} return 1; }; window.ed3Cam=ed3Cam;
window.ed3HitTest=(nx,ny)=>{ const h=ed3Hit(nx,ny); if(!h) return 'no hit'; return JSON.stringify({d:+h.distance.toFixed(2),p:[+h.point.x.toFixed(2),+h.point.y.toFixed(2),+h.point.z.toFixed(2)],n:h.face?[+h.face.normal.x.toFixed(2),+h.face.normal.y.toFixed(2),+h.face.normal.z.toFixed(2)]:null,cls:(()=>{const c=ed3Classify(h); return c?c.t+' '+(c.o.k||c.o.id||''):'null';})()}); };
window.ed3Screen=(x,y,z)=>{ const v=new THREE.Vector3(x,y,z).project(camera); return [v.x,v.y]; };
window.ed3Look=(x,y,z)=>{ const dx=x-ED3.cam.x, dy=y-ED3.cam.y, dz=z-ED3.cam.z; const L=Math.hypot(dx,dy,dz);
  ED3.cam.yaw=Math.atan2(-dx,-dz); ED3.cam.pitch=Math.asin(clamp(dy/L,-1,1)); };
addEventListener('keydown',e=>{
  if(!ED3.on) return;
  ED3.keys[e.code]=true;
  if(e.code==='Escape'){ e.preventDefault(); ed3Bar('exit'); return; }
  if(e.code==='KeyR'){ e.preventDefault(); ed3Turn(); return; }
  if(e.code==='KeyX'||e.code==='Delete'){ e.preventDefault(); ed3Delete(); return; }
  if(e.code==='KeyC'){ e.preventDefault(); ed3Check(); return; }
  if(e.code==='KeyT'){ e.preventDefault(); ed3Bar('test'); return; }
  if(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','Space','ArrowUp','ArrowDown'].indexOf(e.code)>=0) e.preventDefault();
},{capture:true});
addEventListener('keyup',e=>{ if(ED3.on) ED3.keys[e.code]=false; },{capture:true});

// ===================== Build mode 3D: drag arrows =====================
const ED3_AX=[['x',0xff5555],['y',0x55ee55],['z',0x5599ff]];
function ed3MakeArrows(){
  const g=new THREE.Group(); g.visible=false;
  for(const pair of ED3_AX){
    const ax=pair[0], mat=new THREE.MeshBasicMaterial({color:pair[1],depthTest:false,transparent:true,opacity:0.97});
    const part=new THREE.Group();
    const shaft=new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,1.0,8),mat); shaft.position.y=0.5;
    const head=new THREE.Mesh(new THREE.ConeGeometry(0.115,0.3,10),mat); head.position.y=1.15;
    part.add(shaft); part.add(head);
    if(ax==='x') part.rotation.z=-Math.PI/2;
    if(ax==='z') part.rotation.x=Math.PI/2;
    part.userData.axis=ax; part.renderOrder=997;
    part.traverse(o=>{ o.userData.axis=ax; o.renderOrder=997; });
    g.add(part);
  }
  g.userData.dyn=true;
  return g;
}
function ed3Pivot(){
  const s=ED3.sel; if(!s) return null;
  const y0=LV[s.lvl]||0;
  if(s.t==='prop'){ const I=edIx(s.o.k); return new THREE.Vector3(+s.o.a[I.x]||0,(+s.o.a[I.y]||0)+0.9,+s.o.a[I.z]||0); }
  if(s.t==='door'){ const o=s.o; return new THREE.Vector3(o.ax==='z'?o.line:o.c,y0+((o.h||2.2)/2),o.ax==='z'?o.c:o.line); }
  if(s.t==='room'){ const r=s.o; return new THREE.Vector3((r.x0+r.x1)/2,y0+0.14,(r.z0+r.z1)/2); }
  return null;
}
function ed3ShowArrows(){
  const p=ed3Pivot();
  if(!p){ if(ED3.arrows) ED3.arrows.visible=false; return; }
  if(!ED3.arrows){ ED3.arrows=ed3MakeArrows(); }
  if(scene.children.indexOf(ED3.arrows)<0) scene.add(ED3.arrows);
  ED3.arrows.visible=true; ED3.arrows.position.copy(p);
  const s=ED3.sel, ga=ED3.grab?ED3.grab.axis:null;
  for(const ch of ED3.arrows.children){
    let on=true;
    if(s.t==='door') on=(ch.userData.axis===(s.o.ax==='x'?'x':'z'));
    if(s.t==='room') on=(ch.userData.axis!=='y');
    if(s.t==='wall') on=false;
    ch.visible=on;
    const hot=(on&&ga===ch.userData.axis);
    ch.scale.setScalar(hot?1.25:1);
    ch.traverse(o=>{ const m=o.material; if(!m||!m.color) return;
      if(o.userData._bc===undefined) o.userData._bc=m.color.getHex();
      m.color.setHex(hot?0xffe066:o.userData._bc); });
  }
  ED3.arrows.updateMatrixWorld(true);
}
function ed3ArrowHit(nx,ny){
  if(!ED3.arrows||!ED3.arrows.visible) return null;
  _ed3ray.setFromCamera(_ed3v2.set(nx,ny),camera);
  let hits=[]; try{ hits=_ed3ray.intersectObjects(ED3.arrows.children,true); }catch(e){ return null; }
  for(const h of hits){ let o=h.object; while(o&&!o.userData.axis) o=o.parent; if(o&&o.userData.axis) return {axis:o.userData.axis,dist:h.distance}; }
  return null;
}
const _ed3pl=new THREE.Plane(), _ed3pt=new THREE.Vector3();
function ed3RayPoint(nx,ny,axis,pivot){
  _ed3ray.setFromCamera(_ed3v2.set(nx,ny),camera);
  const f=new THREE.Vector3(); camera.getWorldDirection(f);
  if(axis==='y'){ f.y=0; if(f.lengthSq()<0.0001) f.set(0,0,1); f.normalize(); _ed3pl.setFromNormalAndCoplanarPoint(f,pivot); }
  else { const n=new THREE.Vector3(f.x,f.y,f.z); if(axis==='x') n.x=0; else n.z=0;
    if(n.lengthSq()<0.0004) n.set(0,1,0); n.normalize(); _ed3pl.setFromNormalAndCoplanarPoint(n,pivot); }
  const r=_ed3ray.ray.intersectPlane(_ed3pl,_ed3pt);
  return r?_ed3pt.clone():null;
}
const _ed3pv=new THREE.Vector3();
function ed3ProjPx(x,y,z){
  _ed3pv.set(x,y,z).project(camera);
  return [(_ed3pv.x*0.5+0.5)*innerWidth,(-_ed3pv.y*0.5+0.5)*innerHeight];
}
function ed3BeginGrab(axis,nx,ny){
  const s=ED3.sel, p=ed3Pivot(); if(!s||!p) return null;
  const dir=axis==='x'?[1,0,0]:(axis==='y'?[0,1,0]:[0,0,1]);
  const a0=ed3ProjPx(p.x,p.y,p.z), a1=ed3ProjPx(p.x+dir[0],p.y+dir[1],p.z+dir[2]);
  let ux=a1[0]-a0[0], uy=a1[1]-a0[1], L=Math.hypot(ux,uy);
  if(L<1e-3){ ux=0; uy=-1; L=1; }
  const perM=Math.max(L,28);
  const g={axis,pivot:p.clone(),ux:ux/L,uy:uy/L,perM,s0:[(nx+1)*0.5*innerWidth,(-ny+1)*0.5*innerHeight],t0:performance.now(),last:0};
  if(s.t==='prop'){ const I=edIx(s.o.k); g.idx=(axis==='x')?I.x:(axis==='y'?I.y:I.z); g.v0=+s.o.a[g.idx]||0; }
  else if(s.t==='door'){ g.v0=+s.o.c||0; }
  else if(s.t==='room'){ g.v0=(axis==='x')?s.o.x0:s.o.z0; g.w=s.o.x1-s.o.x0; g.d=s.o.z1-s.o.z0; }
  g.v=g.v0;
  // the house does not change while the arrow is held, so the shadow map can be reused
  try{ if(renderer&&renderer.shadowMap){ renderer.shadowMap.autoUpdate=false; ED3.camKey=ED3.cam.x+','+ED3.cam.y+','+ED3.cam.z+','+ED3.cam.yaw+','+ED3.cam.pitch; } }catch(e){}
  return g;
}
function ed3DragMove(nx,ny){
  const g=ED3.grab; if(!g) return;
  const s=ED3.sel; if(!s) return;
  const px=(nx+1)*0.5*innerWidth, py=(-ny+1)*0.5*innerHeight;
  const delta=((px-g.s0[0])*g.ux+(py-g.s0[1])*g.uy)/g.perM;
  let v=edSnap(g.v0+delta);
  if(s.t==='prop'&&g.axis==='y'){ const fy=LV[s.lvl]||0; v=Math.min(fy+2.0,Math.max(fy,v)); }
  if(v===g.v) return; // snapped cell unchanged: nothing to redraw
  g.v=v;
  if(s.t==='prop'){ s.o.a[g.idx]=+v.toFixed(2); }
  else if(s.t==='door'){ s.o.c=+v.toFixed(2); }
  else if(s.t==='room'){ if(g.axis==='x'){ s.o.x0=+v.toFixed(2); s.o.x1=+(v+g.w).toFixed(2); } else { s.o.z0=+v.toFixed(2); s.o.z1=+(v+g.d).toFixed(2); } }
  ed3ShowSel(); // ghost box + arrows follow the pointer; the house is NOT rebuilt here
}
function ed3EndGrab(){
  const g=ED3.grab; ED3.grab=null;
  try{ if(renderer&&renderer.shadowMap){ renderer.shadowMap.autoUpdate=true; renderer.shadowMap.needsUpdate=true; } }catch(e){}
  const s=ED3.sel; if(!s){ return; }
  if(g&&g.v===g.v0){ ed3ShowSel(); ed3Msg('Dropped where it was.'); return; }
  const nm=ED3_NAMES[s.o.k]||(s.t==='room'?'Room':'Door');
  ed3Apply(s.t==='door'?'Door moved along its wall.':(s.t==='room'?'Room moved.':nm+' moved.'));
}
