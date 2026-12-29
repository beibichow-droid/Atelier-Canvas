import{bK as Jt,b$ as Ke,dG as ea,cZ as ta,dH as aa,dI as sa,ba as H,dJ as ze,bH as de,dK as pe,dL as ra,dM as oa,dN as ia,aH as wt,dO as na,dP as z,dQ as la,dR as ht}from"./index-CAkPgY5s.js";import{W as _t,f as ca,C as me,a as ha,b as ua,N as be,T as da,c as pa,M as ma}from"./terrainGLSL-BXvku66B.js";import{P as Ne,B as Se,T as fa}from"./terrainColor.glsl-CHNaiMTi.js";import{g as fe,p as ut,s as E,e as ga}from"./noiseStackCodegen-D6aNz4i_.js";import{d as Ct,b as va,W as xa,c as At}from"./waterLightingGLSL-DmiPNAFH.js";import{ShaderMaterial as Me,DoubleSide as Qe,BufferGeometry as ya,BufferAttribute as ie,Sphere as Lt,Vector3 as le,Frustum as ba,Matrix4 as kt,InstancedBufferAttribute as Sa,DynamicDrawUsage as dt,InstancedMesh as Ma,Mesh as Ye,Group as wa,PlaneGeometry as Dt,WebGLRenderTarget as _a,LinearFilter as pt,RGBAFormat as Ca,HalfFloatType as Aa,NoColorSpace as La,Vector2 as De,Scene as ka,Camera as Da,FrontSide as Ta}from"./three-BmFnT5so.js";import{T as Tt,o as Pa}from"./TerrainMaterial-Blv849wT.js";import{installSurfaceMaterialBackend as $a}from"./SurfaceArrayGLSL-D5Kfjido.js";import{N as Ra}from"./masks-C1f6OG5Y.js";import{S as Fa,a as za}from"./terrainSurfaceTextureGLSL-COvFRVkA.js";const Pt={terrainDetailQuality:["uTerrainDetailQuality",3,0,3],terrainDetailScale:["uTerrainDetailScale",.16,.04,.6],terrainDetailStrength:["uTerrainDetailStrength",.72,0,1.6],terrainDetailNormal:["uTerrainDetailNormalStrength",.42,0,1],terrainDetailNear:["uTerrainDetailNear",80,10,180],terrainDetailFar:["uTerrainDetailFar",190,40,420],terrainRockSlope:["uTerrainRockSlope",.28,.08,.72],terrainRockSharpness:["uTerrainRockSharpness",.14,.04,.35],terrainTriplanar:["uTerrainTriplanar",!0],terrainShoreRange:["uTerrainShoreRange",18,2,60],terrainShoreWetness:["uTerrainShoreWetness",.35,0,1],terrainDetailOpacity:["uTerrainDetailOpacity",1,0,1],terrainMicroDetail:["uTerrainMicroDetail",.6,0,1],terrainMacroVariation:["uTerrainMacroVariation",.5,0,1]},$t={visualsTerrainColorVariation:["uVisualTerrainColorVariation",.36,0,2],visualsTerrainHeightDetail:["uVisualTerrainHeightDetail",.42,0,2],visualsWetShoreStrength:["uVisualWetShoreStrength",.55,0,2],visualsRockDetail:["uVisualRockDetail",.45,0,2],visualsSoilDetail:["uVisualSoilDetail",.35,0,2],visualsSandDetail:["uVisualSandDetail",.38,0,2],visualsFoamBreakup:["uVisualFoamBreakup",.45,0,2],visualsWetSandRange:["uVisualWetSandRange",18,0,1e3],visualsShallowWaterSoftness:["uVisualShallowWaterSoftness",.38,0,2]},Na={biomeScale:["uBiomeScale",.01,1e3],moistScale:["uMoistScale",.01,1e3],moistBias:["uMoistBias",-10,10],tempBias:["uTempBias",-10,10],biomeDebug:["uBiomeDebug",!1],snowLine:["uSnowLine",-1e5,1e5],normalStrength:["uNormalStrength",0,10],aoStrength:["uAO",0,10],aoRidge:["uAORidge",0,10],rockSlopeLo:["uRockSlopeLo",0,2],rockSlopeHi:["uRockSlopeHi",0,2],snowSlopeMin:["uSnowSlopeMin",0,2],snowSlopeMax:["uSnowSlopeMax",0,2]},Ea={...Object.fromEntries(Object.entries(Na).map(([s,e])=>[s,[e[0],Jt[s]??(typeof e[1]=="boolean"?e[1]:0),...typeof e[1]=="boolean"?[]:e.slice(1)]])),...Pt,...$t},Os=Object.fromEntries(Object.entries(Ea).map(([s,e])=>[s,e[1]])),Oa={paletteSaturation:1,paletteContrast:1,paletteTint:[1,1,1],sunColor:[1,.94,.82],sunIntensity:1.25,skyAmbient:[.36,.46,.62],groundBounce:[.2,.16,.11]};function Bs(s={}){return Object.fromEntries(Object.keys(Oa).filter(e=>s[e]!==void 0).map(e=>[e,structuredClone(s[e])]))}function Rt(s,e,a){for(const[o,[r,c]]of Object.entries(a)){const l=e[o]??c;s[r]&&(s[r].value=typeof l=="boolean"?Number(l):l)}}function Ws(s,e={}){Rt(s,e,Pt),s.uTerrainDetailFar.value=Math.max(s.uTerrainDetailNear.value+1,s.uTerrainDetailFar.value)}function Gs(s,e={}){Rt(s,e,$t)}const Ft=fe(Ke()),zt=`
${_t}
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = waterClipPosition(wp);
}
`,Ba=(s,e=!1)=>{const{dependencies:a,terrainHeightFunction:o}=va(s,e);return`
precision highp float;

${me}
${ha}
${a}
${xa}
${Ne}
${o}
${At}

uniform float uWaterAnim;
uniform float uWaterFadeStart;   // distance from camera where fade begins
uniform float uWaterFadeEnd;     // distance from camera where water is fully transparent

// Quality controls — all uniforms so quality sliders never recompile the
// shader. Defaults (quality 2, factors 1.0) reproduce the original visuals.
uniform float uWaterQuality;     // 0 = low, 1 = medium, 2 = high
uniform float uWaterDetail;      // secondary ripple octave amount
uniform float uWaterReflection;  // sun glints + sky fresnel strength
uniform float uWaveComplexity;   // ripple normal strength
uniform float uFoamWidth;        // visible shoreline distance
uniform float uVisualFoamBreakup;
uniform float uVisualShallowWaterSoftness;

varying vec3 vWorldPos;

// Scrolling value-noise ripple height; the fine second octave is skipped
// entirely on low quality (coherent uniform branch — real GPU savings).
float rippleAt(vec2 p, float t) {
  float h = vnoise(p + vec2(t * 0.6, t * 0.45));
  if (uWaterQuality > 0.5) {
    h += 0.5 * uWaterDetail * vnoise(p * 2.7 - vec2(t * 0.8, t * 0.3));
  }
  return h;
}

void main() {
  vec2 xz = vWorldPos.xz;

#ifndef INFINITE_MODE
  // tile assembly: the water plane spans the union bbox but only occupied cells
  // should render water (prevents blue over empty/ghost cells at shallow angles).
  if (waterTileOccupiedAt(xz) < 0.5) discard;
#endif

  // Restore the stable 1.0.0-b coastline authority: the same exact height field
  // drives both the water wet mask and its foam/depth shading. Clamping this
  // value made every point on the plane wet and detached foam from the relief.
  float floorH = waterTerrainHeightAt(xz);
  float depth = uSeaLevel - floorH;
  if (depth <= 0.02) discard;

  // animated ripple normal from two scrolling value-noise fields
  float t = uTime * uWaterAnim;
  float e = 1.6;
  vec2 rp = xz * 0.055;
  float r0 = rippleAt(rp, t);
  float rX = rippleAt(rp + vec2(e * 0.055, 0.0), t);
  float rZ = rippleAt(rp + vec2(0.0, e * 0.055), t);
  float nStr = 1.6 * uWaveComplexity;
  vec3 n = normalize(vec3(-(rX - r0) * nStr, 1.0, -(rZ - r0) * nStr));

  float shoreSoft = clamp(uVisualShallowWaterSoftness, 0.0, 1.0);
  float dGrade = clamp(depth / mix(55.0, 74.0, shoreSoft), 0.0, 1.0);
  vec3 col = mix(uColShallow, uColDeep, dGrade);
  col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, uPaletteSaturation);
  col *= uPaletteTint;

  // Atmospheric lighting: keep the historical scalar as the compatibility
  // branch, then resolve the active sky/sun colors through the shared terrain
  // uniforms. This makes Legacy water follow time of day and skybox tint while
  // Water Sky Influence = 0 still reproduces the previous independent look.
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float diff = max(dot(n, uSunDir), 0.0);
  vec3 legacyLight = vec3(0.55 + 0.65 * diff);
  vec3 resolvedLight = waterResolveLighting(
    n,
    vec3(0.0, 1.0, 0.0),
    diff,
    legacyLight
  );
  col *= resolvedLight;
  float spec = pow(max(dot(reflect(-uSunDir, n), viewDir), 0.0), 90.0);
  vec3 resolvedSunLight = waterResolveSunLight(vec3(1.0, 0.95, 0.85));
  col += resolvedSunLight * spec * 0.55 * uWaterReflection;

  // Fresnel reflects the active ambient sky color instead of a fixed blue.
  float fres = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
  vec3 resolvedSkyLight = waterResolveSkyLight(vec3(0.30, 0.42, 0.55));
  col += resolvedSkyLight * fres * 0.25 * uWaterReflection;

  // shore foam: thin animated band where the water gets shallow.
  // Low quality skips the animated noise and keeps a plain depth band.
  float foamNoise = 0.0;
  if (uWaterQuality > 0.5) {
    foamNoise = vnoise(xz * 0.22 + vec2(t * 1.4, -t * 1.1));
  }
  float breakup = clamp(uVisualFoamBreakup, 0.0, 1.0);
  float foamPatch = mix(1.0, smoothstep(0.2, 0.82, vnoise(xz * 0.055 + vec2(t * 0.35, -t * 0.28))), breakup);
  float shoreDistance = max(uFoamWidth, 0.5);
  float shoreInner = min(0.6, shoreDistance * 0.5);
  float foam = (1.0 - smoothstep(
    shoreInner,
    shoreDistance + shoreSoft * 1.8,
    depth + foamNoise * mix(2.4, 4.6, breakup)
  )) * foamPatch;
  vec3 litFoamColor = waterResolveFoamColor(uColFoam, resolvedLight);
  col = mix(col, litFoamColor, foam * 0.75);

  float alpha = clamp(0.50 + dGrade * 0.42 + fres * 0.15 + foam * 0.3, 0.0, 0.94);

  // distance-based edge fade: smoothly fade water to transparent near the
  // terrain render distance so water never extends beyond loaded terrain
  float camDist = length(cameraPosition.xz - vWorldPos.xz);
  float edgeFade = 1.0 - smoothstep(uWaterFadeStart, uWaterFadeEnd, camDist);
  alpha *= edgeFade;
  if (alpha < 0.01) discard;

  // fog + gamma (matches terrain material)
  float dist = length(cameraPosition - vWorldPos);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  col = pow(col, vec3(1.0 / 2.2));

  gl_FragColor = vec4(col, alpha);
}
`},Je=(s,e=!1)=>ca(Ba(s,e));function Nt(){return{uWaterQuality:{value:2},uWaterDetail:{value:1},uWaterReflection:{value:1},uWaveComplexity:{value:1},uFoamWidth:{value:3.2},...Ct()}}function Is(s,e=7,a=Ft){const o={...s,...Nt(),uWaterAnim:{value:1},uWaterFadeStart:{value:99999},uWaterFadeEnd:{value:1e5}};return new Me({uniforms:o,defines:{OCTAVES:e},vertexShader:zt,fragmentShader:Je(a,!1),transparent:!0,depthTest:!0,depthWrite:!1,side:Qe,forceSinglePass:!0})}function Hs(s,e){const a=Object.hasOwn(s.defines??{},"INFINITE_MODE");s.fragmentShader=Je(e,a),s.needsUpdate=!0}function qs(s,e=7,a=Ft){const o={...s,...Nt(),uWaterAnim:{value:1},uWaterFadeStart:{value:2e3},uWaterFadeEnd:{value:2500}};return new Me({uniforms:o,defines:{OCTAVES:e,INFINITE_MODE:1},vertexShader:zt,fragmentShader:Je(a,!0),transparent:!0,depthTest:!0,depthWrite:!1,side:Qe,forceSinglePass:!0})}function je(s,e,{morph:a=!1}={}){const o=s+1,r=o*o,c=[];for(let S=0;S<s;S++)c.push(S);for(let S=0;S<s;S++)c.push(S*o+s);for(let S=s;S>0;S--)c.push(s*o+S);for(let S=s;S>0;S--)c.push(S*o);const l=c.length,p=r+l,t=new Float32Array(p*3),n=new Float32Array(p*2),v=new Float32Array(p),g=new Float32Array(p).fill(e);let m=0;for(let S=0;S<o;S++)for(let h=0;h<o;h++)t[m*3+0]=h/s,t[m*3+1]=0,t[m*3+2]=S/s,n[m*2+0]=h/s,n[m*2+1]=S/s,m++;for(let S=0;S<l;S++){const h=c[S],d=r+S;t[d*3+0]=t[h*3+0],t[d*3+1]=0,t[d*3+2]=t[h*3+2],n[d*2+0]=n[h*2+0],n[d*2+1]=n[h*2+1],v[d]=1}const y=[];for(let S=0;S<s;S++)for(let h=0;h<s;h++){const d=S*o+h,u=d+1,f=d+o,b=f+1;y.push(d,f,u,u,f,b)}for(let S=0;S<l;S++){const h=c[S],d=c[(S+1)%l],u=r+S,f=r+(S+1)%l;y.push(h,u,d,d,u,f)}const x=new ya;return x.setAttribute("position",new ie(t,3)),x.setAttribute("uv",new ie(n,2)),x.setAttribute("aSkirt",new ie(v,1)),x.setAttribute("aLod",new ie(g,1)),x.setAttribute("aWall",new ie(new Float32Array(p),1)),a&&x.setAttribute("aMorph",new ie(new Float32Array(p).fill(1),1)),x.setIndex(new ie(new Uint32Array(y),1)),x}function He(s,e,a,o){const r=a/e,c=-o/e,l=(r+c)/2,p=Math.hypot(.5,.5,(r-c)/2)*1.05;s.boundingSphere=new Lt(new le(.5,l,.5),p)}function Et(s,e,a,o=1,r={},c=0){const l=r;l.frustum||=new ba,l.projScreenMatrix||=new kt,l.sphere||=new Lt,l.camFwd||=new le,l.projScreenMatrix.multiplyMatrices(s.projectionMatrix,s.matrixWorldInverse),l.frustum.setFromProjectionMatrix(l.projScreenMatrix),l.camFwd.set(0,0,-1).applyQuaternion(s.quaternion),l.cameraX=s.position.x,l.cameraY=s.position.y,l.cameraZ=s.position.z,l.behindCameraCulling=!!a,l.minHeight=c;const p=e*Math.max(1,2-o*.5);return l.protectionMargin2=p*p,l.backMargin=e*Math.max(.1,.7-o*.25),l}function Te(s,e){const a=s.visible!==e;return s.visible=e,s.mesh&&(s.mesh.visible=e),a}function Wa(s,e,a,o,r,c=1,l=null,p=0){l||e.updateMatrixWorld(!0);const t=l||Et(e,a,r,c,{},p);let n=0,v=0,g=0;const m=s.values?s.values():s;for(const y of m){const x=y.centerX??y.center?.x??0,S=y.centerZ??y.center?.z??0,h=y.spanX??y.spanWorld??a,d=y.spanZ??y.spanWorld??a,u=h*.5,f=d*.5,b=x-t.cameraX,_=S-t.cameraZ,M=Math.max(0,Math.abs(b)-u),w=Math.max(0,Math.abs(_)-f);if(M*M+w*w<=t.protectionMargin2){Te(y,!0)&&g++,n++;continue}const A=y.minHeight??t.minHeight??p,C=y.maxHeight??o,R=(A+C)*.5,D=Math.max(0,C-A)*.5,T=y.boundingRadius??Math.hypot(u,D,f)*1.05;if(t.sphere.center.set(x,R,S),t.sphere.radius=T,!t.frustum.intersectsSphere(t.sphere)){Te(y,!1)&&g++,v++;continue}if(t.behindCameraCulling){const P=R-t.cameraY,k=b*t.camFwd.x+P*t.camFwd.y+_*t.camFwd.z,N=Math.abs(t.camFwd.x)*u+Math.abs(t.camFwd.y)*D+Math.abs(t.camFwd.z)*f;if(k+N<-t.backMargin){Te(y,!1)&&g++,v++;continue}}Te(y,!0)&&g++,n++}return{visibleCount:n,culledCount:v,changedCount:g}}const te=1e9;function Us(s,e,a=.3){const o=[],r=[],c=Math.max(0,e)*1.02;for(let l=0;l<3;l++){const p=l===0?0:s[l-1],t=s[l],n=t-c,v=l===0?0:p+c,g=Math.max(v,n-a*(t-p));Number.isFinite(n)&&n>g+.001?(o.push(g),r.push(n)):(o.push(te),r.push(te))}return{start:o,end:r}}function Ga(s,e,a,o=!0){if(!(!s?.uLodMorphStart||!s?.uLodMorphEnd)){if(!o||!e){s.uLodMorphStart.value.set(te,te,te),s.uLodMorphEnd.value.set(te,te,te);return}s.uLodMorphStart.value.set(e.start[0],e.start[1],e.start[2]),s.uLodMorphEnd.value.set(e.end[0],e.end[1],e.end[2]),s.uLodGridSegments&&a?.length>=4&&s.uLodGridSegments.value.set(a[0],a[1],a[2],a[3])}}function mt(s,e){return e>=0&&e<3&&s[e]===s[e+1]*2}function Ia(s,e,a,o,r=!0){const c=s.lod,l=s.morph||0;return s.fresh?(s.fresh=!1,s.lod=e,s.morph=0):r?e>c?mt(o,c)?(s.morph=Math.min(1,l+a),s.morph>=1&&(s.lod=c+1,s.morph=0)):(s.lod=e,s.morph=0):l>0?s.morph=Math.max(0,l-a):e<c&&(mt(o,c-1)?(s.lod=c-1,s.morph=1):s.lod=e):(s.lod=e,s.morph=0),s.lod!==c||(s.morph||0)!==l}const ft=1.5,Ha=24,gt=new Map;function qe(s){const e=Math.max(0,Math.floor(Number(s)||0));let a=gt.get(e);if(a)return a;const o=e*e,r=[];for(let c=-e;c<=e;c++)for(let l=-e;l<=e;l++){const p=l*l+c*c;p<=o&&r.push(Object.freeze({dx:l,dz:c,dist2:p}))}return r.sort((c,l)=>c.dist2-l.dist2||c.dz-l.dz||c.dx-l.dx),a=Object.freeze(r),gt.set(e,a),a}class qa{constructor({budgetMs:e=ft,autoMaxItems:a=Ha,now:o}={}){this.budgetMs=e,this.autoMaxItems=a,this._now=o||(()=>performance.now()),this._items=[],this._head=0}get pendingCount(){return Math.max(0,this._items.length-this._head)}reset(e=[]){this._items=Array.isArray(e)?e:[...e],this._head=0}clear(){this._items=[],this._head=0}process(e,{budgetMs:a=this.budgetMs,maxItems:o=0}={}){if(typeof e!="function"||this.pendingCount===0)return{processed:0,created:0,elapsedMs:0,pendingCount:this.pendingCount};const r=o>0?Math.max(1,Math.floor(o)):this.autoMaxItems,c=Number.isFinite(a)&&a>0?a:ft,l=this._now();let p=0,t=0;for(;this._head<this._items.length&&p<r&&!(p>0&&this._now()-l>=c);){const n=this._items[this._head++];p++,e(n)!==!1&&t++}return this._head>=this._items.length&&this.clear(),{processed:p,created:t,elapsedMs:this._now()-l,pendingCount:this.pendingCount}}}const vt=4;class Ua{constructor({group:e,material:a,geometries:o,capacity:r}){this.group=e,this.material=a,this.geometries=o,this.capacity=Math.max(1,Math.ceil(r)),this.meshes=[],this.counts=[0,0,0,0],this._matrix=new kt,this._createMeshes()}_attachMorphAttribute(e){const a=e.getAttribute("aMorphK");if(a&&a.count>=this.capacity)return a;const o=new Sa(new Float32Array(this.capacity),1);return o.setUsage(dt),e.setAttribute("aMorphK",o),o}_createMeshes(){this.meshes=this.geometries.map((e,a)=>{this._attachMorphAttribute(e);const o=new Ma(e,this.material,this.capacity);return o.name=`infinite-terrain-lod-${a}`,o.count=0,o.frustumCulled=!1,o.instanceMatrix.setUsage(dt),this.group.add(o),o})}ensureCapacity(e){const a=Math.max(1,Math.ceil(e));if(a<=this.capacity)return!1;for(const o of this.meshes)this.group.remove(o);return this.capacity=a,this._createMeshes(),!0}updateGeometry(e,a){this._attachMorphAttribute(a),this.geometries[e]=a,this.meshes[e].geometry=a}commit(e,a){const o=[0,0,0,0];for(const r of e){if(r.visible===!1)continue;const c=Math.min(vt-1,Math.max(0,r.lod|0)),l=o[c]++;if(l>=this.capacity)throw new RangeError(`Infinite terrain batch ${c} exceeded capacity ${this.capacity}`);this._matrix.makeScale(a,a,a),this._matrix.setPosition(r.cx*a,0,r.cz*a),this.meshes[c].setMatrixAt(l,this._matrix);const p=this.meshes[c].geometry.getAttribute("aMorphK");p&&(p.array[l]=r.morph||0)}for(let r=0;r<vt;r++){const c=this.meshes[r];if(c.count=o[r],o[r]>0||this.counts[r]>0){c.instanceMatrix.needsUpdate=!0;const l=c.geometry.getAttribute("aMorphK");l&&(l.needsUpdate=!0)}}return this.counts=o,o}setVisible(e){for(const a of this.meshes)a.visible=e}dispose(){for(const e of this.meshes)this.group.remove(e);this.meshes=[],this.counts=[0,0,0,0]}}class Xa{constructor(e,a){this.group=e,this.material=a,this.enabled=!0,this.quadsPerChunk=8,this.mergeDistance=4,this.allowRoot=!0,this.distanceScale=1,this.chunkSize=1,this._geo=new Map,this._root=null,this._dirty=!0,this._gridOriginX=0,this._gridOriginZ=0,this.mergedNodes=[],this.hiddenCount=0}setChunkSize(e){e!==this.chunkSize&&(this.chunkSize=e,this._dirty=!0,this._disposeNodeMeshes())}setOptions({enabled:e,quadsPerChunk:a,mergeDistance:o,allowRoot:r,distanceScale:c}={}){if(e!==void 0&&(this.enabled=!!e),r!==void 0&&(this.allowRoot=!!r),c!==void 0&&Number.isFinite(+c)&&(this.distanceScale=+c),o!==void 0&&Number.isFinite(+o)&&(this.mergeDistance=Math.max(.5,+o)),a!==void 0){const l=Math.max(2,Math.round(a));l!==this.quadsPerChunk&&(this.quadsPerChunk=l,this._disposeNodeMeshes())}}markDirty(){this._dirty=!0}update(e,a){if(!this.enabled){this._restore(e);return}this._dirty&&this._rebuild(e),this.mergedNodes.length=0,this.hiddenCount=0,this._root&&this._visit(this._root,a)}_rebuild(e){this._dirty=!1,this._disposeNodeMeshes();const a=Array.isArray(e)?e:[...e];if(!a.length){this._root=null;return}const o=this.chunkSize;let r=1/0,c=1/0;for(const n of a){const v=n.center.x-o/2,g=n.center.z-o/2;v<r&&(r=v),g<c&&(c=g)}this._gridOriginX=r,this._gridOriginZ=c;let l=0,p=0;for(const n of a)n.ix=Math.round((n.center.x-o/2-r)/o),n.iz=Math.round((n.center.z-o/2-c)/o),n.ix+1>l&&(l=n.ix+1),n.iz+1>p&&(p=n.iz+1),n.node=null,n.merged=!1,n.mesh.visible=!0;let t=1;for(;t<Math.max(l,p,1);)t*=2;this._root=this._buildNode(a,0,0,t,0)}_buildNode(e,a,o,r,c){if(!e.length)return null;if(r===1)return this._leafNode(e[0],a,o,c);const l=r/2,p=a+l,t=o+l,n=[[],[],[],[]];for(const y of e){const x=y.ix<p?0:1,S=y.iz<t?0:1;n[S*2+x].push(y)}const v=[[a,o],[p,o],[a,t],[p,t]],g=[];for(let y=0;y<4;y++){if(!n[y].length)continue;const x=this._buildNode(n[y],v[y][0],v[y][1],l,c+1);x&&g.push(x)}const m=e.length===r*r;return!m&&g.length===1?g[0]:this._internalNode(g,e,a,o,r,c,m)}_leafNode(e,a,o,r){const c=this.chunkSize,l=this._gridOriginX+a*c,p=this._gridOriginZ+o*c,t={leaf:!0,chunk:e,children:null,chunks:[e],full:!0,minX:l,minZ:p,spanX:c,spanZ:c,spanWorld:c,spanChunks:1,center:new le(l+c/2,0,p+c/2),half:c*.7072,level:r,mesh:null,merged:!1};return e.node=t,t}_internalNode(e,a,o,r,c,l,p){const t=this.chunkSize,n=this._gridOriginX+o*t,v=this._gridOriginZ+r*t,g=c*t;return{leaf:!1,chunk:null,children:e,chunks:a,full:p,minX:n,minZ:v,spanX:g,spanZ:g,spanWorld:g,spanChunks:c,center:new le(n+g/2,0,v+g/2),half:.5*Math.SQRT2*g,level:l,mesh:null,merged:!1}}_visit(e,a){if(e.leaf){e.chunk.merged&&(e.chunk.merged=!1,e.chunk.mesh.visible=!0);return}if(e.full&&(this.allowRoot||e.level>0)){const r=Math.hypot(e.center.x-a.x,a.y,e.center.z-a.z)-e.half,c=e.spanWorld*this.mergeDistance*this.distanceScale;if(e.merged?r>c*.85:r>c){e.merged||this._fold(e),this.mergedNodes.push(e),this.hiddenCount+=e.chunks.length;return}}e.merged&&this._unfold(e);for(const r of e.children)this._visit(r,a)}_fold(e){if(e.merged=!0,!e.mesh){const a=Math.max(1,Math.round(Math.log2(e.spanChunks))),o=Math.min(160,Math.max(8,e.spanChunks*this.quadsPerChunk)),r=3+Math.min(5,a),c=new Ye(this._geometry(o,r),this.material);c.position.set(e.minX,0,e.minZ),c.scale.set(e.spanX,1,e.spanZ),c.matrixAutoUpdate=!1,c.frustumCulled=!1,c.updateMatrix(),c.updateMatrixWorld(!0),this.group.add(c),e.mesh=c}e.mesh.visible=!0;for(const a of e.chunks)a.merged=!0,a.mesh.visible=!1;this._forEachDescendantInternal(e,a=>{a.merged=!1,a.mesh&&(a.mesh.visible=!1)})}_unfold(e){e.merged=!1,e.mesh&&(e.mesh.visible=!1)}_geometry(e,a){const o=`${e}:${a}`;let r=this._geo.get(o);return r||(r=je(e,a),this._geo.set(o,r)),r}_forEachDescendantInternal(e,a){if(e.children)for(const o of e.children)o.leaf||(a(o),this._forEachDescendantInternal(o,a))}_forEachInternal(e){const a=o=>{if(!(!o||o.leaf)){e(o);for(const r of o.children)a(r)}};a(this._root)}_restore(e){for(const a of e.values?e.values():e)a.merged&&(a.merged=!1,a.mesh.visible=!0);this._forEachInternal(a=>{a.merged=!1,a.mesh&&(a.mesh.visible=!1)}),this.mergedNodes.length=0,this.hiddenCount=0}_disposeNodeMeshes(){this._forEachInternal(e=>{e.mesh&&(this.group.remove(e.mesh),e.mesh=null),e.merged=!1}),this.mergedNodes.length=0}dispose(){this._disposeNodeMeshes();for(const e of this._geo.values())e.dispose();this._geo.clear(),this._root=null,this._dirty=!0,this.mergedNodes.length=0,this.hiddenCount=0}}const Za=[64,32,16,8],Va=[4,8,14],Ue=0;class Xs{constructor(e,a,o,r){this.scene=e,this.terrainMaterial=a,this.waterMaterial=o,this.chunkSize=r.chunkSize,this.viewRadius=r.viewRadius||12,this.maxHeight=r.maxHeight,this.skirtDepth=r.skirtDepth,this.seaLevel=r.seaLevel??42,this.maxCreatesPerFrame=Ue,this.chunkStreamBudgetMs=1.5,this.lodSegments=r.lodSegments?[...r.lodSegments]:[...Za],this.cullingEnabled=!0,this.behindCameraCulling=!0,this.cullingAggressiveness=1,this.triangleBudget=0,this._budgetScale=1,this._lastTriangles=0,this._budgetCheckAt=0,this._lodRebuildQueue=[],this._targetSegments=null,this._waterDistanceFactor=r.waterDistance??1,this.group=new wa,this.group.name="infinite-world",this.scene.add(this.group),this.waterPlane=new Ye(new Dt(1,1),this.waterMaterial),this.waterPlane.geometry.rotateX(-Math.PI/2),this.waterPlane.renderOrder=10,this.waterPlane.frustumCulled=!1,this.waterPlane.position.y=this.seaLevel,this._updateWaterSize(),this.scene.add(this.waterPlane),this.geometries=this.lodSegments.map((c,l)=>{const p=je(c,l,{morph:!0});return He(p,this.chunkSize,this.maxHeight,this.skirtDepth),p}),this._baseLodThresholds=r.lodDistances?[...r.lodDistances]:[...Va],this._lodMultiplier=1,this.lodThresholds=this._baseLodThresholds.map(c=>c*this.chunkSize),this._lodThresholds2=this.lodThresholds.map(c=>c*c),this.morphEnabled=!0,this.morphDuration=.4,this.morphingChunkCount=0,this._lastLodStepAt=null,this.chunks=new Map,this._lastPlayerCX=1/0,this._lastPlayerCZ=1/0,this.streamScheduler=new qa({budgetMs:this.chunkStreamBudgetMs}),this.merge=new Xa(this.group,this.terrainMaterial),this.merge.setChunkSize(this.chunkSize),this.merge.setOptions({enabled:!1}),this.mergedGroupCount=0,this.savedDrawCalls=0,this.batches=new Ua({group:this.group,material:this.terrainMaterial,geometries:this.geometries,capacity:qe(this.viewRadius+2).length}),this._batchesDirty=!0,this._cullingContext={},this.activeChunkCount=0,this.visibleChunkCount=0,this.culledChunkCount=0,this.lodCounts=[0,0,0,0],this.pendingChunkCount=0,this.createdChunkCount=0,this.removedChunkCount=0,this.streamTimeMs=0,this.terrainDrawCallCount=0}setMergeOptions(e){this.merge.setOptions({...e,enabled:!1})}setMergeDebug(e){const a=this.terrainMaterial?.uniforms?.uMergeDebug;a&&(a.value=e?1:0)}_updateWaterSize(){const e=this.chunkSize*(this.viewRadius*2+1)*this._waterDistanceFactor;if(this.waterPlane.scale.set(e,1,e),this.waterMaterial.uniforms.uWaterFadeStart){const a=e*.42,o=e*.5;this.waterMaterial.uniforms.uWaterFadeStart.value=a,this.waterMaterial.uniforms.uWaterFadeEnd.value=o}}setViewRadius(e){e!==this.viewRadius&&(this.viewRadius=e,this._recalcLodThresholds(),this._updateWaterSize(),this.batches.ensureCapacity(qe(this.viewRadius+2).length)&&(this._batchesDirty=!0),this._lastPlayerCX=1/0,this._lastPlayerCZ=1/0)}setLodMultiplier(e){this._lodMultiplier=e,this._recalcLodThresholds()}setLodDistances(e){this._baseLodThresholds=[...e],this._recalcLodThresholds()}_recalcLodThresholds(){this.lodThresholds=this._baseLodThresholds.map(e=>e*this.chunkSize*this._lodMultiplier*this._budgetScale),this._lodThresholds2=this.lodThresholds.map(e=>e*e)}setMorphEnabled(e){this.morphEnabled=!!e}setMaxCreatesPerFrame(e){const a=Number(e);Number.isFinite(a)?a<=0?this.maxCreatesPerFrame=Ue:this.maxCreatesPerFrame=Math.max(1,Math.round(a)):this.maxCreatesPerFrame=Ue}setChunkStreamBudget(e){const a=Number(e);!Number.isFinite(a)||a<=0||(this.chunkStreamBudgetMs=Math.min(8,Math.max(.25,a)),this.streamScheduler.budgetMs=this.chunkStreamBudgetMs)}setLodSegments(e){e.length===this.lodSegments.length&&e.every((o,r)=>o===this.lodSegments[r])&&!this._lodRebuildQueue.length||(this._targetSegments=[...e],this._lodRebuildQueue=[3,2,1,0])}_processLodRebuild(){if(!this._lodRebuildQueue.length||!this._targetSegments)return;const e=this._lodRebuildQueue.shift(),a=this._targetSegments[e];if(a===this.lodSegments[e])return;const o=je(a,e,{morph:!0});He(o,this.chunkSize,this.maxHeight,this.skirtDepth);const r=this.geometries[e];this.geometries[e]=o,this.lodSegments[e]=a,this.batches.updateGeometry(e,o),this._batchesDirty=!0,r.dispose()}setTriangleBudget(e){this.triangleBudget=e,e||(this._budgetScale=1,this._recalcLodThresholds())}notifyTriangles(e){if(this._lastTriangles=e,!this.triangleBudget)return;const a=performance.now();a-this._budgetCheckAt<500||(this._budgetCheckAt=a,e>this.triangleBudget&&this._budgetScale>.35?(this._budgetScale=Math.max(.35,this._budgetScale*.9),this._recalcLodThresholds()):e<this.triangleBudget*.7&&this._budgetScale<1&&(this._budgetScale=Math.min(1,this._budgetScale*1.05),this._recalcLodThresholds()))}setWaterDistanceFactor(e){const a=Math.min(1,Math.max(.25,e));a!==this._waterDistanceFactor&&(this._waterDistanceFactor=a,this._updateWaterSize())}update(e,a){const o=this.chunkSize,r=Math.floor(e.x/o),c=Math.floor(e.z/o);this.waterPlane.position.x=r*o,this.waterPlane.position.z=c*o,(r!==this._lastPlayerCX||c!==this._lastPlayerCZ)&&(this._lastPlayerCX=r,this._lastPlayerCZ=c,this._recalcChunkSet(r,c)),this._createPending(),this._processLodRebuild(),this._updateLOD(e),Ga(this.terrainMaterial?.uniforms,null,this.lodSegments,!1);const l=this.terrainMaterial?.uniforms?.uLodGridSegments;if(l&&l.value.set(this.lodSegments[0],this.lodSegments[1],this.lodSegments[2],this.lodSegments[3]),a&&this._cull(a),this._batchesDirty){const p=this.batches.commit(this.chunks.values(),this.chunkSize);this.terrainDrawCallCount=p.reduce((t,n)=>t+(n>0?1:0),0),this._batchesDirty=!1}}_cull(e){if(!this.cullingEnabled){let o=0;for(const r of this.chunks.values())r.visible===!1&&(r.visible=!0,this._batchesDirty=!0),o++;this.visibleChunkCount=o,this.culledChunkCount=0;return}e.updateMatrixWorld(!0),Et(e,this.chunkSize,this.behindCameraCulling,this.cullingAggressiveness,this._cullingContext,-this.skirtDepth);const a=Wa(this.chunks,e,this.chunkSize,this.maxHeight,this.behindCameraCulling,this.cullingAggressiveness,this._cullingContext);a.changedCount&&(this._batchesDirty=!0),this.visibleChunkCount=a.visibleCount,this.culledChunkCount=a.culledCount}_recalcChunkSet(e,a){const o=this.viewRadius,r=(o+2)*(o+2),c=[];for(const{dx:p,dz:t,dist2:n}of qe(o)){const v=e+p,g=a+t,m=`${v},${g}`;this.chunks.has(m)||c.push({cx:v,cz:g,dist2:n})}this.streamScheduler.reset(c),this.pendingChunkCount=c.length;let l=0;for(const[p,t]of this.chunks){const n=t.cx-e,v=t.cz-a;n*n+v*v>r&&(this.chunks.delete(p),l++)}this.removedChunkCount=l,l&&(this._batchesDirty=!0)}_createPending(){const e=this.streamScheduler.process(({cx:a,cz:o})=>{const r=`${a},${o}`;return this.chunks.has(r)?!1:(this.chunks.set(r,{cx:a,cz:o,centerX:a*this.chunkSize+this.chunkSize/2,centerZ:o*this.chunkSize+this.chunkSize/2,lod:3,morph:0,fresh:!0,visible:!0}),!0)},{budgetMs:this.chunkStreamBudgetMs,maxItems:this.maxCreatesPerFrame});this.createdChunkCount=e.created,this.pendingChunkCount=e.pendingCount,this.streamTimeMs=e.elapsedMs,e.created&&(this._batchesDirty=!0)}_updateLOD(e){const[a,o,r]=this._lodThresholds2,c=[0,0,0,0],l=performance.now(),p=this._lastLodStepAt==null?0:Math.min(.1,Math.max(0,(l-this._lastLodStepAt)/1e3));this._lastLodStepAt=l;const t=p/Math.max(.05,this.morphDuration);let n=0;for(const v of this.chunks.values()){const g=v.centerX-e.x,m=-e.y,y=v.centerZ-e.z,x=g*g+m*m+y*y,S=x<a?0:x<o?1:x<r?2:3;Ia(v,S,t,this.lodSegments,this.morphEnabled)&&(this._batchesDirty=!0),(v.lod!==S||v.morph>0)&&n++,c[v.lod]++}this.morphingChunkCount=n,this.lodCounts=c,this.activeChunkCount=this.chunks.size}updateSettings({maxHeight:e,skirtDepth:a,seaLevel:o}){e!==void 0&&(this.maxHeight=e),a!==void 0&&(this.skirtDepth=a),o!==void 0&&(this.seaLevel=o,this.waterPlane.position.y=o,this.waterPlane.visible=o>.5);for(const r of this.geometries)He(r,this.chunkSize,this.maxHeight,this.skirtDepth)}setVisible(e){this.group.visible=e,this.batches.setVisible(e),this.waterPlane.visible=e&&this.seaLevel>.5}dispose(){this.merge.dispose(),this.batches.dispose(),this.chunks.clear(),this.streamScheduler.clear(),this._lodRebuildQueue=[];for(const e of this.geometries)e.dispose();this.geometries=[],this.scene.remove(this.group),this.scene.remove(this.waterPlane),this.waterPlane.geometry.dispose()}}const Xe=fe(Ke()),ja=`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,Ka=s=>`
precision highp float;
${me}
${be}
${Se}
${s}

uniform vec2 uClipBakeOrigin;
uniform vec2 uClipBakeSpan;
varying vec2 vUv;

void main() {
  vec2 xz = uClipBakeOrigin + vUv * uClipBakeSpan;
  Climate climate = climateAt(xz * uFrequency + uSeedOffset);
  float h01 = heightAtWithClimate(xz, climate) / max(uHeightScale, 1e-3);
  gl_FragColor = vec4(h01, climate.temp, climate.moist, climate.cont);
}
`,Qa=3;class Zs{constructor({renderer:e,uniforms:a,chunkSize:o,viewRadius:r,octaves:c,stackGLSL:l=Xe,resolutions:p=[512,384,256],requirePrepared:t=!1}){this.renderer=e,this.uniforms=a,this.chunkSize=Math.max(1,o),this.viewRadius=Math.max(2,r),this.levels=[],this.queue=[],this.generation=-1,this._disposed=!1,this._requirePrepared=t;const n=this.chunkSize*(this.viewRadius*2+4),v=[this.chunkSize*8,this.chunkSize*24,Math.max(this.chunkSize*32,n)];for(let g=0;g<Qa;g++){const m=Math.max(64,Math.round(p[g]||256)),y=new _a(m,m,{type:Aa,format:Ca,internalFormat:"RGBA16F",minFilter:pt,magFilter:pt,depthBuffer:!1,generateMipmaps:!1});y.texture.colorSpace=La,y.texture.name=`InfiniteTerrainFieldL${g}`,this.levels.push({index:g,resolution:m,span:v[g],origin:new De,pendingOrigin:new De,ready:!1,target:y}),a[`uInfiniteFieldTex${g}`].value=y.texture}this.scene=new ka,this.camera=new Da,this.material=this._makeProgramMaterial(c,l),this._octaves=c,this._stackSig=l.heightSig||l.sig,this._programSerial=0,this._programPrepared=!1,this.mesh=new Ye(new Dt(2,2),this.material),this.mesh.frustumCulled=!1,this.scene.add(this.mesh),a.uUseInfiniteFieldCache.value=1,this._publishReady()}_makeProgramMaterial(e,a){return new Me({uniforms:{...this.uniforms,uClipBakeOrigin:{value:new De},uClipBakeSpan:{value:new De(1,1)}},defines:{OCTAVES:e},vertexShader:ja,fragmentShader:Ka(ua(a.body2d)),depthTest:!1,depthWrite:!1})}prepareProgram(e,a=Xe){if(this._disposed)return null;const o=++this._programSerial,r=a.heightSig||a.sig;if(this._programPrepared&&this._octaves===e&&this._stackSig===r)return{serial:o,current:!0,octaves:e,stackSig:r,passes:[]};const l=this._makeProgramMaterial(e,a);return{serial:o,current:!1,material:l,octaves:e,stackSig:r,passes:[{scene:this.scene,camera:this.camera,mesh:this.mesh,material:l,renderTarget:this.levels[0]?.target??null}]}}publishPrepared(e){if(!e||this._disposed||e.serial!==this._programSerial)return!1;if(!e.current){const a=this.material;this.material=e.material,this.mesh.material=this.material,this._octaves=e.octaves,this._stackSig=e.stackSig,e.published=!0,a?.dispose()}this._programPrepared=!0,this.generation=-1,this.queue.length=0;for(const a of this.levels)a.ready=!1;return this._publishReady(),!0}discardPrepared(e){e?.material&&!e.published&&e.material!==this.material&&e.material.dispose()}setProgram(e,a=Xe){if(this._disposed)return!1;const o=a.heightSig||a.sig;if(this._octaves===e&&this._stackSig===o&&this._programPrepared)return!1;const r=this.prepareProgram(e,a);return this.publishPrepared(r),!0}request(e,a){if(this._disposed)return;const o=a!==this.generation;if(o){this.generation=a,this.queue.length=0;for(const r of this.levels)r.ready=!1}for(const r of this.levels){const c=r.span/r.resolution,l=Math.floor((e.x-r.span*.5)/c)*c,p=Math.floor((e.z-r.span*.5)/c)*c,t=r.span*.22,n=r.ready&&e.x>=r.origin.x+t&&e.x<=r.origin.x+r.span-t&&e.z>=r.origin.y+t&&e.z<=r.origin.y+r.span-t;(o||!n)&&(r.pendingOrigin.set(l,p),this.queue.includes(r.index)||this.queue.push(r.index))}this._publishReady()}update(e,a){if(this._disposed||this._requirePrepared&&!this._programPrepared||(this.request(e,a),!this.queue.length))return!1;const o=this.queue.shift(),r=this.levels[o],c=this.renderer.getRenderTarget(),l=this.material.uniforms;l.uClipBakeOrigin.value.copy(r.pendingOrigin),l.uClipBakeSpan.value.setScalar(r.span);try{this.renderer.setRenderTarget(r.target),this.renderer.render(this.scene,this.camera)}finally{this.renderer.setRenderTarget(c)}return r.origin.copy(r.pendingOrigin),r.ready=!0,this.uniforms[`uInfiniteFieldOrigin${o}`].value.copy(r.origin),this.uniforms[`uInfiniteFieldSpan${o}`].value.setScalar(r.span),this._publishReady(),!0}_publishReady(){this.uniforms.uInfiniteFieldReady.value.set(this.levels[0]?.ready?1:0,this.levels[1]?.ready?1:0,this.levels[2]?.ready?1:0)}diagnostics(){return{generation:this.generation,pendingLevels:[...this.queue],levels:this.levels.map(e=>({resolution:e.resolution,span:e.span,ready:e.ready,origin:{x:e.origin.x,z:e.origin.y}}))}}dispose(){this._disposed=!0,this.uniforms.uUseInfiniteFieldCache.value=0,this.uniforms.uInfiniteFieldReady.value.set(0,0,0);for(const e of this.levels)e.target.dispose();this.mesh.geometry.dispose(),this.material.dispose(),this.levels=[],this.queue=[]}}const Ya="/*__TERRAIN_GRAPH_FUNCTIONS__*/",Ja="/*__TERRAIN_GRAPH_BODY__*/",es="/*__TERRAIN_GRAPH_COLOR_FUNCTIONS__*/",ts=32,ne=new Map;function as(s,e){return ne.has(s)&&ne.delete(s),ne.set(s,e),ne.size>ts&&ne.delete(ne.keys().next().value),e}const Q=()=>[0,0,0,0],ae=s=>`graph_${String(s).replace(/[^a-zA-Z0-9_]/g,"_")}`,i=(s,e=0)=>Number.isFinite(Number(s))?Number(s):e,U=s=>`${i(s).toFixed(6)}`,Ze={basic:{ridge:.76,valley:.62,detail:.68,strata:0,cell:.88,envelope:1,roughness:.48},eroded:{ridge:.94,valley:1.18,detail:.62,strata:0,cell:1.02,envelope:.92,roughness:.44},old:{ridge:.56,valley:.76,detail:.38,strata:.012,cell:.8,envelope:1.18,roughness:.34},alpine:{ridge:1.16,valley:1.04,detail:1,strata:0,cell:1.12,envelope:.78,roughness:.62},strata:{ridge:.84,valley:.8,detail:.7,strata:.052,cell:.94,envelope:.94,roughness:.48}},xt={low:{radius:1.02,mass:.88,spread:.62},medium:{radius:1.25,mass:1,spread:.78},high:{radius:1.48,mass:1.14,spread:.94}},yt={classic:{erosion:.18,strata:0,sharpness:1.05},eroded:{erosion:.72,strata:.05,sharpness:.92},eroded2:{erosion:1,strata:.08,sharpness:.84},strata:{erosion:.28,strata:.9,sharpness:1.12},both:{erosion:.82,strata:.72,sharpness:.94}},bt={none:0,low:.28,medium:.58,high:.92},St={transverse:0,barchan:1,seif:2,star:3};function ss(s){const e={weathered:"old"}[s.params.formation]||s.params.formation,o=s.params.style||e||"alpine";return{key:Ze[o]?o:"alpine",...Ze[o]||Ze.alpine}}function rs(s){const e=xt[s.params.bulk]?s.params.bulk:"medium";return{key:e,...xt[e]}}function et(s){const e=ss(s),a=rs(s),o=s.params.reduceDetails===!0||i(s.params.reduceDetails)>.5;return{style:e,bulk:a,reduced:o,radius:Math.max(i(s.params.radius,a.radius),.001),sharpness:Math.max(i(s.params.sharpness,e.envelope),.01),roughness:i(s.params.roughness,e.roughness)*(o?.24:1),ridgeStrength:i(s.params.ridgeStrength,.96),valleyDepth:i(s.params.valleyDepth,.78),foothills:i(s.params.foothills,.36),peakSpread:i(s.params.peakSpread,a.spread),persistence:i(s.params.persistence,.5),lacunarity:i(s.params.lacunarity,2.03),x:i(s.params.x),y:i(s.params.y)}}function Ot(s){const e=yt[s.params.style]?s.params.style:"both";return{key:e,...yt[e]}}function Re(s,e="medium"){return bt[s]??bt[e]}function tt(s){return St[s.params.duneType]??St.barchan}function Bt(s){const e=Number.isFinite(Number(s.params.talusAngle));return{duration:Math.max(i(s.params.duration,s.params.iterations??12),1),featureScale:Math.max(i(s.params.featureScale,s.params.radius??30),1),talus:Math.max(e?i(s.params.talusAngle,35)/500:i(s.params.talus,.07),1e-4),anisotropy:Math.max(0,Math.min(1,i(s.params.anisotropy,.16))),settling:Math.max(0,Math.min(1,i(s.params.settling,s.params.deposition??.72))),sedimentRemoval:Math.max(0,Math.min(1,i(s.params.sedimentRemoval,.18)))}}function os(){return{strength:new Array(12).fill(0),scale:new Array(12).fill(1),seed:new Array(12).fill(0),paramsA:Array.from({length:12},Q),paramsB:Array.from({length:12},Q),maskA:Array.from({length:12},Q),maskB:Array.from({length:12},Q),maskC:Array.from({length:12},Q),colorA:Array.from({length:8},Q),colorB:Array.from({length:8},Q),colorC:Array.from({length:8},Q),colorD:Array.from({length:8},Q),colorParams:Array.from({length:8},Q)}}function Pe(s,e="#808080"){const a=typeof s=="string"&&/^#[0-9a-f]{6}$/i.test(s)?s:e;return[parseInt(a.slice(1,3),16)/255,parseInt(a.slice(3,5),16)/255,parseInt(a.slice(5,7),16)/255]}function at(s){const e=H(s.type),a=e?.seedParam||"seedOffset";return{id:s.id,type:e.noiseType,enabled:!0,name:s.label,blendMode:"replace",strength:i(s.params.strength,1),opacity:1,seedOffset:i(s.params[a]),params:{...s.params},masks:[]}}function W(s,e,a,o="0.5",r="2.0"){return`float ${s}=0.0;
  { float amp=0.5, norm=0.0; vec2 q=${e};
    for(int i=0;i<${a};i++){ ${s}+=amp*vnoise(q); norm+=amp; amp*=${o}; q=ROT2*q*${r}; }
    ${s}/=max(norm,1e-4); }`}function is(s,e){const a=at(s),o=wt(a.type);return`float ${ae(s.id)}(vec2 xz, Climate c) {
  float scale = uLayerScale[${e}];
  float eff = uLayerStrength[${e}];
  float seed = uLayerSeed[${e}];
  vec4 pa = uLayerParamsA[${e}];
  vec4 pb = uLayerParamsB[${e}];
  vec2 P = (xz * uFrequency + uSeedOffset) * scale + vec2(seed, seed * 1.7 + 3.1);
  float val = 0.0;
  ${o.body2d(a)}
  return val * eff;
}`}function ns(s){const e=de(s.params?.stack),a=fe(e);return`float ${ae(s.id)}(vec2 xz, Climate c) {
  vec2 pw = xz * uFrequency + uSeedOffset;
  float h = 0.0;
  ${a.body2d}
  return h;
}`}function $e(s,e,a){const o=pe(s,e.id,a);return o?ae(o.source):null}function ls(s,e,a){const o=ae(e.id),r=$e(s,e,"a"),c=$e(s,e,"b"),l=$e(s,e,"source"),p=H(e.type),t={currentTerrain:()=>ns(e),classicTerrain:()=>`float ${o}(vec2 xz, Climate c) { return legacyShape2D(xz, c); }`,source:()=>is(e,a),mountain:()=>{const{style:n,bulk:v,reduced:g}=et(e),m=g?"":`void ${o}_cellular(vec2 p, float seed, out float cellF1, out float cellF2) {
  vec2 base=floor(p), local=fract(p); cellF1=1e6; cellF2=1e6;
  for(int iy=-1;iy<=1;iy++) { for(int ix=-1;ix<=1;ix++) {
    vec2 lattice=base+vec2(float(ix),float(iy));
    vec2 jitter=vec2(hash12(lattice+vec2(seed*0.071+11.3,seed*0.037+29.1)),hash12(lattice+vec2(-seed*0.043+47.7,seed*0.059+3.9)));
    vec2 delta=vec2(float(ix),float(iy))+mix(vec2(0.5),jitter,0.82)-local;
    float distance2=dot(delta,delta);
    if(distance2<cellF1){cellF2=cellF1;cellF1=distance2;}else if(distance2<cellF2){cellF2=distance2;}
  } }
}`,y=g?`// reduced-details fast path: broad cellular character without the 3x3 Worley stencil
  vec2 reducedCellP=q/max(radius*0.68,0.001)*${U(n.cell)};
  float reducedCellA=vnoise(reducedCellP+vec2(seed*0.071+11.3,seed*0.037+29.1));
  float reducedCellB=vnoise(ROT2*reducedCellP*0.83+vec2(-seed*0.043+47.7,seed*0.059+3.9));
  float cellCenter=pow(max(1.0-abs(reducedCellA*2.0-1.0),0.0),0.72);
  float cellBorder=pow(max(1.0-abs(reducedCellB*2.0-1.0),0.0),1.65);`:`float cellF1,cellF2;
  ${o}_cellular(q/max(radius*0.68,0.001)*${U(n.cell)},seed,cellF1,cellF2);
  float cellCenter=exp(-cellF1*2.35);
  float cellBorder=1.0-smoothstep(0.035,0.31,sqrt(max(cellF2,0.0))-sqrt(max(cellF1,0.0)));`,x=g?"float detail=mix(structure,macro,0.38);":W("detail","q*5.4+vec2(seed*0.191+7.1,seed*0.061+31.7)",3,"pb.x","pb.y"),S=g?2:3,h=g?2:5;return`${m}

float ${o}(vec2 xz, Climate c) {
  float height=uLayerStrength[${a}], scale=uLayerScale[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}], pc=uLayerMaskA[${a}];
  vec2 p=xz*uFrequency*scale-vec2(pa.z,pa.w)*2.0;
  float radius=max(pa.x,0.001), turn=seed*0.0137+0.73;
  vec2 dir=vec2(cos(turn),sin(turn)), side=vec2(-dir.y,dir.x);
  vec2 q=vec2(dot(p,dir),dot(p,side));
  float warpA=(vnoise(q*0.61+vec2(seed*0.17,seed*0.037))-0.5)*2.0;
  float warpB=(vnoise(q*0.49+vec2(seed*0.019+17.3,-seed*0.041+8.7))-0.5)*2.0;
  q+=vec2(warpA*radius*0.31,warpB*radius*0.25);
  float irregularEdge=(vnoise(q*0.72+vec2(seed*0.11,seed*0.29+37.0))-0.5)*0.22;
  float radial=length(vec2(q.x/(radius*1.08),q.y/(radius*0.9)))+irregularEdge;
  float envelope=pow(max(1.0-smoothstep(0.68,1.24,radial),0.0),max(pc.z,0.2));
  float spread=clamp(pc.y,0.15,1.25);
  vec2 d0=vec2((q.x+radius*0.12*spread)/(radius*0.7),(q.y-radius*0.03*spread)/(radius*0.56));
  vec2 d1=vec2((q.x-radius*0.46*spread)/(radius*0.5),(q.y+radius*0.26*spread)/(radius*0.4));
  vec2 d2=vec2((q.x+radius*0.39*spread)/(radius*0.43),(q.y-radius*0.37*spread)/(radius*0.36));
  float peak0=exp(-pow(length(d0),1.46));
  float peak1=0.82*exp(-pow(length(d1),1.58));
  float peak2=0.7*exp(-pow(length(d2),1.64));
  float saddle=0.48*exp(-pow(length(vec2(q.x/(radius*0.92),(q.y+radius*0.08)/(radius*0.38))),1.72));
  ${W("macro","q*0.83+vec2(seed*0.073,seed*0.111+19.7)",S,"0.55","2.03")}
  float massif=pow(max(max(peak0,peak1),max(peak2,saddle)),0.82)*mix(0.74,1.27,macro)*${U(v.mass)};
  ${y}
  ${W("structure","q*1.72+vec2(seed*0.1,seed*0.17+3.1)",h,"pb.x","pb.y")}
  float fractured=pow(max(1.0-abs(structure*2.0-1.0),0.0),0.78);
  float ridgeNetwork=pow(clamp(cellCenter*0.53+fractured*0.62,0.0,1.0),1.28);
  float drainageNetwork=pow(clamp(cellBorder*(0.58+0.42*(1.0-structure)),0.0,1.0),2.15);
  float body=envelope*(0.1+0.9*massif);
  body*=0.54+ridgeNetwork*pb.z*0.72*${U(n.ridge)};
  body+=ridgeNetwork*pb.z*${U(n.ridge)}*envelope*(0.035+0.13*massif)*smoothstep(0.08,0.94,radial);
  body-=drainageNetwork*pb.w*${U(n.valley)}*body*smoothstep(0.12,1.02,radial)*0.36;
  float foothillGate=smoothstep(0.46,0.96,radial)*(1.0-smoothstep(1.0,1.23,radial));
  float foothillRidges=pow(max(1.0-abs(macro*2.0-1.0),0.0),1.7);
  body+=envelope*foothillGate*pc.x*(0.035+foothillRidges*0.1);
  ${x}
  float surfaceGate=envelope*smoothstep(0.04,0.82,max(body,0.0));
  body+=(detail-0.5)*pa.y*${U(n.detail)}*(0.035+0.12*fractured)*surfaceGate;
  float brokenStrata=sin((body*11.0+dot(q,vec2(0.22,-0.13))+(structure-0.5)*0.9)*6.2831853);
  body+=brokenStrata*pa.y*${U(n.strata)}*surfaceGate*smoothstep(0.3,0.72,macro);
  return height*max(body,0.0);
}`},mountainRange:()=>{const n=Math.max(1,Math.min(8,Math.round(i(e.params.octaves,6))));return`float ${o}(vec2 xz, Climate c) {
  float height=uLayerStrength[${a}], scale=uLayerScale[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}];
  vec2 p=xz*uFrequency*scale;
  vec2 dir=vec2(cos(pa.x),sin(pa.x)), side=vec2(-dir.y,dir.x);
  float along=dot(p,dir), across=dot(p,side);
  across+=(vnoise(vec2(along*1.25+seed,seed*0.37))-0.5)*pb.x;
  float envelope=exp(-pow(abs(across)/max(pa.y,0.01),2.0))*exp(-pow(abs(along)/max(pa.z,0.01),4.0));
  ${W("detail","vec2(along*0.75,across*3.2)+vec2(seed,seed*1.7+3.1)",n,"pb.y","pb.z")}
  float ridge=pow(max(1.0-abs(detail*2.0-1.0),0.0),max(pa.w,0.01));
  return height*envelope*mix(0.42,1.18,ridge);
}`},ridge:()=>{const n=Math.max(1,Math.min(8,Math.round(i(e.params.octaves,5))));return`float ${o}(vec2 xz, Climate c) {
  float height=uLayerStrength[${a}], scale=uLayerScale[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}];
  vec2 p=xz*uFrequency*scale;
  vec2 dir=vec2(cos(pa.x),sin(pa.x)), side=vec2(-dir.y,dir.x);
  float along=dot(p,dir), across=dot(p,side);
  float bend=(vnoise(vec2(along*max(pa.w,0.01)+seed,seed*0.41))-0.5)*pb.x;
  float crest=exp(-pow(abs(across+bend)/max(pa.y,0.01),max(pa.z,0.5)));
  ${W("detail","p*3.0+vec2(seed,seed*1.7+3.1)",n,"pb.y","pb.z")}
  return height*crest*mix(0.62,1.18,detail);
}`},island:()=>{const n=Math.max(1,Math.min(8,Math.round(i(e.params.octaves,6))));return`float ${o}(vec2 xz, Climate c) {
  float height=uLayerStrength[${a}], scale=uLayerScale[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}];
  vec2 p=xz*uFrequency*scale;
  float radius=max(pa.x,0.01), coast=clamp(pa.y,0.01,0.95);
  float mask=1.0-smoothstep(radius*(1.0-coast),radius,length(p));
  ${W("detail","p*1.85+vec2(seed,seed*1.7+3.1)",n,"pb.x","pb.y")}
  float interior=mix(1.0,pa.z+(1.0-pa.z)*detail,clamp(pa.w,0.0,1.0));
  return height*mask*max(interior,0.0);
}`},singleCrater:()=>{const n=Math.max(1,Math.min(8,Math.round(i(e.params.octaves,4))));return`float ${o}(vec2 xz, Climate c) {
  float depth=uLayerStrength[${a}], scale=uLayerScale[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}];
  vec2 p=xz*uFrequency*scale;
  float r=length(p)/max(pa.x,0.01);
  float bowl=-pow(max(1.0-r,0.0),1.65);
  float rim=pa.y*exp(-pow((r-1.0)/max(pa.z,0.01),2.0));
  ${W("damage","p*4.0+vec2(seed,seed*1.7+3.1)",n)}
  float breakup=(damage-0.5)*pa.w*(1.0-smoothstep(1.0,1.4,r));
  return depth*(bowl+rim+breakup);
}`},canyon:()=>{const n=Ot(e);return`float ${o}(vec2 xz, Climate c) {
  float depth=uLayerStrength[${a}], scale=uLayerScale[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}];
  vec2 p=xz*uFrequency*scale;
  float turn=seed*0.0131+0.57;
  vec2 dir=vec2(cos(turn),sin(turn)), side=vec2(-dir.y,dir.x);
  float along=dot(p,dir), across=dot(p,side);
  float macroBend=(vnoise(vec2(along*0.31+seed*0.07,seed*0.17+19.0))-0.5)*2.0;
  float secondaryBend=(vnoise(vec2(along*0.83-seed*0.03,seed*0.11+73.0))-0.5)*2.0;
  across+=macroBend*pa.w+secondaryBend*pb.y*0.22;
  float slotWidth=max(pa.x,0.025), valleyWidth=max(slotWidth*pa.y+0.16,slotWidth*1.4);
  float distanceToRiver=abs(across);
  float slot=exp(-pow(distanceToRiver/slotWidth,2.0));
  float valley=exp(-pow(distanceToRiver/valleyWidth,1.45));
  float branchWarp=(vnoise(vec2(along*0.67+seed*0.19,seed*0.23+41.0))-0.5)*pb.y*0.42;
  float tributaryA=exp(-pow(abs(across+along*0.46-0.68+branchWarp)/max(slotWidth*0.72,0.025),2.0))*smoothstep(-2.2,-0.15,along)*(1.0-smoothstep(0.42,1.15,along));
  float tributaryB=exp(-pow(abs(across-along*0.38+0.72-branchWarp)/max(slotWidth*0.62,0.025),2.0))*smoothstep(-1.5,0.1,along)*(1.0-smoothstep(0.55,1.35,along));
  float tributaries=max(tributaryA,tributaryB)*pb.x;
  ${W("plateauNoise","p*0.38+vec2(seed*0.07,seed*0.13+11.0)",3,"0.54","2.03")}
  ${W("wallNoise","vec2(along*1.15,across*3.2)+vec2(seed*0.17,seed*0.29+7.0)",4,"0.5","2.08")}
  float plateau=mix(0.78,0.58+plateauNoise*0.48,clamp(pa.z,0.0,1.0));
  float wallZone=valley*(1.0-slot);
  float erodedRibs=pow(max(1.0-abs(wallNoise*2.0-1.0),0.0),1.55);
  float carved=slot*0.68+valley*0.38+tributaries*0.36;
  float h=plateau-depth*carved;
  h-=wallZone*(erodedRibs-0.42)*depth*pb.x*${U(n.erosion)}*0.16;
  float strataWave=sin((h*12.0+along*0.34+(wallNoise-0.5)*1.4)*6.2831853);
  h+=strataWave*wallZone*depth*${U(n.strata)}*(0.022+pb.z*0.018);
  float shoulder=pow(max(1.0-valley,0.0),${U(n.sharpness)});
  h+=shoulder*(plateauNoise-0.5)*0.08*pb.z;
  return h;
}`},duneSea:()=>{const n=tt(e),v=["duneA","duneA*mix(0.72,1.08,0.5+0.5*sin(along*0.62+macro*3.0))","max(duneA*0.82,duneB*0.72)","max(duneA,max(duneB*0.78,duneC*0.64))"][n];return`float ${o}(vec2 xz, Climate c) {
  float height=uLayerStrength[${a}], scale=uLayerScale[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}];
  vec2 p=xz*uFrequency*scale;
  vec2 dir=vec2(cos(pa.x),sin(pa.x)), side=vec2(-dir.y,dir.x);
  float along=dot(p,dir), across=dot(p,side);
  ${W("macro","p*0.21+vec2(seed*0.11,seed*0.17+31.0)",3,"0.54","2.03")}
  ${W("chaosField","p*0.54+vec2(seed*0.07+17.0,seed*0.19+5.0)",3,"0.5","2.11")}
  float phase=across*3.25+(chaosField-0.5)*pa.w*4.8+sin(along*0.38+macro*2.7)*pa.w*1.3;
  float waveA=0.5+0.5*sin(phase);
  float duneA=pow(smoothstep(0.04,mix(0.88,0.48,pa.y),waveA),max(pa.z,0.3));
  float phaseB=(across*0.72+along*0.58)*3.05+(chaosField-0.5)*pa.w*4.1+1.7;
  float duneB=pow(smoothstep(0.05,mix(0.9,0.52,pa.y),0.5+0.5*sin(phaseB)),max(pa.z*0.86,0.3));
  float phaseC=(across*0.55-along*0.74)*2.82+(macro-0.5)*pa.w*3.6+4.1;
  float duneC=pow(smoothstep(0.05,mix(0.9,0.54,pa.y),0.5+0.5*sin(phaseC)),max(pa.z*0.78,0.3));
  float dune=${v};
  float slipFace=pow(max(dune,0.0),mix(0.72,1.8,clamp(1.0-pa.y,0.0,1.0)));
  float undulation=(macro-0.5)*pb.x*0.24;
  float ripple=sin(across*24.0+along*0.9+(chaosField-0.5)*5.0)*0.012*(0.28+0.72*dune);
  float windShadow=smoothstep(0.18,0.82,chaosField)*pa.w*0.045;
  // A raised sand sheet keeps troughs continuous and avoids the zero-height
  // walls that made the old template look like clipped mountain ribbons.
  return height*max(0.12+undulation+slipFace*0.56+ripple-windShadow,0.055);
}`},domainWarp:()=>{const n=Math.max(1,Math.min(6,Math.round(i(e.params.octaves,4))));return`float ${o}(vec2 xz, Climate c) {
  float scale=uLayerScale[${a}], eff=uLayerStrength[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}];
  vec2 pw = xz * uFrequency + uSeedOffset + vec2(seed, seed * 1.7 + 3.1);
  vec2 WP = pw * scale;
  vec2 perturb=vec2(vnoise(WP*0.47+vec2(19.1,73.7)),vnoise(WP*0.47+vec2(91.3,7.9)))-0.5;
  WP+=perturb*pa.x;
  float wx = 0.0, wz = 0.0;
  { float amp = 0.5, norm = 0.0; vec2 q = WP + vec2(13.7, 41.3); for (int i=0;i<${n};i++){ wx += amp*vnoise(q); norm+=amp; amp*=pa.y; q=ROT2*q*2.0; } wx/=max(norm,1e-4); }
  { float amp = 0.5, norm = 0.0; vec2 q = WP + vec2(87.2, 9.1); for (int i=0;i<${n};i++){ wz += amp*vnoise(q); norm+=amp; amp*=pa.y; q=ROT2*q*2.0; } wz/=max(norm,1e-4); }
  vec2 warped = pw + (vec2(wx,wz)-0.5)*eff;
  vec2 warpedXZ = (warped - uSeedOffset - vec2(seed, seed * 1.7 + 3.1)) / max(uFrequency, 1e-6);
  return ${l}(warpedXZ, climateAt(warped));
}`},shaper:()=>`float ${o}(vec2 xz, Climate c) {
  float strength=uLayerStrength[${a}], bodyScale=max(uLayerScale[${a}]*0.01,0.05);
  vec4 pa=uLayerParamsA[${a}];
  float h=${l}(xz,c);
  float exponent=pa.x>=0.0?mix(1.0,0.58,pa.x):mix(1.0,1.68,-pa.x);
  float shapedBody=sign(h)*pow(max(abs(h)/bodyScale,1e-6),exponent)*bodyScale;
  float preservedDetail=mix(shapedBody,h+(shapedBody-h)*0.45,clamp(pa.y,0.0,1.0));
  return mix(h,preservedDetail,clamp(strength,0.0,1.0));
}`,riverCarve:()=>`float ${o}(vec2 xz, Climate c) {
  float depth=uLayerStrength[${a}], width=max(uLayerScale[${a}],0.02), seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}];
  float h=${l}(xz,c);
  vec2 p=xz*uFrequency;
  vec2 dir=vec2(cos(pb.x),sin(pb.x)), side=vec2(-dir.y,dir.x);
  float along=dot(p,dir), across=dot(p,side);
  float bend=(vnoise(vec2(along*0.42+seed*0.13,seed*0.19+17.0))-0.5)*2.0*pb.y;
  bend+=sin(along*0.51+seed*0.07)*pb.y*0.18;
  float riverX=across+bend;
  float channel=exp(-pow(abs(riverX)/width,2.0));
  float valleyWidth=max(width*pa.y+0.16,width*1.8);
  float floodplain=exp(-pow(abs(riverX)/valleyWidth,1.55));
  float branchNoise=(vnoise(vec2(along*0.71+seed*0.23,seed*0.31+61.0))-0.5)*pb.y*0.32;
  float tribA=exp(-pow(abs(riverX+along*0.43-0.68+branchNoise)/max(width*0.7,0.02),2.0))*smoothstep(-2.4,-0.25,along)*(1.0-smoothstep(0.35,1.25,along));
  float tribB=exp(-pow(abs(riverX-along*0.36+0.74-branchNoise)/max(width*0.64,0.02),2.0))*smoothstep(-1.8,-0.05,along)*(1.0-smoothstep(0.5,1.45,along));
  float tribC=exp(-pow(abs(riverX+along*0.24+0.92+branchNoise)/max(width*0.52,0.02),2.0))*smoothstep(-2.0,-0.35,along)*(1.0-smoothstep(0.1,0.9,along));
  float activeB=smoothstep(2.0,3.0,pa.w), activeC=smoothstep(4.0,5.0,pa.w);
  float tributaries=max(tribA,max(tribB*activeB,tribC*activeC))*clamp(pa.z,0.0,2.0);
  float tributaryValley=pow(clamp(tributaries,0.0,1.0),0.34);
  float waterway=max(channel,tributaries);
  float valleyMask=max(floodplain,tributaryValley*0.52);
  float downcut=clamp(pa.x,0.0,2.0);
  float channelCut=depth*waterway*(0.62+downcut*0.46);
  float valleyCut=depth*valleyMask*downcut*0.16;
  float bank=exp(-pow((abs(riverX)-width*2.1)/max(width*1.25,0.03),2.0))*(1.0-channel)*depth*0.045;
  return h-channelCut-valleyCut+bank;
}`,combine:()=>{const n=e.params.operation||"add",v=n==="mix"?`h = mix(h, rhs, clamp(uLayerParamsA[${a}].x, 0.0, 1.0));`:ra(n,"h","rhs");return`float ${o}(vec2 xz, Climate c) { float h=${r}(xz,c); float rhs=${c}(xz,c); ${v} return h; }`},math:()=>{const n=`uLayerParamsA[${a}]`,v={add:`h + ${n}.x`,subtract:`h - ${n}.x`,multiply:`h * ${n}.x`,divide:`h / (abs(${n}.x)<1e-4?1e-4:${n}.x)`,power:`pow(max(abs(h),1e-6), ${n}.x) * sign(h)`,absolute:"abs(h)",negate:"-h",invert:"1.0-h",clamp:`clamp(h, min(${n}.y,${n}.z), max(${n}.y,${n}.z))`};return`float ${o}(vec2 xz, Climate c) { float h=${l}(xz,c); return ${v[e.params.operation]||v.multiply}; }`},remap:()=>{const n=`uLayerParamsA[${a}]`,v=`(h-${n}.x)/max(${n}.y-${n}.x,1e-6)`;return`float ${o}(vec2 xz, Climate c) { float h=${l}(xz,c); float t=${e.params.clamp===!1?v:`clamp(${v},0.0,1.0)`}; return mix(${n}.z,${n}.w,t); }`},terrace:()=>{const n=`uLayerParamsA[${a}]`;return`float ${o}(vec2 xz, Climate c) { float h=${l}(xz,c); float steps=max(${n}.x,1.0); float t=h*steps; float s=smoothstep(0.5-${n}.y*0.5,0.5+${n}.y*0.5,fract(t)); float terr=(floor(t)+s)/steps; return mix(h,terr,clamp(${n}.z,0.0,1.0)); }`},stratify:()=>{const n=Math.max(1,Math.min(6,Math.round(i(e.params.octaves,4))));return`float ${o}(vec2 xz, Climate c) {
  float h=${l}(xz,c), intensity=uLayerStrength[${a}], spacing=max(uLayerScale[${a}],0.002), seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}];
  vec2 p=xz*uFrequency;
  vec2 direction=vec2(cos(pa.z),sin(pa.z));
  ${W("broken","p*2.35+vec2(seed*0.13,seed*0.19+31.0)",n,"0.52","2.07")}
  float zones=vnoise(p*0.43+vec2(seed*0.031+71.0,seed*0.047+9.0));
  float phase=(h+dot(p,direction)*pa.y*0.34+(broken-0.5)*spacing*2.2)/spacing;
  float wave=sin(phase*6.2831853)+sin(phase*12.5663706+broken*2.7)*0.28;
  wave=clamp(wave/1.28,-1.0,1.0);
  float profile=sign(wave)*pow(max(abs(wave),1e-5),mix(1.72,0.42,clamp(pa.x,0.0,1.0)));
  float localZone=smoothstep(0.28,0.72,zones)*smoothstep(0.08,0.58,broken);
  float elevationGate=smoothstep(0.025,0.28,abs(h));
  float layered=h+profile*intensity*spacing*0.54*localZone*elevationGate;
  return max(layered,min(h,0.0));
}`},geologyDetail:()=>{const n=Math.max(2,Math.min(7,Math.round(i(e.params.octaves,5))));return`float ${o}(vec2 xz, Climate c) {
  float h=${l}(xz,c), strength=uLayerStrength[${a}], scale=uLayerScale[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}];
  vec2 p=xz*uFrequency*scale+vec2(seed,seed*1.7+3.1);
  ${W("rock","p",n,"pa.w","pb.x")}
  float ridge=1.0-abs(rock*2.0-1.0);
  float strata=sin((h*pa.z+(rock-0.5)*0.65)*6.2831853);
  float structure=mix(rock-0.5,ridge-0.5,clamp(pa.x,0.0,1.0));
  structure+=strata*0.18*pa.y;
  float elevationGate=smoothstep(0.04,0.38,abs(h));
  return h+structure*strength*elevationGate;
}`},thermalErosion:()=>`float ${o}(vec2 xz, Climate c) {
  float strength=uLayerStrength[${a}], radius=max(uLayerScale[${a}],1.0), seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}], pb=uLayerParamsB[${a}];
  float h=${l}(xz,c);
  float talus=max(pa.x,0.0001), passGain=1.0-exp(-max(pa.y,1.0)*0.22);
  float sedimentRemoval=clamp(pa.w,0.0,1.0), anisotropy=clamp(pb.x,0.0,1.0);
  float turn=seed*0.017+0.31;
  vec2 direction=vec2(cos(turn),sin(turn)), side=vec2(-direction.y,direction.x);
  vec2 terrainP=xz*uFrequency*max(140.0/radius,0.35)+vec2(seed,seed*1.7+3.1);
  vec2 talusP=vec2(dot(terrainP,direction),dot(terrainP,side)*mix(1.0,0.42,anisotropy));
  float directionalTalus=1.0-abs(vnoise(talusP)*2.0-1.0);
  float screeField=vnoise(talusP*0.43+vec2(71.0,19.0));
  float reliefProxy=max(h,0.0)*(0.08+directionalTalus*0.16+abs(screeField-0.5)*0.08);
  float activity=smoothstep(talus*0.42,talus*2.6,reliefProxy);
  float released=max(reliefProxy-talus*0.42,0.0)*mix(0.22,0.36,sedimentRemoval);
  float midSlope=smoothstep(talus*0.5,talus*6.0,max(h,0.0))*(1.0-smoothstep(0.52,1.05,max(h,0.0)));
  float screeDeposit=(1.0-directionalTalus)*midSlope*clamp(pa.z,0.0,1.0)*(1.0-sedimentRemoval)*0.018;
  float creep=max(h,0.0)*activity*mix(0.012,0.006,sedimentRemoval);
  float relaxed=h-(released+creep)*strength*passGain+screeDeposit*strength*passGain;
  float sedimentTexture=(screeField-0.5)*(1.0-sedimentRemoval)*0.012*strength*activity;
  return max(relaxed+sedimentTexture,min(h,0.0));
}`,naturalErosion:()=>`float ${o}(vec2 xz, Climate c) {
  float amount=uLayerStrength[${a}], seed=uLayerSeed[${a}];
  vec4 pa=uLayerParamsA[${a}];
  float h=${l}(xz,c);
  float featureScale=max(pa.x/34.0,0.2);
  vec2 p=(xz*uFrequency*uLayerScale[${a}]/featureScale)+vec2(seed,seed*1.7+3.1);
  float primary=1.0-abs(vnoise(p)*2.0-1.0);
  float tributary=1.0-abs(vnoise(p*0.47+vec2(37.1,91.7))*2.0-1.0);
  float drainage=pow(clamp(primary*0.72+tributary*0.28,0.0,1.0),5.0);
  float valley=1.0-smoothstep(0.18,0.82,clamp(h,0.0,1.0));
  float exposed=smoothstep(pa.y*0.035,pa.y*0.18+0.08,max(h,0.0));
  float weathering=amount*exposed*(0.0025+drainage*0.006);
  float channelCut=drainage*pa.z*amount*valley*0.055;
  float sediment=vnoise(p*0.29+vec2(113.0,17.0));
  float deposit=smoothstep(0.48,0.82,sediment)*(1.0-drainage)*valley*pa.w*amount*0.018;
  return h-weathering-channelCut+deposit;
}`,terrainOutput:()=>{const n=$e(s,e,"height");return`float ${o}(vec2 xz, Climate c) { return ${n?`${n}(xz,c)`:"0.0"}; }`}};return p?.glslCompiler?.(t)||""}function cs(s,e,a){const o=pe(s,e.id,a);return o?ae(o.source):null}function hs(s,e,a){const o=ae(e.id),r=cs(s,e,"base"),c=H(e.type),l={terrainGradient:()=>`vec3 ${o}(vec2 xz, float h01, float slope, float detail, float moisture, vec3 fallback) {
  vec4 low=uGraphColorA[${a}], mid=uGraphColorB[${a}], high=uGraphColorC[${a}], summit=uGraphColorD[${a}];
  vec4 gp=uGraphColorParams[${a}];
  float macro=sin(xz.x*0.0017*gp.y+xz.y*0.0011*gp.y+sin(xz.y*0.00073*gp.y)*2.1)*0.5+0.5;
  float fine=fract(sin(dot(floor(xz*0.018),vec2(12.9898,78.233)))*43758.5453);
  float band=clamp(h01+(macro-0.5)*gp.x*0.16+(detail-0.5)*gp.x*0.08,0.0,1.0);
  vec3 col=mix(low.rgb,mid.rgb,smoothstep(0.0,max(low.a,0.01),band));
  col=mix(col,high.rgb,smoothstep(max(low.a,0.01),max(mid.a,low.a+0.01),band));
  col=mix(col,summit.rgb,smoothstep(max(mid.a,low.a+0.01),max(high.a,mid.a+0.01),band));
  col*=mix(1.0-gp.x*0.24,1.0+gp.x*0.18,fine*0.55+macro*0.45);
  return max(col,vec3(0.0));
}`,slopeTint:()=>`vec3 ${o}(vec2 xz, float h01, float slope, float detail, float moisture, vec3 fallback) {
  vec3 col=${r}(xz,h01,slope,detail,moisture,fallback);
  vec4 rock=uGraphColorA[${a}], gp=uGraphColorParams[${a}];
  float mineral=sin(xz.x*0.013*gp.w+xz.y*0.009*gp.w+detail*5.0)*0.5+0.5;
  vec3 rockCol=rock.rgb*mix(1.0-gp.z,1.0+gp.z*0.7,mineral);
  float exposure=smoothstep(gp.x,max(gp.y,gp.x+0.001),slope+(detail-0.5)*0.05);
  return mix(col,rockCol,exposure*rock.a);
}`,moistureTint:()=>`vec3 ${o}(vec2 xz, float h01, float slope, float detail, float moisture, vec3 fallback) {
  vec3 col=${r}(xz,h01,slope,detail,moisture,fallback);
  vec4 dry=uGraphColorA[${a}], wet=uGraphColorB[${a}];
  float wetness=smoothstep(max(dry.a-wet.a,0.0),min(dry.a+wet.a,1.0),moisture+(detail-0.5)*0.08);
  vec3 tint=mix(dry.rgb,wet.rgb,wetness);
  float climateAmount=uGraphColorParams[${a}].x*(1.0-smoothstep(0.38,0.82,slope));
  return mix(col,col*tint*1.75,climateAmount);
}`,colorGrade:()=>`vec3 ${o}(vec2 xz, float h01, float slope, float detail, float moisture, vec3 fallback) {
  vec3 col=${r}(xz,h01,slope,detail,moisture,fallback);
  vec4 grade=uGraphColorParams[${a}];
  float luma=dot(col,vec3(0.299,0.587,0.114));
  col=mix(vec3(luma),col,grade.x);
  col=(col-0.5)*grade.y+0.5;
  col*=grade.z;
  col*=vec3(1.0+grade.w*0.09,1.0+grade.w*0.015,1.0-grade.w*0.08);
  return max(col,vec3(0.0));
}`};return c?.glslCompiler?.(l)||""}function us(s,e,a){const o=ze(s),r=pe(s,o.id,"color");if(!r)return"";const c=new Map(s.nodes.map(p=>[p.id,p])),l=e.filter(p=>H(c.get(p)?.type)?.outputs?.some(t=>t.type==="analytic-color")).map(p=>hs(s,c.get(p),a.get(p))).filter(Boolean).join(`

`);return`${es}
#define MAX_GRAPH_COLOR_NODES 8
uniform vec4 uGraphColorA[MAX_GRAPH_COLOR_NODES];
uniform vec4 uGraphColorB[MAX_GRAPH_COLOR_NODES];
uniform vec4 uGraphColorC[MAX_GRAPH_COLOR_NODES];
uniform vec4 uGraphColorD[MAX_GRAPH_COLOR_NODES];
uniform vec4 uGraphColorParams[MAX_GRAPH_COLOR_NODES];
${l}
vec3 applyTerrainGraphColor(vec3 fallback, vec2 xz, float h01, float slope, float detail, float moisture) {
  return ${ae(r.source)}(xz,h01,slope,detail,moisture,fallback);
}`}function ds(s,e,a,o){const r=new Map(s.nodes.map(l=>[l.id,l])),c=[];for(const l of e){const p=r.get(l),t=H(p.type);if(t?.executionKind==="surface")continue;const v=(p.type==="mountain"?[...new Set([...t.structuralParams||[],"reduceDetails"])]:t.structuralParams||[]).map(m=>m==="stack"?fe(de(p.params?.stack)).sig:`${m}=${JSON.stringify(p.params?.[m])}`).join(","),g=(t.inputs||[]).filter(m=>m.type!=="surface").map(m=>`${m.id}<-${pe(s,l,m.id)?.source||"?"}`).join(",");c.push(`${p.type}@${a.get(l)??"-"}:${o.get(l)??"-"}[${v}](${g})`)}return`graph-v2|${c.join("|")}`}function ps(s,e,a){const o=new Map(s.nodes.map(c=>[c.id,c])),r=[];for(const c of e){const l=o.get(c),p=H(l.type);if(!(l.type==="terrainOutput"||p?.outputs?.some(m=>m.type==="analytic-height")))continue;const v=(l.type==="mountain"?[...new Set([...p.structuralParams||[],"reduceDetails"])]:p.structuralParams||[]).map(m=>m==="stack"?fe(de(l.params?.stack)).sig:`${m}=${JSON.stringify(l.params?.[m])}`).join(","),g=(p.inputs||[]).filter(m=>m.type==="analytic-height").map(m=>`${m.id}<-${pe(s,c,m.id)?.source||"?"}`).join(",");r.push(`${l.type}@${a.get(c)??"-"}[${v}](${g})`)}return`graph-height-v1|${r.join("|")}`}function ms(s,e,a,o){const r=os(),c=new Map(s.nodes.map(p=>[p.id,p]));for(const p of e){const t=c.get(p),n=a.get(p),v=o.get(p),g=H(t.type);if(t.type==="currentTerrain"){const m=ut(de(t.params?.stack)),y=oa(de(t.params?.stack)).length;for(let x=0;x<y;x++)for(const S of["strength","scale","seed","paramsA","paramsB","maskA","maskB","maskC"])r[S][n+x]=structuredClone(m[S][x]);continue}if(v!=null)if(t.type==="terrainGradient"){const m=ia(t.params.preset),y=m.colors.map(x=>Pe(x));r.colorA[v]=[...y[0],i(t.params.lowPoint,m.points[1])],r.colorB[v]=[...y[1],i(t.params.highPoint,m.points[2])],r.colorC[v]=[...y[2],i(t.params.summitPoint,m.points[3])],r.colorD[v]=[...y[3],1],r.colorParams[v]=[i(t.params.variation,m.variation),i(t.params.macroScale,m.macroScale),0,0]}else t.type==="slopeTint"?(r.colorA[v]=[...Pe(t.params.rockColor,"#6f6b63"),i(t.params.strength,.72)],r.colorParams[v]=[i(t.params.slopeStart,.2),i(t.params.slopeEnd,.56),i(t.params.variation,.12),i(t.params.scale,.78)]):t.type==="moistureTint"?(r.colorA[v]=[...Pe(t.params.dryColor,"#8c7458"),i(t.params.balance,.5)],r.colorB[v]=[...Pe(t.params.wetColor,"#314a39"),i(t.params.softness,.18)],r.colorParams[v]=[i(t.params.amount,.3),0,0,0]):t.type==="colorGrade"&&(r.colorParams[v]=[i(t.params.saturation,.92),i(t.params.contrast,1.04),i(t.params.exposure,.96),i(t.params.warmth,.02)]);if(n!=null)if(H(t.type)?.noiseType){const m=ut({layers:[at(t)]});for(const y of["strength","scale","seed","paramsA","paramsB","maskA","maskB","maskC"])r[y][n]=structuredClone(m[y][0])}else if(g?.landform)if(r.scale[n]=i(t.params.scale,1),r.seed[n]=E(t.params.seed),t.type==="mountain"){const m=et(t);r.strength[n]=i(t.params.height,1.25),r.paramsA[n]=[m.radius,m.roughness,m.x,m.y],r.paramsB[n]=[m.persistence,m.lacunarity,m.ridgeStrength,m.valleyDepth],r.maskA[n]=[m.foothills,m.peakSpread,m.sharpness,m.bulk.mass]}else t.type==="mountainRange"?(r.strength[n]=i(t.params.height,1.2),r.paramsA[n]=[i(t.params.direction,.7),i(t.params.width,.42),i(t.params.length,2.4),i(t.params.sharpness,1.8)],r.paramsB[n]=[i(t.params.roughness,.65),i(t.params.persistence,.5),i(t.params.lacunarity,2.1),0]):t.type==="ridge"?(r.strength[n]=i(t.params.height,.95),r.paramsA[n]=[i(t.params.direction,1.15),i(t.params.width,.28),i(t.params.sharpness,2.2),i(t.params.breakup,1.3)],r.paramsB[n]=[i(t.params.roughness,.45),i(t.params.persistence,.48),i(t.params.lacunarity,2.05),0]):t.type==="island"?(r.strength[n]=i(t.params.height,1.05),r.paramsA[n]=[i(t.params.radius,1.35),i(t.params.coast,.28),i(t.params.plateau,.32),i(t.params.roughness,.72)],r.paramsB[n]=[i(t.params.persistence,.5),i(t.params.lacunarity,2),0,0]):t.type==="singleCrater"?(r.strength[n]=i(t.params.depth,.75),r.paramsA[n]=[i(t.params.radius,.9),i(t.params.rimHeight,.42),i(t.params.rimWidth,.18),i(t.params.roughness,.2)]):t.type==="canyon"?(r.strength[n]=i(t.params.depth,1.12),r.paramsA[n]=[i(t.params.slot,.34),i(t.params.valley,1.65),i(t.params.surrounding,.72),i(t.params.structuralWarp,.68)],r.paramsB[n]=[i(t.params.formation,.62),i(t.params.detailWarp,.34),i(t.params.alternateStyle,.28),0]):t.type==="duneSea"&&(r.strength[n]=i(t.params.height,.82),r.paramsA[n]=[i(t.params.direction,.72),i(t.params.softness,.46),i(t.params.sharpness,2.15),Re(t.params.chaos)],r.paramsB[n]=[Re(t.params.undulation),tt(t),0,0]);else if(t.type==="domainWarp")r.strength[n]=i(t.params.strength,.7),r.scale[n]=i(t.params.scale,1),r.seed[n]=E(t.params.seedOffset),r.paramsA[n]=[i(t.params.perturbation,.28),i(t.params.roughness,.5),0,0];else if(t.type==="shaper")r.strength[n]=i(t.params.strength,.8),r.scale[n]=i(t.params.featureScale,42),r.paramsA[n]=[i(t.params.shape,.38),i(t.params.detailPreservation,.82),0,0];else if(t.type==="riverCarve")r.strength[n]=i(t.params.depth,.34),r.scale[n]=i(t.params.width,.16),r.seed[n]=E(t.params.seed),r.paramsA[n]=[i(t.params.downcutting,.72),i(t.params.valleyWidth,2.4),i(t.params.water,.88),i(t.params.headwaters,5)],r.paramsB[n]=[i(t.params.direction,1.05),i(t.params.meander,.92),0,0];else if(t.type==="combine")r.paramsA[n][0]=i(t.params.mix,.5);else if(t.type==="math")r.paramsA[n]=[i(t.params.value,1),i(t.params.min),i(t.params.max,1),0];else if(t.type==="remap")r.paramsA[n]=[i(t.params.inMin),i(t.params.inMax,1),i(t.params.outMin),i(t.params.outMax,1)];else if(t.type==="terrace")r.paramsA[n]=[i(t.params.count,12),i(t.params.smoothness,.5),i(t.params.strength,1),0];else if(t.type==="stratify")r.strength[n]=i(t.params.intensity,.42),r.scale[n]=i(t.params.spacing,.11),r.seed[n]=E(t.params.seed),r.paramsA[n]=[i(t.params.shape,.62),i(t.params.tilt,.16),i(t.params.direction,.7),0];else if(t.type==="geologyDetail")r.strength[n]=i(t.params.strength,.1),r.scale[n]=i(t.params.scale,3.2),r.seed[n]=E(t.params.seed),r.paramsA[n]=[i(t.params.roughness,.58),i(t.params.strata,.24),i(t.params.strataScale,11),i(t.params.persistence,.48)],r.paramsB[n]=[i(t.params.lacunarity,2.15),0,0,0];else if(t.type==="thermalErosion"){const m=Bt(t);r.strength[n]=i(t.params.strength,.58),r.scale[n]=m.featureScale,r.seed[n]=E(t.params.seed),r.paramsA[n]=[m.talus,m.duration,m.settling,m.sedimentRemoval],r.paramsB[n]=[m.anisotropy,0,0,0]}else t.type==="naturalErosion"&&(r.strength[n]=i(t.params.strength,.38),r.scale[n]=i(t.params.channelScale,1.4),r.seed[n]=E(t.params.seed),r.paramsA[n]=[i(t.params.radius,34),i(t.params.talus,.62),i(t.params.channels,.28),i(t.params.deposition,.22)])}const l=ze(s);return{...r,normalize:l?.params?.normalize===!0,outMin:i(l?.params?.outMin),outMax:i(l?.params?.outMax,1.35)}}function fs(s){const e=new Map(s.nodes.map(r=>[r.id,r])),a=ze(s),o=(r,c,l,p)=>{const t=e.get(r),n=(h,d=c,u=l)=>{const f=pe(s,r,h);return f?o(f.source,d,u,p):0},v=H(t.type),g=p.uniforms,m=()=>{const h=i(t.params.scale,1);return{px:c*g.uFrequency.value*h,pz:l*g.uFrequency.value*h,seed:E(t.params.seed)}},y=(h,d,u=t.params.octaves,f=t.params.persistence,b=t.params.lacunarity)=>la(h,d,u,i(f,.5),i(b,2)),x=(h,d,u)=>{const f=Math.max(0,Math.min(1,(u-h)/Math.max(d-h,1e-6)));return f*f*(3-2*f)},S={currentTerrain:()=>ga(de(t.params?.stack),c,l,{...p,uniforms:{...p.uniforms,uAmplitude:{value:1}}}),classicTerrain:()=>p.legacy2d?.(c,l)||0,source:()=>{const h=wt(v.noiseType),d=at(t),u=g.uSeedOffset.value.x,f=g.uSeedOffset.value.y,b=g.uFrequency.value,_=E(t.params[v.seedParam||"seedOffset"]),M=h.scaleKey?i(t.params[h.scaleKey],1):1;return(h.eval2d?.((c*b+u)*M+_,(l*b+f)*M+_*1.7+3.1,d,p)||0)*i(t.params.strength,1)},mountain:()=>{const{px:h,pz:d,seed:u}=m(),f=et(t),{style:b,bulk:_,reduced:M,radius:w,sharpness:L,roughness:A,ridgeStrength:C,valleyDepth:R,foothills:D}=f,T=Math.max(.15,Math.min(1.25,f.peakSpread)),P=u*.0137+.73,k=Math.cos(P),N=Math.sin(P),G=h-f.x*2,O=d-f.y*2;let $=G*k+O*N,F=G*-N+O*k;const X=(z($*.61+u*.17,F*.61+u*.037)-.5)*2,Y=(z($*.49+u*.019+17.3,F*.49-u*.041+8.7)-.5)*2;$+=X*w*.31,F+=Y*w*.25;const Z=(z($*.72+u*.11,F*.72+u*.29+37)-.5)*.22,B=Math.hypot($/(w*1.08),F/(w*.9))+Z,I=Math.pow(Math.max(1-x(.68,1.24,B),0),Math.max(L,.2)),q=(J,ee,he,ue,Ie)=>Math.exp(-Math.pow(Math.hypot(($-J)/(w*he),(F-ee)/(w*ue)),Ie)),ge=q(-w*.12*T,w*.03*T,.7,.56,1.46),ve=.82*q(w*.46*T,-w*.26*T,.5,.4,1.58),se=.7*q(-w*.39*T,w*.37*T,.43,.36,1.64),re=.48*q(0,-w*.08,.92,.38,1.72),V=y($*.83+u*.073,F*.83+u*.111+19.7,M?2:3,.55,2.03),j=Math.pow(Math.max(ge,ve,se,re),.82)*(.74+(1.27-.74)*V)*_.mass,xe=(J,ee)=>{const he=Math.floor(J),ue=Math.floor(ee),Ie=J-he,Kt=ee-ue;let _e=1e6,Ce=1e6;for(let Ae=-1;Ae<=1;Ae+=1)for(let Le=-1;Le<=1;Le+=1){const it=he+Le,nt=ue+Ae,Qt=ht(it+u*.071+11.3,nt+u*.037+29.1),Yt=ht(it-u*.043+47.7,nt+u*.059+3.9),lt=Le+.5+(Qt-.5)*.82-Ie,ct=Ae+.5+(Yt-.5)*.82-Kt,ke=lt*lt+ct*ct;ke<_e?(Ce=_e,_e=ke):ke<Ce&&(Ce=ke)}return[_e,Ce]},oe=$/Math.max(w*.68,.001)*b.cell,ce=F/Math.max(w*.68,.001)*b.cell;let We,Ge;if(M){const J=z(oe+u*.071+11.3,ce+u*.037+29.1),ee=(.8*oe+.6*ce)*.83,he=(-.6*oe+.8*ce)*.83,ue=z(ee-u*.043+47.7,he+u*.059+3.9);We=Math.pow(Math.max(1-Math.abs(J*2-1),0),.72),Ge=Math.pow(Math.max(1-Math.abs(ue*2-1),0),1.65)}else{const[J,ee]=xe(oe,ce);We=Math.exp(-J*2.35),Ge=1-x(.035,.31,Math.sqrt(Math.max(ee,0))-Math.sqrt(Math.max(J,0)))}const ye=y($*1.72+u*.1,F*1.72+u*.17+3.1,M?2:5,f.persistence,f.lacunarity),st=Math.pow(Math.max(1-Math.abs(ye*2-1),0),.78),rt=Math.pow(Math.max(0,Math.min(1,We*.53+st*.62)),1.28),Ut=Math.pow(Math.max(0,Math.min(1,Ge*(.58+.42*(1-ye)))),2.15);let K=I*(.1+.9*j);K*=.54+rt*C*.72*b.ridge,K+=rt*C*b.ridge*I*(.035+.13*j)*x(.08,.94,B),K-=Ut*R*b.valley*K*x(.12,1.02,B)*.36;const Xt=x(.46,.96,B)*(1-x(1,1.23,B)),Zt=Math.pow(Math.max(1-Math.abs(V*2-1),0),1.7);K+=I*Xt*D*(.035+Zt*.1);const Vt=M?ye+(V-ye)*.38:y($*5.4+u*.191+7.1,F*5.4+u*.061+31.7,3,f.persistence,f.lacunarity),ot=I*x(.04,.82,Math.max(K,0));K+=(Vt-.5)*A*b.detail*(.035+.12*st)*ot;const jt=Math.sin((K*11+$*.22-F*.13+(ye-.5)*.9)*Math.PI*2);return K+=jt*A*b.strata*ot*x(.3,.72,V),i(t.params.height,1.25)*Math.max(K,0)},mountainRange:()=>{const{px:h,pz:d,seed:u}=m(),f=i(t.params.direction,.7),b=Math.cos(f),_=Math.sin(f),M=h*b+d*_;let w=h*-_+d*b;w+=(z(M*1.25+u,u*.37)-.5)*i(t.params.roughness,.65);const L=Math.exp(-Math.pow(Math.abs(w)/Math.max(i(t.params.width,.42),.01),2))*Math.exp(-Math.pow(Math.abs(M)/Math.max(i(t.params.length,2.4),.01),4)),A=y(M*.75+u,w*3.2+u*1.7+3.1),C=Math.pow(Math.max(1-Math.abs(A*2-1),0),Math.max(i(t.params.sharpness,1.8),.01));return i(t.params.height,1.2)*L*(.42+(1.18-.42)*C)},ridge:()=>{const{px:h,pz:d,seed:u}=m(),f=i(t.params.direction,1.15),b=Math.cos(f),_=Math.sin(f),M=h*b+d*_,w=h*-_+d*b,L=(z(M*Math.max(i(t.params.breakup,1.3),.01)+u,u*.41)-.5)*i(t.params.roughness,.45),A=Math.exp(-Math.pow(Math.abs(w+L)/Math.max(i(t.params.width,.28),.01),Math.max(i(t.params.sharpness,2.2),.5))),C=y(h*3+u,d*3+u*1.7+3.1);return i(t.params.height,.95)*A*(.62+(1.18-.62)*C)},island:()=>{const{px:h,pz:d,seed:u}=m(),f=Math.max(i(t.params.radius,1.35),.01),b=Math.max(.01,Math.min(.95,i(t.params.coast,.28))),_=1-x(f*(1-b),f,Math.hypot(h,d)),M=y(h*1.85+u,d*1.85+u*1.7+3.1),L=1+(i(t.params.plateau,.32)+(1-i(t.params.plateau,.32))*M-1)*i(t.params.roughness,.72);return i(t.params.height,1.05)*_*Math.max(L,0)},singleCrater:()=>{const{px:h,pz:d,seed:u}=m(),f=Math.max(i(t.params.radius,.9),.01),b=Math.hypot(h,d)/f,_=-Math.pow(Math.max(1-b,0),1.65),M=i(t.params.rimHeight,.42)*Math.exp(-Math.pow((b-1)/Math.max(i(t.params.rimWidth,.18),.01),2)),L=(y(h*4+u,d*4+u*1.7+3.1,t.params.octaves,.5,2)-.5)*i(t.params.roughness,.2)*(1-x(1,1.4,b));return i(t.params.depth,.75)*(_+M+L)},canyon:()=>{const{px:h,pz:d,seed:u}=m(),f=Ot(t),b=u*.0131+.57,_=Math.cos(b),M=Math.sin(b),w=-M,L=_,A=h*_+d*M;let C=h*w+d*L;const R=i(t.params.structuralWarp,.68),D=i(t.params.detailWarp,.34),T=(z(A*.31+u*.07,u*.17+19)-.5)*2,P=(z(A*.83-u*.03,u*.11+73)-.5)*2;C+=T*R+P*D*.22;const k=Math.max(i(t.params.slot,.34),.025),N=Math.max(k*i(t.params.valley,1.65)+.16,k*1.4),G=Math.abs(C),O=Math.exp(-Math.pow(G/k,2)),$=Math.exp(-Math.pow(G/N,1.45)),F=i(t.params.formation,.62),X=(z(A*.67+u*.19,u*.23+41)-.5)*D*.42,Y=Math.exp(-Math.pow(Math.abs(C+A*.46-.68+X)/Math.max(k*.72,.025),2))*x(-2.2,-.15,A)*(1-x(.42,1.15,A)),Z=Math.exp(-Math.pow(Math.abs(C-A*.38+.72-X)/Math.max(k*.62,.025),2))*x(-1.5,.1,A)*(1-x(.55,1.35,A)),B=Math.max(Y,Z)*F,I=y(h*.38+u*.07,d*.38+u*.13+11,3,.54,2.03),q=y(A*1.15+u*.17,C*3.2+u*.29+7,4,.5,2.08),ge=Math.max(0,Math.min(1,i(t.params.surrounding,.72))),ve=.78+(.58+I*.48-.78)*ge,se=$*(1-O),re=Math.pow(Math.max(1-Math.abs(q*2-1),0),1.55),V=i(t.params.depth,1.12);let j=ve-V*(O*.68+$*.38+B*.36);j-=se*(re-.42)*V*F*f.erosion*.16;const xe=Math.sin((j*12+A*.34+(q-.5)*1.4)*Math.PI*2),oe=i(t.params.alternateStyle,.28);j+=xe*se*V*f.strata*(.022+oe*.018);const ce=Math.pow(Math.max(1-$,0),f.sharpness);return j+=ce*(I-.5)*.08*oe,j},duneSea:()=>{const{px:h,pz:d,seed:u}=m(),f=i(t.params.direction,.72),b=Math.cos(f),_=Math.sin(f),M=h*b+d*_,w=h*-_+d*b,L=y(h*.21+u*.11,d*.21+u*.17+31,3,.54,2.03),A=y(h*.54+u*.07+17,d*.54+u*.19+5,3,.5,2.11),C=Re(t.params.chaos),R=i(t.params.softness,.46),D=Math.max(i(t.params.sharpness,2.15),.3),T=(Z,B=D)=>Math.pow(x(.04,.88+(.48-.88)*R,.5+.5*Math.sin(Z)),Math.max(B,.3)),P=T(w*3.25+(A-.5)*C*4.8+Math.sin(M*.38+L*2.7)*C*1.3),k=T((w*.72+M*.58)*3.05+(A-.5)*C*4.1+1.7,D*.86),N=T((w*.55-M*.74)*2.82+(L-.5)*C*3.6+4.1,D*.78),G=tt(t),O=[P,P*(.72+(1.08-.72)*(.5+.5*Math.sin(M*.62+L*3))),Math.max(P*.82,k*.72),Math.max(P,k*.78,N*.64)][G],$=Math.pow(Math.max(O,0),.72+(1.8-.72)*Math.max(0,Math.min(1,1-R))),F=(L-.5)*Re(t.params.undulation)*.24,X=Math.sin(w*24+M*.9+(A-.5)*5)*.012*(.28+.72*O),Y=x(.18,.82,A)*C*.045;return i(t.params.height,.82)*Math.max(.12+F+$*.56+X-Y,.055)},domainWarp:()=>{const h=E(t.params.seedOffset),d=g.uFrequency.value,u=c*d+g.uSeedOffset.value.x+h,f=l*d+g.uSeedOffset.value.y+h*1.7+3.1,b=i(t.params.scale,1),_=i(t.params.perturbation,.28);let M=u*b,w=f*b;M+=(z(M*.47+19.1,w*.47+73.7)-.5)*_,w+=(z(u*b*.47+91.3,f*b*.47+7.9)-.5)*_;const L=Math.max(1,Math.min(6,Math.round(i(t.params.octaves,4)))),A=i(t.params.roughness,.5),C=y(M+13.7,w+41.3,L,A,2),R=y(M+87.2,w+9.1,L,A,2),D=u+(C-.5)*i(t.params.strength,.7),T=f+(R-.5)*i(t.params.strength,.7);return n("source",(D-g.uSeedOffset.value.x-h)/d,(T-g.uSeedOffset.value.y-h*1.7-3.1)/d)},shaper:()=>{const h=n("source"),d=Math.max(i(t.params.featureScale,42)*.01,.05),u=Math.max(-1,Math.min(1,i(t.params.shape,.38))),f=u>=0?1+(.58-1)*u:1+(1.68-1)*-u,b=Math.sign(h)*Math.pow(Math.max(Math.abs(h)/d,1e-6),f)*d,_=Math.max(0,Math.min(1,i(t.params.detailPreservation,.82))),M=b+(h+(b-h)*.45-b)*_;return h+(M-h)*Math.max(0,Math.min(1,i(t.params.strength,.8)))},riverCarve:()=>{const h=n("source"),d=g.uFrequency.value,u=E(t.params.seed),f=c*d,b=l*d,_=i(t.params.direction,1.05),M=Math.cos(_),w=Math.sin(_),L=-w,A=M,C=f*M+b*w,R=f*L+b*A,D=i(t.params.meander,.92);let T=(z(C*.42+u*.13,u*.19+17)-.5)*2*D;T+=Math.sin(C*.51+u*.07)*D*.18;const P=R+T,k=Math.max(i(t.params.width,.16),.02),N=Math.exp(-Math.pow(Math.abs(P)/k,2)),G=Math.max(k*i(t.params.valleyWidth,2.4)+.16,k*1.8),O=Math.exp(-Math.pow(Math.abs(P)/G,1.55)),$=(z(C*.71+u*.23,u*.31+61)-.5)*D*.32,F=Math.exp(-Math.pow(Math.abs(P+C*.43-.68+$)/Math.max(k*.7,.02),2))*x(-2.4,-.25,C)*(1-x(.35,1.25,C)),X=Math.exp(-Math.pow(Math.abs(P-C*.36+.74-$)/Math.max(k*.64,.02),2))*x(-1.8,-.05,C)*(1-x(.5,1.45,C)),Y=Math.exp(-Math.pow(Math.abs(P+C*.24+.92+$)/Math.max(k*.52,.02),2))*x(-2,-.35,C)*(1-x(.1,.9,C)),Z=i(t.params.headwaters,5),B=Math.max(0,Math.min(2,i(t.params.water,.88))),I=Math.max(F,X*x(2,3,Z),Y*x(4,5,Z))*B,q=Math.pow(Math.max(0,Math.min(1,I)),.34),ge=Math.max(N,I),ve=Math.max(O,q*.52),se=Math.max(0,Math.min(2,i(t.params.downcutting,.72))),re=i(t.params.depth,.34),V=re*ge*(.62+se*.46),j=re*ve*se*.16,xe=Math.exp(-Math.pow((Math.abs(P)-k*2.1)/Math.max(k*1.25,.03),2))*(1-N)*re*.045;return h-V-j+xe},combine:()=>{const h=n("a"),d=n("b");return t.params.operation==="mix"?h+(d-h)*i(t.params.mix,.5):na(t.params.operation,h,d)},math:()=>{const h=n("source"),d=i(t.params.value,1),u={add:()=>h+d,subtract:()=>h-d,multiply:()=>h*d,divide:()=>h/(Math.abs(d)<1e-4?1e-4:d),power:()=>Math.sign(h)*Math.pow(Math.max(Math.abs(h),1e-6),d),absolute:()=>Math.abs(h),negate:()=>-h,invert:()=>1-h,clamp:()=>Math.min(Math.max(h,Math.min(i(t.params.min),i(t.params.max,1))),Math.max(i(t.params.min),i(t.params.max,1)))};return(u[t.params.operation]||u.multiply)()},remap:()=>{const h=n("source"),d=i(t.params.inMin),u=i(t.params.inMax,1);let f=(h-d)/Math.max(u-d,1e-6);return t.params.clamp!==!1&&(f=Math.min(1,Math.max(0,f))),i(t.params.outMin)+(i(t.params.outMax,1)-i(t.params.outMin))*f},terrace:()=>{const h=n("source"),d=Math.max(1,i(t.params.count,12)),u=h*d,f=u-Math.floor(u),b=.5-i(t.params.smoothness,.5)*.5,_=.5+i(t.params.smoothness,.5)*.5,M=Math.min(1,Math.max(0,(f-b)/Math.max(_-b,1e-6))),w=M*M*(3-2*M),L=(Math.floor(u)+w)/d;return h+(L-h)*i(t.params.strength,1)},stratify:()=>{const h=n("source"),d=Math.max(i(t.params.spacing,.11),.002),u=E(t.params.seed),f=c*g.uFrequency.value,b=l*g.uFrequency.value,_=i(t.params.direction,.7),M=Math.cos(_),w=Math.sin(_),L=Math.max(1,Math.min(6,Math.round(i(t.params.octaves,4)))),A=y(f*2.35+u*.13,b*2.35+u*.19+31,L,.52,2.07),C=z(f*.43+u*.031+71,b*.43+u*.047+9),R=(h+(f*M+b*w)*i(t.params.tilt,.16)*.34+(A-.5)*d*2.2)/d;let D=Math.sin(R*Math.PI*2)+Math.sin(R*Math.PI*4+A*2.7)*.28;D=Math.max(-1,Math.min(1,D/1.28));const T=1.72+(.42-1.72)*Math.max(0,Math.min(1,i(t.params.shape,.62))),P=Math.sign(D)*Math.pow(Math.max(Math.abs(D),1e-5),T),k=x(.28,.72,C)*x(.08,.58,A),N=h+P*i(t.params.intensity,.42)*d*.54*k*x(.025,.28,Math.abs(h));return Math.max(N,Math.min(h,0))},geologyDetail:()=>{const h=n("source"),d=i(t.params.scale,3.2),u=E(t.params.seed),f=y(c*g.uFrequency.value*d+u,l*g.uFrequency.value*d+u*1.7+3.1,t.params.octaves,t.params.persistence,t.params.lacunarity),b=1-Math.abs(f*2-1),_=Math.sin((h*i(t.params.strataScale,11)+(f-.5)*.65)*Math.PI*2),M=f-.5+(b-.5-(f-.5))*i(t.params.roughness,.58)+_*.18*i(t.params.strata,.24);return h+M*i(t.params.strength,.1)*x(.04,.38,Math.abs(h))},thermalErosion:()=>{const h=n("source"),d=Bt(t),u=d.featureScale,f=E(t.params.seed),b=f*.017+.31,_=d.talus,M=i(t.params.strength,.58),w=1-Math.exp(-d.duration*.22),L=Math.cos(b),A=Math.sin(b),C=-A,R=L,D=Math.max(140/u,.35),T=c*g.uFrequency.value*D+f,P=l*g.uFrequency.value*D+f*1.7+3.1,k=T*L+P*A,N=(T*C+P*R)*(1+(.42-1)*d.anisotropy),G=1-Math.abs(z(k,N)*2-1),O=z(k*.43+71,N*.43+19),$=Math.max(h,0)*(.08+G*.16+Math.abs(O-.5)*.08),F=x(_*.42,_*2.6,$),X=Math.max($-_*.42,0)*(.22+(.36-.22)*d.sedimentRemoval),Y=x(_*.5,_*6,Math.max(h,0))*(1-x(.52,1.05,Math.max(h,0))),Z=(1-G)*Y*d.settling*(1-d.sedimentRemoval)*.018,B=Math.max(h,0)*F*(.012+(.006-.012)*d.sedimentRemoval),I=h-(X+B)*M*w+Z*M*w,q=(O-.5)*(1-d.sedimentRemoval)*.012*M*F;return Math.max(I+q,Math.min(h,0))},naturalErosion:()=>{const h=n("source"),d=i(t.params.strength,.38),u=Math.max(i(t.params.radius,34)/34,.2),f=i(t.params.channelScale,1.4),b=E(t.params.seed),_=c*g.uFrequency.value*f/u+b,M=l*g.uFrequency.value*f/u+b*1.7+3.1,w=1-Math.abs(z(_,M)*2-1),L=1-Math.abs(z(_*.47+37.1,M*.47+91.7)*2-1),A=Math.pow(Math.max(0,Math.min(1,w*.72+L*.28)),5),C=1-x(.18,.82,Math.max(0,Math.min(1,h))),R=i(t.params.talus,.62),D=x(R*.035,R*.18+.08,Math.max(h,0)),T=d*D*(.0025+A*.006),P=A*i(t.params.channels,.28)*d*C*.055,k=z(_*.29+113,M*.29+17),N=x(.48,.82,k)*(1-A)*C*i(t.params.deposition,.22)*d*.018;return h-T-P+N},terrainOutput:()=>n("height")};return v?.cpuEvaluator?.(S)??0};return(r,c,l)=>o(a.id,r,c,l)*(l.uniforms.uAmplitude?.value??1)}function Vs(s){const e=ea(s);if(!e.ok)return{ok:!1,diagnostics:e.diagnostics,program:null};let a;try{a=ta(s)}catch(h){return{ok:!1,diagnostics:[{code:"surface-graph",message:h.message}],program:null}}const o=aa(s,{reachableOnly:!0}),r=sa(s),c=new Map(s.nodes.map(h=>[h.id,h])),l=new Map;let p=0;const t=new Map;let n=0;const v=[...o.filter(h=>c.get(h)?.type==="currentTerrain"),...o.filter(h=>c.get(h)?.type!=="currentTerrain")];for(const h of v){const d=c.get(h),u=H(d.type)?.uniformSlots?.(d)||0;u&&(l.set(h,p),p+=u);const f=H(d.type)?.colorUniformSlots?.(d)||0;f&&(t.set(h,n),n+=f)}const g=ze(s),m=ds(s,o,l,t),y=ps(s,o,l);let x=ne.get(m);if(!x){const h=o.filter(d=>{if(!r.has(d))return!1;const u=c.get(d),f=H(u?.type);return u?.type==="terrainOutput"||f?.outputs?.some(b=>b.type==="analytic-height")}).map(d=>ls(s,c.get(d),l.get(d))).join(`

`);x=as(m,{body2d:`${Ya}
${h}
${Ja}
  h = ${ae(g.id)}(xz, c);`,body3d:"",colorBody:us(s,o,t)})}const S={kind:"graph",sig:m,heightSig:y,surface:a,body2d:x.body2d,body3d:x.body3d,colorBody:x.colorBody,packUniforms:()=>ms(s,o,l,t),evaluate2D:fs(s),graph:structuredClone(s),diagnostics:[],slotCount:p,colorSlotCount:n};return{ok:!0,diagnostics:[],program:S}}const Ee=`
uniform float uPlanetRadius;   // sphere base radius in world units
uniform float uPlanetEps;      // angular epsilon for analytic normals
`,Oe=`
// --- 3D hash (Dave Hoskins) --------------------------------------------------
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

// --- quintic trilinear value noise ------------------------------------------
float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

// Triplanar 2D-value-noise sampling for sphere surfaces. A single flat xz
// projection of the globe stretches badly toward the poles / vertical faces
// (the streaking the planet water used to show); blending the three axis-
// aligned planes by the surface-normal weights keeps the grain uniform
// everywhere. blend must be normalized (its components sum to 1).
float vnoiseTri(vec3 p, vec3 blend) {
  return vnoise(p.yz) * blend.x + vnoise(p.zx) * blend.y + vnoise(p.xy) * blend.z;
}

// orthonormal rotation to decorrelate FBM octaves in 3D
const mat3 ROT3 = mat3(
   0.00,  0.80,  0.60,
  -0.80,  0.36, -0.48,
  -0.60, -0.48,  0.64
);

// Loop-unroll guard. GL initializes every uniform to 0 and nothing ever sets
// this one, so trip counts are unchanged; but because the bounds are no longer
// compile-time constants, ANGLE/FXC keeps real loops instead of unrolling every
// octave of every FBM call site. That shrinks the D3D programs (much faster cold
// compiles) and also runs faster. Safe because no loop body samples a texture
// with implicit derivatives (gradient ops in dynamic loops break FXC).
#ifndef TERRAIN_LOOP_GUARD
#define TERRAIN_LOOP_GUARD
uniform int uLoopGuard;
#endif

${da}

float fbm3D(vec3 p) {
  float amp = 0.5, sum = 0.0, norm = 0.0;
  for (int i = 0; i < OCTAVES + uLoopGuard; i++) {
    float keep = octaveKeep(float(i), float(OCTAVES));
    sum += amp * keep * vnoise3(p);
    norm += amp * keep;
    amp *= uPersistence;
    p = ROT3 * p * uLacunarity;
  }
  return sum / max(norm, 1e-4);
}

float fbm3D4(vec3 p) {
  float amp = 0.5, sum = 0.0, norm = 0.0;
  for (int i = 0; i < 4 + uLoopGuard; i++) {
    sum += amp * vnoise3(p);
    norm += amp;
    amp *= uPersistence;
    p = ROT3 * p * uLacunarity;
  }
  return sum / max(norm, 1e-4);
}

// 3-octave climate FBM (hardcoded gain/lacunarity — stable while terrain
// params change), the 3D twin of biomeGLSL's fbm3.
float fbm3Dc(vec3 p) {
  // guarded loop: identical sums, one inlined noise per call site
  float v = 0.0;
  for (int i = 0; i < 3 + uLoopGuard; i++) {
    v += vnoise3(p) * (i == 0 ? 0.55 : i == 1 ? 0.30 : 0.15);
    p = ROT3 * p * 2.13;
  }
  return v;
}

float ridgedFBM3D(vec3 p) {
  float amp = 0.5, sum = 0.0, norm = 0.0, carry = 1.0;
  for (int i = 0; i < OCTAVES + uLoopGuard; i++) {
    float keep = octaveKeep(float(i), float(OCTAVES));
    float v = 1.0 - creaseAbs(vnoise3(p) * 2.0 - 1.0);
    v = v * v;
    sum += amp * keep * v * carry;
    carry = clamp(v * 1.4, 0.0, 1.0);
    norm += amp * keep;
    amp *= uPersistence;
    p = ROT3 * p * uLacunarity;
  }
  return sum / max(norm, 1e-4);
}
`,gs=`
// Noise-domain point for a unit direction. Scaling by (radius * frequency)
// makes surface features the same world-size as in the flat board modes:
// moving along the surface by world distance d shifts the domain by ~d*freq.
vec3 planetDomain(vec3 dir) {
  vec3 seed = vec3(uSeedOffset.x, uSeedOffset.y, uSeedOffset.y - uSeedOffset.x);
  return dir * (uPlanetRadius * uFrequency) + seed;
}

// Climate on the sphere. Temperature blends 3D noise with LATITUDE
// (|dir.y|): equator warm, poles cold. Other fields are decorrelated 3D FBM.
Climate planetClimateAt(vec3 dir) {
  vec3 p = planetDomain(dir);
  Climate c;
  vec3 b = p * uBiomeScale;
  c.cont    = fbm3Dc(b * 0.085 + vec3(211.3,  57.9, 113.4));
  float lat = 1.0 - abs(dir.y);                 // 1 at equator, 0 at poles
  float tNoise = fbm3Dc(b * 0.150 + vec3(71.7, 313.1, 47.2)) * 1.5 - 0.25;
  c.temp    = clamp(mix(tNoise, lat * 1.15 - 0.15, 0.6) + uTempBias, 0.0, 1.0);
  c.moist   = clamp(fbm3Dc(b * 0.130 * uMoistScale + vec3(91.7, 53.9, 7.3)) * 1.5 - 0.25 + uMoistBias, 0.0, 1.0);
  c.erosion = fbm3Dc(b * 0.190 + vec3(157.1, 423.7, 91.6));
  c.region  = fbm3Dc(p * 0.700 + vec3(631.4, 199.2, 77.1));
  return c;
}
`,vs=`
uniform samplerCube uPlanetClimateTex;
uniform float uUsePlanetClimateTex;

Climate planetCachedClimateAt(vec3 dir) {
  if (uUsePlanetClimateTex > 0.5) {
    vec4 c = textureLod(uPlanetClimateTex, dir, 0.0);   // temp, moist, cont, erosion
    return Climate(c.r, c.g, c.b, c.a,
      fbm3Dc(planetDomain(dir) * 0.700 + vec3(631.4, 199.2, 77.1)));
  }
  return planetClimateAt(dir);
}
`;function Be(s){return`
${pa}
${Ra}
${gs}

// C1-smooth terrace steps (twin of HEIGHT_GLSL's terrace).
float planetTerrace(float h, float steps) {
  float t = h * steps;
  float s = smoothstep(0.20, 0.80, fract(t));
  return (floor(t) + s) / steps;
}

// The original biome-coupled recipe (layers 1-6) for a unit direction, h in
// ~0..1.35 BEFORE the uHeightScale multiply. This is the legacy noise type.
float legacyShape3D(vec3 dir) {
  vec3 p = planetDomain(dir);
  Climate c = planetClimateAt(dir);
  BiomeWeights bw = biomeWeightsAt(c);

  // layer 1: domain warp
  vec3 w = vec3(
    fbm3D4(p + vec3(13.7, 41.3, 7.2)),
    fbm3D4(p + vec3(87.2,  9.1, 55.1)),
    fbm3D4(p + vec3(31.7,  5.3, 91.4))
  );
  vec3 q = p + (w - 0.5) * uWarp * (1.0 - bw.canyon * 0.5);

  // layer 2: rolling base
  float base = fbm3D(q);
  float baseAmp = 0.30 * (1.0 - bw.desert * 0.45) * (1.0 - bw.wetland * 0.75);
  float h = base * baseAmp + 0.06;

  // layer 3: desert dunes
  float dune = 1.0 - abs(vnoise3(vec3(q.x * 2.2 + q.y * 0.4, q.y * 0.8, q.z * 1.3) + vec3(311.7, 89.1, 17.3)) * 2.0 - 1.0);
  h += dune * dune * 0.05 * bw.desert;

  // layer 4: ridged mountain chains
  float ridge = ridgedFBM3D(q * 1.7 + vec3(31.4, 27.2, 11.9));
  float smoothAmt = clamp(uTerrainSmoothing, 0.0, 1.0);
  float ridgeNeedle = pow(ridge, 1.35);
  float ridgeRounded = pow(ridge, 0.62) * 0.58;
  float ridgeShape = mix(ridgeNeedle, ridgeRounded, smoothAmt);
  float chain = smoothstep(0.34, 0.66, fbm3D4(q * 0.35 + vec3(5.1, 17.7, 9.4)));
  float mountains = chain * mix(0.35, 1.0, bw.mountains)
                  * (1.0 - bw.desert * 0.85)
                  * (1.0 - bw.wetland);
  h += ridgeShape * mountains * uRidge * mix(1.15, 0.82, smoothAmt);

  // layer 5: wetlands settle just above the frozen formation baseline.
  // Live Sea Level remains a water/presentation threshold.
  float sea01 = uTerrainFormationSeaLevel / max(uHeightScale, 1.0);
  h = mix(h, sea01 + 0.012 + base * 0.03, bw.wetland * 0.85);

  // layer 6: canyon strata terracing
  h = mix(h, planetTerrace(h, 14.0), bw.canyon * 0.75);

  return h;
}

// Codegen-injected noise stack on the sphere; pw is the (domain-warped) 3D
// noise coordinate shared by all layers.
// uAmplitude acts as a master strength multiplier for the entire stack.
float stackHeight3D(vec3 dir) {
  vec3 pw = planetDomain(dir);
  float h = 0.0;
${s}
  return h * uAmplitude;
}

float smoothedStackHeight3D(vec3 dir) {
  float h = stackHeight3D(dir);
  float amt = clamp(uTerrainSmoothing, 0.0, 1.0);
  if (amt <= 0.0001) return h;

  float t = clamp(h / 1.35, 0.0, 1.0);
  float peakStart = 0.42;
  float peak = max(t - peakStart, 0.0);
  float peakMask = smoothstep(peakStart, 0.72, t);
  float compressed = peakStart + peak / (1.0 + amt * 3.2 * peak / (1.0 - peakStart));
  return mix(h, compressed * 1.35, peakMask * amt);
}

// Radial terrain height (world units) for a unit direction — no board falloff
// (a sphere has no edge).
float heightAt3D(vec3 dir) {
  float h = smoothedStackHeight3D(dir);
  return finalizeStackHeight(h) * uHeightScale;
}
`}const we=fe(Ke()),Wt=s=>`
${me}
${Ee}
${be}
${Se}
${Oe}
${s}

uniform float uSkirtDepth;

// Per-chunk cube-face mapping: a local grid point (position.xz in [0,1])
// becomes  uFaceOrigin + position.x*uFaceU + position.z*uFaceV  on the unit
// cube, which is then projected to the sphere.
uniform vec3 uFaceOrigin;
uniform vec3 uFaceU;
uniform vec3 uFaceV;

#ifdef USE_INSTANCING
attribute vec3 aFaceOrigin;
attribute vec3 aFaceU;
attribute vec3 aFaceV;
#endif

attribute float aSkirt;
attribute float aLod;
attribute float aMorph;  // 1 on the shared per-LOD chunk grids (absent = 0)
#ifdef USE_INSTANCING
attribute float aMorphK; // per-chunk temporal geomorph factor, animated by PlanetWorld
#endif

// Temporal geomorph in face-grid space. Planet chunks are too large for
// distance bands (a band would sit right in front of the camera), so the LOD
// decisions stay exactly as before and PlanetWorld animates each LOD change:
// the finer grid's odd vertices slide onto the coarser grid (aMorphK 0 -> 1)
// before a coarsening swap, and back out (1 -> 0) after a refining swap. At
// rest aMorphK is 0, so settled geometry is unchanged.
uniform vec4 uLodGridSegments;

vec2 planetMorphedGrid(vec2 grid) {
#ifdef USE_INSTANCING
  if (aMorph < 0.5 || aLod > 2.5 || aMorphK <= 0.0) return grid;
  float segments = aLod < 0.5 ? uLodGridSegments.x : aLod < 1.5 ? uLodGridSegments.y : uLodGridSegments.z;
  float coarser = aLod < 0.5 ? uLodGridSegments.y : aLod < 1.5 ? uLodGridSegments.z : uLodGridSegments.w;
  if (abs(coarser * 2.0 - segments) > 0.5) return grid;
  vec2 index = floor(grid * segments + 0.5);
  return grid - mod(index, 2.0) / segments * clamp(aMorphK, 0.0, 1.0);
#else
  return grid;
#endif
}

varying vec3  vDir;
varying vec3  vWorldPos;
varying float vLod;
varying float vSkirt;

void main() {
  #ifdef USE_INSTANCING
    vec2 grid = planetMorphedGrid(position.xz);
    vec3 cube = aFaceOrigin + grid.x * aFaceU + grid.y * aFaceV;
  #else
    vec2 grid = planetMorphedGrid(position.xz);
    vec3 cube = uFaceOrigin + grid.x * uFaceU + grid.y * uFaceV;
  #endif
  vec3 dir = normalize(cube);

  float h = heightAt3D(dir);
  float r = uPlanetRadius + h - aSkirt * uSkirtDepth;
  vec3 wp = dir * r;

  vDir = dir;
  vWorldPos = wp;
  vLod = aLod;
  vSkirt = aSkirt;

  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`,Gt=s=>`
precision highp float;

${me}
${Tt}
${Ee}
${be}
${Se}
${Oe}
${s}
${vs}
${Ne}
${fa}
${Fa}
${ma}
${za}
${Pa}

uniform float uNormalStrength;
uniform float uAO;
uniform float uLodDebug;
uniform float uMergeDebug;
uniform samplerCube uPlanetHeightTex;
uniform float uUsePlanetHeightTex;

varying vec3  vDir;
varying vec3  vWorldPos;
varying float vLod;
varying float vSkirt;

const vec3 LOD_COLORS[4] = vec3[4](
  vec3(0.90, 0.28, 0.30),
  vec3(0.96, 0.65, 0.14),
  vec3(0.96, 0.85, 0.04),
  vec3(0.23, 0.51, 0.96)
);

// Merge-debug ramp keyed off aLod (4..8 = quadtree fold tier): green (small
// 2x2 fold) → yellow → orange → red → magenta (whole face).
vec3 mergeTierColor(float vlod) {
  float t = clamp(vlod - 4.0, 0.0, 4.0);
  if (t < 1.0)      return mix(vec3(0.18, 0.95, 0.45), vec3(0.95, 0.95, 0.15), t);
  else if (t < 2.0) return mix(vec3(0.95, 0.95, 0.15), vec3(0.98, 0.55, 0.10), t - 1.0);
  else if (t < 3.0) return mix(vec3(0.98, 0.55, 0.10), vec3(0.95, 0.20, 0.20), t - 2.0);
  else              return mix(vec3(0.95, 0.20, 0.20), vec3(0.95, 0.20, 0.95), t - 3.0);
}

vec3 applyTerrainDetailNormalPlanet(vec3 n, vec3 nGeo, vec3 worldPos, vec3 t1, vec3 t2, float fade, float rockMask, float shoreMask) {
  float strength = uTerrainDetailNormalStrength * fade * (0.45 + 0.55 * terrainDetailQualityFactor());
  if (strength <= 0.0001) return n;
  float scale = uTerrainDetailScale * mix(0.55, 1.25, terrainDetailQualityFactor());
  float e = max(0.45, 0.55 / max(scale, 0.0001));
  float c = terrainDetailRelief(worldPos, nGeo, scale);
  float d1 = terrainDetailRelief(worldPos + t1 * e, nGeo, scale) - c;
  float d2 = terrainDetailRelief(worldPos + t2 * e, nGeo, scale) - c;
  float matStrength = strength * (0.55 + rockMask * 1.05 + shoreMask * 0.25);
  vec3 detailN = normalize(n - t1 * d1 * matStrength * 5.5 - t2 * d2 * matStrength * 5.5);
  return normalize(mix(n, detailN, terrainDetailEnabled()));
}

void main() {
  vec3 dir = normalize(vDir);

  // tangent basis around dir for analytic normals + finite differences
  vec3 ref = abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t1 = normalize(cross(ref, dir));
  vec3 t2 = cross(dir, t1);

  float eps = uPlanetEps;
  vec3 dA = normalize(dir + t1 * eps);
  vec3 dB = normalize(dir + t2 * eps);

  // Stable packed bake: the centre fetch contains the exact geometric normal
  // and height; neighbour heights remain available for concavity AO.
  // The branch is on a uniform, so it stays coherent across the warp (a real
  // GPU saving, not just fewer ALU on paper).
  float hC, hA, hB;
  vec3 nGeo;
  if (uUsePlanetHeightTex > 0.5) {
    vec4 packedHeightNormal = textureLod(uPlanetHeightTex, dir, 0.0);
    hC = packedHeightNormal.a * uHeightScale;
    hA = textureLod(uPlanetHeightTex, dA, 0.0).a * uHeightScale;
    hB = textureLod(uPlanetHeightTex, dB, 0.0).a * uHeightScale;
    nGeo = normalize(packedHeightNormal.rgb * 2.0 - 1.0);
  } else {
    // One inlined copy of the 3D height graph: the three samples share a
    // loop whose bound the compiler cannot fold (uLoopGuard is always 0).
    vec3 samples = vec3(0.0);
    for (int sampleIndex = 0; sampleIndex < 3 + uLoopGuard; sampleIndex++) {
      vec3 sampleDir = sampleIndex == 1 ? dA : sampleIndex == 2 ? dB : dir;
      samples[sampleIndex] = heightAt3D(sampleDir);
    }
    hC = samples.x;
    hA = samples.y;
    hB = samples.z;
    vec3 pC = dir * (uPlanetRadius + hC);
    vec3 pA = dA  * (uPlanetRadius + hA);
    vec3 pB = dB  * (uPlanetRadius + hB);
    nGeo = normalize(cross(pA - pC, pB - pC));
    if (dot(nGeo, dir) < 0.0) nGeo = -nGeo;
  }

  // normal-strength tweak: lean the geometric normal toward/away from up
  float up = clamp(dot(nGeo, dir), 0.0, 1.0);
  vec3 n = normalize(mix(dir, nGeo, uNormalStrength));
  vec3 surfaceBaseNormal = n;

  Climate cl = planetCachedClimateAt(dir);
  BiomeWeights bw = biomeWeightsAt(cl);

  float slope = 1.0 - up;
  float hRel = length(vWorldPos) - uPlanetRadius - uSeaLevel;
  float h01 = hC / max(uHeightScale, 1e-3);

  if (uBiomeDebug > 0.5) {
    vec3 dbg = terrainBiomeDebugColor(bw, h01);
    float shade = 0.55 + 0.45 * max(dot(n, uSunDir), 0.0);
    gl_FragColor = vec4(pow(dbg * shade, vec3(1.0 / 2.2)), 1.0);
    return;
  }

  // Triplanar color-detail sampling: a flat vWorldPos.xz projection of the
  // sphere stretches toward the poles / vertical faces (same streaking the
  // water had); blend three axis planes by the normal so the grain is uniform.
  vec3 colP = vWorldPos;
  vec3 colBlend = abs(dir);
  colBlend /= max(colBlend.x + colBlend.y + colBlend.z, 1e-4);
  vec3 colSeed = vec3(uSeedOffset, uSeedOffset.x - uSeedOffset.y);

  float jitter = (cl.region - 0.5) * 0.8 + (vnoiseTri(colP * 0.045 + colSeed, colBlend) - 0.5) * 0.6;
  float detail = vnoiseTri(colP * 0.35 + colSeed.yzx, colBlend);
  float microN = vnoiseTri(colP * 0.9, colBlend);

  TerrainColorResult tc = computeTerrainAlbedo(cl, bw, hC, hRel, h01, slope, detail, jitter, microN);
  TerrainDetailResult td = applyTerrainDetailLayer(tc, cl, bw, vWorldPos, nGeo, hC, hRel, h01, slope, jitter);
  n = applyTerrainDetailNormalPlanet(n, nGeo, vWorldPos, t1, t2, td.fade, td.rockMask, td.shoreMask);

  if (uTerrainDetailDebug > 0.5) {
    vec3 dbg = vec3(0.0);
    if (uTerrainDetailDebug < 1.5) {
      dbg = vec3(clamp(slope * 2.4, 0.0, 1.0));
    } else if (uTerrainDetailDebug < 2.5) {
      dbg = mix(vec3(0.08, 0.10, 0.12), vec3(0.70, 0.72, 0.68), td.rockMask);
    } else if (uTerrainDetailDebug < 3.5) {
      dbg = mix(vec3(0.04, 0.08, 0.10), vec3(0.82, 0.68, 0.40), td.shoreMask);
    } else if (uTerrainDetailDebug < 4.5) {
      dbg = vec3(td.fade);
    } else if (uTerrainDetailDebug < 5.5) {
      dbg = vec3(td.detail);
    } else if (uTerrainDetailDebug < 6.5) {
      dbg = td.albedo;
    } else {
      dbg = n * 0.5 + 0.5;
    }
    gl_FragColor = vec4(pow(max(dbg, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
    return;
  }

  float dist = length(cameraPosition - vWorldPos);
  SurfaceTexResult surf = applySurfaceMaterials(
    td.albedo, n, surfaceBaseNormal, nGeo, vWorldPos, dist, tc, cl, bw, slope, hRel, h01, detail, jitter
  );
  surf.albedo = mix(td.albedo, surf.albedo, uSurfReveal);
  surf.normal = normalize(mix(n, surf.normal, uSurfReveal));
  surf.ao = mix(1.0, surf.ao, uSurfReveal);
  surf.rough = mix(0.8, surf.rough, uSurfReveal);
  surf.amount *= uSurfReveal;
  td.albedo = surf.albedo;
  n = surf.normal;

  // ambient occlusion from local concavity + low-altitude valleys
  float concave = clamp(((hA + hB) * 0.5 - hC) / (uHeightScale * 0.02 + 1.0), 0.0, 1.0);
  float valley = 1.0 - smoothstep(0.0, uHeightScale * 0.55, hC);
  float ao = (1.0 - uAO * (concave * 0.45 + valley * 0.22)) * surf.ao;
  ao = applyRidgeAccent(ao, (hC - (hA + hB) * 0.5) / (uHeightScale * 0.02 + 1.0));

  // spherical-up lighting (hemisphere term uses planet up = dir, not world +Y)
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float diff = max(dot(n, uSunDir), 0.0);
  vec3 sunCol = uTerrainSunCol * uTerrainSunIntensity * (1.0 - terrainCloudShadow(vWorldPos));
  vec3 skyAmb = uTerrainSkyAmb * 0.50 * (up * 0.5 + 0.5);
  vec3 bounce = uTerrainBounce * 0.25 * (1.0 - up * 0.5);
  vec3 col = td.albedo * (sunCol * diff + skyAmb + bounce) * ao;

  float spec = pow(max(dot(reflect(-uSunDir, n), viewDir), 0.0), 32.0);
  float shoreSheen = 1.0 - smoothstep(0.0, max(tc.sandBand, 0.5), abs(hRel));
  float proceduralSheen = 1.0 - clamp(surf.amount, 0.0, 1.0);
  col += spec * (tc.snow * 0.30 + shoreSheen * 0.10 + bw.wetland * tc.flatness * 0.15) * proceduralSheen;
  if (surf.amount > 0.001) {
    float gloss = 1.0 - clamp(surf.rough, 0.0, 1.0);
    col += spec * gloss * gloss * surf.amount * 0.08 * max(uSunDir.y, 0.0);
  }

  if (uLodDebug > 0.5) {
    int li = int(clamp(vLod, 0.0, 3.0) + 0.5);
    col = mix(col, LOD_COLORS[li], 0.55);
  }

  if (uMergeDebug > 0.5 && vLod > 3.5) {
    col = mix(col, mergeTierColor(vLod), 0.55);
  }

  col *= 1.0 - vSkirt * 0.55;

  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

  col = pow(col, vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, 1.0);
}
`,It=s=>`
precision highp float;

${me}
${Tt}
${Ee}
${be}
${Se}
${Oe}
${s}
${Ne}

uniform float uNormalStrength;
uniform samplerCube uPlanetHeightTex;
uniform float uUsePlanetHeightTex;

varying vec3  vDir;
varying vec3  vWorldPos;
varying float vSkirt;

void main() {
  vec3 dir = normalize(vDir);

  vec3 ref = abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t1 = normalize(cross(ref, dir));
  vec3 t2 = cross(dir, t1);

  float eps = uPlanetEps;
  vec3 dA = normalize(dir + t1 * eps);
  vec3 dB = normalize(dir + t2 * eps);
  float hC;
  float hA;
  float hB;
  vec3 nGeo;
  if (uUsePlanetHeightTex > 0.5) {
    vec4 packedHeightNormal = textureLod(uPlanetHeightTex, dir, 0.0);
    hC = packedHeightNormal.a * uHeightScale;
    hA = textureLod(uPlanetHeightTex, dA, 0.0).a * uHeightScale;
    hB = textureLod(uPlanetHeightTex, dB, 0.0).a * uHeightScale;
    nGeo = normalize(packedHeightNormal.rgb * 2.0 - 1.0);
  } else {
    // One inlined copy of the 3D height graph: the three samples share a
    // loop whose bound the compiler cannot fold (uLoopGuard is always 0).
    vec3 samples = vec3(0.0);
    for (int sampleIndex = 0; sampleIndex < 3 + uLoopGuard; sampleIndex++) {
      vec3 sampleDir = sampleIndex == 1 ? dA : sampleIndex == 2 ? dB : dir;
      samples[sampleIndex] = heightAt3D(sampleDir);
    }
    hC = samples.x;
    hA = samples.y;
    hB = samples.z;
    vec3 pC = dir * (uPlanetRadius + hC);
    vec3 pA = dA  * (uPlanetRadius + hA);
    vec3 pB = dB  * (uPlanetRadius + hB);
    nGeo = normalize(cross(pA - pC, pB - pC));
    if (dot(nGeo, dir) < 0.0) nGeo = -nGeo;
  }

  float up = clamp(dot(nGeo, dir), 0.0, 1.0);
  vec3 n = normalize(mix(dir, nGeo, uNormalStrength));

  float slope = 1.0 - up;
  float h01 = clamp(hC / max(uHeightScale, 1e-3), 0.0, 1.0);
  float hRel = length(vWorldPos) - uPlanetRadius - uSeaLevel;

  // banded albedo from the REAL palette uniforms so the interim look already
  // matches the user's style (see TerrainMaterial buildMinimalFragment)
  vec3 albedo = mix(uColGrass, uColDryGrass, smoothstep(0.18, 0.45, h01));
  albedo = mix(albedo, uColRock, smoothstep(0.40, 0.75, h01));
  albedo = mix(albedo, uColRock, clamp(slope * 1.8, 0.0, 1.0) * 0.6);
  albedo = mix(albedo, uColRockHi, smoothstep(0.60, 0.85, h01) * (1.0 - slope));
  albedo = mix(albedo, uColSnow, smoothstep(uSnowLine - 0.08, uSnowLine + 0.06, h01 - slope * 0.25));
  albedo = mix(uColSand, albedo, smoothstep(0.0, 6.0, hRel));
  float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
  albedo = max((mix(vec3(luma), albedo, uPaletteSaturation) - 0.5) * uPaletteContrast + 0.5, vec3(0.0)) * uPaletteTint;

  float diff = max(dot(n, uSunDir), 0.0);
  vec3 col = albedo * (uTerrainSunCol * uTerrainSunIntensity * diff * (1.0 - terrainCloudShadow(vWorldPos))
                       + uTerrainSkyAmb * 0.50 * (up * 0.5 + 0.5)
                       + uTerrainBounce * 0.25 * (1.0 - up * 0.5));

  col *= 1.0 - vSkirt * 0.55;

  float dist = length(cameraPosition - vWorldPos);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
}
`;function xs(){return{uFaceOrigin:{value:new le(-1,-1,1)},uFaceU:{value:new le(2,0,0)},uFaceV:{value:new le(0,2,0)}}}function ys(s,e=7,a=we,{minimal:o=!1}={}){const r=Be(a.body3d),c=new Me({uniforms:{...s,...xs()},defines:{OCTAVES:e,PLANET_MODE:1},vertexShader:Wt(r),fragmentShader:o?It(r):Gt(r),side:Qe});return c.userData.minimalFragment=o,$a(c)}function Ht(s,e=we,{minimal:a=s?.userData?.minimalFragment===!0}={}){const o=Be(e.body3d);s.vertexShader=Wt(o),s.fragmentShader=a?It(o):Gt(o),s.userData.minimalFragment=a,s.needsUpdate=!0}function bs(s,e=we){Ht(s,e,{minimal:!1})}const Ss=`
${_t}
varying vec3 vDir;
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vDir = normalize(wp.xyz);
  gl_Position = waterClipPosition(wp);
}
`,qt=s=>`
precision highp float;

${me}
${Ee}
${be}
${Se}
${Oe}
${s}
${Ne}
${At}

uniform float uWaterAnim;
uniform float uWaterQuality;
uniform float uWaterDetail;
uniform float uWaterReflection;
uniform float uWaveComplexity;
uniform float uFoamWidth;
uniform samplerCube uPlanetHeightTex;
uniform float uUsePlanetHeightTex;

varying vec3 vDir;
varying vec3 vWorldPos;

// Triplanar value-noise ripple. Sampling by the 3D surface position and
// blending the three axis planes by the surface normal keeps the wavelet
// roughly uniform everywhere on the sphere — a single flat xz projection
// stretches badly toward the poles and the "vertical" faces of the globe.
float rippleTri(vec3 p, vec3 blend, float t) {
  vec2 oa = vec2(t * 0.6, t * 0.45);
  float h = vnoise(p.yz + oa) * blend.x
          + vnoise(p.zx + oa) * blend.y
          + vnoise(p.xy + oa) * blend.z;
  if (uWaterQuality > 0.5) {
    vec2 ob = vec2(t * 0.8, t * 0.3);
    h += 0.5 * uWaterDetail * (
        vnoise(p.yz * 2.7 - ob) * blend.x
      + vnoise(p.zx * 2.7 - ob) * blend.y
      + vnoise(p.xy * 2.7 - ob) * blend.z);
  }
  return h;
}

void main() {
  vec3 dir = normalize(vDir);

  // The terrain field is the wet/dry authority, matching the stable 1.0.0-b
  // planet coastline and keeping foam attached to the spherical relief.
  // Statement branch: the procedural field is skipped whenever the baked
  // cubemap is published.
  float terrainH;
  if (uUsePlanetHeightTex > 0.5) {
    terrainH = textureLod(uPlanetHeightTex, dir, 0.0).a * uHeightScale;
  } else {
    terrainH = heightAt3D(dir);
  }
  float terrainR = uPlanetRadius + terrainH;
  float waterR = uPlanetRadius + uSeaLevel;
  float depth = waterR - terrainR;
  if (depth <= 0.02) discard;

  // tangent frame around the local up (= dir)
  vec3 up = dir;
  vec3 ref = abs(up.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t1 = normalize(cross(ref, up));
  vec3 t2 = cross(up, t1);

  // triplanar blend weights from the surface normal (= local up)
  vec3 blend = abs(up);
  blend /= max(blend.x + blend.y + blend.z, 1e-4);

  float t = uTime * uWaterAnim;
  float scale = 0.055;
  vec3 wp = vWorldPos * scale;
  float e = 1.6 * scale;
  float r0 = rippleTri(wp, blend, t);
  float rX = rippleTri(wp + t1 * e, blend, t);
  float rZ = rippleTri(wp + t2 * e, blend, t);
  float nStr = 0.03 * uWaveComplexity;
  vec3 n = normalize(up - t1 * ((rX - r0) * nStr * 30.0) - t2 * ((rZ - r0) * nStr * 30.0));

  float dGrade = clamp(depth / 55.0, 0.0, 1.0);
  vec3 col = mix(uColShallow, uColDeep, dGrade);
  col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, uPaletteSaturation);
  col *= uPaletteTint;

  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float diff = max(dot(n, uSunDir), 0.0);
  vec3 legacyLight = vec3(0.55 + 0.65 * diff);
  vec3 resolvedLight = waterResolveLighting(
    n,
    up,
    diff,
    legacyLight
  );
  col *= resolvedLight;
  float spec = pow(max(dot(reflect(-uSunDir, n), viewDir), 0.0), 90.0);
  vec3 resolvedSunLight = waterResolveSunLight(vec3(1.0, 0.95, 0.85));
  col += resolvedSunLight * spec * 0.55 * uWaterReflection;

  // spherical fresnel: up is the local normal, not world +Y
  float fres = pow(1.0 - max(dot(viewDir, up), 0.0), 3.0);
  vec3 resolvedSkyLight = waterResolveSkyLight(vec3(0.30, 0.42, 0.55));
  col += resolvedSkyLight * fres * 0.25 * uWaterReflection;

  float foamNoise = 0.0;
  if (uWaterQuality > 0.5) {
    vec3 fp = vWorldPos * 0.22;
    vec2 fo = vec2(t * 1.4, -t * 1.1);
    foamNoise = vnoise(fp.yz + fo) * blend.x
              + vnoise(fp.zx + fo) * blend.y
              + vnoise(fp.xy + fo) * blend.z;
  }
  float shoreDistance = max(uFoamWidth, 0.5);
  float shoreInner = min(0.6, shoreDistance * 0.5);
  float foam = 1.0 - smoothstep(shoreInner, shoreDistance, depth + foamNoise * 2.4);
  vec3 litFoamColor = waterResolveFoamColor(uColFoam, resolvedLight);
  col = mix(col, litFoamColor, foam * 0.75);

  float alpha = clamp(0.50 + dGrade * 0.42 + fres * 0.15 + foam * 0.3, 0.0, 0.94);

  col = pow(col, vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, alpha);
}
`;function Ms(s,e=7,a=we){return new Me({uniforms:{...s,uWaterAnim:{value:1},uWaterQuality:{value:2},uWaterDetail:{value:1},uWaterReflection:{value:1},uWaveComplexity:{value:1},uFoamWidth:{value:3.2},...Ct()},defines:{OCTAVES:e,PLANET_MODE:1},vertexShader:Ss,fragmentShader:qt(Be(a.body3d)),transparent:!0,depthTest:!0,depthWrite:!1,side:Ta})}function ws(s,e=we){s.fragmentShader=qt(Be(e.body3d)),s.needsUpdate=!0}const js=Object.freeze(Object.defineProperty({__proto__:null,createPlanetMaterial:ys,createPlanetWaterMaterial:Ms,rebuildPlanetMaterialSource:Ht,rebuildPlanetWaterMaterialSource:ws,upgradePlanetMaterialSource:bs},Symbol.toStringTag,{value:"Module"})),Fe=(s="")=>{let e=2166136261;for(let a=0;a<s.length;a+=1)e=Math.imul(e^s.charCodeAt(a),16777619);return(e>>>0).toString(16).padStart(8,"0")},_s=(s={})=>Object.fromEntries(Object.keys(s).sort().map(e=>[e,s[e]])),Mt=(s="")=>s.replace(/^[\t ]*#define[\t ]+TERRAIN_BENCHMARK_RUN[\t ]+\S+[\t ]*(?:\r?\n|$)/gm,""),Cs=s=>new Set([s.SAMPLER_2D,s.SAMPLER_CUBE,s.SAMPLER_3D,s.SAMPLER_2D_SHADOW,s.SAMPLER_2D_ARRAY,s.SAMPLER_2D_ARRAY_SHADOW,s.SAMPLER_CUBE_SHADOW,s.INT_SAMPLER_2D,s.INT_SAMPLER_3D,s.INT_SAMPLER_CUBE,s.INT_SAMPLER_2D_ARRAY,s.UNSIGNED_INT_SAMPLER_2D,s.UNSIGNED_INT_SAMPLER_3D,s.UNSIGNED_INT_SAMPLER_CUBE,s.UNSIGNED_INT_SAMPLER_2D_ARRAY].filter(e=>e!=null));function As(s,e=null){const a=s?.vertexShader||"",o=s?.fragmentShader||"",r=s?.defines||{},c=_s(r),l=JSON.stringify({vertexShader:a,fragmentShader:o,defines:c}),p=[...o.matchAll(/uniform\s+(?:[iu]?sampler\w+)\s+([A-Za-z_]\w*)\s*(?:\[\s*\d+\s*\])?\s*;/g)].map(t=>t[1]);return{role:e||s?.name||s?.type||"material",materialId:s?.id??null,sourceHash:Fe(l),definesHash:Fe(JSON.stringify(c)),vertexChars:a.length,fragmentChars:o.length,defines:c,fragmentSamplerNames:p}}function Ls(s,e,a={}){const o=e?.program||e,r=performance.now();if(!s||!o||typeof s.getProgramParameter!="function")return{...a,ok:!1,code:"PROGRAM_UNAVAILABLE",checkedAt:r};try{e?.getUniforms?.()}catch{}const c=s.getProgramParameter(o,s.LINK_STATUS)===!0;let l="",p="";try{for(const d of s.getAttachedShaders?.(o)||[]){const u=s.getShaderSource?.(d)||"",f=s.getShaderParameter?.(d,s.SHADER_TYPE);f===s.VERTEX_SHADER?l=u:f===s.FRAGMENT_SHADER&&(p=u)}}catch{}const t=`${l}
${p}`,n=Mt(l),v=Mt(p),g=`${n}
${v}`,m=s.getProgramParameter(o,s.ACTIVE_UNIFORMS)||0,y=Cs(s);let x=0;const S=new Set(a.fragmentSamplerNames||[]),h=[];for(let d=0;d<m;d+=1){const u=s.getActiveUniform(o,d);if(!u)continue;const f=u.name.replace(/\[0\]$/,"");y.has(u.type)&&(!S.size||S.has(f))&&(x+=Math.max(1,u.size||1)),h.push({name:u.name,size:u.size,type:u.type})}return{...a,ok:c,code:c?null:"PROGRAM_LINK_FAILED",linked:c,linkedSourceHash:l||p?Fe(t):null,productionLinkedSourceHash:l||p?Fe(g):null,linkedVertexChars:l.length||a.vertexChars||0,linkedFragmentChars:p.length||a.fragmentChars||0,productionLinkedVertexChars:n.length||a.vertexChars||0,productionLinkedFragmentChars:v.length||a.fragmentChars||0,activeUniforms:m,activeSamplers:x,programLog:s.getProgramInfoLog(o)||"",vertexLog:e?.diagnostics?.vertexShader?.log||"",fragmentLog:e?.diagnostics?.fragmentShader?.log||"",uniforms:h,checkedAt:r}}const Ve=s=>{const e=[];if(!s?.getError)return e;for(let a=0;a<16;a+=1){const o=s.getError();if(o===s.NO_ERROR)break;e.push(o)}return e};async function Ks({renderer:s,materials:e,describe:a=r=>As(r),canary:o}={}){const r=s?.getContext?.(),c=s?.properties,l=[];for(const m of new Set((e||[]).filter(Boolean))){const y=c?.get?.(m)?.currentProgram;l.push(Ls(r,y,a(m)))}if(!(l.length>0&&l.every(m=>m.ok)))return{ok:!1,code:"PROGRAM_LINK_FAILED",diagnostics:l,glErrors:Ve(r)};Ve(r);let t=null;try{await o?.()}catch(m){t=m}const n=Ve(r),v=!!r?.isContextLost?.(),g=!t&&!v&&n.length===0;return{ok:g,code:g?null:v?"CONTEXT_LOST":"PROGRAM_CANARY_FAILED",diagnostics:l,glErrors:n,canaryError:t?.message||null,contextLost:v}}function Qs(s){const e=s?.diagnostics?.find(r=>!r.ok),a=e?`${e.role||"Shader"} could not be linked${e.programLog?`: ${e.programLog}`:""}`:"The compiled graphics program failed its offscreen health check.",o=new Error(a);return o.code=s?.code||"PROGRAM_HEALTH_FAILED",o.diagnostics=s,o}export{gs as A,Be as B,js as C,Xs as I,Os as M,Ee as P,Oa as S,Ea as a,qs as b,Vs as c,Zs as d,ys as e,je as f,Us as g,te as h,Ga as i,Et as j,Wa as k,Ms as l,Is as m,Gs as n,As as o,Qs as p,Ws as q,Hs as r,He as s,Bs as t,Ht as u,Ks as v,ws as w,bs as x,Ia as y,Oe as z};
