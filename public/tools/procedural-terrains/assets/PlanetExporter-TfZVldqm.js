import{S as Y,a as ee}from"./terrainSurfaceTextureGLSL-COvFRVkA.js";import{installSurfaceMaterialBackend as ae}from"./SurfaceArrayGLSL-D5Kfjido.js";import{w as te,s as oe,r as ne,a as re,c as ce}from"./ExportEncoding-D80b4C2g.js";import{O as le}from"./OBJExporter-eZOlD8bt.js";import{C as se,N as ie,M as ue}from"./terrainGLSL-BXvku66B.js";import{B as de,P as pe,T as me}from"./terrainColor.glsl-CHNaiMTi.js";import{B as fe,P as ve,z as ge}from"./ProgramHealthGate-CO9Qct-u.js";import{P as he}from"./PlanetHeightSampler-n_vZM4l3.js";import{g as Se}from"./noiseStackCodegen-D6aNz4i_.js";import{b$ as ye,dW as be,cs as xe}from"./index-CAkPgY5s.js";import{Scene as Ae,OrthographicCamera as we,Mesh as R,PlaneGeometry as Le,ShaderMaterial as _e,Vector3 as h,Group as Ce,BufferGeometry as Be,BufferAttribute as j,WebGLRenderTarget as Pe,CanvasTexture as Te,SRGBColorSpace as Ee,MeshStandardMaterial as V,SphereGeometry as Oe}from"./three-BmFnT5so.js";import"./RendererState-Bl5BzxxS.js";import"./masks-C1f6OG5Y.js";import"./waterLightingGLSL-DmiPNAFH.js";import"./TerrainMaterial-Blv849wT.js";import"./react-DnQQq7lD.js";const Fe=Se(ye()),D=[{name:"pos_x",o:[1,-1,-1],u:[0,2,0],v:[0,0,2]},{name:"neg_x",o:[-1,-1,1],u:[0,2,0],v:[0,0,-2]},{name:"pos_y",o:[-1,1,-1],u:[0,0,2],v:[2,0,0]},{name:"neg_y",o:[-1,-1,1],u:[0,0,-2],v:[2,0,0]},{name:"pos_z",o:[-1,-1,1],u:[2,0,0],v:[0,2,0]},{name:"neg_z",o:[1,-1,-1],u:[-2,0,0],v:[0,2,0]}],Re=`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position, 1.0); }
`,Ge=p=>`
  precision highp float;
  ${se}
  ${ve}
  ${ie}
  ${de}
  ${ge}
  ${p}
  ${pe}
  ${me}
  ${Y}
  ${ue}
  ${ee}

  uniform vec3 uFaceOrigin, uFaceU, uFaceV;
  uniform float uNormalStrength, uAO;
  uniform bool uBakeLighting;
  varying vec2 vUv;

  void main() {
    vec3 cube = uFaceOrigin + vUv.x * uFaceU + vUv.y * uFaceV;
    vec3 dir = normalize(cube);

    vec3 ref = abs(dir.y) < 0.99 ? vec3(0.0,1.0,0.0) : vec3(1.0,0.0,0.0);
    vec3 t1 = normalize(cross(ref, dir));
    vec3 t2 = cross(dir, t1);
    float eps = uPlanetEps;
    vec3 dA = normalize(dir + t1 * eps);
    vec3 dB = normalize(dir + t2 * eps);
    float hC = heightAt3D(dir), hA = heightAt3D(dA), hB = heightAt3D(dB);
    vec3 pC = dir*(uPlanetRadius+hC), pA = dA*(uPlanetRadius+hA), pB = dB*(uPlanetRadius+hB);
    vec3 nGeo = normalize(cross(pA-pC, pB-pC));
    if (dot(nGeo, dir) < 0.0) nGeo = -nGeo;
    float up = clamp(dot(nGeo, dir), 0.0, 1.0);
    vec3 n = normalize(mix(dir, nGeo, uNormalStrength));

    Climate cl = planetClimateAt(dir);
    BiomeWeights bw = biomeWeightsAt(cl);
    float slope = 1.0 - up;
    float hRel = hC - uSeaLevel;
    float h01 = hC / max(uHeightScale, 1e-3);
    // triplanar color-detail (matches PlanetMaterial's live shader so baked
    // textures line up): avoids the sphere xz-projection stretching
    vec3 colP = pC;
    vec3 colBlend = abs(dir);
    colBlend /= max(colBlend.x + colBlend.y + colBlend.z, 1e-4);
    vec3 colSeed = vec3(uSeedOffset, uSeedOffset.x - uSeedOffset.y);
    float jitter = (cl.region-0.5)*0.8 + (vnoiseTri(colP*0.045+colSeed, colBlend)-0.5)*0.6;
    float detail = vnoiseTri(colP*0.35 + colSeed.yzx, colBlend);
    float microN = vnoiseTri(colP*0.9, colBlend);
    TerrainColorResult tc = computeTerrainAlbedo(cl, bw, hC, hRel, h01, slope, detail, jitter, microN);

    SurfaceTexResult surface=applySurfaceMaterials(tc.albedo,n,n,nGeo,pC,0.0,tc,cl,bw,slope,hRel,h01,detail,jitter);
    tc.albedo=surface.albedo;n=surface.normal;
    vec3 col = tc.albedo;
    if (uBakeLighting) {
      float concave = clamp(((hA+hB)*0.5 - hC) / (uHeightScale*0.02 + 1.0), 0.0, 1.0);
      float valley = 1.0 - smoothstep(0.0, uHeightScale*0.55, hC);
      float ao = 1.0 - uAO*(concave*0.45 + valley*0.22);
      ao = applyRidgeAccent(ao, (hC - (hA+hB)*0.5) / (uHeightScale*0.02 + 1.0));
      float diff = max(dot(n, uSunDir), 0.0);
      vec3 sunCol = uTerrainSunCol * uTerrainSunIntensity;
      vec3 skyAmb = uTerrainSkyAmb * 0.50 * (up*0.5+0.5);
      vec3 bounce = uTerrainBounce * 0.25 * (1.0 - up*0.5);
      col = tc.albedo * (sunCol*diff + skyAmb + bounce) * ao;
    }
    col = pow(col, vec3(1.0/2.2));
    gl_FragColor = vec4(col, 1.0);
  }
`;async function Ue(p,i,e,n){const t=new Uint8Array(e*n*4);await ne(p,i,0,0,e,n,t);const r=re();r.width=e,r.height=n;const L=r.getContext("2d"),_=L.createImageData(e,n);for(let m=0;m<n;m++){const u=(n-1-m)*e*4;_.data.set(t.subarray(u,u+e*4),m*e*4)}return L.putImageData(_,0,0),r}async function Me(p){return ce(p)}class Ne{static async build(i,e,n,t,r=()=>{},L=Fe,_=null){const m=t.format||"glb",u=parseInt(t.meshRes,10)||128,H=t.bakeColor!==!1,C=parseInt(t.texRes,10)||1024,W=!!t.bakeLighting,q=!!t.exportWater,X=!!t.exportPreset,G=e.planetRadius;e.heightScale;const U=e.seaLevel,Z=new he(n,()=>({octaves:Math.round(e.octaves)}),_),M=new Ae,J=new we(-1,1,1,-1,0,1),P=new R(new Le(2,2),null);M.add(P);const b={uFaceOrigin:{value:new h},uFaceU:{value:new h},uFaceV:{value:new h},uBakeLighting:{value:W}};for(const a in n){const o=n[a].value;b[a]={value:o&&typeof o.clone=="function"?o.clone():o}}const T=new _e({defines:{OCTAVES:Math.round(e.octaves),PLANET_MODE:1},uniforms:b,vertexShader:Re,fragmentShader:Ge(fe(L.body3d))});ae(T),P.material=T;const f=new Ce;f.name="Planet";const d=u+1,v=new h;for(let a=0;a<D.length;a++){const o=D[a];r(`Building face ${a+1}/6 (${o.name})…`);const s=new h(...o.o),N=new h(...o.u),k=new h(...o.v),B=new Float32Array(d*d*3),O=new Float32Array(d*d*2);let F=0,z=0;for(let c=0;c<d;c++)for(let l=0;l<d;l++){const y=l/u,w=c/u;v.copy(s).addScaledVector(N,y).addScaledVector(k,w).normalize();const g=G+Z.heightAt3D(v.x,v.y,v.z);B[F++]=v.x*g,B[F++]=v.y*g,B[F++]=v.z*g,O[z++]=y,O[z++]=w}const $=[];for(let c=0;c<u;c++)for(let l=0;l<u;l++){const y=c*d+l,w=y+1,g=y+d,Q=g+1;$.push(y,w,g,w,Q,g)}const x=new Be;x.setAttribute("position",new j(B,3)),x.setAttribute("uv",new j(O,2)),x.setIndex($),x.computeVertexNormals();let A=null;if(H){b.uFaceOrigin.value.copy(s),b.uFaceU.value.copy(N),b.uFaceV.value.copy(k);const c=new Pe(C,C),l=await te(i,c,()=>(i.render(M,J),Ue(i,c,C,C)));A=new Te(l),A.colorSpace=Ee,A._canvas=l}const K=new V({name:`Planet_${o.name}`,map:A,roughness:.9,metalness:.03,color:A?16777215:9083498}),I=new R(x,K);I.name=`Planet_${o.name}`,f.add(I)}if(q&&U>.5){r("Adding ocean shell…");const a=new Oe(G+U,128,96),o=new V({name:"Planet_Ocean",color:1200234,roughness:.15,metalness:.6,transparent:!0,opacity:.75}),s=new R(a,o);s.name="Planet_Ocean",f.add(s)}T.dispose(),P.geometry.dispose(),r(`Packaging ${m.toUpperCase()}…`);const S={};let E=null;try{if(m==="glb")E=await oe(f),E&&(S["planet.glb"]=E);else{const a=new le().parse(f);S["planet.obj"]=new TextEncoder().encode(a);let o=0;for(const s of f.children)s.material?.map?._canvas&&(S[`textures/${s.name}.png`]=await Me(s.material.map._canvas)),o++}X&&(S["planet_preset.json"]=new TextEncoder().encode(JSON.stringify({app:"terrain-studio",mode:"planet",version:1,params:e},null,2)))}finally{f.traverse(a=>{a.isMesh&&(a.geometry.dispose(),a.material.map&&a.material.map.dispose(),a.material.dispose())})}return t.extraZipFiles&&Object.assign(S,t.extraZipFiles),r("Planet export complete"),{files:S,diagnostics:[],filename:`planet_export-${e.seed}.zip`}}}class ea{static async export(...i){const e=await Ne.build(...i),n=i[4]??(()=>{});if(Object.keys(e.files).length){n("Compressing planet package (ZIP)...");const t=be(e.files);if(n(`Saving planet package (${(t.byteLength/1e6).toFixed(1)} MB)...`),(await xe(new Blob([t],{type:"application/zip"}),e.filename))?.canceled)throw new Error("Export save was canceled")}n("Planet export complete!")}}export{ea as PlanetExporter};
