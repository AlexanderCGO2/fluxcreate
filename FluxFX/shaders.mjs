// Working values are premultiplied, linear light and 16-bit float. Effects see straight color.
// Shader code for a published effect version must never change. Add a new version instead.
export const VERTEX=`#version 300 es
out vec2 at;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);at=p;gl_Position=vec4(p*2.-1.,0,1);}`;
const HEAD=`#version 300 es
precision highp float;precision highp sampler3D;
in vec2 at;out vec4 o;
uniform sampler2D prev,low0,low1,low2,table,mask,depth;uniform sampler3D cube;
uniform vec4 rect;uniform vec2 step1,full;uniform float lod,aspect,opacity,blend,hasMask,invertMask,lumaMask,hasDepth,s[12];
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 enc(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
vec3 dec(vec3 c){c=max(c,0.);return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 straight(vec4 p){return p.a>0.?p.rgb/p.a:vec3(0);}
vec3 hue(float d){return clamp(abs(mod(d/60.+vec3(0,4,2),6.)-3.)-1.,0.,1.);}
`;
const wrap=(body,helpers='')=>`${HEAD}${helpers}
vec3 fx(vec3 c,vec2 uv){${body}}
vec3 over(vec3 a,vec3 b){
  if(blend<.5)return b;vec3 x=clamp(enc(a),0.,1.),y=clamp(enc(b),0.,1.),r;
  if(blend<1.5)r=x*y;else if(blend<2.5)r=x+y-x*y;else if(blend<3.5)r=mix(2.*x*y,1.-2.*(1.-x)*(1.-y),step(.5,x));
  else if(blend<4.5){vec3 d=mix(((16.*x-12.)*x+4.)*x,sqrt(x),step(.25,x));r=mix(x-(1.-2.*y)*x*(1.-x),x+(2.*y-1.)*(d-x),step(.5,y));}
  else r=blend<5.5?max(x,y):min(x,y);
  return dec(r);
}
void main(){
  vec4 p=textureLod(prev,at,0.);vec2 uv=rect.xy+at*rect.zw;vec3 c=straight(p);float k=opacity;
  if(hasMask>.5){vec4 m=textureLod(mask,uv,lod);float v=lumaMask>.5?luma(m.rgb):m.a;k*=invertMask>.5?1.-v:v;}
  if(k<=0.){o=p;return;}
  o=vec4(max(mix(c,over(c,fx(c,uv)),k),0.)*p.a,p.a);
}`;
const NOISE=`uint mixBits(uvec3 v){v=v*1664525u+1013904223u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;v^=v>>16u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return v.x^v.z;}
float cell(ivec2 p,int n){return float(mixBits(uvec3(p+32768,n))>>8u)/16777215.;}
float noise(vec2 p,int n){ivec2 i=ivec2(floor(p));vec2 f=fract(p);f=f*f*(3.-2.*f);return mix(mix(cell(i,n),cell(i+ivec2(1,0),n),f.x),mix(cell(i+ivec2(0,1),n),cell(i+ivec2(1,1),n),f.x),f.y)-.5;}
float film(vec2 p,int n){return noise(p,n)+.6*noise(mat2(.8,.6,-.6,.8)*p*1.9+17.,n+7);}`;

export const EFFECT_SHADERS=Object.freeze({
  'exposure@1':wrap('return c*exp2(s[0]);'),
  'curves@1':wrap('vec3 e=enc(c),x=min(e,1.),extra=e-x;x=(x*1023.+.5)/1024.;return dec(vec3(texture(table,vec2(x.r,.5)).r,texture(table,vec2(x.g,.5)).g,texture(table,vec2(x.b,.5)).b)+extra);'),
  // Mist lifts tones towards a tinted light, more where the surroundings are already bright.
  // Clearing removes the smooth veil estimated from the darkest channel nearby.
  'haze@1':wrap(`float a=s[0]/100.;vec4 q=texture(low0,uv);vec3 tint=vec3(1.+.12*s[1]/100.,1.,1.-.16*s[1]/100.);
    if(a>0.){vec3 air=mix(vec3(.62),max(straight(q),vec3(.2)),.45)*tint;return mix(c,air,a*(.35+.5*smoothstep(0.,.7,luma(straight(q)))));}
    vec3 w=straight(q);float veil=min(min(w.r,min(w.g,w.b)),min(c.r,min(c.g,c.b))*.92)*-a*.95;return max(c-veil*tint,0.)/max(1.-veil,.15);`),
  'white-balance@1':wrap('vec3 g=vec3(1.+.3*s[0]/100.+.1*s[1]/100.,1.-.2*s[1]/100.,1.-.3*s[0]/100.+.1*s[1]/100.);return c*g/luma(g);'),
  'color-wheels@1':wrap(`vec3 e=enc(c);float l=clamp(luma(e),0.,1.);vec3 w=vec3((1.-l)*(1.-l),4.*l*(1.-l)*.5,l*l);
    for(int i=0;i<3;i++){vec3 h=hue(s[i*3]);e+=w[i]*((h-luma(h))*s[i*3+1]/100.*.5+s[i*3+2]/100.*.35);}return dec(e);`),
  'lut@1':wrap('vec3 e=clamp(enc(c),0.,1.);float n=float(textureSize(cube,0).x);return dec(texture(cube,(e*(n-1.)+.5)/n).rgb);'),
  'glow@1':wrap('return c+(texture(low0,uv).rgb*.5+texture(low1,uv).rgb*.3+texture(low2,uv).rgb*.2)*s[0]/100.*2.;'),
  'halation@1':wrap('vec3 b=texture(low0,uv).rgb;float l=luma(b);vec3 h=mix(vec3(l),hue(s[3])*l*2.2,.85);return c+h*s[0]/100.*1.6*(1.-smoothstep(.6,1.6,luma(c)));'),
  'lens-blur@1':wrap('vec4 q=texture(low0,uv);return q.a>0.?q.rgb/q.a:c;'),
  // low0 holds a blurred copy of exactly the same area at the same scale.
  'sharpen@1':wrap('vec4 q=textureLod(low0,at,0.);if(q.a<=0.)return c;vec3 a=enc(c),b=enc(q.rgb/q.a);return dec(a+luma(a-b)*s[0]/100.*1.5);'),
  'vignette@1':wrap(`vec2 d=(uv-.5)*2.,wide=aspect>1.?vec2(aspect,1.):vec2(1.,1./aspect);
    float r=mix(length(d)/1.41421356,length(d*wide)/length(wide),s[3]/100.),start=mix(.05,.95,s[1]/100.),soft=mix(.04,.9,s[2]/100.),v=smoothstep(start-soft*.5,start+soft*.5,r),a=s[0]/100.;
    return a>0.?c*(1.-a*v):mix(c,vec3(1),-a*v);`),
  // Grain is fixed to the picture. Where a grain is smaller than a pixel it averages out, as it does when shrinking.
  'grain@1':wrap(`float across=mix(3200.,420.,sqrt(s[1]/100.));vec2 size=aspect>1.?vec2(1.,1./aspect):vec2(aspect,1.);float px=across/max(full.x,full.y),fade=1./max(1.,px*1.1);
    vec2 p=uv*size*across;int n=int(s[3])*31;float g=film(p,n);vec3 k=mix(vec3(g),vec3(g,film(p+91.,n+3),film(p-57.,n+5)),s[2]/100.);
    vec3 e=enc(c);float l=clamp(luma(e),0.,1.);return dec(e+k*fade*s[0]/100.*.32*(.35+2.6*l*(1.-l)));`,NOISE),
  // low1.r says how much of the blurred copy belongs here, so sharp areas keep every pixel of a large picture.
  'depth-blur@1':wrap('vec4 q=texture(low0,uv);return q.a>0.?mix(c,q.rgb/q.a,clamp(texture(low1,uv).r,0.,1.)):c;'),
  'depth-haze@1':wrap(`float far=1.-texture(depth,uv).r,from=s[1]/100.,t=smoothstep(from,max(s[2]/100.,from+.02),far);vec4 q=texture(low0,uv);
    vec3 air=mix(vec3(.62),max(straight(q),vec3(.2)),.45)*vec3(1.+.12*s[3]/100.,1.,1.-.16*s[3]/100.);return mix(c,air,s[0]/100.*t*.95);`),
  // The depth map is treated as a relief. Without one the picture is lit as a flat print.
  'living-light@1':wrap(`vec2 wide=aspect>1.?vec2(1.,1./aspect):vec2(aspect,1.);float R=mix(.04,.6,s[8]/100.);vec4 g=hasDepth>.5?texture(depth,uv):vec4(0);
    vec3 P=vec3(uv*wide,g.r*R),L=vec3(vec2(s[0],s[1])/100.*wide,mix(.02,R+.35,s[2]/100.)),v=L-P;float r=max(length(v),1e-4);
    vec3 N=normalize(vec3(-g.gb*R,1.));float lit=max((dot(N,v/r)+.12)/1.12,0.),reach=mix(.05,.9,s[6]/100.),shade=0.;lit/=1.+pow(r/reach,2.)*3.;
    if(hasDepth>.5&&s[9]>0.)for(int i=1;i<48;i++){float t=float(i)/48.;vec3 p=P+v*t;vec2 q=p.xy/wide;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)break;shade=max(shade,smoothstep(.006,.05,textureLod(depth,q,0.).r*R-p.z)*(1.-t*.5));}
    vec3 k=mix(vec3(1),hue(s[4]),s[5]/100.);k/=mix(1.,luma(k),.5);return c*(1.-s[7]/100.)+c*k*lit*(1.-shade*s[9]/100.)*s[3]/100.*3.;`),
});
export const TOOL_SHADERS=Object.freeze({
  // Turns plain stored bytes into linear light; an sRGB target stores the very same bytes again.
  decode:`${HEAD}void main(){vec4 p=texelFetch(prev,ivec2(gl_FragCoord.xy),0);o=vec4(dec(p.rgb),p.a);}`,
  // Straight sRGB pixels in, or premultiplied linear pixels with transparency.
  source:`${HEAD}void main(){vec4 p=textureLod(prev,rect.xy+at*rect.zw,lod);o=opacity>.5?vec4(p.rgb*p.a,p.a):p;}`,
  bright:`${HEAD}void main(){vec4 p=textureLod(prev,at,0.);vec3 c=straight(p);float t=s[2]/100.,l=max(luma(enc(c)),max(enc(c).r,max(enc(c).g,enc(c).b))*.8);o=vec4(min(c,vec3(16))*smoothstep(t*.9,t*.9+.35,l)*p.a,p.a);}`,
  blur:`${HEAD}void main(){vec4 t=vec4(0);float w=0.,sig=s[0];int r=int(ceil(sig*3.));for(int i=-r;i<=r;i++){float k=exp(-float(i*i)/(2.*sig*sig));t+=textureLod(prev,at+step1*float(i),0.)*k;w+=k;}o=t/w;}`,
  // An even disc, like a round aperture. Bright points weigh more, so they open into clear discs.
  disc:`${HEAD}void main(){vec4 t=vec4(0);float w=0.;for(int i=0;i<96;i++){float r=sqrt((float(i)+.5)/96.),a=float(i)*2.39996323;vec4 p=textureLod(prev,at+vec2(cos(a),sin(a))*r*step1,0.);float k=1.+s[1]/100.*12.*pow(max(luma(p.rgb)-.35,0.),2.);t+=p*k;w+=k;}o=t/w;}`,
  // Sharpens a small depth map against the picture, so its edges follow the edges you see.
  refine:`${HEAD}void main(){vec2 size=vec2(textureSize(low0,0)),here=floor(at*size)+.5;vec3 mine=enc(straight(textureLod(prev,at,lod)));vec4 t=vec4(0);float w=0.;
    for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec2 q=clamp((here+vec2(x,y))/size,.5/size,1.-.5/size),d=q*size-at*size;vec3 e=enc(straight(textureLod(prev,q,s[0])))-mine;float k=exp(-dot(d,d)*.7-dot(e,e)*60.)+1e-6;t+=textureLod(low0,q,0.)*k;w+=k;}o=t/w;}`,
  // Lens blur that respects depth: a sharp subject never smears outwards, and a soft foreground spreads over what is behind it.
  dof:`${HEAD}float coc(float far){float gap=abs(far-s[0]/100.)-s[1]/100.*.5;return clamp(gap/.45,0.,1.);}
    void main(){float z=1.-textureLod(depth,at,0.).r,mine=coc(z),wb=1.,wf=0.,cover=0.;vec4 c=textureLod(prev,at,0.),b=c,f=vec4(0);float px=1./max(max(step1.x*full.x,step1.y*full.y),1.);
    for(int i=0;i<128;i++){float r=sqrt((float(i)+.5)/128.),a=float(i)*2.39996323;vec2 q=at+vec2(cos(a),sin(a))*r*step1;vec4 p=textureLod(prev,q,0.);float far=1.-textureLod(depth,q,0.).r,its=coc(far),k=1.+s[2]/100.*12.*pow(max(luma(p.rgb)-.35,0.),2.);
      if(far<z-.04){float hit=smoothstep(r-px,r+px,its);f+=p*k*hit;wf+=k*hit;cover+=hit/(128.*max(its*its,.01));}
      else{float hit=smoothstep(r-px,r+px,min(its,mine));b+=p*k*hit;wb+=k*hit;}}
    cover=clamp(cover,0.,1.);if(s[3]>.5){o=vec4(max(cover,smoothstep(0.,3.*px,mine)));return;}
    o=mix(b/wb,wf>0.?f/wf:b/wb,cover);}`,
  // s[0] < 0 shows the depth map in gray. Otherwise it is a mask of everything that is farther away than s[0].
  slice:`${HEAD}void main(){float d=texture(depth,vec2(at.x,1.-at.y)).r;if(s[0]<0.){o=vec4(vec3(d),1);return;}o=vec4(smoothstep(-s[1],s[1],1.-d-s[0]));}`,
  show:`${HEAD}void main(){vec4 p=textureLod(prev,vec2(at.x,1.-at.y)*rect.zw+rect.xy,0.);o=vec4(clamp(enc(straight(p)),0.,1.)*p.a,p.a);}`,
});
