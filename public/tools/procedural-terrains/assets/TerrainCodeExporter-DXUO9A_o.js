import{Y as P,Z as y,_ as k,$ as z,a0 as E,a1 as T,a2 as _,a3 as b,a4 as O,a5 as q,l as I,a6 as F,a7 as j,a8 as $,a9 as x,aa as w,ab as M,ac as H,ad as N,ae as G,af as U,B,I as V,ag as W,ah as Y,ai as J,aj as Q}from"./engine.worker-B78bjO1n.js";import{a as Z,P as K}from"./PlanetHeightBaker-pH6FgvYm.js";import{P as X}from"./PlanetHeightSampler-CpuhxmQ8.js";function ee(e,t,r,n="finite"){const a=e??{},o=a.kind??t.kind;if(!["noise","graph","manual","heightmap"].includes(o))throw new TypeError("Unsupported source.kind");if(n==="planet"&&o!=="noise")throw new TypeError("Planet worlds require a noise source with a 3D evaluator");if(n==="infinite"&&["manual","heightmap"].includes(o))throw new TypeError("Bounded manual/heightmap sources require finite terrain");const i=[...Object.keys(r),"stack","graph","document","resolution","data","width","height"];for(const l of Object.keys(a))if(!i.includes(l))throw new TypeError(`Unsupported terrain option: source.${l}`);const s={...r,...o===t.kind?t:{},...a,kind:o};if(["noise","manual"].includes(o)&&s.stack&&(s.stack=P(structuredClone(s.stack))),o==="graph"){if(!s.graph)throw new TypeError("A terrain graph document is required");const l=y(s.graph);if(!l.ok)throw new TypeError(l.diagnostics.map(p=>p.message).join("; "));s.graph=structuredClone(s.graph)}if(o==="manual"){if(s.document=k(structuredClone(s.document??{})),s.document.baseSource==="nodes"&&!s.graph)throw new TypeError("Manual nodes base requires source.graph");if(s.graph&&(s.graph=structuredClone(s.graph)),s.document.baseSource==="nodes"&&!y(s.graph).ok)throw new TypeError("Invalid manual base graph");if(s.resolution??=256,!Number.isInteger(s.resolution)||s.resolution<16||s.resolution>1024)throw new RangeError("Manual resolution must be 16..1024")}if(o==="heightmap"){if(![s.width,s.height].every(l=>Number.isInteger(l)&&l>=2&&l<=4096))throw new RangeError("Heightmap dimensions must be 2..4096");if(!s.data||s.data.length!==s.width*s.height)throw new TypeError("Heightmap sample count does not match its dimensions");if(s.data=Array.from(s.data),s.data.some(l=>!Number.isFinite(l)||Math.abs(l)>6e4))throw new RangeError("Heightmap samples must be finite world-unit heights within ±60000")}return s}const u=E,m={heightScale:u.heightScale,seaLevel:u.seaLevel,terrainFormationSeaLevel:u.terrainFormationSeaLevel,material:_,style:T,layout:{chunkCount:8,chunkSize:u.chunkSize},source:{kind:"noise",seed:u.seed,octaves:u.octaves,scale:u.noiseScale,strength:u.noiseStrength,smoothing:u.terrainSmoothing,detail:u.terrainDetail,persistence:u.persistence,lacunarity:u.lacunarity,ridge:u.ridge,warp:u.warp,falloff:u.falloff,edgeFalloffMode:u.edgeFalloffMode},quality:{lodSegments:[64,32,16,8],lodDistanceScale:1,morphEnabled:!0,mergeEnabled:!0,cullingEnabled:!0},lighting:{sunAzimuth:u.sunAzimuth,sunElevation:u.sunElevation,fogDensity:0},palette:z};function C(e){return e&&typeof e=="object"&&!Object.isFrozen(e)&&(Object.values(e).forEach(C),Object.freeze(e)),e}function f(e,t,r){if(!e||typeof e!="object"||Array.isArray(e))throw new TypeError(`${r} must be an object`);for(const n of Object.keys(e))if(!t.includes(n))throw new TypeError(`Unsupported terrain option: ${r}.${n}`)}function d(e,t,r,n,a=!1){if(!Number.isFinite(e)||e<t||e>r||a&&!Number.isInteger(e))throw new RangeError(`${n} must be ${a?"an integer":"a number"} in [${t}, ${r}]`)}function re(e={},t=m,r={}){const n={...m.layout,...r.layoutDefaults};f(e,Object.keys(m),"configuration");const a={...t,...e};for(const i of["layout","quality","lighting","palette","material","style"])e[i]!==void 0&&f(e[i],Object.keys(i==="layout"?n:m[i]),i),a[i]={...i==="layout"?n:{},...t[i],...e[i]};a.quality.lodSegments=[...a.quality.lodSegments],a.palette=Object.fromEntries(b.map(i=>[i,[...a.palette[i]]])),e.source!==void 0&&f(e.source,[...Object.keys(m.source),"stack","graph","document","resolution","data","width","height"],"source"),a.source=e.source===void 0&&Object.isFrozen(t.source)?t.source:ee(e.source,t.source,m.source,r.mode),r.validateLayout?.(a.layout);for(const[i,s]of Object.entries(a.material)){const[,l,p,A]=O[i];if(typeof l=="boolean"){if(typeof s!="boolean")throw new TypeError("material."+i+" must be boolean")}else d(s,p,A,"material."+i,i==="terrainDetailQuality")}for(const[i,s]of Object.entries(a.style))if(Array.isArray(T[i])){if(!Array.isArray(s)||s.length!==3)throw new TypeError("style."+i+" requires three components");a.style[i]=[...s],s.forEach(l=>d(l,0,10,"style."+i))}else d(s,0,10,"style."+i);d(a.terrainFormationSeaLevel,-1e5,1e5,"terrainFormationSeaLevel"),d(a.heightScale,1,1e5,"heightScale"),d(a.seaLevel,-1e5,1e5,"seaLevel"),d(a.layout.chunkCount,1,32,"layout.chunkCount",!0),d(a.layout.chunkSize,1,1e5,"layout.chunkSize"),d(a.source.seed,-2147483648,4294967295,"source.seed",!0),d(a.source.octaves,1,12,"source.octaves",!0);for(const[i,s,l]of[["scale",.01,1e3],["strength",0,4],["smoothing",0,1],["detail",0,1],["persistence",.01,1],["lacunarity",1,4],["ridge",0,2],["warp",0,4],["falloff",0,1]])d(a.source[i],s,l,`source.${i}`);if(!["island","mountains"].includes(a.source.edgeFalloffMode))throw new TypeError("Invalid edgeFalloffMode");const o=a.quality.lodSegments;if(o.length!==4)throw new TypeError("quality.lodSegments requires four resolutions");o.forEach((i,s)=>{if(d(i,2,256,"quality.lodSegments",!0),i%2||s>0&&o[s-1]!==i*2)throw new RangeError("LOD resolutions must be even and halve at each level")}),d(a.quality.lodDistanceScale,.1,10,"quality.lodDistanceScale");for(const i of["morphEnabled","mergeEnabled","cullingEnabled"])if(typeof a.quality[i]!="boolean")throw new TypeError(`quality.${i} must be boolean`);d(a.lighting.sunAzimuth,-360,360,"lighting.sunAzimuth"),d(a.lighting.sunElevation,-90,90,"lighting.sunElevation"),d(a.lighting.fogDensity,0,10,"lighting.fogDensity");for(const i of b){const s=a.palette[i];if(s.length!==3)throw new TypeError(`palette.${i} must be a linear RGB triple`);s.forEach(l=>d(l,0,1,`palette.${i}`))}return C(a)}async function R(e,t,r,n=null){const a=n?.geometry??new q(2,2),o=n?.mesh??new I(a,t),i=new F;i.add(o);try{await e.compileAsync(i,r);const s=await j({renderer:e,materials:[t]});if(!s.ok)throw $(s)}finally{a.dispose()}}function te(e){for(const[t,r,n]of[["viewRadius",2,32],["triangleBudget",0,2e7],["maxCreatesPerFrame",1,1024],["streamBudgetMs",.1,20],["cacheResolution",64,1024]])if(!Number.isFinite(e[t])||e[t]<r||e[t]>n)throw new RangeError(`layout.${t} must be ${r}..${n}`);for(const t of["viewRadius","maxCreatesPerFrame","cacheResolution"])if(!Number.isInteger(e[t]))throw new TypeError(`layout.${t} must be an integer`)}const ae={mode:"infinite",layoutDefaults:{viewRadius:8,triangleBudget:1e6,maxCreatesPerFrame:16,streamBudgetMs:1.5,cacheResolution:256},validateLayout:te,createMaterial:(e,t,r)=>U(e._uniforms,t,r,{variant:e._surface?"surface":"base"}),createRuntime(e){return{world:null,cache:null,key:"",get group(){return this.world.group},update(t){this.world.update(t.position,t),this.world.waterPlane.visible=!1},diagnostics(){const t=this.world;return{chunks:t.chunks.size,visible:t.visibleChunkCount,culled:t.culledChunkCount,lodCounts:[...t.lodCounts],cache:this.cache.diagnostics()}},dispose(){this.world?.dispose(),this.cache?.dispose(),this.waterMaterial?.dispose()}}},apply(e,t){const r=e._runtime,n=t.layout,a=e._uniforms,o=JSON.stringify([n.chunkSize,n.viewRadius,n.cacheResolution]);r.key!==o&&(r.dispose(),r.key=o,r.waterMaterial=H(a,t.source.octaves,e._stackGLSL),r.world=new N(e.object,e._material,r.waterMaterial,{chunkSize:n.chunkSize,viewRadius:n.viewRadius,maxHeight:t.heightScale*1.35+2,skirtDepth:Math.max(24,t.heightScale*.08),seaLevel:0,lodSegments:t.quality.lodSegments}),r.world.waterPlane.visible=!1,r.cache=new G({renderer:e._renderer,uniforms:a,chunkSize:n.chunkSize,viewRadius:n.viewRadius,octaves:t.source.octaves,stackGLSL:e._stackGLSL,resolutions:[n.cacheResolution,n.cacheResolution,n.cacheResolution],requirePrepared:!0})),r.world.setMaxCreatesPerFrame(n.maxCreatesPerFrame),r.world.setChunkStreamBudget(n.streamBudgetMs),r.world.setTriangleBudget(n.triangleBudget),r.world.setLodMultiplier(t.quality.lodDistanceScale),r.world.setViewRadius(n.viewRadius),r.world.setLodSegments(t.quality.lodSegments),r.world.setMorphEnabled(t.quality.morphEnabled),r.world.setMergeOptions({enabled:t.quality.mergeEnabled}),r.world.cullingEnabled=t.quality.cullingEnabled,r.world.updateSettings({maxHeight:t.heightScale*1.35+2,skirtDepth:Math.max(24,t.heightScale*.08),seaLevel:t.seaLevel}),a.uUseInfiniteFieldCache.value=1},async prepare(e,t,r,n=()=>e._assertAlive()){const a=e._runtime.cache,o=a.prepareProgram(e.configuration.source.octaves,e._stackGLSL);try{for(const i of o.passes??[{material:o.material??a.material}])await R(e._renderer,i.material,i.camera??t,{geometry:i.mesh?.geometry.clone()});r?.throwIfAborted(),n(),a.publishPrepared(o)}catch(i){throw a.discardPrepared(o),i}w(e._renderer,()=>{for(let i=0;i<3;i++)a.update(e._cameraPosition,e._revision)})},async sourceChanged(e,t,{signal:r,check:n,sourceChanged:a}){a&&await this.prepare(e,e._viewCamera??new M,r,n),e._runtime.world.terrainMaterial=e._material,e._runtime.world.merge.material=e._material,e._runtime.world.batches.material=e._material},update(e){w(e._renderer,()=>e._runtime.cache.update(e._cameraPosition,e._revision))},createProbe(e,t){const r=e._runtime.world.batches.meshes[0].geometry.clone(),n=new x(r,t,1);return{geometry:r,mesh:n}}},ne={mode:"planet",layoutDefaults:{radius:16e3,faceGrid:8,triangleBudget:1e6,bakeResolution:256},validateLayout(e){for(const[t,r,n]of[["radius",10,1e8],["faceGrid",1,32],["triangleBudget",0,2e7],["bakeResolution",16,2048]])if(!Number.isFinite(e[t])||e[t]<r||e[t]>n)throw new RangeError(`Invalid layout.${t}`);if(!Number.isInteger(e.faceGrid)||!Number.isInteger(e.bakeResolution))throw new TypeError("Planet grid and bake resolution must be integers")},createMaterial:(e,t,r)=>V(e._uniforms,t,r),createRuntime(e){return{world:null,baker:null,key:"",sampler:new X(e._uniforms,()=>({octaves:e.configuration.source.octaves,radius:e.configuration.layout.radius}),e._stack),get group(){return this.world.group},update(t){this.world.update(t.position,t)},diagnostics(){return{chunks:this.world.chunks.length,visible:this.world.visibleChunkCount,culled:this.world.culledChunkCount,lodCounts:[...this.world.lodCounts],bakeReady:this.baker.ready}},dispose(){this.world&&(this.world.materials=[],this.world.dispose()),this.baker?.dispose()}}},apply(e,t){const r=e._runtime,n=t.layout,a=e._uniforms,o=JSON.stringify([n.radius,n.faceGrid,n.bakeResolution,t.quality.lodSegments]);a.uPlanetRadius.value=n.radius,a.uPlanetEps.value=2/(n.faceGrid*64),a.uSkirtDepth.value=Math.max(24,t.heightScale*.08)*3,a.uFogDensity.value=0,r.key!==o&&(r.dispose(),r.key=o,r.world=new Z(e.object,()=>e._material,{radius:n.radius,faceGrid:n.faceGrid,maxHeight:t.heightScale*1.35+2,skirtDepth:a.uSkirtDepth.value,lodSegments:t.quality.lodSegments}),r.baseLodDistances=[...r.world._baseLodThresholds],r.baker=new K({renderer:e._renderer,uniforms:a,size:n.bakeResolution,previewSize:n.bakeResolution,climateSize:Math.min(128,n.bakeResolution),requirePrepared:!0})),r.world.setTriangleBudget(n.triangleBudget),r.world.setLodDistances(r.baseLodDistances.map(i=>i*t.quality.lodDistanceScale)),r.world.setMorphEnabled(t.quality.morphEnabled),r.world.setMergeOptions({enabled:t.quality.mergeEnabled}),r.world.cullingEnabled=t.quality.cullingEnabled,r.world.maxHeight=t.heightScale*1.35+2,r.world.skirtDepth=a.uSkirtDepth.value},async prepare(e,t,r,n=()=>e._assertAlive()){const a=e._runtime.baker,o=a.prepareProgram(e.configuration.source.octaves,e._stackGLSL);try{for(const i of o.passes)await R(e._renderer,i.material,i.camera??t,{geometry:i.mesh?.geometry.clone()??new B(2,2,2)});r?.throwIfAborted(),n(),a.publishPrepared(o)}catch(i){throw a.discardPrepared(o),i}a.begin(e.configuration.source.octaves,e._stackGLSL),w(e._renderer,()=>{for(;!a.complete;)a.step()}),e._uniforms.uPlanetHeightTex.value=a.texture,e._uniforms.uUsePlanetHeightTex.value=1,e._uniforms.uPlanetClimateTex.value=a.climateTexture,e._uniforms.uUsePlanetClimateTex.value=1},async sourceChanged(e,t,{signal:r,check:n,sourceChanged:a}){e._runtime.sampler.setStack(e._stack),e._runtime.world.materials=e._runtime.world.materials.map(()=>e._material);for(const o of e._runtime.world.batches)o.material=e._material;e._runtime.world._patchMaterial&&(e._runtime.world._patchMaterial=e._material),a&&await this.prepare(e,e._viewCamera??new M,r,n)},sample:(e,t,r,n)=>e._runtime.sampler.heightAt3D(t,r,n),createProbe(e,t){const r=e._runtime.world.batches[0].geometry.clone();return{geometry:r,mesh:new x(r,t,1)}}},S=()=>new Date().toISOString(),ie=()=>globalThis.crypto?.randomUUID?.()??`project-${Date.now()}-${Math.random().toString(16).slice(2)}`,v=Object.freeze({procedural:"mountain",nodes:"boxes",manual:"hand"}),oe=new Set(["mountain","boxes","hand","waves","orbit","route"]);function se(e={}){const t=e.terrain??e,r=t?.editorMode==="nodes"?"nodes":t?.editorMode==="manual"?"manual":t?.editorMode==="procedural"?"procedural":t?.generationSource==="graph"?"nodes":"procedural",n=r==="manual"&&(t?.manualTerrain?.baseSource==="procedural"||t?.manualTerrain?.baseSource==="nodes")?t.manualTerrain.baseSource:"flat",a={...t,editorMode:r,generationSource:r==="nodes"||r==="manual"&&n==="nodes"?"graph":"classic",graph:t?.graph??null,graphView:t?.graphView&&typeof t.graphView=="object"?{x:Number(t.graphView.x)||0,y:Number(t.graphView.y)||0,zoom:Number(t.graphView.zoom)||1}:{x:0,y:0,zoom:1},...r==="manual"?{manualTerrain:k(t?.manualTerrain)}:{}},o=e.metadata??{},i=o.created??e.created??S(),s=v[r]??v.procedural,l=oe.has(o.communityIcon)?o.communityIcon:s;return{...e,schemaVersion:3,id:e.id??ie(),metadata:{...o,name:String(o.name??e.name??"Untitled terrain").trim()||"Untitled terrain",author:String(o.author??""),description:String(o.description??""),tags:Array.isArray(o.tags)?o.tags.map(String).slice(0,12):[],created:i,modified:o.modified??e.modified??S(),thumbnail:o.thumbnail??null,communityIcon:l,dependencies:Array.isArray(o.dependencies)?o.dependencies:[]},terrain:a,exportHistory:Array.isArray(e.exportHistory)?e.exportHistory:[]}}const le="procedural-terrains-project";function ue(e){return{format:le,...se(e)}}const de="2.0.1",ce={three:"~0.185.1"};var h={version:de,peerDependencies:ce};const c=e=>JSON.stringify(e,null,2),g=(e,t)=>Object.fromEntries(Object.keys(t).filter(r=>e[r]!==void 0).map(r=>[r,e[r]]));function D(e,{quality:t={}}={}){const r={...E,...e.params},n=e.worldMode==="planet"?"planet":e.worldMode==="infinite"?"infinite":"finite",a=[],o={kind:"noise",seed:r.seed,octaves:Math.round(r.octaves),scale:r.noiseScale,strength:r.noiseStrength,smoothing:r.terrainSmoothing,detail:r.terrainDetail,persistence:r.persistence,lacunarity:r.lacunarity,ridge:r.ridge,warp:r.warp,falloff:r.falloff,edgeFalloffMode:r.edgeFalloffMode,...r.noiseStack?{stack:structuredClone(r.noiseStack)}:{}};e.editorMode==="manual"&&n==="finite"?(o.kind="manual",o.document=structuredClone(e.manualTerrain??{}),e.graph&&(o.graph=structuredClone(e.graph))):e.generationSource==="graph"&&n!=="planet"&&e.graph?(o.kind="graph",o.graph=structuredClone(e.graph)):n==="planet"&&e.generationSource==="graph"&&a.push("Planet runtime requires a 3D Noise Stack; the saved noise source is used instead of the editor graph.");const i={chunkCount:r.chunkCount,chunkSize:r.chunkSize};n==="planet"&&Object.assign(i,{radius:r.planetRadius,faceGrid:r.planetFaceGrid}),n==="infinite"&&Object.assign(i,{viewRadius:t.viewRadius??8});const s=re({layout:i,source:o,heightScale:r.heightScale,seaLevel:r.seaLevel,terrainFormationSeaLevel:r.terrainFormationSeaLevel,material:g({...r,...t},_),style:W(r.planetStyle),lighting:{sunAzimuth:r.sunAzimuth,sunElevation:r.sunElevation,fogDensity:r.fogDensity},...r.planetStyle?.palette?{palette:r.planetStyle.palette}:{}},void 0,n==="planet"?ne:n==="infinite"?ae:{}),l=[];return e.miniTerrain&&n==="finite"&&l.push({type:"mini",state:structuredClone(e.miniTerrain),backdrop:!0}),r.waterMode!=="off"&&r.waterEnabled!==!1&&l.push({type:"water",mode:r.waterMode,parameters:{...g(r,J),seaLevel:r.seaLevel,waterAnim:r.waterAnim},quality:g(t,{waterQuality:0,waterDetail:0,waterReflection:0,waterWaves:0})}),r.cloudsEnabled&&l.push({type:"clouds",mode:Y(r),parameters:g(r,Q),quality:g(t,{cloudSteps:0,cloudLightSteps:0,cloudOctaves:0,cloudDetailOctaves:0,cloudRealisticSteps:0,cloudRenderScale:0})}),((e.tiles?.length??1)>1||(e.tiles?.[0]?.cx??0)!==0||(e.tiles?.[0]?.cz??0)!==0)&&a.push("The npm alpha creates one centred square board; the studio tile assembly is preserved in studio-project.ptrterrain."),e.tileAssemblyShape==="circle"&&!e.miniTerrain&&a.push("Circular Tile clipping is not exposed by the npm alpha; the procedural board is square."),(e.paint||e.erosion||e.destruction)&&a.push("Studio paint, erosion and destruction deltas are preserved in the editable project, not applied by the procedural example."),e.creatorTools?.splines?.length&&a.push("Studio splines require manual integration; their masks remain available through the baked export."),e.realWorldSource&&a.push("Imported elevation and imagery need an explicit real-world provider; the example uses the saved generation source."),(r.surfaceTextureMode||r.surfaceTextureSource==="customTextures")&&a.push("Custom surface textures require explicit TerrainSurfaceProvider resources in your application."),a.push("Studio props, sky/background, post-processing and additional style controls are not installed by the npm runtime."),e.miniTerrain&&a.push("Mini presentation uses its saved state; studio vegetation and overrides outside Mini are not included."),{document:{format:"procedural-terrains",schemaVersion:1,kind:n,configuration:JSON.parse(c(s)),extensions:l},warnings:a}}function L(e,t={},r=!1){const n=e.kind==="planet"?e.configuration.layout.radius*3:e.configuration.layout.chunkCount*e.configuration.layout.chunkSize,a=e.kind==="planet"?[0,0,0]:[0,e.configuration.heightScale*.25,0],o=Math.max(n,e.configuration.heightScale*2);return`import * as THREE from 'three';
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
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, ${Math.max(1e5,n*12)});
  camera.position.fromArray(${c(t.camera?.position??[o*.7,o*.6,o*.8])});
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
`}function ge(e,t={}){const{document:r,warnings:n}=D(e,t);return{code:`import { loadTerrainDocument } from 'procedural-terrains/documents';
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
`,standaloneCode:L(r,t,!0),warnings:n}}function fe(e,t={}){const{document:r,warnings:n}=D(e,t),a=`import { loadTerrainDocument } from 'procedural-terrains/documents';

// Generated from the studio. Adjust this document to change the terrain.
export const terrainDocument = ${c(r)};

export function createExportedTerrain({ renderer, signal } = {}) {
  return loadTerrainDocument(terrainDocument, { renderer, signal });
}
`,o=L(r,t),i=`# Exported Procedural Terrain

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

${n.map(l=>"- "+l).join(`
`)}

Use the baked meshes and maps for the studio's exported appearance.
`,s={"terrain.js":a,"terrain.json":c(r)+`
`,"main.js":o,"index.html":`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Exported terrain</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#101827;color:#fff;font:14px system-ui}canvas{display:block}#status{position:fixed;top:16px;left:16px;max-width:80vw}</style></head><body><p id="status" role="status">Preparing terrain…</p><script type="module" src="./main.js"><\/script></body></html>
`,"package.json":c({name:"exported-procedural-terrain",private:!0,type:"module",scripts:{dev:"vite",build:"vite build",preview:"vite preview"},dependencies:{"procedural-terrains":h.version,three:h.peerDependencies.three},devDependencies:{vite:"^5.4.11"}})+`
`,"studio-project.ptrterrain":c(ue({terrain:e}))+`
`,"README.md":i};return Object.fromEntries(Object.entries(s).map(([l,p])=>["code/"+l,new TextEncoder().encode(p)]))}export{D as createTerrainCodeDocument,fe as createTerrainCodeFiles,ge as createTerrainCodeSnippet};
