import{a6 as Y,aD as ee,l as R,a5 as ae,aq as te,c as g,aA as ne,aE as oe,j as se,aF as ce,ao as j,W as le,aG as re,aH as ie,d as ue,aI as V,aJ as de,aK as pe,aB as ve,aC as fe,as as me,at as he,au as ge,av as Se,aw as ye,aL as xe,aM as be,aN as Ae,aO as Le,aP as we,aQ as _e,aR as Ce,aS as Be,aT as Ee,aU as Pe}from"./engine.worker-B78bjO1n.js";import{O as Te}from"./OBJExporter-NM-DcWn-.js";import{P as Oe}from"./PlanetHeightSampler-CpuhxmQ8.js";const Fe=ve(fe()),D=[{name:"pos_x",o:[1,-1,-1],u:[0,2,0],v:[0,0,2]},{name:"neg_x",o:[-1,-1,1],u:[0,2,0],v:[0,0,-2]},{name:"pos_y",o:[-1,1,-1],u:[0,0,2],v:[2,0,0]},{name:"neg_y",o:[-1,-1,1],u:[0,0,-2],v:[2,0,0]},{name:"pos_z",o:[-1,-1,1],u:[2,0,0],v:[0,2,0]},{name:"neg_z",o:[1,-1,-1],u:[-2,0,0],v:[0,2,0]}],Re=`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position, 1.0); }
`,Ge=p=>`
  precision highp float;
  ${me}
  ${he}
  ${ge}
  ${Se}
  ${ye}
  ${p}
  ${xe}
  ${be}
  ${Ae}
  ${Le}
  ${we}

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
`;async function Ue(p,i,e,o){const t=new Uint8Array(e*o*4);await Ce(p,i,0,0,e,o,t);const s=Be();s.width=e,s.height=o;const w=s.getContext("2d"),_=w.createImageData(e,o);for(let v=0;v<o;v++){const u=(o-1-v)*e*4;_.data.set(t.subarray(u,u+e*4),v*e*4)}return w.putImageData(_,0,0),s}async function Me(p){return _e(p)}class Ne{static async build(i,e,o,t,s=()=>{},w=Fe,_=null){const v=t.format||"glb",u=parseInt(t.meshRes,10)||128,H=t.bakeColor!==!1,C=parseInt(t.texRes,10)||1024,W=!!t.bakeLighting,q=!!t.exportWater,J=!!t.exportPreset,G=e.planetRadius;e.heightScale;const U=e.seaLevel,K=new Oe(o,()=>({octaves:Math.round(e.octaves)}),_),M=new Y,X=new ee(-1,1,1,-1,0,1),E=new R(new ae(2,2),null);M.add(E);const x={uFaceOrigin:{value:new g},uFaceU:{value:new g},uFaceV:{value:new g},uBakeLighting:{value:W}};for(const a in o){const n=o[a].value;x[a]={value:n&&typeof n.clone=="function"?n.clone():n}}const P=new te({defines:{OCTAVES:Math.round(e.octaves),PLANET_MODE:1},uniforms:x,vertexShader:Re,fragmentShader:Ge(ne(w.body3d))});oe(P),E.material=P;const f=new se;f.name="Planet";const d=u+1,m=new g;for(let a=0;a<D.length;a++){const n=D[a];s(`Building face ${a+1}/6 (${n.name})…`);const r=new g(...n.o),N=new g(...n.u),k=new g(...n.v),B=new Float32Array(d*d*3),O=new Float32Array(d*d*2);let F=0,z=0;for(let c=0;c<d;c++)for(let l=0;l<d;l++){const y=l/u,L=c/u;m.copy(r).addScaledVector(N,y).addScaledVector(k,L).normalize();const h=G+K.heightAt3D(m.x,m.y,m.z);B[F++]=m.x*h,B[F++]=m.y*h,B[F++]=m.z*h,O[z++]=y,O[z++]=L}const I=[];for(let c=0;c<u;c++)for(let l=0;l<u;l++){const y=c*d+l,L=y+1,h=y+d,Q=h+1;I.push(y,L,h,L,Q,h)}const b=new ce;b.setAttribute("position",new j(B,3)),b.setAttribute("uv",new j(O,2)),b.setIndex(I),b.computeVertexNormals();let A=null;if(H){x.uFaceOrigin.value.copy(r),x.uFaceU.value.copy(N),x.uFaceV.value.copy(k);const c=new le(C,C),l=await re(i,c,()=>(i.render(M,X),Ue(i,c,C,C)));A=new ie(l),A.colorSpace=ue,A._canvas=l}const Z=new V({name:`Planet_${n.name}`,map:A,roughness:.9,metalness:.03,color:A?16777215:9083498}),$=new R(b,Z);$.name=`Planet_${n.name}`,f.add($)}if(q&&U>.5){s("Adding ocean shell…");const a=new de(G+U,128,96),n=new V({name:"Planet_Ocean",color:1200234,roughness:.15,metalness:.6,transparent:!0,opacity:.75}),r=new R(a,n);r.name="Planet_Ocean",f.add(r)}P.dispose(),E.geometry.dispose(),s(`Packaging ${v.toUpperCase()}…`);const S={};let T=null;try{if(v==="glb")T=await pe(f),T&&(S["planet.glb"]=T);else{const a=new Te().parse(f);S["planet.obj"]=new TextEncoder().encode(a);let n=0;for(const r of f.children)r.material?.map?._canvas&&(S[`textures/${r.name}.png`]=await Me(r.material.map._canvas)),n++}J&&(S["planet_preset.json"]=new TextEncoder().encode(JSON.stringify({app:"terrain-studio",mode:"planet",version:1,params:e},null,2)))}finally{f.traverse(a=>{a.isMesh&&(a.geometry.dispose(),a.material.map&&a.material.map.dispose(),a.material.dispose())})}return t.extraZipFiles&&Object.assign(S,t.extraZipFiles),s("Planet export complete"),{files:S,diagnostics:[],filename:`planet_export-${e.seed}.zip`}}}class $e{static async export(...i){const e=await Ne.build(...i),o=i[4]??(()=>{});if(Object.keys(e.files).length){o("Compressing planet package (ZIP)...");const t=Ee(e.files);if(o(`Saving planet package (${(t.byteLength/1e6).toFixed(1)} MB)...`),(await Pe(new Blob([t],{type:"application/zip"}),e.filename))?.canceled)throw new Error("Export save was canceled")}o("Planet export complete!")}}export{$e as PlanetExporter};
