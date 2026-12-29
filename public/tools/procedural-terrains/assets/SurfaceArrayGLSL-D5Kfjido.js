const p=`
#ifdef SURFACE_ARRAYS
uniform highp sampler2DArray uSurfDiffuse;
uniform highp sampler2DArray uSurfProps;
uniform vec4 uSurfaceRoleMap[13];
uniform vec3 uSurfaceRoleTint[13];
uniform float uSurfaceAssetSize[64];
uniform vec4 uSurfaceGraphParams[128];
#ifdef SURFACE_PAINT_LAYERS
#define uSurfacePaintArray uPaintBiomeTexture
#endif
uniform float uSurfacePaintEnabled;
uniform int uSurfaceContributions;
uniform vec4 uSurfacePaintRegion;
uniform float uSurfacePaintOpacity[32];
uniform vec4 uSurfacePaintMap[32];
uniform vec3 uSurfacePaintTint[32];
#else
uniform sampler2D uSurfDiffuse;
uniform sampler2D uSurfProps;
#endif
`,s=`
#ifdef SURFACE_ARRAYS
vec3 pbrWorldDx;
vec3 pbrWorldDy;
vec3 pbrMapped(vec3 p,vec4 m){float c=cos(m.y),s=sin(m.y);p.xz=mat2(c,-s,s,c)*p.xz+m.zw;return p;}
float pbrPaintWeight(vec2 p,int layer){
#ifndef SURFACE_PAINT_LAYERS
return 0.0;
#else
  if(uSurfacePaintEnabled<0.5||layer<0||layer>31)return 0.0;
  vec2 uv=(p-uSurfacePaintRegion.xy)/uSurfacePaintRegion.zw;
  if(any(lessThan(uv,vec2(0)))||any(greaterThanEqual(uv,vec2(1))))return 0.0;
  vec2 pixel=uv*1024.0,tile=floor(pixel/256.0);
  float page=(tile.y*4.0+tile.x)*8.0+float(layer/4);
  vec4 weights=textureLod(uSurfacePaintArray,vec3((mod(pixel,256.0)+1.0)/258.0,page),0.0);
  int c=layer-layer/4*4;return c==0?weights.r:c==1?weights.g:c==2?weights.b:weights.a;
#endif
}
vec2 pbrHash(vec2 p) {return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
void pbrPatch(vec2 uv, vec2 dx, vec2 dy, vec2 cell, float layer, out vec4 color, out vec4 props) {
  // Offset-only patches preserve directional strata and normal-map axes.
  // A half-tile offset left most patches strongly correlated. Spread the
  // source phase over several tiles while keeping each patch orientation.
  vec2 offset=pbrHash(cell+layer*17.13)*(uSurfBreakup*4.0);
  color=textureGrad(uSurfDiffuse,vec3(uv+offset,layer),dx,dy);
  props=textureGrad(uSurfProps,vec3(uv+offset,layer),dx,dy);
}
void pbrPlane(vec2 uv,vec2 dx,vec2 dy,float layer,out vec4 color,out vec4 props) {
  if(uSurfBreakup<0.001){pbrPatch(uv,dx,dy,vec2(0),layer,color,props);return;}
  vec2 skew=vec2(uv.x-uv.y*0.57735027,uv.y*1.15470054);
  vec2 cell=floor(skew),f=fract(skew),a,b,c;vec3 weights;
  if(f.x+f.y<1.0){a=cell;b=cell+vec2(1,0);c=cell+vec2(0,1);weights=vec3(1.0-f.x-f.y,f.x,f.y);}
  else{a=cell+vec2(1);b=cell+vec2(0,1);c=cell+vec2(1,0);weights=vec3(f.x+f.y-1.0,1.0-f.x,1.0-f.y);}
  weights=weights*weights*weights;weights/=max(dot(weights,vec3(1)),0.0001);
  vec4 ca,cb,cc,pa,pb,pc;
  pbrPatch(uv,dx,dy,a,layer,ca,pa);pbrPatch(uv,dx,dy,b,layer,cb,pb);pbrPatch(uv,dx,dy,c,layer,cc,pc);
  color=ca*weights.x+cb*weights.y+cc*weights.z;
  props=pa*weights.x+pb*weights.y+pc*weights.z;
}
SurfMaterialSample pbrAsset(int layer,vec3 wp,vec3 blend,vec3 ng,float scale) {
  float metres=max(uSurfaceAssetSize[layer],0.01)*max(scale,0.01);
  float frequency=max(uSurfScale,0.01)/max(metres,0.01);
  vec3 p=wp*frequency;
  vec3 dpdx=pbrWorldDx*frequency,dpdy=pbrWorldDy*frequency;
  // Switch to a world-anchored macro sample once a detail tile approaches
  // subpixel size. The transition depends on pixel footprint, not the camera
  // origin, so it remains stable across chunks and during exports.
  float footprint=max(length(dpdx),length(dpdy));
  float macroWeight=smoothstep(0.28,0.70,footprint);
  vec3 sampleP=macroWeight>0.999?p*0.125:p;
  float sampleScale=macroWeight>0.999?0.125:1.0;
  vec4 cx,cy,cz,px,py,pz;
  pbrPlane(sampleP.zy,dpdx.zy*sampleScale,dpdy.zy*sampleScale,float(layer),cx,px);
  pbrPlane(sampleP.xz,dpdx.xz*sampleScale,dpdy.xz*sampleScale,float(layer),cy,py);
  pbrPlane(sampleP.xy,dpdx.xy*sampleScale,dpdy.xy*sampleScale,float(layer),cz,pz);
  if(macroWeight>0.001 && macroWeight<0.999){
    vec4 mx,my,mz,qx,qy,qz;vec3 macroP=p*0.125;
    pbrPlane(macroP.zy,dpdx.zy*0.125,dpdy.zy*0.125,float(layer),mx,qx);
    pbrPlane(macroP.xz,dpdx.xz*0.125,dpdy.xz*0.125,float(layer),my,qy);
    pbrPlane(macroP.xy,dpdx.xy*0.125,dpdy.xy*0.125,float(layer),mz,qz);
    cx=mix(cx,mx,macroWeight);cy=mix(cy,my,macroWeight);cz=mix(cz,mz,macroWeight);
    px=mix(px,qx,macroWeight);py=mix(py,qy,macroWeight);pz=mix(pz,qz,macroWeight);
  }
  vec2 nx=px.rg*2.0-1.0,ny=py.rg*2.0-1.0,nz=pz.rg*2.0-1.0;
  vec3 bump=vec3(0,nx.y,nx.x)*blend.x+vec3(ny.x,0,ny.y)*blend.y+vec3(nz.x,nz.y,0)*blend.z;
  bump-=ng*dot(bump,ng);bump*=mix(1.0,0.35,macroWeight);
  SurfMaterialSample s;s.albedo=cx.rgb*blend.x+cy.rgb*blend.y+cz.rgb*blend.z;
  s.normal=normalize(ng+bump);s.rough=px.b*blend.x+py.b*blend.y+pz.b*blend.z;
  s.ao=px.a*blend.x+py.a*blend.y+pz.a*blend.z;s.height=cx.a*blend.x+cy.a*blend.y+cz.a*blend.z;s.missing=0.0;return s;
}
SurfMaterialSample pbrRole(int role,vec3 wp,vec3 blend,vec3 ng) {
  vec4 mapping=uSurfaceRoleMap[role];
  SurfMaterialSample s=pbrAsset(int(mapping.x),wp,blend,ng,mapping.w);
  if(mapping.y>=0.0){
    SurfMaterialSample b=pbrAsset(int(mapping.y),wp,blend,ng,mapping.w);
    float k=smoothstep(0.3,0.7,vnoise(wp.xz*0.05));
    s.albedo=mix(s.albedo,b.albedo,k);s.normal=normalize(mix(s.normal,b.normal,k));s.rough=mix(s.rough,b.rough,k);s.ao=mix(s.ao,b.ao,k);
  }
  s.albedo*=uSurfaceRoleTint[role];s.albedo*=1.0-mapping.z*0.35;s.rough=max(0.08,s.rough*(1.0-mapping.z));return s;
}
#endif
`;function o(e){if(!e?.uniforms?.uSurfaceArrayMode)return;const r=e.uniforms.uSurfaceArrayMode.value>.5,c=e.uniforms.uSurfaceContributions?.value||4;e.defines?.SURFACE_CONTRIBUTIONS!==c&&(e.defines||={},e.defines.SURFACE_CONTRIBUTIONS=c,e.needsUpdate=!0);const n=r&&e.uniforms.uSurfacePaintEnabled?.value>.5;!!e.defines?.SURFACE_PAINT_LAYERS!==n&&(e.defines||={},n?e.defines.SURFACE_PAINT_LAYERS=1:delete e.defines.SURFACE_PAINT_LAYERS,e.needsUpdate=!0),n&&e.uniforms.uPaintBiomeTexture&&(e.uniforms.uPaintBiomeTexture.value=e.uniforms.uSurfacePaintArray.value);const a=r&&e.uniforms.uSurfaceGraphCode?.value||"";(e.userData.surfaceGraph!==a||a&&!e.fragmentShader.includes(a))&&(e.fragmentShader=e.fragmentShader.replace(/\/\*SURFACE_GRAPH_BEGIN\*\/[\s\S]*?\/\*SURFACE_GRAPH_END\*\//,`/*SURFACE_GRAPH_BEGIN*/
${a}
/*SURFACE_GRAPH_END*/`),e.defines||={},a?e.defines.SURFACE_GRAPH_ACTIVE=1:delete e.defines.SURFACE_GRAPH_ACTIVE,e.userData.surfaceGraph=a,e.needsUpdate=!0),!!e.defines?.SURFACE_ARRAYS!==r&&(e.defines||={},r?e.defines.SURFACE_ARRAYS=1:delete e.defines.SURFACE_ARRAYS,e.needsUpdate=!0)}function t(e){const r=e.onBeforeRender;return e.onBeforeRender=function(...c){o(this),r?.apply(this,c)},o(e),e}export{s as SURFACE_ARRAY_FUNCTIONS,p as SURFACE_ARRAY_UNIFORMS,t as installSurfaceMaterialBackend,o as syncSurfaceMaterialBackend};
