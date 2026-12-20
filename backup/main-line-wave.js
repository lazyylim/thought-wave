// =====================================================================
//  생각이 파도치는 형상 — 메인 코드
//  3D 툴(블렌더, C4D 등)의 원리를 Three.js 코드로 직접 구현한다.
//  각 구역 제목 옆 [원리: ...] 표시가 발표 때 설명할 3D 프로그램 개념이다.
// =====================================================================
import * as THREE from 'three';
// ---------- 심플렉스 노이즈 (3D) ----------
// [원리: 노드 — 노이즈 텍스처 노드]
// 3D 툴의 'Noise Texture' 노드와 같은 역할. 공간 좌표(x,y,z)를 넣으면
// -1~1 사이의 부드러운 무작위 값이 나온다. 주름, 흔들림, 난류에 모두 쓰인다.
const G=[1,1,0,-1,1,0,1,-1,0,-1,-1,0,1,0,1,-1,0,1,1,0,-1,-1,0,-1,0,1,1,0,-1,1,0,1,-1,0,-1,-1];
const perm=new Uint8Array(512);{const p=[...Array(256).keys()];let s=11;const r=()=>(s=s*16807%2147483647)/2147483647;for(let i=255;i>0;i--){const j=Math.floor(r()*(i+1));[p[i],p[j]]=[p[j],p[i]]}for(let i=0;i<512;i++)perm[i]=p[i&255]}
function cr(gi,x,y,z){let t=.6-x*x-y*y-z*z;if(t<0)return 0;t*=t;const g=gi*3;return t*t*(G[g]*x+G[g+1]*y+G[g+2]*z)}
function noise(x,y,z){
  const s=(x+y+z)/3,i=Math.floor(x+s),j=Math.floor(y+s),k=Math.floor(z+s),t=(i+j+k)/6;
  const x0=x-i+t,y0=y-j+t,z0=z-k+t;let i1,j1,k1,i2,j2,k2;
  if(x0>=y0){if(y0>=z0){i1=1;j1=0;k1=0;i2=1;j2=1;k2=0}else if(x0>=z0){i1=1;j1=0;k1=0;i2=1;j2=0;k2=1}else{i1=0;j1=0;k1=1;i2=1;j2=0;k2=1}}
  else{if(y0<z0){i1=0;j1=0;k1=1;i2=0;j2=1;k2=1}else if(x0<z0){i1=0;j1=1;k1=0;i2=0;j2=1;k2=1}else{i1=0;j1=1;k1=0;i2=1;j2=1;k2=0}}
  const ii=i&255,jj=j&255,kk=k&255;
  return 32*(cr(perm[ii+perm[jj+perm[kk]]]%12,x0,y0,z0)
   +cr(perm[ii+i1+perm[jj+j1+perm[kk+k1]]]%12,x0-i1+1/6,y0-j1+1/6,z0-k1+1/6)
   +cr(perm[ii+i2+perm[jj+j2+perm[kk+k2]]]%12,x0-i2+1/3,y0-j2+1/3,z0-k2+1/3)
   +cr(perm[ii+1+perm[jj+1+perm[kk+1]]]%12,x0-.5,y0-.5,z0-.5));
}
const ss=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)};
const lerp=(a,b,t)=>a+(b-a)*t;

// ---------- 장면 · 카메라 ----------
// [원리: 카메라와 시점 / 렌더링]
// Scene = 3D 툴의 장면(아웃라이너), Camera = 원근 카메라(화각 32°, 망원 느낌),
// Renderer = 렌더 엔진. Fog(안개)는 멀어질수록 흰 배경에 녹아들게 한다.
// world 그룹은 모든 오브젝트의 부모(Empty/Null 오브젝트) — 이걸 돌리면 전체가 돈다.
const canvas=document.getElementById('c');
const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.setClearColor(0xffffff,1);
const scene=new THREE.Scene();
scene.fog=new THREE.Fog(0xffffff,7,15);
const camera=new THREE.PerspectiveCamera(32,1,.1,60);
const world=new THREE.Group();scene.add(world);
const BASE_RX=.1,BASE_RY=-.42;

// ---------- 메쉬: 선(슬라이스) × 샘플 ----------
// [원리: 점·선·면 메쉬]
// 점(vertex) = NS개 슬라이스 × 슬라이스당 NV개 샘플.
// 선(edge)   = 같은 슬라이스 안에서 이웃한 점끼리 잇는 인덱스 목록(vIdx).
// 면은 만들지 않고 선만 그려서 '펜 드로잉' 느낌을 낸다.
// 같은 점 배열을 다른 순서로 이으면(hIdx) 가로선이 생겨 와이어프레임이 된다.
const NS=innerWidth<700?100:150, NV=170, ZH=1.5;
const N=NS*NV;
const pos=new Float32Array(N*3), col=new Float32Array(N*3), ang=new Float32Array(N), env=new Float32Array(NS);
const geo=new THREE.BufferGeometry();
const pAttr=new THREE.BufferAttribute(pos,3).setUsage(THREE.DynamicDrawUsage);
const cAttr=new THREE.BufferAttribute(col,3).setUsage(THREE.DynamicDrawUsage);
geo.setAttribute('position',pAttr);geo.setAttribute('color',cAttr);
const vIdx=[];for(let j=0;j<NS;j++)for(let i=0;i<NV-1;i++)vIdx.push(j*NV+i,j*NV+i+1);
geo.setIndex(vIdx);
const lines=new THREE.LineSegments(geo,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.92}));
lines.frustumCulled=false;world.add(lines);
// 와이어(가로선) — 같은 점을 다른 순서로 잇기
const geo2=new THREE.BufferGeometry();geo2.setAttribute('position',pAttr);geo2.setAttribute('color',cAttr);
const hIdx=[];for(let i=4;i<NV;i+=7)for(let j=0;j<NS-1;j++)hIdx.push(j*NV+i,(j+1)*NV+i);
geo2.setIndex(hIdx);
const wire=new THREE.LineSegments(geo2,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.45}));
wire.frustumCulled=false;wire.visible=false;world.add(wire);

// ---------- 키프레임 (위상, 높이, 말림) ----------
// [원리: 키프레임과 보간]
// KEYS의 각 줄 = [시간(0~1), 파도 높이, 꼭대기 말림 정도].
// 키 사이는 smoothstep(이즈 인/아웃 곡선)으로 보간한다 — 그래프 에디터의 베지어 곡선과 같은 효과.
// 9초 주기: 잔잔 → 솟음 → 부서짐 → 물러남 → (처음으로 반복)
const KEYS=[[0,.80,.25],[.32,.92,.55],[.58,1.06,1.0],[.72,1.0,1.12],[1,.80,.25]];
const PERIOD=9;
function keyAt(p){for(let k=0;k<KEYS.length-1;k++){const a=KEYS[k],b=KEYS[k+1];if(p<=b[0]){const t=ss(0,1,(p-a[0])/(b[0]-a[0]));return[lerp(a[1],b[1],t),lerp(a[2],b[2],t)]}}return[KEYS[0][1],KEYS[0][2]]}
const bar=document.getElementById('bar');
bar.innerHTML=KEYS.map(k=>`<i class="k" style="left:${k[0]*100}%"></i>`).join('')+'<i class="ph" id="ph"></i>';
const ph=document.getElementById('ph');

const INK=[.08,.10,.14];
// [원리: 모디파이어 스택]
// buildWave는 매 프레임 메쉬를 새로 계산한다. 위에서 아래 순서로 쌓인 모디파이어처럼:
//  1) 기본 형태: 단면 곡선을 '각도 적분'으로 그린다 (각도 th를 조금씩 꺾으며 한 걸음씩 전진)
//  2) 디스플레이스: 릿지 노이즈로 법선 방향으로 밀어 뇌 주름을 만든다
//  3) 정점 색: 아래는 먹색, 꼭대기로 갈수록 흰색 (버텍스 컬러)
function buildWave(t,H,C,fold,flowT){
  for(let j=0;j<NS;j++){
    const u=j/(NS-1), z=(u*2-1)*ZH;
    const e=Math.pow(Math.sin(Math.PI*u),.55); env[j]=e;
    const h=H*(.32+.68*e);
    const c=C*Math.pow(e,1.4)*(.85+.15*Math.sin(z*1.4+t*.5));
    const L=5.4*h, ds=L/(NV-1);
    let x=-2.0+(1-e)*1.1, y=-1.65;
    for(let i=0;i<NV;i++){
      const s=i/(NV-1);
      const th=.28+.85*ss(0,.5,s)-(1.4+2.3*c)*Math.pow(ss(.5,1,s),1.4);
      const k=j*NV+i;
      if(i>0){x+=Math.cos(th)*ds;y+=Math.sin(th)*ds}
      ang[k]=th;
      // 뇌 주름: 릿지 노이즈를 법선 방향으로 밀어냄
      let r=1-Math.abs(noise(z*2.2,s*6-flowT,t*.04)); r*=r;
      const w=(.25+.75*ss(0,.25,s))*(1-.7*ss(.82,1,s));
      let d=fold*(r-.45)*w + .025*noise(z*5,s*13-flowT*2.2,7);
      const dz=fold*.45*noise(z*1.1+10,s*4-flowT*.8,3)*w;
      const nx=-Math.sin(th), ny=Math.cos(th);
      pos[k*3]=x+nx*d; pos[k*3+1]=y+ny*d; pos[k*3+2]=z+dz;
      // 색: 아래는 잉크, 꼭대기로 갈수록 하얗게
      let g=.62*Math.pow(ss(.25,.9,s),1.2)+.38*ss(.88,1,s)-.18*r*(1-.6*s);
      g=1-(1-Math.min(1,Math.max(0,g)))*(.25+.75*e);
      col[k*3]=lerp(INK[0],.97,g);col[k*3+1]=lerp(INK[1],.97,g);col[k*3+2]=lerp(INK[2],.975,g);
    }
  }
  pAttr.needsUpdate=true;cAttr.needsUpdate=true;
}

// ---------- 파티클 셰이더 ----------
// [원리: 노드(셰이더) / 렌더링]
// 3D 툴의 머티리얼 노드 트리를 GLSL 코드로 직접 쓴 것.
// aLife(0→1, 태어나서 죽을 때까지)를 입력으로 받아 색과 크기를 바꾼다:
// 거품은 회색 → 흰색으로 바뀌며 커지고, 결국 흰 배경과 같은 색이 되어 '사라진다'.
const uScale={value:1};
function pMat(a,b,mode){return new THREE.ShaderMaterial({transparent:true,depthWrite:false,
  uniforms:{uScale,uA:{value:new THREE.Color(...a)},uB:{value:new THREE.Color(...b)}},
  vertexShader:`attribute float aLife;attribute float aSize;varying float vL;uniform float uScale;
  void main(){vL=aLife;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;
  gl_PointSize=aLife>=1.?0.:aSize*${mode?'(1.+aLife*1.6)':'1.'}*uScale/-mv.z;}`,
  fragmentShader:`varying float vL;uniform vec3 uA;uniform vec3 uB;
  void main(){float d=length(gl_PointCoord-.5);if(d>.5)discard;
  float a=smoothstep(.5,.32,d);
  ${mode
   ?'vec3 c=mix(uA,uB,pow(vL,.55));float rim=smoothstep(.22,.42,d)*(1.-vL)*.55;c=mix(c,uA*.8,rim);gl_FragColor=vec4(c,a);'
   :'float f=smoothstep(0.,.15,vL)*(1.-smoothstep(.7,1.,vL));gl_FragColor=vec4(uA,a*f);'}}`})}
// [원리: 복제와 이펙터]
// pool = 파티클 n개를 미리 만들어 두고 돌려 쓰는 '복제기(클로너)'.
// 각 입자는 위치(P), 속도(V), 수명(Lf), 크기(Sz)를 가진다.
// 아래 루프의 노이즈 난류·중력·감쇠가 복제본 전체에 작용하는 '이펙터' 역할.
function pool(n,mat){
  const g=new THREE.BufferGeometry();
  const P=new Float32Array(n*3),Lf=new Float32Array(n).fill(1),Sz=new Float32Array(n);
  g.setAttribute('position',new THREE.BufferAttribute(P,3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aLife',new THREE.BufferAttribute(Lf,1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aSize',new THREE.BufferAttribute(Sz,1));
  const pts=new THREE.Points(g,mat);pts.frustumCulled=false;world.add(pts);
  return{n,g,P,Lf,Sz,V:new Float32Array(n*3),D:new Float32Array(n),pts,cur:0};
}
const foam=pool(7000,pMat([.22,.25,.31],[1,1,1],1));
const info=pool(1600,pMat(INK,INK,0));

function spawnFoam(burst){
  const f=foam,i=f.cur;f.cur=(f.cur+1)%f.n;
  let j=0;for(let a=0;a<5;a++){j=Math.floor(Math.random()*NS);if(Math.random()<env[j])break}
  const s=burst?.9+Math.random()*.1:.8+Math.random()*.2;
  const k=j*NV+Math.min(NV-1,Math.floor(s*(NV-1)));
  const th=ang[k],sp=(.5+Math.random()*.9)*(burst?1.5:1);
  f.P[i*3]=pos[k*3];f.P[i*3+1]=pos[k*3+1];f.P[i*3+2]=pos[k*3+2];
  const nUp=(Math.random()-.25)*(burst?1.1:.6);
  f.V[i*3]=Math.cos(th)*sp-Math.sin(th)*nUp+(Math.random()-.5)*.35;
  f.V[i*3+1]=Math.sin(th)*sp+Math.cos(th)*nUp+(Math.random()-.3)*.4;
  f.V[i*3+2]=(Math.random()-.5)*.5;
  f.Lf[i]=0;f.D[i]=1.4+Math.random()*2.4;f.Sz[i]=.02+Math.pow(Math.random(),3)*.09;
}
function basePoint(){
  const j=Math.floor(Math.random()*NS),k=j*NV+Math.floor(Math.random()*.22*(NV-1));
  return[pos[k*3],pos[k*3+1],pos[k*3+2]];
}
function spawnInfo(){
  const f=info,i=f.cur;f.cur=(f.cur+1)%f.n;
  const b=basePoint(),dir=[1,.42,(Math.random()-.5)*.5],tr=1.4+Math.random()*2.2,du=1.6+Math.random()*1.8;
  const m=Math.hypot(...dir);
  for(let a=0;a<3;a++){const v=dir[a]/m*tr;f.P[i*3+a]=b[a]-v;f.V[i*3+a]=v/du}
  f.Lf[i]=0;f.D[i]=du;f.Sz[i]=.012+Math.random()*.018;
}

// ---------- 단어 (입력되는 정보) ----------
// [원리: 텍스처 매핑 / 빌보드]
// 글자를 2D 캔버스에 그린 뒤 텍스처로 만들어 Sprite(항상 카메라를 바라보는 판)에 붙인다.
const WORDS=['마감 3일 전','이거 해볼까?','알림 12','읽다 만 책','레퍼런스','그때 그 말','내일 할 일','새 아이디어','왜?','색 조합','저장한 이미지','다시 보기','장보기','섬','냄새','답장해야 함','폰트 뭐지','좋아요 241','만약에','기억','배고프다','다음 주','레시피','스크롤','꿈','질문','메모 #48','빛','소음','그 노래','어제 본 영상','이건 어때'];
const tex={};
function wordTex(w){
  if(tex[w])return tex[w];
  const c=document.createElement('canvas'),x=c.getContext('2d'),fs=64;
  x.font=`500 ${fs}px "Noto Sans KR",sans-serif`;
  c.width=Math.ceil(x.measureText(w).width)+16;c.height=fs*1.4;
  x.font=`500 ${fs}px "Noto Sans KR",sans-serif`;x.fillStyle='#2a3039';x.textBaseline='middle';x.fillText(w,8,c.height/2);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  return tex[w]={t,a:c.width/c.height};
}
const sprites=[];
for(let i=0;i<28;i++){const m=new THREE.SpriteMaterial({transparent:true,depthWrite:false,opacity:0});const s=new THREE.Sprite(m);s.visible=false;world.add(s);sprites.push({s,life:1,dur:1,from:[0,0,0],to:[0,0,0],h:.15})}
function spawnWord(){
  const o=sprites.find(o=>o.life>=1);if(!o)return;
  const w=WORDS[Math.floor(Math.random()*WORDS.length)],T=wordTex(w);
  o.s.material.map=T.t;o.s.material.needsUpdate=true;
  o.h=.1+Math.random()*.05;o.s.scale.set(T.a*o.h,o.h,1);
  const b=basePoint(),tr=1.1+Math.random()*1.6;o.to=b;
  o.from=[b[0]-tr*.8,b[1]-tr*.15+Math.random()*.5,b[2]+(Math.random()-.5)*.8];
  o.dur=3+Math.random()*2.5;o.life=0;o.s.visible=true;
}

// ---------- 입력 · UI ----------
const $=id=>document.getElementById(id);
const M={fold:$('mFold'),flow:$('mFlow'),inp:$('mIn'),foam:$('mFoam'),wire:$('mWire'),orbit:$('mOrbit')};
let pressing=false,mx=0,my=0;
canvas.addEventListener('pointerdown',e=>{pressing=true;canvas.setPointerCapture(e.pointerId)});
addEventListener('pointerup',()=>pressing=false);
addEventListener('pointercancel',()=>pressing=false);
addEventListener('pointermove',e=>{mx=e.clientX/innerWidth*2-1;my=e.clientY/innerHeight*2-1});
const panel=$('panel'),tog=$('tog');
function setPanel(show){panel.classList.toggle('hide',!show);tog.style.display=show?'none':'block'}
tog.addEventListener('click',()=>setPanel(true));
addEventListener('keydown',e=>{
  if(e.key==='h'||e.key==='H'||e.key==='ㅗ')setPanel(panel.classList.contains('hide'));
  if(e.code==='Space'){pressing=true;e.preventDefault()}
});
addEventListener('keyup',e=>{if(e.code==='Space')pressing=false});
if(innerWidth<600)setPanel(false);

function resize(){
  const w=innerWidth,h=innerHeight,a=w/h;
  renderer.setSize(w,h,false);camera.aspect=a;
  const dist=9.4*Math.max(1,Math.pow(1.5/a,.9));
  camera.position.set(0,.25,dist);
  camera.lookAt(-.25,-.3,0);camera.updateProjectionMatrix();
  scene.fog.near=dist-1.2;scene.fog.far=dist+6.5;
  uScale.value=renderer.getDrawingBufferSize(new THREE.Vector2()).y/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)));
}
const ro=new ResizeObserver(resize);ro.observe(document.body);resize();

// ---------- 루프 ----------
// [원리: 시간과 움직임 / 렌더링]
// requestAnimationFrame = 타임라인 재생 버튼. 매 프레임:
//   시간 t 증가 → 키프레임 값 계산 → 메쉬 다시 계산 → 파티클 이동 → 카메라 시점 → 렌더
const slow=matchMedia('(prefers-reduced-motion: reduce)').matches?.35:1;
let t=0,flowT=0,surge=0,foldNow=1,last=performance.now(),acF=0,acI=0,acW=0;
function frame(now){
  const dt=Math.min(.05,(now-last)/1000)*slow;last=now;t+=dt;
  surge=lerp(surge,pressing?1:0,1-Math.exp(-dt*(pressing?2.2:1.2)));
  const p=(t%PERIOD)/PERIOD;ph.style.left=p*100+'%';
  let[H,C]=keyAt(p);H*=1+.16*surge;C*=1+.25*surge;
  foldNow=lerp(foldNow,M.fold.checked?1:0,1-Math.exp(-dt*3));
  if(M.flow.checked)flowT+=dt*(.32+.9*surge);
  buildWave(t,H,C,.34*foldNow*(1+.55*surge),flowT);
  wire.visible=M.wire.checked;

  // 거품: 부서지는 구간에 몰아서
  const brk=ss(.5,.62,p)*(1-ss(.78,.95,p));
  if(M.foam.checked){
    acF+=dt*(110+1300*brk+600*surge);
    while(acF>1){acF--;spawnFoam(Math.random()<brk*.7)}
  }
  const f=foam;
  for(let i=0;i<f.n;i++){if(f.Lf[i]>=1)continue;const o=i*3;
    const tb=noise(f.P[o]*1.3,f.P[o+1]*1.3,t*.3+i*.001);
    f.V[o]+=tb*.6*dt;f.V[o+1]+=(-.85+tb*.3)*dt;f.V[o+2]+=noise(f.P[o+2]*1.3,t*.3,i*.01)*.4*dt;
    const dr=1-.55*dt;f.V[o]*=dr;f.V[o+1]*=dr;f.V[o+2]*=dr;
    f.P[o]+=f.V[o]*dt;f.P[o+1]+=f.V[o+1]*dt;f.P[o+2]+=f.V[o+2]*dt;
    f.Lf[i]=Math.min(1,f.Lf[i]+dt/f.D[i]);}
  f.g.attributes.position.needsUpdate=true;f.g.attributes.aLife.needsUpdate=true;

  // 정보 입자 · 단어
  if(M.inp.checked){
    acI+=dt*(90+700*surge);while(acI>1){acI--;spawnInfo()}
    acW+=dt*(1.6+7*surge);while(acW>1){acW--;spawnWord()}
  }
  const q=info;
  for(let i=0;i<q.n;i++){if(q.Lf[i]>=1)continue;const o=i*3;
    const wob=noise(q.P[o]*2,q.P[o+1]*2,t*.5+i)*.25;
    q.P[o]+=q.V[o]*dt;q.P[o+1]+=(q.V[o+1]+wob)*dt;q.P[o+2]+=q.V[o+2]*dt;
    q.Lf[i]=Math.min(1,q.Lf[i]+dt/q.D[i]);}
  q.g.attributes.position.needsUpdate=true;q.g.attributes.aLife.needsUpdate=true;
  for(const o of sprites){if(o.life>=1){o.s.visible=false;continue}
    o.life=Math.min(1,o.life+dt/o.dur*(1+surge));const e=ss(0,1,o.life);
    o.s.position.set(lerp(o.from[0],o.to[0],e),lerp(o.from[1],o.to[1],e)+Math.sin(o.life*6+o.dur)*.05,lerp(o.from[2],o.to[2],e));
    o.s.material.opacity=ss(0,.15,o.life)*(1-ss(.62,1,o.life))*.9;
    const sc=1-.5*ss(.6,1,o.life);o.s.scale.set(o.s.material.map.image.width/o.s.material.map.image.height*o.h*sc,o.h*sc,1);}

  // 카메라 · 시점
  const orb=M.orbit.checked?Math.sin(t*.12)*.45:0;
  world.rotation.y=lerp(world.rotation.y,BASE_RY+orb+mx*.12,.04);
  world.rotation.x=lerp(world.rotation.x,BASE_RX+my*.06,.04);
  renderer.render(scene,camera);
  requestAnimationFrame(frame);
}
(document.fonts?document.fonts.load('500 64px "Noto Sans KR"').catch(()=>{}):Promise.resolve()).finally(()=>requestAnimationFrame(frame));
