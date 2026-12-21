// Original low-poly Bengaluru-inspired miniature, not a map or indication of danger.
import * as T from "/vendor/three/three.module.js";

export function createStreet(host) {
  if (!host) return null;
  const canvasProbe = document.createElement("canvas");
  const context = canvasProbe.getContext("webgl2", { alpha:true, antialias:true, powerPreference:"low-power" });
  if (!context) return null;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const fine = matchMedia("(pointer: fine)");
  let render;
  try { render = new T.WebGLRenderer({ canvas:canvasProbe, context, alpha:true, antialias:true, powerPreference:"low-power" }); }
  catch { return null; }
  render.setPixelRatio(Math.min(devicePixelRatio, 1.45));
  render.setClearColor(0, 0);
  render.toneMapping = T.ACESFilmicToneMapping;
  render.toneMappingExposure = 1.24;
  const scene = new T.Scene(), world = new T.Group();
  const camera = new T.OrthographicCamera(-8,8,8,-8,.1,90);
  camera.position.set(13.4,11.3,15.5); camera.lookAt(0,-.1,0);
  scene.add(world,new T.HemisphereLight(0xffeed1,0x567d78,2.3));
  for(const [color,intensity,x,y,z] of [[0xffbb73,3.8,-4,9,5],[0x8bd8de,1.8,4,6,-7]]) {
    const light = new T.DirectionalLight(color,intensity); light.position.set(x,y,z); scene.add(light);
  }
  const surfaces = new Map();
  const matte = (c) => {
    if (!surfaces.has(c)) surfaces.set(c,new T.MeshStandardMaterial({color:c,roughness:.84}));
    return surfaces.get(c);
  };
  const cube=new T.BoxGeometry(1,1,1);
  const trunk = new T.CylinderGeometry(.1,.16,1,6);
  const leaf = new T.IcosahedronGeometry(1,1);
  const bulb = new T.SphereGeometry(1,16,12);
  const lit = new T.MeshBasicMaterial({color:0xffc76a});
  const ivory = new T.MeshBasicMaterial({color:0xffebbe});
  const cream = new T.MeshBasicMaterial({color:0xffe29b});
  function mesh(geo,mat,x,y,z,sx=1,sy=1,sz=1) {
    const m=new T.Mesh(geo,mat); m.position.set(x,y,z); m.scale.set(sx,sy,sz); world.add(m); return m;
  }
  const box = (x,y,z,w,h,d,c) => mesh(cube,typeof c==="number"?matte(c):c,x,y,z,w,h,d);
  const pathPoints=[[-5.8,2.85],[-3.6,2.85],[-2.3,1.9],[-.5,1.9],[.5,.5],[2.2,.5],[3.35,-1.05],[5,-2.7]];
  const route = new T.CatmullRomCurve3(pathPoints.map(([x,z])=>new T.Vector3(x,.035,z)));
  const pave = route.getSpacedPoints(82);
  function ribbon(width,color,y){
    const p=[],tri=[];
    for(let i=0;i<pave.length;i++) {
      const q=pave[i],t=new T.Vector3().subVectors(pave[Math.min(i+1,pave.length-1)],pave[Math.max(i-1,0)]).normalize();
      for(const sign of [-1,1]) p.push(q.x+sign*t.z*width,y,q.z-sign*t.x*width);
      if(i) {const k=i*2;tri.push(k-2,k-1,k,k-1,k+1,k);}
    }
    const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(p,3));g.setIndex(tri);g.computeVertexNormals();
    const m=matte(color).clone();m.side=T.DoubleSide;
    return mesh(g,m,0,0,0);
  }
  // Rounded stacked plinth with an edged cross section.
  function base(w,d,r,h,y,color) {
    const x=-w/2, z=-d/2, s=new T.Shape();
    s.moveTo(x+r,z);s.lineTo(x+w-r,z);s.quadraticCurveTo(x+w,z,x+w,z+r);s.lineTo(x+w,z+d-r);
    s.quadraticCurveTo(x+w,z+d,x+w-r,z+d);s.lineTo(x+r,z+d);s.quadraticCurveTo(x,z+d,x,z+d-r);
    s.lineTo(x,z+r);s.quadraticCurveTo(x,z,x+r,z);
    mesh(new T.ExtrudeGeometry(s,{depth:h,bevelEnabled:true,bevelSize:.09,bevelThickness:.07,bevelSegments:2,curveSegments:5}),matte(color),0,y,0).rotation.x=-Math.PI/2;
  }
  base(12.4,8.4,.66,.38,-.95,0x273e36);
  base(12.2,8.2,.60,.12,-.50,0x99704f);
  base(12,8,.55,.28,-.36,0x466c52);
  ribbon(.81,0x989384,.01);ribbon(.68,0x4a524b,.023);
  const routeLights=[];
  for(let i=2;i<80;i+=6) {
    const p=pave[i];routeLights.push(mesh(bulb,lit,p.x,.06,p.z,.075,.024,.075));
  }
  function house(x,z,w,d,h,c,accent){
    box(x,.04,z,w+.42,.12,d+.38,0xc19161);
    box(x,h/2,z,w,h,d,c);
    box(x,h,z,w+.14,.13,d+.15,accent);
    box(x-.15,h+.27,z-.07,w*.63,.48,d*.61,c);
    box(x-.15,h+.52,z-.07,w*.75,.11,d*.73,accent);
    box(x+.12,.43,z+d/2+.018,.28,.85,.055,0x382d26);
    for(const at of [-.30,.30]) {
      box(x+at*w,h*.68,z+d/2+.03,.31,.33,.055,0x66482f);
      box(x+at*w,h*.68,z+d/2+.063,.22,.24,.02,ivory);
      box(x+w/2+.02,h*.61,z+at*d,.048,.31,.24,lit);
    }
    box(x+.12,1.04,z+d/2+.18,w*.68,.07,.40,accent);
    box(x+.12,.08,z+d/2+.25,w*.75,.10,.45,0x9e805f);
  }
  house(-4.25,-1.3,2.12,1.63,1.70,0xb36e53,0x715849);
  house(-1.65,-2.7,1.78,1.36,1.39,0xd4ad82,0x745f45);
  house(1.04,-2.43,2.0,1.47,2.04,0xc19164,0x645a4d);
  house(4.62,-3.05,1.72,1.32,1.56,0x809979,0x3a6250);
  house(4.43,2.24,1.55,1.48,1.22,0xd6a886,0x715341);
  const greens=[0x568060,0x739773,0x3c6c5a,0x91a276];
  for(const [x,z,h,i] of [[-5.1,-2.9,2,1],[-2.8,-3.4,1.45,0],[.0,-3.5,1.55,1],[2.74,-3.32,1.87,3],[5.42,-.5,2,1],[3.3,3.3,1.58,3],[1.1,3.2,1.44,1],[-5.1,1,1.65,2],[-3.7,3.5,1.1,0],[-1.7,.0,1.23,2],[4.9,3.38,1.28,0]]) {
    mesh(trunk,matte(0x7e5945),x,h*.38,z,1,h*.76,1);
    const foliage=mesh(leaf,matte(greens[i]),x,h*.9,z,.42*h,.43*h,.42*h);
    foliage.rotation.set(.3,i*.8,.12);
    mesh(leaf,matte(greens[(i+1)%4]),x+h*.23,h*.75,z-.14,.25*h,.25*h,.26*h);
  }
  for (const [x,z] of [[-4.55,2.04],[-2.0,2.65],[.1,1.9],[1.6,-.25],[3.25,-.20],[5.27,-2.14]]) {
    mesh(trunk,matte(0x2f514b),x,.65,z,.37,1.28,.37);
    mesh(bulb,ivory,x,1.26,z,.108,.128,.108);
    box(x,1.4,z,.24,.06,.24,0x744a32);
    mesh(bulb,matte(0xb58e53),x,.021,z,.35,.009,.32);
  }
  const beacon=new T.Group();
  world.add(beacon);
  const dot = new T.Mesh(bulb,ivory);dot.position.y=.46;dot.scale.setScalar(.115);beacon.add(dot);
  const pin = new T.Mesh(new T.CylinderGeometry(.06,.125,.36,12),matte(0xd4aa5b));pin.position.y=.19;beacon.add(pin);
  const halos=[];
  for(const radius of [.32,.56,.83]) {
    const ring=new T.Mesh(new T.RingGeometry(radius-.021,radius,38),new T.MeshBasicMaterial({color:0xffd28b,side:T.DoubleSide,transparent:true,opacity:.66-radius/2,depthWrite:false}));
    ring.rotation.x=-Math.PI/2;ring.position.y=.078;beacon.add(ring);halos.push(ring);
  }
  let raf=0, shown=true, lost=false, frame=false, at=.20, target=.20, x=0,y=0, tx=0,ty=0;
  const canvas=render.domElement;
  canvas.setAttribute("aria-hidden","true");
  function rafDraw() { if(!raf&&!document.hidden&&shown&&!lost) raf=requestAnimationFrame(draw); }
  function draw() {
    raf=0;
    if(document.hidden||!shown||lost) return;
    const blend=reduce.matches?1:.17;
    at+= (target-at)*blend; x+=(tx-x)*blend; y+=(ty-y)*blend;
    const p=route.getPointAt(at); beacon.position.set(p.x,.028,p.z);
    world.rotation.set(x,y,0);
    render.render(scene,camera);
    if(!frame) {frame=true;host.dataset.rendered="true";}
    if(Math.abs(target-at)+Math.abs(tx-x)+Math.abs(ty-y)>.0012) rafDraw();
  }
  function size() {
    const w=host.clientWidth,h=host.clientHeight;
    if(w<1||h<1)return;
    const a=w/h;
    const span=Math.max(5.35,7.8/a);
    camera.left=-span*a;camera.right=span*a;camera.top=span;camera.bottom=-span;camera.updateProjectionMatrix();
    render.setSize(w,h,false);rafDraw();
  }
  function pointer(e) {
    if(reduce.matches||!fine.matches)return;
    const b=host.getBoundingClientRect();
    tx=((e.clientY-b.top)/b.height-.5)*.09;ty=((e.clientX-b.left)/b.width-.5)*.17;rafDraw();
  }
  function rest(){tx=0;ty=0;rafDraw();}
  const visibility=()=>rafDraw();
  const lostContext=(e)=>{e.preventDefault();lost=true;frame=false;delete host.dataset.rendered;};
  const restoreContext=()=>{lost=false;size();};
  host.append(canvas);
  const ro=new ResizeObserver(size);ro.observe(host);
  const io=new IntersectionObserver(([e])=>{shown=e.isIntersecting;rafDraw();});io.observe(host);
  host.addEventListener("pointermove",pointer);host.addEventListener("pointerleave",rest);
  document.addEventListener("visibilitychange",visibility);reduce.addEventListener("change",rest);
  canvas.addEventListener("webglcontextlost",lostContext);canvas.addEventListener("webglcontextrestored",restoreContext);
  size();
  return { step(name) {target={depart:.18,check:.52,arrive:.91}[name]??.18;rafDraw();} };
}
