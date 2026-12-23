// Runs every effect on a real browser canvas: neutral identity, preview against export, tile seams, masks, alpha.
import {chromium} from '@playwright/test';
import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const root=path.resolve(import.meta.dirname,'../../FluxFX'),server=http.createServer(async(q,r)=>{const name=path.basename(new URL(q.url,'http://x').pathname);if(!name.endsWith('.mjs'))return r.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><title>FluxFX</title>');try{r.writeHead(200,{'content-type':'text/javascript'}).end(await fs.readFile(path.join(root,name)));}catch{r.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch(process.env.FLUX_BROWSER?{executablePath:process.env.FLUX_BROWSER}:{channel:'msedge'});
try{
 const page=await browser.newPage();page.on('console',m=>{if(/warn|error/.test(m.type()))console.log(m.type(),m.text().slice(0,300));});
 await page.goto('http://127.0.0.1:'+server.address().port);
 const result=await page.evaluate(async shot=>{
  const fx=await import('/index.mjs'),W=2400,H=1600,make=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
  const photo=make(W,H),x=photo.getContext('2d',{willReadFrequently:true}),sky=x.createLinearGradient(0,0,0,H);[[0,'#1c3560'],[.42,'#e08a5a'],[.56,'#ffe3a8'],[.57,'#31506a'],[1,'#0c1a26']].forEach(a=>sky.addColorStop(...a));x.fillStyle=sky;x.fillRect(0,0,W,H);
  let seed=7;const r=()=>(seed=seed*16807%2147483647)/2147483647;x.fillStyle='#fffbe8';x.beginPath();x.arc(1560,780,84,0,7);x.fill();
  for(let i=0;i<8;i++){x.fillStyle=`hsl(${210+i*3} 35% ${12+i}%)`;x.fillRect(i*120-20,560+r()*200,96,420);for(let j=0;j<40;j++)if(r()>.5){x.fillStyle='#ffd989';x.fillRect(i*120-10+j%5*18,700+Math.floor(j/5)*26,8,12);}}
  for(let i=0;i<1500;i++){x.strokeStyle=`rgba(255,${190+r()*60},${120+r()*90},${r()*.5})`;x.lineWidth=1+r()*2;const y=920+r()*680,z=r()*W;x.beginPath();x.moveTo(z,y);x.lineTo(z+16+r()*(y-880)*.35,y);x.stroke();}
  const engine=fx.createEngine();if(!engine.supported)return{unsupported:engine.reason};engine.setSource('p',photo,{width:W,height:H});
  const DW=600,DH=400,near=fx.groundDepth(DW,DH,.56);for(let i=0;i<8;i++)for(let y=140;y<250;y++)for(let q=Math.max(0,i*30-5);q<i*30+19;q++)near[y*DW+q]=Math.max(near[y*DW+q],.35+i*.05);engine.setDepth('p',near,{width:DW,height:DH,source:'p'});
  const depth={src:'data:image/png;base64,AAAA',width:DW,height:DH};
  const render=(stack,w,h,o={})=>{const c=make(w,h),ctx=c.getContext('2d',{willReadFrequently:true});engine.paint(ctx,{source:'p',stack,width:w,height:h,depth:engine.hasDepth('p')?'p':null,...o});return c;};
  const pixels=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  const compare=(a,b)=>{const h=new Uint32Array(256);for(let i=0;i<a.length;i++)if(i%4<3)h[Math.abs(a[i]-b[i])]++;const n=a.length*.75;let sum=0,p99=0,max=0;h.forEach((v,i)=>{if(sum<n*.99)p99=i;sum+=v;if(v)max=i;});return{within1:+((h[0]+h[1])/n*100).toFixed(2),within3:+((h[0]+h[1]+h[2]+h[3])/n*100).toFixed(2),p99,max};};
  // Shrinks four to one in linear light, the way a viewer would.
  const shrink=(d,w,h)=>{const L=Float32Array.from({length:256},(_,i)=>{i/=255;return i<=.04045?i/12.92:((i+.055)/1.055)**2.4;}),o=new Uint8ClampedArray(w*h/4);for(let y=0;y<h/4;y++)for(let q=0;q<w/4;q++)for(let c=0;c<3;c++){let s=0;for(let j=0;j<4;j++)for(let k=0;k<4;k++)s+=L[d[((y*4+j)*w+q*4+k)*4+c]];s/=16;o[(y*w/4+q)*4+c]=255*(s<=.0031308?s*12.92:1.055*s**(1/2.4)-.055);}return o;};
  const cube=['LUT_3D_SIZE 3'];for(let b=0;b<3;b++)for(let g=0;g<3;g++)for(let a=0;a<3;a++)cube.push([a/2*.9+.08,g/2*.95,b/2*.8+.1].join(' '));
  const special={curves:{settings:{curves:{rgb:[[0,.03],[.3,.22],[.75,.86],[1,1]],blue:[[0,.08],[1,.94]]}}},lut:{settings:{lut:fx.parseCube(cube.join('\n'),'Warm')}}};
  const effect=name=>fx.newEffect(name,special[name]),one=(...e)=>fx.normalizeStack({version:1,effects:e,depth}),original=pixels(photo),out={effects:{}};
  const touch=one({effect:'exposure',blend:'normal',settings:{stops:.00001}});out.neutral=compare(pixels(render(touch,W,H)),original);
  for(const name of fx.EFFECT_NAMES){const stack=one(effect(name)),full=pixels(render(stack,W,H));out.effects[name]={changed:compare(full,original).max>3,preview:compare(pixels(render(stack,W/4,H/4)),shrink(full,W,H)),tiles:compare(pixels(render(stack,W,H,{tiled:true})),full)};}
  const all=one(...fx.EFFECT_NAMES.filter(n=>!['lens-blur','haze','depth-blur','depth-haze'].includes(n)).map(effect)),full=render(all,W,H);out.all={preview:compare(pixels(render(all,W/4,H/4)),shrink(pixels(full),W,H)),tiles:compare(pixels(render(all,W,H,{tiled:true})),pixels(full))};
  const a=pixels(render(one(effect('exposure'),effect('vignette')),600,400)),b=pixels(render(one(effect('vignette'),effect('glow'),effect('exposure')),600,400));out.order=compare(a,b).max>3;
  const half=make(300,200),m=half.getContext('2d');m.fillStyle='#fff';m.fillRect(0,0,150,200);const mask={enabled:true,width:300,height:200,src:'',defaultAlpha:255,strokes:[]},masked=fx.newEffect('exposure',{settings:{stops:1},mask}),flipped={...masked,mask:{...mask,invert:true}};engine.setMask(masked.id,half,{width:300,height:200});
  const at=(d,q,y,w)=>[...d.slice((y*w+q)*4,(y*w+q)*4+4)],m1=pixels(render(one(masked),600,400)),m2=pixels(render(one(flipped),600,400)),plain=pixels(render(touch,600,400));out.mask={left:at(m1,100,40,600),right:at(m1,500,40,600),flippedLeft:at(m2,100,40,600),plainLeft:at(plain,100,40,600),plainRight:at(plain,500,40,600)};
  const cut=make(400,400),c=cut.getContext('2d');c.fillStyle='#e02020';c.beginPath();c.arc(200,200,150,0,7);c.fill();engine.setSource('p',cut,{width:400,height:400});const edge=pixels(render(touch,100,100));let dark=0;for(let i=0;i<edge.length;i+=4)if(edge[i+3]>60&&edge[i]<205)dark++;out.alpha={corner:at(edge,2,2,100),centre:at(edge,50,50,100),darkEdgePixels:dark};
  engine.setSource('p',photo,{width:W,height:H});
  // Light from the left must brighten the left, and stay possible without any depth map.
  const lit=x=>pixels(render(fx.normalizeStack({version:1,effects:[fx.newEffect('living-light',{settings:{...fx.newEffect('living-light').settings,x}})]}),600,400,{depth:null})),sum=(d,a,b)=>{let t=0;for(let y=0;y<400;y++)for(let q=a;q<b;q++)t+=d[(y*600+q)*4+1];return t;},L=lit(10),R=lit(90);out.light={left:sum(L,0,300)>sum(R,0,300),right:sum(R,300,600)>sum(L,300,600)};
  // Blur by distance: the chosen distance stays sharp while the rest softens.
  const sharp=(d,x0,x1,y0,y1)=>{let t=0;for(let y=y0;y<y1;y++)for(let q=x0;q<x1;q++)t+=Math.abs(d[(y*1200+q)*4+1]-d[(y*1200+q+1)*4+1]);return t;},plainB=pixels(render(touch,1200,800)),farB=pixels(render(one(fx.newEffect('depth-blur',{settings:{highlights:0,focus:0,range:10,radius:60}})),1200,800)),nearB=pixels(render(one(fx.newEffect('depth-blur',{settings:{focus:100,range:10,radius:60}})),1200,800));
  const bottom=d=>sharp(d,100,1100,720,795)/sharp(plainB,100,1100,720,795);out.focus={near:nearB?+bottom(nearB).toFixed(2):0,far:+bottom(farB).toFixed(2)};
  if(shot){const names=fx.EFFECT_NAMES,sheet=make(4*600,4*430),s=sheet.getContext('2d');s.fillStyle='#fff';s.fillRect(0,0,2400,1720);s.fillStyle='#111';s.font='22px sans-serif';[['original',touch],...names.map(n=>[n,one(effect(n))]),['ten together',all],['haze removed',one(fx.newEffect('haze',{settings:{amount:-60}}))]].forEach(([n,st],i)=>{const q=i%4*600,y=Math.floor(i/4)*430;s.drawImage(render(st,600,400),q,y+30);s.fillText(n,q+6,y+22);});out.sheet=sheet.toDataURL('image/jpeg',.9);}
  // Moving pictures are loaded another way than still ones. Every value and every transparency must come out the same.
  const ramp=new ImageData(256,64);for(let y=0;y<64;y++)for(let q=0;q<256;q++)ramp.data.set([q,255-q,(q*7+y*4)%256,y<32?255:y*4],(y*256+q)*4);
  const ways=async(image,opaque)=>{engine.setSource('w',image,{width:256,height:64,opaque});const c=make(256,64);engine.paint(c.getContext('2d',{willReadFrequently:true}),{source:'w',stack:touch,width:256,height:64,depth:null});return pixels(c);};
  const board=make(256,64);board.getContext('2d',{willReadFrequently:true}).putImageData(ramp,0,0);const stored=board.getContext('2d').getImageData(0,0,256,64),solid=new ImageData(256,64);solid.data.set(ramp.data);for(let i=3;i<solid.data.length;i+=4)solid.data[i]=255;
  const most=(a,b)=>a.reduce((m,v,i)=>Math.max(m,Math.abs(v-b[i])),0),flat=make(256,64);flat.getContext('2d').putImageData(solid,0,0);const still=await ways(solid,true),softStill=await ways(stored);
  const bitmap=await createImageBitmap(solid),frame=new VideoFrame(flat,{timestamp:0});
  out.moving={canvas:most(await ways(flat,true),still),bitmap:most(await ways(bitmap,true),still),frame:most(await ways(frame,true),still),exact:most(still,solid.data),soft:most(await ways(board),softStill),seesThrough:softStill[3+63*256*4]};frame.close();
  // A real playing video, with a color that is known.
  const film=make(320,180),f=film.getContext('2d');f.fillStyle='#c04020';f.fillRect(0,0,320,180);const video=Object.assign(document.createElement('video'),{muted:true,srcObject:film.captureStream(30)});await video.play();const beat=setInterval(()=>f.fillRect(0,0,320,180),30);await new Promise(done=>video.requestVideoFrameCallback(done));
  const direct=make(320,180);direct.getContext('2d').drawImage(video,0,0);engine.setSource('v',video,{width:320,height:180,opaque:true});const shown=make(320,180);engine.paint(shown.getContext('2d'),{source:'v',stack:touch,width:320,height:180,depth:null});clearInterval(beat);out.moving.video=most(pixels(shown),pixels(direct));out.moving.videoColor=at(pixels(shown),160,90,320);
  engine.dispose();return out;
 },process.env.FLUX_SHEET||'');
 assert.ok(!result.unsupported,result.unsupported);if(result.sheet){await fs.writeFile(process.env.FLUX_SHEET,Buffer.from(result.sheet.split(',')[1],'base64'));delete result.sheet;}
 console.log(JSON.stringify(result).replace(/("(?:[a-z-]+)":\{"changed)/g,'\n$1'));
 assert.ok(result.neutral.max<=1,'a neutral stack leaves pixels alone');assert.ok(result.order,'order matters');
 for(const [name,r] of Object.entries({...result.effects,all:{changed:true,...result.all}})){assert.ok(r.changed,name+' changes the picture');assert.ok(r.tiles.max<=2,name+' has no tile seams');assert.ok(r.preview.p99<=25,name+' stays close while dragging');}
 const {mask}=result;assert.ok(mask.left[0]>mask.plainLeft[0]+10);assert.deepEqual(mask.right,mask.plainRight);assert.deepEqual(mask.flippedLeft,mask.plainLeft);
 assert.equal(result.alpha.corner[3],0);assert.equal(result.alpha.centre[3],255);assert.equal(result.alpha.darkEdgePixels,0);
 assert.ok(result.light.left&&result.light.right,'light follows its place');console.log(result.focus);assert.ok(Math.max(result.focus.near,result.focus.far)>.9&&Math.min(result.focus.near,result.focus.far)<.6,'only the chosen distance stays sharp');
 const {moving}=result;for(const way of ['canvas','bitmap','frame','soft'])assert.equal(moving[way],0,`a ${way} loads exactly like a still picture`);assert.ok(moving.exact<=1);assert.ok(moving.seesThrough<255,'transparency is kept');assert.ok(moving.video<=2&&moving.videoColor[0]>180,'a playing video keeps its colors');
 console.log('PASS');
}finally{await browser.close();server.close();}
