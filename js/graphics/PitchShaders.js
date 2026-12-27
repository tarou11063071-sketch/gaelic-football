'use strict';
/* ---------------------------------------------------------------------
   PitchShaders  (空・芝・白線・スタジアムのシェーダー)
   --------------------------------------------------------------------- */
const GLSL_COMMON = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec3 uCam; uniform float uTime;
uniform vec3 uSunDir, uSunCol, uAmb, uSkyTop, uSkyHor, uFogCol;
uniform float uFogDen, uNight, uWet, uRain, uCloud, uOvercast, uExposure;
uniform vec3 uFlood[4]; uniform vec2 uCloudOff; uniform sampler2D uNoise;
vec3 tonemap(vec3 c){ c *= uExposure; c = clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14), 0., 1.); return pow(c, vec3(1./2.2)); }
vec3 floodLight(vec3 P, vec3 N){
  vec3 s = vec3(0.);
  for (int i=0;i<4;i++){
    vec3 L = uFlood[i]-P; float d2 = dot(L,L); L /= sqrt(d2);
    float spot = .42 + .72*smoothstep(125., 25., length(P.xy - uFlood[i].xy*.30));
    s += vec3(1.,1.02,1.07) * max(dot(N,L),0.) * spot * 12500./(d2+3500.);
  }
  return s*uNight;
}
vec3 applyFog(vec3 c, vec3 P, float t){
  float n = texture(uNoise, P.xy*.006 + uCloudOff*3.).r;
  float f = 1.-exp(-t*uFogDen*(.62+.76*n) - max(t-300.,0.)*.00055);
  return mix(c, uFogCol, f);
}`;

const GROUND_VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(p*2.-1., 0., 1.); }`;

const GROUND_FS = () => { const P = CONFIG.pitch, G = v => Number(v).toFixed(4); return GLSL_COMMON + `
uniform vec3 uR, uU, uF; uniform float uFocal; uniform vec2 uCenter; uniform int uSteps;
uniform sampler2D uTurf, uMask, uBlade; uniform vec4 uStand; // near, far, left, right
out vec4 o;
const vec2 TURF = vec2(${G(P.turfHX)}, ${G(P.turfHY)});
const float LW = ${G(P.lineWidth)}, HX = ${G(P.hx)}, HY = ${G(P.hy)}, TILE = 4.6, LAYER = .060;

float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }

float lum3(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }

/* ---- 空 ---- */
/* 地平線の丘。近い丘ほど緑が濃く、遠い丘は空の色に溶ける */
vec3 hills(vec3 d, vec3 c){
  float a = atan(d.x, d.y)*.95, h = d.z/max(length(d.xy),.01);
  for (int i=0;i<2;i++){
    float k = float(i), e = .004+.007*k + .030*(texture(uNoise, vec2(a*(1.-k*.45)+.13+k*.4, .21+k*.3)).r-.30);
    vec3 g = mix(vec3(.045,.075,.045)*(lum3(uAmb)+lum3(uSunCol)*.4), uFogCol, .66-.26*k);
    c = mix(c, g, smoothstep(.0018,-.0018, h-e));
  }
  return c;
}
vec3 sky(vec3 d, bool detail){
  float h = max(d.z, 0.), s = max(dot(d, uSunDir), 0.);
  vec3 c = mix(uSkyHor, uSkyTop, 1.-exp(-h*4.6));
  c += uSunCol*(pow(s,1800.)*14. + pow(s,90.)*.16 + pow(s,7.)*.060)*(1.-uOvercast);
  if (detail) {
    vec2 q = d.xy/(d.z+.16)*.17 + uCloudOff;
    float n = texture(uNoise,q).r*.62 + texture(uNoise,q*2.7+.3).g*.27 + texture(uNoise,q*7.1).g*.11;
    float th = mix(.80,.20,uCloud), cov = smoothstep(th, th+.26, n);
    float thick = smoothstep(th+.05, th+.5, n);
    vec3 lit = uSunCol*(.24+.35*pow(s,4.)) + mix(uSkyHor,uSkyTop,.3)*.95;
    vec3 cc = mix(lit, mix(uSkyHor,uSkyTop,.5)*.72, thick*.75);
    cc += uNight*vec3(.012,.014,.02);
    c = mix(c, cc, cov*smoothstep(.0,.10,h)*.92);
    if (uNight>.5) { vec2 g = floor(d.xy/(d.z+.3)*190.); c += step(.9985,hash(g))*.35*(1.-cov)*(1.-uOvercast)*smoothstep(.1,.4,h); }
    c = hills(d, c);
  }
  return c;
}

/* ---- 公式ライン。数式で描くので、どれだけ寄っても輪郭がぼけない ---- */
float band(float s, float w, float aa){ w = max(w, aa*.85); return clamp((s+w*.5)/aa+.5,0.,1.)-clamp((s-w*.5)/aa+.5,0.,1.); }
float inside(float v, float a, float b, float aa){ return clamp((v-a)/aa+.5,0.,1.)*clamp((b-v)/aa+.5,0.,1.); }
float pitchLines(vec2 P, vec2 fw){
  vec2 a = abs(P); float ax = max(fw.x,.004), ay = max(fw.y,.004), h = LW*.5;
  float inX = inside(a.x,-1.,HX+h,ax), inY = inside(a.y,-1.,HY+h,ay), m;
  m = band(a.x-HX, LW, ax)*inY;                                   // エンドライン
  m = max(m, band(a.y-HY, LW, ay)*inX);                           // サイドライン
  m = max(m, band(a.x-(HX-13.), LW, ax)*inY);                     // 13m
  m = max(m, band(a.x-(HX-20.), LW, ax)*inY);                     // 20m
  m = max(m, band(a.x-(HX-45.), LW, ax)*inY);                     // 45m
  m = max(m, band(a.x-(HX-65.), LW, ax)*inY);                     // 65m
  float seg = mod(a.y, 3.2), dash = max(step(a.y, 5.), inside(seg, .6, 2.6, ay));
  m = max(m, band(P.x, LW, ax)*inY*dash);                         // ハーフウェイ (中央10mは実線、外側は破線)
  float sr = ${G(P.smallRect.width / 2)}, lr = ${G(P.largeRect.width / 2)};
  m = max(m, band(a.x-(HX-${G(P.smallRect.depth)}), LW, ax)*inside(a.y,-1.,sr+h,ay)); // スモールレクタングル
  m = max(m, band(a.y-sr, LW, ay)*inside(a.x, HX-${G(P.smallRect.depth)}, HX, ax));
  m = max(m, band(a.y-lr, LW, ay)*inside(a.x, HX-${G(P.largeRect.depth)}, HX, ax));   // ラージレクタングル
  vec2 d = vec2(a.x-(HX-20.), P.y); float r = length(d); vec2 n = d/max(r,.01);
  m = max(m, band(r-${G(P.dRadius)}, LW, length(n*vec2(ax,ay)))*clamp((HX-20.-a.x)/ax+.5,0.,1.)); // 20mライン上の半円
  d = vec2(a.x-HX, P.y); r = length(d); n = d/max(r,.01);
  m = max(m, band(r-${G(P.arcRadius)}, LW, length(n*vec2(ax,ay)))*clamp((HX-20.-a.x)/ax+.5,0.,1.)); // 40mアーク
  d = vec2(a.x-(HX-${G(P.penaltySpot)}), P.y); r = length(d);
  m = max(m, clamp((.13-r)/max(ax,ay)+.5,0.,1.));                 // ペナルティスポット
  return m;
}

/* ---- スタンドの影 ---- */
float sunVis(vec2 P){
  vec3 S = uSunDir;
  float tx = abs(S.x)<1e-3 ? 1e6 : (sign(S.x)*97.-P.x)/S.x, ty = abs(S.y)<1e-3 ? 1e6 : (sign(S.y)*66.-P.y)/S.y;
  float t = min(tx,ty), H = tx<ty ? (S.x>0.?uStand.w:uStand.z) : (S.y>0.?uStand.y:uStand.x);
  float e = .4+t*.012;
  return smoothstep(H-e, H+e, t*S.z);
}

/* ---- 雨粒の波紋 ---- */
vec2 ripples(vec2 p){
  vec2 g = vec2(0.);
  for (int i=0;i<3;i++){
    float s = .62+float(i)*.23; vec2 q = p/s+float(i)*7.3, c = floor(q); float rnd = hash(c+float(i)*13.), T = uTime*1.25+rnd*9., k = fract(T);
    vec2 ce = (c+.28+.44*vec2(hash(c+floor(T)), hash(c.yx+floor(T)+3.)))*s, d = q*s-ce; float r = length(d)+1e-4, w = r-k*.30;
    g += d/r*sin(w*70.)*exp(-w*w*1100.)*(1.-k);
  }
  return g;
}

vec3 ground(vec2 P, vec3 dir, float t, vec2 fw){
  vec2 uv = P/TURF*.5+.5;
  vec3 mk = texture(uMask, uv).rgb;
  float outX = max(abs(P.x)-${G(P.boardX)}, abs(P.y)-${G(P.boardY)});
  float mpp = max(fw.x, fw.y*.22), det = 1.-smoothstep(.022,.13,mpp);
  /* 草の層を視線に沿って進み、最初にぶつかった葉を採用する (立体感のある草丈) */
  vec2 slope = dir.xy/max(-dir.z,.07)*LAYER; float lod = max(log2(max(mpp*1024./TILE,1.))-.75, 0.);
  vec2 bl = vec2(.5); float hit = .0;
  for (int i=0;i<uSteps;i++){
    float h = 1.-(float(i)+.5)/float(uSteps);
    vec2 s = textureLod(uBlade, (P-slope*h)/TILE, lod).rg;
    hit = h; bl = s; if (s.r > h) break;
  }
  bl.r = clamp(.5+(bl.r-.44)*(1.0+lod*.34), 0., 1.);        // 遠目に見ても葉のざらつきが残るようにする
  float clump = texture(uNoise, P*.83).g, clump2 = texture(uNoise, P*.093).r;
  vec3 alb = texture(uTurf, uv).rgb;
  alb *= mix(1., .36+1.12*bl.r+.22*hit, det) * (.92+.16*clump);
  alb = mix(alb, alb*vec3(1.22,1.05,.72), (bl.g-.35)*.65*det);
  /* 摩耗: 草丈より深く踏まれた所だけ土がのぞく */
  float soil = smoothstep(.02,.30, mk.r*1.34-.26-bl.r*.62*mix(.6,1.,det)+(clump-.5)*.55);
  vec3 dirt = mix(vec3(.150,.112,.060), vec3(.245,.196,.112), clump2)*(.72+.5*bl.g);
  alb = mix(alb, dirt, soil);
  /* 白線: 葉の先に乗った塗料。根元と擦れた所では薄い */
  float ln = pitchLines(P, fw);
  float paint = ln*mix(.90, smoothstep(.12,.52,bl.r+hit*.25), det*.75)*(1.-soil*.42)*(.80+.20*clump2);
  alb = mix(alb, vec3(.80,.83,.79), paint*.93);
  /* ボードの外側は舗装 */
  float pave = smoothstep(.0,.05,outX);
  vec3 tar = vec3(.085,.088,.088)*(.75+.5*clump);
  alb = mix(alb, tar, pave);
  /* スタンドの外: 畑と生け垣 */
  float far = smoothstep(18., 26., max(abs(P.x)-97., abs(P.y)-74.));
  if (far > 0.) {
    vec2 q = P*.011 + .35*vec2(texture(uNoise,P*.0011).r, texture(uNoise,P*.0011+.4).r), id = floor(q), e = abs(fract(q)-.5);
    float hedge = smoothstep(.455,.475, max(e.x,e.y)), tr = smoothstep(.56,.66, texture(uNoise,P*.006).g);
    vec3 fld = mix(vec3(.055,.095,.028), vec3(.13,.145,.045), hash(id))*(.8+.4*clump2);
    alb = mix(alb, mix(fld, vec3(.018,.036,.014), max(hedge,tr)), far);
  }

  float wet = uWet; alb *= mix(1., .60, wet);
  vec3 N = normalize(vec3((bl.g-.5)*.55*det*(1.-soil), (bl.r-.5)*.45*det, 1.));
  float cloudSh = 1.-.34*smoothstep(.50,.78,texture(uNoise, P*.0024+uCloudOff*2.).r)*(1.-uOvercast)*min(uCloud*1.6,1.);
  float vis = mix(sunVis(P), 1., far)*cloudSh;
  vec3 sun = uSunCol*vis, L = sun*max(dot(N,uSunDir),0.);
  /* 逆光の芝は光を透かして明るく見える */
  float back = pow(max(dot(normalize(dir.xy), normalize(uSunDir.xy)),0.),2.5)*(1.-uSunDir.z);
  L += sun*back*.30*(1.-soil)*(1.-pave);
  L += sun*(1.-uSunDir.z)*.20*(.35+bl.r)*(1.-soil)*(1.-pave);   // 立っている葉は低い光も受け止める
  vec3 P3 = vec3(P,0.);
  L = mix(L, vec3(lum3(L))*vec3(1.02,1.,.94)*.62, far);
  vec3 fl = floodLight(P3, N)*(1.-far);
  vec3 c = alb*(L + uAmb*(.80+.20*bl.r) + fl);
  if (far > 0. && uNight > .0) {                             // 夜の家々の明かり
    vec2 q = P/26., id = floor(q), f = fract(q)-.5; float on = step(.93, hash(id+3.1));
    c += on*uNight*vec3(1.,.72,.38)*exp(-dot(f,f)*mix(260.,40.,smoothstep(200.,1200.,t)))*1.3*far;
  }
  vec3 V = -dir;
  /* 葉の表面の淡い照り */
  float fr = pow(1.-max(V.z,0.),4.);
  vec3 H1 = normalize(uSunDir+V);
  c += sun*pow(max(dot(N,H1),0.),18.)*.030*(1.-soil);
  c += mix(uSkyHor,uSkyTop,.5)*fr*.030*(1.-pave);
  if (wet > .01) {
    float pud = smoothstep(.62,.80, mk.g+soil*.12+pave*.12)*smoothstep(.25,.9,wet);
    vec2 rip = ripples(P)*uRain*(1.-smoothstep(.02,.09,mpp));
    vec3 Nw = normalize(vec3(rip*.34*mix(.35,1.,pud) + (bl.rg-.5)*.20*det*(1.-pud), 1.));
    vec3 rf = reflect(dir, Nw); rf.z = abs(rf.z);
    float F = .03+.97*pow(1.-max(dot(V,Nw),0.),5.);
    vec3 env = sky(rf,false)*smoothstep(.02,.34,rf.z+.06);
    c = mix(c, c*.62+env*F*1.5, pud*.85);
    c += env*F*.32*wet*(.35+.65*bl.r)*(1.-pud);
    c += env*max(length(rip)-.25,0.)*.22*wet;
    for (int i=0;i<4;i++){
      vec3 Lf = normalize(uFlood[i]-P3), Hf = normalize(Lf+V);
      float s1 = max(dot(Nw,Hf),0.);
      c += uNight*vec3(1.,1.02,1.08)*(pow(s1,2600.)*2.6*pud + pow(s1,60.)*.16*(.3+bl.r) + pow(s1,9.)*.022*bl.r);
    }
    c += sun*pow(max(dot(Nw,H1),0.),120.)*.5*wet;
  }
  return applyFog(c, P3, t);
}

void main(){
  vec2 px = gl_FragCoord.xy-uCenter;
  vec3 dir = normalize(uF*uFocal + uR*px.x + uU*px.y);
  float dz = min(dir.z, -.0008), t = -uCam.z/dz;
  vec2 P = uCam.xy+dir.xy*t;
  vec2 fw = abs(dFdx(P))+abs(dFdy(P));
  vec3 c;
  if (dir.z < -.0009 && t < 3000.) c = ground(P, dir, t, fw);
  else { c = sky(dir, true); c = mix(c, uFogCol, (1.-exp(-uFogDen*240.))*exp(-max(dir.z,0.)*3.)); }
  o = vec4(tonemap(c), 1.);
}`; };

const MESH_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec2 aUV; layout(location=3) in vec4 aCol;
uniform mat4 uVP; out vec3 vP, vN; out vec2 vUV; out vec4 vC;
void main(){ vP=aPos; vN=aNor; vUV=aUV; vC=aCol; gl_Position=uVP*vec4(aPos,1.); }`;

const MESH_FS = GLSL_COMMON + `
uniform int uMode; uniform float uEmissive, uCheer; uniform sampler2D uTex;
in vec3 vP, vN; in vec2 vUV; in vec4 vC; out vec4 o;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
void main(){
  vec3 alb = vC.rgb, N = normalize(vN); float a = 1., flash = 0.;
  if (uMode == 1) { vec4 t = texture(uTex, vUV); alb *= t.rgb; a = t.a; if (a < .5) discard; }
  if (uMode == 2) {                                      // 観客: 席ごとに明るさと動きを変える
    vec2 cell = vec2(floor(vUV.x*96.), floor(vUV.y*8.)+floor(vP.z*2.)*3.), sz = vec2(textureSize(uTex, 0));
    float lod = max(log2(max(length(dFdx(vUV)*sz), length(dFdy(vUV)*sz)))+.8, 2.1); // 望遠レンズの被写界深度: 寄るほど背景がぼける
    float h = hash(cell), mv = sin(uTime*(1.6+h*2.+uCheer*7.)+h*40.), row = floor(vUV.y*8.);
    vec2 uv = vUV + vec2(mv*.0004, -max(mv,0.)*(.0010+uCheer*.0190*step(.3,h)));
    vec4 t = textureLod(uTex, vec2(uv.x, clamp(uv.y, (row+.03)/8., (row+.97)/8.)), lod);
    a = clamp((t.a-.42)/max(fwidth(t.a),.05)+.5, 0., 1.); if (a < .05) discard;
    alb *= t.rgb*(.62+.46*h);
    vec2 fc = (fract(vUV*vec2(96.,8.))-vec2(.5,.62))*vec2(1.,3.);
    flash = step(.99985, hash(cell+floor(uTime*7.)))*uNight*(.5+uCheer*2.)*exp(-dot(fc,fc)*14.);
  }
  vec3 V = uCam-vP; float dist = length(V); if (dot(N,V)<0.) N = -N;
  vec3 c = alb*(uSunCol*max(dot(N,uSunDir),0.)*vC.a*(1.-.25*float(uMode==2)) + uAmb*(.50+.50*vC.a)*(.8+.2*N.z));
  c += alb*(floodLight(vP, N)*.55*vC.a + uNight*(.10+.16*vC.a));
  c += alb*uEmissive + flash*3.;
  c += alb*uWet*pow(1.-max(dot(N,normalize(V)),0.),4.)*uSkyHor*.6;
  o = vec4(tonemap(applyFog(c, vP, dist)), uMode == 2 ? a : 1.);
}`;
