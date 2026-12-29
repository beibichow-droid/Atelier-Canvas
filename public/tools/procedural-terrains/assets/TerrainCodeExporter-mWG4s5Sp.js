import{c as y,S as v,M as S,a as M,v as L,p as P,b as A,I as z,d as q,e as F,t as O}from"./ProgramHealthGate-CO9Qct-u.js";import{bH as $,bI as I,bJ as j,bK as k,r as b,bL as G,bM as H,O as B,y as N}from"./index-CAkPgY5s.js";import{c as U}from"./TerrainMaterial-Blv849wT.js";import{PlaneGeometry as W,Mesh as J,Scene as K,InstancedMesh as E,PerspectiveCamera as T,BoxGeometry as Q}from"./three-BmFnT5so.js";import{w}from"./RendererState-Bl5BzxxS.js";import{P as V,a as Y}from"./PlanetHeightBaker-NidpeXE1.js";import{P as Z}from"./PlanetHeightSampler-n_vZM4l3.js";import{p as h}from"./package-DMsKTCiR.js";import"./terrainGLSL-BXvku66B.js";import"./masks-C1f6OG5Y.js";import"./terrainColor.glsl-CHNaiMTi.js";import"./noiseStackCodegen-D6aNz4i_.js";import"./waterLightingGLSL-DmiPNAFH.js";import"./SurfaceArrayGLSL-D5Kfjido.js";import"./terrainSurfaceTextureGLSL-COvFRVkA.js";import"./react-DnQQq7lD.js";function X(e,t,r,i="finite"){const a=e??{},s=a.kind??t.kind;if(!["noise","graph","manual","heightmap"].includes(s))throw new TypeError("Unsupported source.kind");if(i==="planet"&&s!=="noise")throw new TypeError("Planet worlds require a noise source with a 3D evaluator");if(i==="infinite"&&["manual","heightmap"].includes(s))throw new TypeError("Bounded manual/heightmap sources require finite terrain");const n=[...Object.keys(r),"stack","graph","document","resolution","data","width","height"];for(const l of Object.keys(a))if(!n.includes(l))throw new TypeError(`Unsupported terrain option: source.${l}`);const o={...r,...s===t.kind?t:{},...a,kind:s};if(["noise","manual"].includes(s)&&o.stack&&(o.stack=$(structuredClone(o.stack))),s==="graph"){if(!o.graph)throw new TypeError("A terrain graph document is required");const l=y(o.graph);if(!l.ok)throw new TypeError(l.diagnostics.map(p=>p.message).join("; "));o.graph=structuredClone(o.graph)}if(s==="manual"){if(o.document=I(structuredClone(o.document??{})),o.document.baseSource==="nodes"&&!o.graph)throw new TypeError("Manual nodes base requires source.graph");if(o.graph&&(o.graph=structuredClone(o.graph)),o.document.baseSource==="nodes"&&!y(o.graph).ok)throw new TypeError("Invalid manual base graph");if(o.resolution??=256,!Number.isInteger(o.resolution)||o.resolution<16||o.resolution>1024)throw new RangeError("Manual resolution must be 16..1024")}if(s==="heightmap"){if(![o.width,o.height].every(l=>Number.isInteger(l)&&l>=2&&l<=4096))throw new RangeError("Heightmap dimensions must be 2..4096");if(!o.data||o.data.length!==o.width*o.height)throw new TypeError("Heightmap sample count does not match its dimensions");if(o.data=Array.from(o.data),o.data.some(l=>!Number.isFinite(l)||Math.abs(l)>6e4))throw new RangeError("Heightmap samples must be finite world-unit heights within ±60000")}return o}const u=k,m={heightScale:u.heightScale,seaLevel:u.seaLevel,terrainFormationSeaLevel:u.terrainFormationSeaLevel,material:S,style:v,layout:{chunkCount:8,chunkSize:u.chunkSize},source:{kind:"noise",seed:u.seed,octaves:u.octaves,scale:u.noiseScale,strength:u.noiseStrength,smoothing:u.terrainSmoothing,detail:u.terrainDetail,persistence:u.persistence,lacunarity:u.lacunarity,ridge:u.ridge,warp:u.warp,falloff:u.falloff,edgeFalloffMode:u.edgeFalloffMode},quality:{lodSegments:[64,32,16,8],lodDistanceScale:1,morphEnabled:!0,mergeEnabled:!0,cullingEnabled:!0},lighting:{sunAzimuth:u.sunAzimuth,sunElevation:u.sunElevation,fogDensity:0},palette:j};function _(e){return e&&typeof e=="object"&&!Object.isFrozen(e)&&(Object.values(e).forEach(_),Object.freeze(e)),e}function g(e,t,r){if(!e||typeof e!="object"||Array.isArray(e))throw new TypeError(`${r} must be an object`);for(const i of Object.keys(e))if(!t.includes(i))throw new TypeError(`Unsupported terrain option: ${r}.${i}`)}function d(e,t,r,i,a=!1){if(!Number.isFinite(e)||e<t||e>r||a&&!Number.isInteger(e))throw new RangeError(`${i} must be ${a?"an integer":"a number"} in [${t}, ${r}]`)}function ee(e={},t=m,r={}){const i={...m.layout,...r.layoutDefaults};g(e,Object.keys(m),"configuration");const a={...t,...e};for(const n of["layout","quality","lighting","palette","material","style"])e[n]!==void 0&&g(e[n],Object.keys(n==="layout"?i:m[n]),n),a[n]={...n==="layout"?i:{},...t[n],...e[n]};a.quality.lodSegments=[...a.quality.lodSegments],a.palette=Object.fromEntries(b.map(n=>[n,[...a.palette[n]]])),e.source!==void 0&&g(e.source,[...Object.keys(m.source),"stack","graph","document","resolution","data","width","height"],"source"),a.source=e.source===void 0&&Object.isFrozen(t.source)?t.source:X(e.source,t.source,m.source,r.mode),r.validateLayout?.(a.layout);for(const[n,o]of Object.entries(a.material)){const[,l,p,D]=M[n];if(typeof l=="boolean"){if(typeof o!="boolean")throw new TypeError("material."+n+" must be boolean")}else d(o,p,D,"material."+n,n==="terrainDetailQuality")}for(const[n,o]of Object.entries(a.style))if(Array.isArray(v[n])){if(!Array.isArray(o)||o.length!==3)throw new TypeError("style."+n+" requires three components");a.style[n]=[...o],o.forEach(l=>d(l,0,10,"style."+n))}else d(o,0,10,"style."+n);d(a.terrainFormationSeaLevel,-1e5,1e5,"terrainFormationSeaLevel"),d(a.heightScale,1,1e5,"heightScale"),d(a.seaLevel,-1e5,1e5,"seaLevel"),d(a.layout.chunkCount,1,32,"layout.chunkCount",!0),d(a.layout.chunkSize,1,1e5,"layout.chunkSize"),d(a.source.seed,-2147483648,4294967295,"source.seed",!0),d(a.source.octaves,1,12,"source.octaves",!0);for(const[n,o,l]of[["scale",.01,1e3],["strength",0,4],["smoothing",0,1],["detail",0,1],["persistence",.01,1],["lacunarity",1,4],["ridge",0,2],["warp",0,4],["falloff",0,1]])d(a.source[n],o,l,`source.${n}`);if(!["island","mountains"].includes(a.source.edgeFalloffMode))throw new TypeError("Invalid edgeFalloffMode");const s=a.quality.lodSegments;if(s.length!==4)throw new TypeError("quality.lodSegments requires four resolutions");s.forEach((n,o)=>{if(d(n,2,256,"quality.lodSegments",!0),n%2||o>0&&s[o-1]!==n*2)throw new RangeError("LOD resolutions must be even and halve at each level")}),d(a.quality.lodDistanceScale,.1,10,"quality.lodDistanceScale");for(const n of["morphEnabled","mergeEnabled","cullingEnabled"])if(typeof a.quality[n]!="boolean")throw new TypeError(`quality.${n} must be boolean`);d(a.lighting.sunAzimuth,-360,360,"lighting.sunAzimuth"),d(a.lighting.sunElevation,-90,90,"lighting.sunElevation"),d(a.lighting.fogDensity,0,10,"lighting.fogDensity");for(const n of b){const o=a.palette[n];if(o.length!==3)throw new TypeError(`palette.${n} must be a linear RGB triple`);o.forEach(l=>d(l,0,1,`palette.${n}`))}return _(a)}async function R(e,t,r,i=null){const a=i?.geometry??new W(2,2),s=i?.mesh??new J(a,t),n=new K;n.add(s);try{await e.compileAsync(n,r);const o=await L({renderer:e,materials:[t]});if(!o.ok)throw P(o)}finally{a.dispose()}}function re(e){for(const[t,r,i]of[["viewRadius",2,32],["triangleBudget",0,2e7],["maxCreatesPerFrame",1,1024],["streamBudgetMs",.1,20],["cacheResolution",64,1024]])if(!Number.isFinite(e[t])||e[t]<r||e[t]>i)throw new RangeError(`layout.${t} must be ${r}..${i}`);for(const t of["viewRadius","maxCreatesPerFrame","cacheResolution"])if(!Number.isInteger(e[t]))throw new TypeError(`layout.${t} must be an integer`)}const te={mode:"infinite",layoutDefaults:{viewRadius:8,triangleBudget:1e6,maxCreatesPerFrame:16,streamBudgetMs:1.5,cacheResolution:256},validateLayout:re,createMaterial:(e,t,r)=>U(e._uniforms,t,r,{variant:e._surface?"surface":"base"}),createRuntime(e){return{world:null,cache:null,key:"",get group(){return this.world.group},update(t){this.world.update(t.position,t),this.world.waterPlane.visible=!1},diagnostics(){const t=this.world;return{chunks:t.chunks.size,visible:t.visibleChunkCount,culled:t.culledChunkCount,lodCounts:[...t.lodCounts],cache:this.cache.diagnostics()}},dispose(){this.world?.dispose(),this.cache?.dispose(),this.waterMaterial?.dispose()}}},apply(e,t){const r=e._runtime,i=t.layout,a=e._uniforms,s=JSON.stringify([i.chunkSize,i.viewRadius,i.cacheResolution]);r.key!==s&&(r.dispose(),r.key=s,r.waterMaterial=A(a,t.source.octaves,e._stackGLSL),r.world=new z(e.object,e._material,r.waterMaterial,{chunkSize:i.chunkSize,viewRadius:i.viewRadius,maxHeight:t.heightScale*1.35+2,skirtDepth:Math.max(24,t.heightScale*.08),seaLevel:0,lodSegments:t.quality.lodSegments}),r.world.waterPlane.visible=!1,r.cache=new q({renderer:e._renderer,uniforms:a,chunkSize:i.chunkSize,viewRadius:i.viewRadius,octaves:t.source.octaves,stackGLSL:e._stackGLSL,resolutions:[i.cacheResolution,i.cacheResolution,i.cacheResolution],requirePrepared:!0})),r.world.setMaxCreatesPerFrame(i.maxCreatesPerFrame),r.world.setChunkStreamBudget(i.streamBudgetMs),r.world.setTriangleBudget(i.triangleBudget),r.world.setLodMultiplier(t.quality.lodDistanceScale),r.world.setViewRadius(i.viewRadius),r.world.setLodSegments(t.quality.lodSegments),r.world.setMorphEnabled(t.quality.morphEnabled),r.world.setMergeOptions({enabled:t.quality.mergeEnabled}),r.world.cullingEnabled=t.quality.cullingEnabled,r.world.updateSettings({maxHeight:t.heightScale*1.35+2,skirtDepth:Math.max(24,t.heightScale*.08),seaLevel:t.seaLevel}),a.uUseInfiniteFieldCache.value=1},async prepare(e,t,r,i=()=>e._assertAlive()){const a=e._runtime.cache,s=a.prepareProgram(e.configuration.source.octaves,e._stackGLSL);try{for(const n of s.passes??[{material:s.material??a.material}])await R(e._renderer,n.material,n.camera??t,{geometry:n.mesh?.geometry.clone()});r?.throwIfAborted(),i(),a.publishPrepared(s)}catch(n){throw a.discardPrepared(s),n}w(e._renderer,()=>{for(let n=0;n<3;n++)a.update(e._cameraPosition,e._revision)})},async sourceChanged(e,t,{signal:r,check:i,sourceChanged:a}){a&&await this.prepare(e,e._viewCamera??new T,r,i),e._runtime.world.terrainMaterial=e._material,e._runtime.world.merge.material=e._material,e._runtime.world.batches.material=e._material},update(e){w(e._renderer,()=>e._runtime.cache.update(e._cameraPosition,e._revision))},createProbe(e,t){const r=e._runtime.world.batches.meshes[0].geometry.clone(),i=new E(r,t,1);return{geometry:r,mesh:i}}},ae={mode:"planet",layoutDefaults:{radius:16e3,faceGrid:8,triangleBudget:1e6,bakeResolution:256},validateLayout(e){for(const[t,r,i]of[["radius",10,1e8],["faceGrid",1,32],["triangleBudget",0,2e7],["bakeResolution",16,2048]])if(!Number.isFinite(e[t])||e[t]<r||e[t]>i)throw new RangeError(`Invalid layout.${t}`);if(!Number.isInteger(e.faceGrid)||!Number.isInteger(e.bakeResolution))throw new TypeError("Planet grid and bake resolution must be integers")},createMaterial:(e,t,r)=>F(e._uniforms,t,r),createRuntime(e){return{world:null,baker:null,key:"",sampler:new Z(e._uniforms,()=>({octaves:e.configuration.source.octaves,radius:e.configuration.layout.radius}),e._stack),get group(){return this.world.group},update(t){this.world.update(t.position,t)},diagnostics(){return{chunks:this.world.chunks.length,visible:this.world.visibleChunkCount,culled:this.world.culledChunkCount,lodCounts:[...this.world.lodCounts],bakeReady:this.baker.ready}},dispose(){this.world&&(this.world.materials=[],this.world.dispose()),this.baker?.dispose()}}},apply(e,t){const r=e._runtime,i=t.layout,a=e._uniforms,s=JSON.stringify([i.radius,i.faceGrid,i.bakeResolution,t.quality.lodSegments]);a.uPlanetRadius.value=i.radius,a.uPlanetEps.value=2/(i.faceGrid*64),a.uSkirtDepth.value=Math.max(24,t.heightScale*.08)*3,a.uFogDensity.value=0,r.key!==s&&(r.dispose(),r.key=s,r.world=new V(e.object,()=>e._material,{radius:i.radius,faceGrid:i.faceGrid,maxHeight:t.heightScale*1.35+2,skirtDepth:a.uSkirtDepth.value,lodSegments:t.quality.lodSegments}),r.baseLodDistances=[...r.world._baseLodThresholds],r.baker=new Y({renderer:e._renderer,uniforms:a,size:i.bakeResolution,previewSize:i.bakeResolution,climateSize:Math.min(128,i.bakeResolution),requirePrepared:!0})),r.world.setTriangleBudget(i.triangleBudget),r.world.setLodDistances(r.baseLodDistances.map(n=>n*t.quality.lodDistanceScale)),r.world.setMorphEnabled(t.quality.morphEnabled),r.world.setMergeOptions({enabled:t.quality.mergeEnabled}),r.world.cullingEnabled=t.quality.cullingEnabled,r.world.maxHeight=t.heightScale*1.35+2,r.world.skirtDepth=a.uSkirtDepth.value},async prepare(e,t,r,i=()=>e._assertAlive()){const a=e._runtime.baker,s=a.prepareProgram(e.configuration.source.octaves,e._stackGLSL);try{for(const n of s.passes)await R(e._renderer,n.material,n.camera??t,{geometry:n.mesh?.geometry.clone()??new Q(2,2,2)});r?.throwIfAborted(),i(),a.publishPrepared(s)}catch(n){throw a.discardPrepared(s),n}a.begin(e.configuration.source.octaves,e._stackGLSL),w(e._renderer,()=>{for(;!a.complete;)a.step()}),e._uniforms.uPlanetHeightTex.value=a.texture,e._uniforms.uUsePlanetHeightTex.value=1,e._uniforms.uPlanetClimateTex.value=a.climateTexture,e._uniforms.uUsePlanetClimateTex.value=1},async sourceChanged(e,t,{signal:r,check:i,sourceChanged:a}){e._runtime.sampler.setStack(e._stack),e._runtime.world.materials=e._runtime.world.materials.map(()=>e._material);for(const s of e._runtime.world.batches)s.material=e._material;e._runtime.world._patchMaterial&&(e._runtime.world._patchMaterial=e._material),a&&await this.prepare(e,e._viewCamera??new T,r,i)},sample:(e,t,r,i)=>e._runtime.sampler.heightAt3D(t,r,i),createProbe(e,t){const r=e._runtime.world.batches[0].geometry.clone();return{geometry:r,mesh:new E(r,t,1)}}},c=e=>JSON.stringify(e,null,2),f=(e,t)=>Object.fromEntries(Object.keys(t).filter(r=>e[r]!==void 0).map(r=>[r,e[r]]));function x(e,{quality:t={}}={}){const r={...k,...e.params},i=e.worldMode==="planet"?"planet":e.worldMode==="infinite"?"infinite":"finite",a=[],s={kind:"noise",seed:r.seed,octaves:Math.round(r.octaves),scale:r.noiseScale,strength:r.noiseStrength,smoothing:r.terrainSmoothing,detail:r.terrainDetail,persistence:r.persistence,lacunarity:r.lacunarity,ridge:r.ridge,warp:r.warp,falloff:r.falloff,edgeFalloffMode:r.edgeFalloffMode,...r.noiseStack?{stack:structuredClone(r.noiseStack)}:{}};e.editorMode==="manual"&&i==="finite"?(s.kind="manual",s.document=structuredClone(e.manualTerrain??{}),e.graph&&(s.graph=structuredClone(e.graph))):e.generationSource==="graph"&&i!=="planet"&&e.graph?(s.kind="graph",s.graph=structuredClone(e.graph)):i==="planet"&&e.generationSource==="graph"&&a.push("Planet runtime requires a 3D Noise Stack; the saved noise source is used instead of the editor graph.");const n={chunkCount:r.chunkCount,chunkSize:r.chunkSize};i==="planet"&&Object.assign(n,{radius:r.planetRadius,faceGrid:r.planetFaceGrid}),i==="infinite"&&Object.assign(n,{viewRadius:t.viewRadius??8});const o=ee({layout:n,source:s,heightScale:r.heightScale,seaLevel:r.seaLevel,terrainFormationSeaLevel:r.terrainFormationSeaLevel,material:f({...r,...t},S),style:O(r.planetStyle),lighting:{sunAzimuth:r.sunAzimuth,sunElevation:r.sunElevation,fogDensity:r.fogDensity},...r.planetStyle?.palette?{palette:r.planetStyle.palette}:{}},void 0,i==="planet"?ae:i==="infinite"?te:{}),l=[];return e.miniTerrain&&i==="finite"&&l.push({type:"mini",state:structuredClone(e.miniTerrain),backdrop:!0}),r.waterMode!=="off"&&r.waterEnabled!==!1&&l.push({type:"water",mode:r.waterMode,parameters:{...f(r,B),seaLevel:r.seaLevel,waterAnim:r.waterAnim},quality:f(t,{waterQuality:0,waterDetail:0,waterReflection:0,waterWaves:0})}),r.cloudsEnabled&&l.push({type:"clouds",mode:G(r),parameters:f(r,N),quality:f(t,{cloudSteps:0,cloudLightSteps:0,cloudOctaves:0,cloudDetailOctaves:0,cloudRealisticSteps:0,cloudRenderScale:0})}),((e.tiles?.length??1)>1||(e.tiles?.[0]?.cx??0)!==0||(e.tiles?.[0]?.cz??0)!==0)&&a.push("The npm alpha creates one centred square board; the studio tile assembly is preserved in studio-project.ptrterrain."),e.tileAssemblyShape==="circle"&&!e.miniTerrain&&a.push("Circular Tile clipping is not exposed by the npm alpha; the procedural board is square."),(e.paint||e.erosion||e.destruction)&&a.push("Studio paint, erosion and destruction deltas are preserved in the editable project, not applied by the procedural example."),e.creatorTools?.splines?.length&&a.push("Studio splines require manual integration; their masks remain available through the baked export."),e.realWorldSource&&a.push("Imported elevation and imagery need an explicit real-world provider; the example uses the saved generation source."),(r.surfaceTextureMode||r.surfaceTextureSource==="customTextures")&&a.push("Custom surface textures require explicit TerrainSurfaceProvider resources in your application."),a.push("Studio props, sky/background, post-processing and additional style controls are not installed by the npm runtime."),e.miniTerrain&&a.push("Mini presentation uses its saved state; studio vegetation and overrides outside Mini are not included."),{document:{format:"procedural-terrains",schemaVersion:1,kind:i,configuration:JSON.parse(c(o)),extensions:l},warnings:a}}function C(e,t={},r=!1){const i=e.kind==="planet"?e.configuration.layout.radius*3:e.configuration.layout.chunkCount*e.configuration.layout.chunkSize,a=e.kind==="planet"?[0,0,0]:[0,e.configuration.heightScale*.25,0],s=Math.max(i,e.configuration.heightScale*2);return`import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TerrainRenderPipeline } from 'procedural-terrains/render';
${r?"import { loadTerrainDocument } from 'procedural-terrains/documents';":"import { createExportedTerrain } from './terrain.js';"}
${r?`
const terrainDocument = `+c(e)+`;
`:""}

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  document.body.style.margin = '0';
  renderer.domElement.style.display = 'block';
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101827);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, ${Math.max(1e5,i*12)});
  camera.position.fromArray(${c(t.camera?.position??[s*.7,s*.6,s*.8])});
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.fromArray(${c(t.camera?.target??a)});
  controls.enableDamping = true;
  controls.update();
  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);
  let terrain, pipeline;
  const dispose = () => {
    renderer.setAnimationLoop(null);
    window.removeEventListener('resize', resize);
    window.removeEventListener('pagehide', dispose);
    controls.dispose();
    pipeline?.dispose();
    terrain?.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
  try {
    terrain = await ${r?"loadTerrainDocument(terrainDocument, { renderer })":"createExportedTerrain({ renderer })"};
    scene.add(terrain.object);
    pipeline = new TerrainRenderPipeline({ renderer, terrains: [terrain] });
    await terrain.prepare(camera);
    document.querySelector('#status')?.remove();
    let last = performance.now();
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      controls.update();
      terrain.update(dt, { camera });
      pipeline.render(scene, camera);
    });
    window.addEventListener('pagehide', dispose, { once: true });
  } catch (error) {
    dispose();
    throw error;
  }
}
start().catch((error) => {
  const status = document.querySelector('#status');
  if (status) status.textContent = error.message;
  console.error(error);
});
`}function ve(e,t={}){const{document:r,warnings:i}=x(e,t);return{code:`import { loadTerrainDocument } from 'procedural-terrains/documents';
import { TerrainRenderPipeline } from 'procedural-terrains/render';

// Use your existing Three.js renderer, scene and camera.
const terrainDocument = ${c(r)};

const terrain = await loadTerrainDocument(terrainDocument, { renderer });
scene.add(terrain.object);
const pipeline = new TerrainRenderPipeline({ renderer, terrains: [terrain] });
await terrain.prepare(camera);

// Call from your animation loop. deltaSeconds is the time since the last frame.
function renderTerrain(deltaSeconds) {
  terrain.update(deltaSeconds, { camera });
  pipeline.render(scene, camera);
}

// Call when removing the terrain from your application.
function disposeTerrain() {
  pipeline.dispose();
  terrain.dispose();
}
`,standaloneCode:C(r,t,!0),warnings:i}}function Se(e,t={}){const{document:r,warnings:i}=x(e,t),a=`import { loadTerrainDocument } from 'procedural-terrains/documents';

// Generated from the studio. Adjust this document to change the terrain.
export const terrainDocument = ${c(r)};

export function createExportedTerrain({ renderer, signal } = {}) {
  return loadTerrainDocument(terrainDocument, { renderer, signal });
}
`,s=C(r,t),n=`# Exported Procedural Terrain

This example uses procedural-terrains ${h.version} and Three.js ${h.peerDependencies.three}.
Install the runtime version matching this export. New versions become available on npm when their release is published.

## Run

1. Extract this ZIP and open a terminal in this code folder.
2. Run: npm install
3. Run: npm run dev
4. For a production build: npm run build

For a locally modified runtime, build the studio repository and override the dependency:
npm install /path/to/dist/npm/procedural-terrains-${h.version}.tgz

Serve the application through a web server, not file://.

## Use in your scene

Import createExportedTerrain from terrain.js, call it with your renderer,
add terrain.object to your scene and await terrain.prepare(camera).
Each frame: terrain.update(deltaSeconds, { camera }), then pipeline.render(scene, camera).
Dispose the terrain and pipeline separately on cleanup.

terrain.json is the runtime document; terrain.js embeds the same document.
studio-project.ptrterrain is the editable studio project, using a different schema.

## Conversion notes

${i.map(l=>"- "+l).join(`
`)}

Use the baked meshes and maps for the studio's exported appearance.
`,o={"terrain.js":a,"terrain.json":c(r)+`
`,"main.js":s,"index.html":`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Exported terrain</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#101827;color:#fff;font:14px system-ui}canvas{display:block}#status{position:fixed;top:16px;left:16px;max-width:80vw}</style></head><body><p id="status" role="status">Preparing terrain…</p><script type="module" src="./main.js"><\/script></body></html>
`,"package.json":c({name:"exported-procedural-terrain",private:!0,type:"module",scripts:{dev:"vite",build:"vite build",preview:"vite preview"},dependencies:{"procedural-terrains":h.version,three:h.peerDependencies.three},devDependencies:{vite:"^5.4.11"}})+`
`,"studio-project.ptrterrain":c(H({terrain:e}))+`
`,"README.md":n};return Object.fromEntries(Object.entries(o).map(([l,p])=>["code/"+l,new TextEncoder().encode(p)]))}export{x as createTerrainCodeDocument,Se as createTerrainCodeFiles,ve as createTerrainCodeSnippet};
