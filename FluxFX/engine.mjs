import {FX_BLENDS,activeEffects} from './format.mjs';
import {curveTable} from './curves.mjs';
import {lutTable} from './lut.mjs';
import {depthTable} from './depth.mjs';
import {VERTEX,EFFECT_SHADERS,TOOL_SHADERS} from './shaders.mjs';

const TILE=1024,WHOLE=4194304,SOURCE_PIXELS=100663296,POOL_PIXELS=25165824;
const fit=(w,h,edge)=>{const f=Math.min(1,edge/Math.max(w,h));return[Math.max(1,Math.round(w*f)),Math.max(1,Math.round(h*f))];};
// Every spread is a share of the picture's long edge, so a fitted preview and a full export agree.
const spread=size=>.002+.03*(size/100)**1.6;
const CHAINS={glow:e=>[1,2.6,6].map(k=>spread(e.settings.size)*k),halation:e=>[spread(e.settings.size)*.7],haze:()=>[.05],'depth-haze':()=>[.05]};
const DEPTH_EDGE=2048,QUICK_PIXELS=9437184;
// Pictures that arrive again and again, such as video frames, take the quick way onto the graphics card.
const moving=image=>['HTMLVideoElement','VideoFrame','HTMLCanvasElement','OffscreenCanvas','ImageBitmap'].some(name=>globalThis[name]&&image instanceof globalThis[name]);

// Preview and export run the same shaders. A large export only differs in being drawn in tiles.
export function createEngine({canvas=null}={}){
  const surface=canvas??(globalThis.OffscreenCanvas?new OffscreenCanvas(1,1):document.createElement('canvas'));
  const gl=surface.getContext('webgl2',{antialias:false,depth:false,alpha:true,premultipliedAlpha:true,powerPreference:'high-performance'});
  if(!gl)return{supported:false,reason:'This browser does not offer WebGL 2.',dispose(){}};
  if(!gl.getExtension('EXT_color_buffer_float')&&!gl.getExtension('EXT_color_buffer_half_float'))return{supported:false,reason:'This graphics card cannot draw 16-bit color.',dispose(){gl.getExtension('WEBGL_lose_context')?.loseContext();}};
  const maxTexture=gl.getParameter(gl.MAX_TEXTURE_SIZE),programs=new Map(),sources=new Map(),masks=new Map(),depths=new Map(),tables=new Map(),pool=[];
  let lost=false,scratch=null,loose=null;
  surface.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;});

  function program(name){
    if(programs.has(name))return programs.get(name);
    const p=gl.createProgram();
    for(const [type,text] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,TOOL_SHADERS[name]??EFFECT_SHADERS[name]]]){const s=gl.createShader(type);gl.shaderSource(s,text);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)&&!gl.isContextLost())throw Error(`The ${name} effect could not start: ${gl.getShaderInfoLog(s)}`);gl.attachShader(p,s);gl.deleteShader(s);}
    gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS)&&!gl.isContextLost())throw Error(`The ${name} effect could not start: ${gl.getProgramInfoLog(p)}`);
    const places={},entry={p,at:key=>places[key]??=gl.getUniformLocation(p,key)};programs.set(name,entry);return entry;
  }
  const settle=(kind,min,mag,wrap=gl.CLAMP_TO_EDGE)=>{gl.texParameteri(kind,gl.TEXTURE_MIN_FILTER,min);gl.texParameteri(kind,gl.TEXTURE_MAG_FILTER,mag);gl.texParameteri(kind,gl.TEXTURE_WRAP_S,wrap);gl.texParameteri(kind,gl.TEXTURE_WRAP_T,wrap);if(kind===gl.TEXTURE_3D)gl.texParameteri(kind,gl.TEXTURE_WRAP_R,wrap);};
  function target(w,h,levels=1){
    const texture=gl.createTexture(),frame=gl.createFramebuffer();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texStorage2D(gl.TEXTURE_2D,levels,gl.RGBA16F,w,h);settle(gl.TEXTURE_2D,levels>1?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR,gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE&&!gl.isContextLost())throw Error('The graphics card ran out of room for this picture.');
    return{texture,frame,w,h};
  }
  const drop=t=>{gl.deleteTexture(t.texture);if(t.frame)gl.deleteFramebuffer(t.frame);};
  const take=(w,h)=>{const i=pool.findIndex(t=>t.w===w&&t.h===h);return i<0?target(w,h):pool.splice(i,1)[0];};
  const give=t=>{pool.push(t);let pixels=pool.reduce((sum,x)=>sum+x.w*x.h,0);while(pool.length>1&&pixels>POOL_PIXELS){const old=pool.shift();pixels-=old.w*old.h;drop(old);}};

  function draw(name,input,out,o={}){
    const p=program(name);gl.useProgram(p.p);gl.bindFramebuffer(gl.FRAMEBUFFER,out?.frame??null);gl.viewport(0,o.y??0,out?.w??o.w,out?.h??o.h);
    const bind=(unit,key,texture,kind=gl.TEXTURE_2D)=>{const place=p.at(key);if(place===null)return;gl.uniform1i(place,unit);gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(kind,texture??null);};
    bind(0,'prev',input);(o.low??[]).forEach((t,i)=>bind(1+i,'low'+i,t));bind(4,'table',o.table);bind(5,'mask',o.mask?.texture);bind(6,'cube',o.cube,gl.TEXTURE_3D);bind(7,'depth',o.depth);
    gl.uniform4fv(p.at('rect'),o.rect??[0,0,1,1]);gl.uniform2fv(p.at('step1'),o.step??[0,0]);gl.uniform2fv(p.at('full'),o.full??[1,1]);
    gl.uniform1f(p.at('lod'),o.lod??0);gl.uniform1f(p.at('aspect'),o.aspect??1);gl.uniform1f(p.at('opacity'),o.opacity??1);gl.uniform1f(p.at('blend'),o.blend??0);
    gl.uniform1f(p.at('hasDepth'),o.depth?1:0);gl.uniform1f(p.at('hasMask'),o.mask?1:0);gl.uniform1f(p.at('invertMask'),o.mask?.invert?1:0);gl.uniform1f(p.at('lumaMask'),o.mask?.luma?1:0);
    gl.uniform1fv(p.at('s'),Float32Array.from({length:12},(_,i)=>o.s?.[i]??0));gl.drawArrays(gl.TRIANGLES,0,3);
  }

  const unpack=()=>{gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);};
  function room(w,h,format){
    const texture=gl.createTexture(),levels=Math.floor(Math.log2(Math.max(w,h)))+1;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texStorage2D(gl.TEXTURE_2D,levels,format,w,h);settle(gl.TEXTURE_2D,gl.LINEAR_MIPMAP_LINEAR,gl.LINEAR);return{texture,levels};
  }
  function upload(image,w,h,format){
    const made=room(w,h,format);unpack();gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,image);gl.generateMipmap(gl.TEXTURE_2D);return made;
  }
  // Loading a frame straight into an sRGB texture took 29 ms at 1080p on an RTX 3080. Loading plain bytes and
  // converting them on the card took about 1 ms, with identical colors.
  function uploadQuick(image,w,h){
    if(!loose){loose=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,loose);settle(gl.TEXTURE_2D,gl.NEAREST,gl.NEAREST);}
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,loose);unpack();gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,image);
    const made=room(w,h,gl.SRGB8_ALPHA8),frame=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,frame);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,made.texture,0);
    draw('decode',loose,{frame,w,h});gl.deleteFramebuffer(frame);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,made.texture);gl.generateMipmap(gl.TEXTURE_2D);return made;
  }
  // A coarse level is enough to notice transparency, and avoids reading the whole picture back.
  function transparent(texture,w,h){
    const level=Math.max(0,Math.ceil(Math.log2(Math.max(w,h)/64))),lw=Math.max(1,w>>level),lh=Math.max(1,h>>level),frame=gl.createFramebuffer(),pixels=new Uint8Array(lw*lh*4);
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,level);gl.readPixels(0,0,lw,lh,gl.RGBA,gl.UNSIGNED_BYTE,pixels);gl.deleteFramebuffer(frame);
    for(let i=3;i<pixels.length;i+=4)if(pixels[i]<255)return true;return false;
  }
  function setSource(id,image,{width,height,opaque}={}){
    if(lost)throw Error('The graphics card was reset.');
    if(Math.max(width,height)>maxTexture)throw Error(`This graphics card handles pictures up to ${maxTexture} pixels per side.`);
    removeSource(id);let {texture,levels}=moving(image)&&width*height<=QUICK_PIXELS?uploadQuick(image,width,height):upload(image,width,height,gl.SRGB8_ALPHA8);
    if(!(opaque??!transparent(texture,width,height))){
      // Transparent pixels are weighted by their coverage before shrinking, so edges keep their color.
      const soft=target(width,height,levels);draw('source',texture,soft,{opacity:1});gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,soft.texture);gl.generateMipmap(gl.TEXTURE_2D);gl.deleteTexture(texture);gl.deleteFramebuffer(soft.frame);texture=soft.texture;
    }
    sources.set(id,{texture,width,height});
    let total=0;for(const [key,s] of [...sources].reverse()){total+=s.width*s.height;if(key!==id&&total>SOURCE_PIXELS)removeSource(key);}
  }
  function removeSource(id){const s=sources.get(id);if(s){gl.deleteTexture(s.texture);sources.delete(id);}}
  // channel is 'alpha' (FluxFoto brush masks) or 'luma' (greyscale pictures and video, white is selected).
  function setMask(id,image,{width,height,channel='alpha',feather=0}){if(lost)throw Error('The graphics card was reset.');removeMask(id);let {texture}=upload(image,width,height,gl.RGBA8);
    if(feather>0){const share=.0005+.05*(feather/100)**1.5,[w,h]=fit(width,height,Math.max(128,Math.min(1536,Math.ceil(8/share)))),small=take(w,h);draw('source',texture,small,{lod:Math.log2(Math.max(1,width/w)),opacity:0});const soft=gaussian(small,share*Math.max(w,h));give(small);gl.deleteTexture(texture);gl.deleteFramebuffer(soft.frame);texture=soft.texture;width=w;height=h;}
    masks.set(id,{texture,width,height,luma:channel==='luma'});while(masks.size>48)removeMask(masks.keys().next().value);}
  function removeMask(id){const m=masks.get(id);if(m){gl.deleteTexture(m.texture);masks.delete(id);}}

  // values run from 0, far, to 1, near. The picture must be set first, because its edges guide the depth map.
  function setDepth(id,values,{width,height,source}){
    if(lost)throw Error('The graphics card was reset.');const guide=sources.get(source);if(!guide)throw Error('Set the source picture first.');removeDepth(id);
    const raw=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,raw);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,width,height,0,gl.RGBA,gl.FLOAT,depthTable(values,width,height));settle(gl.TEXTURE_2D,gl.LINEAR,gl.LINEAR);
    const [w,h]=fit(guide.width,guide.height,DEPTH_EDGE),fine=target(w,h),level=size=>Math.log2(Math.max(1,guide.width/size));gl.disable(gl.BLEND);gl.disable(gl.DITHER);
    draw('refine',guide.texture,fine,{low:[raw],lod:level(w),s:[level(width)]});gl.deleteTexture(raw);gl.deleteFramebuffer(fine.frame);
    depths.set(id,{texture:fine.texture});while(depths.size>12)removeDepth(depths.keys().next().value);
  }
  function removeDepth(id){const d=depths.get(id);if(d){gl.deleteTexture(d.texture);depths.delete(id);}}

  function table(key,make){
    if(tables.has(key)){const t=tables.get(key);tables.delete(key);tables.set(key,t);return t;}
    const t=make();tables.set(key,t);if(tables.size>24){const [old,texture]=tables.entries().next().value;gl.deleteTexture(texture);tables.delete(old);}return t;
  }
  const curvesTexture=curves=>table('c'+JSON.stringify(curves),()=>{const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,1024,1,0,gl.RGBA,gl.FLOAT,curveTable(curves));settle(gl.TEXTURE_2D,gl.LINEAR,gl.LINEAR);return t;});
  const cubeTexture=lut=>table('l'+lut.size+lut.data,()=>{const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_3D,t);gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA16F,lut.size,lut.size,lut.size,0,gl.RGBA,gl.FLOAT,lutTable(lut));settle(gl.TEXTURE_3D,gl.LINEAR,gl.LINEAR);return t;});

  function gaussian(input,sigma){const a=take(input.w,input.h);draw('blur',input.texture,a,{s:[sigma],step:[1/input.w,0]});const b=take(input.w,input.h);draw('blur',a.texture,b,{s:[sigma],step:[0,1/input.h]});give(a);return b;}
  // The whole picture after the first `count` effects, at a chosen size.
  function whole(job,count,w,h){return chain(job,count,{rect:[0,0,1,1],w,h,full:[w,h]});}
  // Blurred copies an effect needs. They come from the whole picture, so tiles always agree at their edges.
  function helpers(job,index){
    if(job.lows.has(index))return job.lows.get(index);
    const e=job.effects[index],name=e.entry.effect,long=Math.max(job.width,job.height),made=[];
    if(CHAINS[name])for(const share of CHAINS[name](e)){
      const [w,h]=fit(job.width,job.height,Math.min(long,Math.max(48,Math.min(1536,Math.ceil(5/share))))),input=whole(job,index,w,h);let from=input;
      if(!name.endsWith('haze')){from=take(w,h);draw('bright',input.texture,from,{s:[0,0,e.settings.threshold]});give(input);}
      made.push(gaussian(from,share*Math.max(w,h)));give(from);
    }
    if(name==='lens-blur'){
      const share=.0004+.025*(e.settings.radius/100)**1.5,[w,h]=fit(job.width,job.height,Math.min(job.outLong,4096,Math.max(384,Math.ceil(14/share)))),input=whole(job,index,w,h),out=take(w,h),r=share*Math.max(w,h);
      draw('disc',input.texture,out,{s:[0,e.settings.highlights],step:[r/w,r/h]});give(input);made.push(out);
    }
    if(name==='depth-blur'){
      const share=.0004+.025*(e.settings.radius/100)**1.5,s=[e.settings.focus,e.settings.range,e.settings.highlights],pass=(edge,extra)=>{const [w,h]=fit(job.width,job.height,edge),input=whole(job,index,w,h),out=take(w,h),r=share*Math.max(w,h);draw('dof',input.texture,out,{s:[...s,extra],full:[w,h],step:[r/w,r/h],depth:job.depth});give(input);made.push(out);};
      pass(Math.min(job.outLong,4096,Math.max(384,Math.ceil(14/share))),0);pass(Math.min(job.outLong,1536),1);
    }
    job.lows.set(index,made);return made;
  }
  function chain(job,count,view){
    const {source}=job,scale=Math.max(1,Math.min(source.width/view.full[0],source.height/view.full[1]));let current=take(view.w,view.h);
    draw('source',source.texture,current,{rect:view.rect,lod:Math.log2(scale),opacity:0});
    for(let i=0;i<count;i++){
      const e=job.effects[i],name=e.entry.effect;let low=helpers(job,i),own=null;
      if(name==='sharpen'){const sigma=e.settings.radius*Math.max(...view.full)/Math.max(job.width,job.height);if(sigma>=.12)own=gaussian(current,sigma);low=[own??current];}
      const mask=job.mask(e),next=take(view.w,view.h);
      draw(`${name}@${e.entry.version}`,current.texture,next,{rect:view.rect,full:view.full,depth:e.def.group==='Depth'?job.depth:null,aspect:job.width/job.height,low:low.map(t=>t.texture),s:Object.keys(e.def.numbers).map(k=>e.settings[k]),opacity:e.opacity,blend:FX_BLENDS.indexOf(e.entry.blend),
        table:e.settings.curves&&curvesTexture(e.settings.curves),cube:e.settings.lut&&cubeTexture(e.settings.lut),mask:mask&&{...mask,invert:e.entry.mask.invert},lod:mask?Math.log2(Math.max(1,Math.min(mask.width/view.full[0],mask.height/view.full[1]))):0});
      if(own)give(own);give(current);current=next;
    }
    return current;
  }
  const grow=(w,h)=>{if(surface.width<w)surface.width=w;if(surface.height<h)surface.height=h;};

  // Draws the finished picture into a 2D canvas context, filling dx, dy, dw, dh. width and height set the detail.
  function paint(ctx,{source:id,stack,width,height,time=0,maskKey=key=>key,depth=null,tiled=false,dx=0,dy=0,dw=width,dh=height}){
    if(lost)throw Error('The graphics card was reset.');
    const source=sources.get(id);if(!source)throw Error('Set the source picture first.');sources.delete(id);sources.set(id,source);
    const effects=activeEffects(stack,time),job={source,effects,mask:e=>e.entry.mask?.enabled?masks.get(maskKey(e.entry.id)):null,depth:depth===null?null:depths.get(depth)?.texture,lows:new Map(),width:source.width,height:source.height,outLong:Math.max(width,height)};
    if(stack?.depth&&!job.depth&&effects.some(e=>e.def.group==='Depth'))throw Error('The depth map is not ready yet.');
    for(const e of effects)if(e.entry.mask?.enabled&&!job.mask(e))throw Error('A mask is not ready yet.');
    gl.disable(gl.BLEND);gl.disable(gl.DITHER);
    try{
      if(!tiled&&width*height<=WHOLE&&Math.max(width,height)<=maxTexture){
        const done=whole(job,effects.length,width,height);grow(width,height);draw('show',done.texture,null,{w:width,h:height});give(done);
        ctx.drawImage(surface,0,surface.height-height,width,height,dx,dy,dw,dh);
      }else{
        const pad=effects.filter(e=>e.entry.effect==='sharpen').reduce((sum,e)=>sum+Math.ceil(e.settings.radius*3.2*Math.max(width,height)/Math.max(job.width,job.height))+1,0),size=TILE+pad*2;
        const direct=dw===width&&dh===height;let out=ctx;
        if(!direct){scratch??=document.createElement('canvas');scratch.width=width;scratch.height=height;out=scratch.getContext('2d');}
        grow(TILE,TILE);
        for(let y=0;y<height;y+=TILE)for(let x=0;x<width;x+=TILE){
          const w=Math.min(TILE,width-x),h=Math.min(TILE,height-y),done=chain(job,effects.length,{rect:[(x-pad)/width,(y-pad)/height,size/width,size/height],w:size,h:size,full:[width,height]});
          draw('show',done.texture,null,{w,h,rect:[pad/size,pad/size,w/size,h/size]});give(done);
          out.drawImage(surface,0,surface.height-h,w,h,(direct?dx:0)+x,(direct?dy:0)+y,w,h);
        }
        if(!direct){ctx.drawImage(scratch,dx,dy,dw,dh);scratch.width=scratch.height=1;}
      }
      if(gl.isContextLost()){lost=true;throw Error('The graphics card was reset.');}
    }finally{for(const list of job.lows.values())list.forEach(give);}
  }
  // Draws the depth map itself, or with cut (0 near to 1 far) a mask that is solid wherever the picture lies beyond that distance.
  function paintDepth(ctx,{depth:id,width,height,cut=null,soft=.015}){
    if(lost)throw Error('The graphics card was reset.');const map=depths.get(id);if(!map)throw Error('The depth map is not ready yet.');
    const f=Math.min(1,maxTexture/Math.max(width,height)),w=Math.max(1,Math.floor(width*f)),h=Math.max(1,Math.floor(height*f));gl.disable(gl.BLEND);gl.disable(gl.DITHER);grow(w,h);
    draw('slice',map.texture,null,{w,h,depth:map.texture,s:[cut??-1,Math.max(.002,soft)]});ctx.drawImage(surface,0,surface.height-h,w,h,0,0,width,height);
  }
  function dispose(){for(const id of [...sources.keys()])removeSource(id);for(const id of [...masks.keys()])removeMask(id);for(const id of [...depths.keys()])removeDepth(id);pool.splice(0).forEach(drop);if(loose)gl.deleteTexture(loose);loose=null;for(const t of tables.values())gl.deleteTexture(t);tables.clear();gl.getExtension('WEBGL_lose_context')?.loseContext();lost=true;}
  return{supported:true,maxTexture,get lost(){return lost||gl.isContextLost();},setSource,removeSource,hasSource:id=>sources.has(id),setMask,removeMask,hasMask:id=>masks.has(id),setDepth,removeDepth,hasDepth:id=>depths.has(id),paint,paintDepth,dispose,
    // Waits for the graphics card, for timing only.
    finish(){gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));}};
}
