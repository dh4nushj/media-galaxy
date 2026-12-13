// All effects use local meshes, with no scene readback or fullscreen passes.
// Colors are authored in display space, matching the backdrop and optical pass.
export const vertex = `
varying vec2 st;
varying vec3 N,V,P;
void main(){
 st=uv; P=position;
 vec4 p=modelViewMatrix*vec4(position,1.);
 V=-p.xyz; N=normalMatrix*normal;
 gl_Position=projectionMatrix*p;
}`
export const header = `
varying vec2 st;
varying vec3 N,V,P;
uniform mat4 modelViewMatrix;
uniform sampler2D fields, convection;
uniform float compactStar, seed, baked;
uniform float clock, power, glow, kind, detail, atmosphere, density, opacity;
uniform vec3 tint, second, sun, axis;
const float tau=6.2831853;
vec3 field(vec2 uv){return texture2D(fields,uv).rgb;}
float sq(float a){return a*a;}
`
export const body = `
void main(){
 vec3 n=normalize(N),eye=normalize(V);
 float mu=max(0.,dot(n,eye));
 vec2 uv=st+vec2(.109*kind+seed,0.);
 vec3 fine=vec3(.5,.7,.5);
 if(baked>0.) fine=texture2D(convection,uv).rgb;
 vec3 f=field(uv);
 if(kind==0.){
   vec3 g=field(uv+vec2(.004*clock,.012*sin(uv.x*tau*3.+clock*.24)));
   // Cycles convection cells advect tangentially under the coarser active regions.
   float knots=g.g*.54+f.r*.46;
   float cell=f.b-.5;
   if(baked>0.){
     vec2 drift=.008*vec2(g.g-.5,f.g-.5)*sin(.43*clock+st.y*8.);
     vec3 boiling=texture2D(convection,uv+drift).rgb;
     cell=.52*(fine.g-.68)+.48*(boiling.g-.68)+.28*(fine.b-.5);
   }
   float umbra=smoothstep(.63,.86,knots+.08*cell);
   float heat=1.035+.23*detail*cell+.40*(f.g-.5)+.21*(g.r-.5)-.67*umbra;
   float limb=.47+.65*pow(mu,.43);
   vec3 c=mix(tint*tint*.84,tint,smoothstep(.46,1.08,heat));
   c+=vec3(.38,.31,.25)*max(0.,heat-.88);
   if(compactStar>.5){
     float arc=exp(-20.*abs(f.r-.53+.08*(fine.b-.5)));
     heat=1.03+.24*cell+.31*arc+.1*(g.r-.5);
     c=mix(vec3(.18,.41,.83),tint,smoothstep(.64,1.28,heat));
   }
   gl_FragColor=vec4(c*heat*limb*power,1.);
   return;
 }
 vec3 light=normalize(mat3(viewMatrix)*sun);
 float day=dot(n,light), phase=smoothstep(-.13,.24,day);
 float ice=smoothstep(.78,.99,abs(P.y)+.14*(f.g-.4));
 float rock=.69*f.r+.23*f.g+.08*f.b+.061*(fine.b-.5);
 // Reconstruct the surface gradient in view space from the crater height.
 if(baked>0. && kind<4.){
   float height=(fine.r-.5)*.031+(fine.b-.5)*.003+(f.b-.5)*.002;
   vec3 dx=dFdx(-V), dy=dFdy(-V);
   vec3 a=cross(dy,n), b=cross(n,dx);
   float det=dot(dx,a);
   vec3 grad=(a*dFdx(height)+b*dFdy(height))*length(modelViewMatrix[0].xyz);
   float landMask=kind==2.?smoothstep(.53,.59,rock)*.25:1.;
   n=normalize(n-landMask*sign(det)*grad/max(abs(det),.00001));
   day=dot(n,light);
   phase=smoothstep(-.11,.18,day);
 }
 vec3 c=tint*(.30+1.15*rock+.22*detail*(f.b-.5));
 vec3 scatter=vec3(.0);
 if(kind==2.){
   float land=smoothstep(.52,.545,rock);
   c=mix(vec3(.009,.056,.16)+vec3(.02,.107,.2)*f.r+vec3(.028,.26,.21)*smoothstep(.464,.535,rock),
     mix(vec3(.16,.28,.18),vec3(.72,.56,.33),smoothstep(.39,.85,f.g+.13*f.b)),land);
   c=mix(c,vec3(.89),ice);
   vec2 flow=uv+vec2(.024*f.r+.003*clock,.014*f.g+.008*(fine.b-.5));
   float cloud=smoothstep(.525,.807,field(flow).g+.18*(fine.b-.5)+.12*(field(flow*vec2(3.,1.)).b-.5));
   c*=1.-.37*smoothstep(.51,.82,field(flow+.004).g);
   c=mix(c,vec3(.96),cloud);
   c+=.55*(1.-cloud)*(1.-land)*pow(max(0.,dot(reflect(-light,n),eye)),58.);
   scatter=mix(vec3(.85,.25,.06),vec3(.13,.47,.89),smoothstep(-.18,.13,day))*atmosphere*pow(1.-mu,2.4)*smoothstep(-.29,.24,day);
 }else if(kind>=4.){
   // Deflect zonal lanes around a travelling elliptical storm.
   vec2 storm=vec2(fract(uv.x+.0017*clock+.25)-.5,P.y+.22);
   float oval=length(storm*vec2(15.,7.4));
   float swirl=kind==4.?exp(-oval*oval*.83):0.;
   float y=P.y+.16*swirl*storm.x*15.+.021*(f.r-.5)+.026*(fine.b-.5);
   float shear=sin(y*28.+.06*clock);
   float lanes=field(vec2(.317,y*.36+.5)).b;
   float waves=.19*sin(y*25.)+.106*sin(y*58.+shear)+.075*sin(y*187.+f.r*3.)+.47*(lanes-.5);
   vec3 pale=kind==5.?vec3(.97,.88,.69):vec3(.98,.91,.82)*sqrt(tint);
   vec3 dark=kind==4.?vec3(.46,.213,.113):tint*.52;
   c=mix(dark,pale,clamp(.65+waves+.32*(fine.b-.5)+.24*(f.g-.5),0.,1.));
   if(kind==4.){
     float angle=atan(storm.y,storm.x*2.);
     float vortex=sin(13.*oval+2.*angle+f.g*5.+fine.b*2.);
     c=mix(c,vec3(.72,.32,.156)+.067*vortex+.17*(fine.b-.5),swirl*.91);
   }
   c+=detail*.08*(f.b-.5);
   if(kind==5. && length(axis)>.1){
     vec3 a=mat3(viewMatrix)*axis;
     float s=-dot(n,a)/(dot(light,a)+.0001);
     float r=length(n+s*light);
     if(s>0.) c*=1.-.51*smoothstep(1.22,1.29,r)*(1.-smoothstep(2.04,2.18,r));
   }
 }else{
   c+=vec3(.15,.11,.08)*smoothstep(.37,.42,rock);
   c*=1.+.22*detail*(field(uv+vec2(.001,.002)).r-f.r);
 }
 c=c*(.038+.98*phase*sqrt(max(0.,day)))+scatter;
 gl_FragColor=vec4(c*power,1.);
}`
export const rings = `
void main(){
 float r=length(P.xy);
 float grain=field(vec2(.375,r*.43)).b-.5;
 float strata=field(vec2(.413,r*.43)).r-.5;
 float band=.59+.09*sin(35.*r)+.64*strata+.48*grain;
 band+=.105*sin(378.*r+grain*2.)*exp(-61.*fwidth(r));
 band*=.44+.56*smoothstep(1.4,1.56,r);
 band*=1.-.53*smoothstep(1.86,1.89,r);
 float gap=smoothstep(.012,.03,abs(r-1.82))*smoothstep(.0,.012,abs(r-2.023));
 vec3 dir=normalize(mat3(viewMatrix)*sun);
 vec3 pos=normalize(mat3(modelViewMatrix)*P)*r;
 float shade=dot(pos,dir)<0.?smoothstep(.94,1.04,length(cross(pos,dir))):1.;
 vec3 c=mix(vec3(.55,.45,.37),vec3(1.,.945,.83),band);
 gl_FragColor=vec4(c*power*(.12+.88*shade),gap*clamp(band,0.,1.)*smoothstep(1.22,1.42,r)*(1.-smoothstep(2.05,2.18,r)));
}`
export const haloVertex = `
varying vec2 st;
void main(){
 st=uv;
 vec4 p=modelViewMatrix[3];
 p.xy+=position.xy*length(modelMatrix[0].xyz);
 gl_Position=projectionMatrix*p;
}`
export const halo = `
varying vec2 st;
uniform mat4 modelViewMatrix;
uniform sampler2D fields, convection;
uniform float compactStar, seed, baked;
uniform vec3 tint;
uniform float glow,power,clock;
void main(){
 vec2 p=st*2.-1.;
 float r=length(p)*4.;
 float a=atan(p.y,p.x)/6.2831853;
 float stream=texture2D(fields,vec2(a+.003*clock,.3+.04*r-.018*sin(clock*.3))).g;
 float h=max(0.,r-1.);
 float rays=texture2D(fields,vec2(2.*a+.006*clock+.015*h,.42+.065*r)).b;
 float flare=pow(stream,3.)*exp(-4.4*h)*(.35+.86*rays);
 float e=.52*exp(-14.*h)+.36*exp(-2.56*h)*(.24+1.1*stream)+.13*exp(-h)+.81*flare;
 gl_FragColor=vec4(tint,power*glow*e*smoothstep(.88,1.02,r)*(1.-smoothstep(2.5,4.,r)));
}`
// Integrate a Gaussian cross-section at the ray's nearest point to the
// magnetic axis. The taper and travelling knots live in beam coordinates.
export const beam = `
void main(){
 vec3 a=normalize(modelViewMatrix[1].xyz);
 vec3 p=-V-modelViewMatrix[3].xyz;
 vec3 ray=normalize(V);
 float d=dot(ray,a);
 float t=(d*dot(p,a)-dot(p,ray))/max(.0001,1.-d*d);
 vec3 nearP=p+t*ray;
 float h=dot(nearP,a)/length(modelViewMatrix[1].xyz);
 float r=length(nearP-dot(nearP,a)*a)/length(modelViewMatrix[0].xyz);
 float l=abs(h);
 float w=.091+.62*l+.085*sin(l*11.-clock*.61)*l;
 float knot=field(vec2(l-.16*clock,r*.27+.34)).g;
 float plume=field(vec2(l*.52-.095*clock,r*.54+.23)).r;
 w*=.85+.32*plume;
 float rayLight=(.53*exp(-sq(2.6*r/w))+.33*exp(-sq(r/w))+.18*exp(-sq(.65*r/w)));
 rayLight+=.24*exp(-sq((r/w-.73)*5.))*knot+.12*exp(-sq((r/w-1.14)*4.))*plume;
 float tail=(1.-smoothstep(.18,1.,l))*(.47+.67*exp(-5.*l));
 vec3 c=mix(vec3(.15,.45,1.),vec3(.75,.94,1.),exp(-sq(3.*r/w)));
 gl_FragColor=vec4(c,rayLight*tail*power*density*(.48+.68*knot+.3*plume)*(1.-smoothstep(.78,1.,r)));
}`
// Intersecting, corrugated sheets. Derivative widths keep the projected
// shock fronts thin without aliasing on the far side of the shell.
export const shell = `
void main(){
 vec2 p=st+vec2(kind*.221,0.);
 vec3 a=field(p), b=field(vec2(p.x*2.+.043*a.r,p.y+.046*(a.g-.5)));
 vec3 gas=b;
 if(baked>0.) gas=texture2D(convection,p+.039*b.rg).rgb;
 float limb=1.-abs(dot(normalize(N),normalize(V)));
 float veil=smoothstep(.34,.77,.64*a.r+.36*b.r);
 float dust=(.11*a.g+.13*b.g)*(.24+1.33*gas.b);
 float shock=a.r+.13*(a.g-.5)+.066*(b.g-.5)+.021*(gas.b-.5);
 float x=(shock-.54)*7.;
 float width=.042+min(.27,fwidth(x)*.48);
 float filament=exp(-sq((fract(x+.5)-.5)/width))*.045/width;
 float hot=pow(limb,3.)*(.24+.76*b.g);
 float knots=detail*pow(b.g,3.)*gas.b;
 float core=smoothstep(.22,.85,b.g)*(.14+.86*gas.b);
 float ridge=exp(-sq((fract(x+.38)-.5)/(.04+width)))*core;
 filament=filament*(.36+1.17*gas.b)+.27*ridge;
 vec3 c=mix(second,tint,smoothstep(.36,.69,b.r+.32*(a.g-.5)-.018*kind));
 float k=(.055+.97*veil)*(.12+.88*a.g);
 vec3 light=c*(dust*opacity*k+(.92*filament+.27*hot+.63*knots)*k*density);
 light+=glow*mix(second,tint,a.r)*veil*.071*gas.b;
 gl_FragColor=vec4(light*power,1.);
}`

export const air = `
void main(){
 float rim=1.-abs(dot(normalize(N),normalize(V)));
 float day=dot(normalize(N),normalize(mat3(viewMatrix)*sun));
 float haze=smoothstep(.58,.73,rim)*(1.-smoothstep(.72,.99,rim));
 gl_FragColor=vec4(.22,.56,1.,haze*smoothstep(-.35,.48,day)*atmosphere*.46*power);
}`
export const wind = `
void main(){
 vec3 gas=field(st+vec2(.008*clock,0.));
 float dust=pow(gas.g,3.)*smoothstep(.28,.87,gas.r);
 float edge=pow(1.-abs(dot(normalize(N),normalize(V))),3.);
 gl_FragColor=vec4(.32,.59,1.,dust*(.35+.73*edge)*power*glow);
}`
