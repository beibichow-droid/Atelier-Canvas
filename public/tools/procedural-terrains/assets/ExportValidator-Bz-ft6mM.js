import{dx as Ka,ck as la,dy as qa,w as Xa,bJ as _t,r as Qa,dz as O,cY as Za,dA as Ya,dB as ca,ap as Ja,dC as en,dD as Rt,b$ as tn,bI as an,bH as nn,dE as rn,dF as on}from"./index-CAkPgY5s.js";import{Color as N,Vector3 as C,Vector2 as J,ShaderMaterial as pt,DoubleSide as Le,Vector4 as ua,IcosahedronGeometry as gt,CylinderGeometry as da,ConeGeometry as kt,BufferGeometry as Ge,Float32BufferAttribute as $,Loader as ha,LoaderUtils as _e,FileLoader as bt,MeshPhysicalMaterial as Y,LinearSRGBColorSpace as ee,SRGBColorSpace as be,SpotLight as sn,PointLight as ln,DirectionalLight as cn,Matrix4 as te,InstancedMesh as vt,Quaternion as me,InstancedBufferAttribute as un,Object3D as fa,TextureLoader as dn,ImageBitmapLoader as hn,BufferAttribute as $e,InterleavedBuffer as fn,LinearMipmapLinearFilter as ma,NearestMipmapLinearFilter as mn,LinearMipmapNearestFilter as pn,NearestMipmapNearestFilter as gn,LinearFilter as Ye,NearestFilter as pa,RepeatWrapping as Je,MirroredRepeatWrapping as bn,ClampToEdgeWrapping as vn,PointsMaterial as Se,Material as Re,LineBasicMaterial as ze,MeshStandardMaterial as yt,MeshBasicMaterial as Me,PropertyBinding as yn,SkinnedMesh as xn,Mesh as He,LineSegments as et,Line as wn,LineLoop as Sn,Points as Ne,Group as pe,PerspectiveCamera as Mn,MathUtils as Tn,OrthographicCamera as _n,Skeleton as Rn,AnimationClip as kn,Bone as An,InterpolateDiscrete as Ln,InterpolateLinear as ga,InterleavedBufferAttribute as Cn,Texture as At,VectorKeyframeTrack as Lt,NumberKeyframeTrack as Ct,QuaternionKeyframeTrack as Et,ColorManagement as Pt,FrontSide as En,Interpolant as Pn,Box3 as ba,Sphere as Dn,TriangleStripDrawMode as Fn,TriangleFanDrawMode as Bn,MeshPhongMaterial as In,DynamicDrawUsage as zn}from"./three-BmFnT5so.js";import{t as Dt}from"./BufferGeometryUtils-BGhNQxiG.js";import{f as Nn,W as Wn,C as On,a as Gn}from"./terrainGLSL-BXvku66B.js";import{P as Hn}from"./terrainColor.glsl-CHNaiMTi.js";import{g as Un}from"./noiseStackCodegen-D6aNz4i_.js";import{b as jn,W as Vn,c as $n,d as Kn}from"./waterLightingGLSL-DmiPNAFH.js";const ds=[{value:"degrees",label:"Decimal degrees (WGS84)"},{value:"dms",label:"Degrees, minutes, seconds"},{value:"lambert93",label:"Lambert 93 (EPSG:2154)"},{value:"mercator",label:"Web Mercator (EPSG:3857)"}],le=Math.PI/180,ke=.08181919112,Ue=.725607765,va=11754255426e-3,tt=7e5,at=1265561205e-2,je=6378137;function qn({lat:r,lon:e},t){const a=r*le;if(t==="mercator")return{x:je*e*le,y:je*Math.asinh(Math.tan(a))};const n=Math.sin(a),o=Math.log(Math.tan(Math.PI/4+a/2))-ke/2*Math.log((1+ke*n)/(1-ke*n)),s=va*Math.exp(-Ue*o),l=Ue*(e-3)*le;return{x:tt+s*Math.sin(l),y:at-s*Math.cos(l)}}function Xn({x:r,y:e},t){if(t==="mercator")return{lat:Math.atan(Math.sinh(e/je))/le,lon:r/je/le};const a=Math.hypot(r-tt,at-e),n=-Math.log(a/va)/Ue;let o=2*Math.atan(Math.exp(n))-Math.PI/2;for(let s=0;s<12;s++){const l=ke*Math.sin(o);o=2*Math.atan(Math.exp(n)*((1+l)/(1-l))**(ke/2))-Math.PI/2}return{lat:o/le,lon:3+Math.atan2(r-tt,at-e)/Ue/le}}function Qn(r,e){const t=String(r).trim().match(/^([+-]?\d+(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)$/);if(!t)return null;const a=Xn({x:Number(t[1]),y:Number(t[2])},e);return!Number.isFinite(a.lat)||!Number.isFinite(a.lon)||Math.abs(a.lat)>85.051||Math.abs(a.lon)>180||e==="lambert93"&&(a.lat<41||a.lat>52||a.lon<-10||a.lon>11)?null:a}function Ft(r,e,t){const a=Math.round(Math.abs(r)*3600*100)/100,n=Math.floor(a/3600),o=Math.floor((a-n*3600)/60);return`${n}° ${o}' ${(a-n*3600-o*60).toFixed(2)}"${r>=0?e:t}`}const G=256,Zn="https://elevation-tiles-prod.s3.dualstack.us-east-1.amazonaws.com/terrarium",Bt=6,Yn="rgb(128,0,0)",hs="Elevation: Terrain Tiles (Terrarium) via AWS Open Data — Mapzen, SRTM & others";function nt(r,e){const t=Math.pow(2,e);return(r%t+t)%t}const rt={satellite:{id:"satellite",label:"Satellite",shortLabel:"Satellite",attribution:"Imagery: Esri World Imagery — Esri, Maxar, Earthstar Geographics & others",missingFill:"#243028",tileUrl(r,e,t){const a=nt(e,r);return`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${r}/${t}/${a}`}},opentopo:{id:"opentopo",label:"Topo Map",shortLabel:"OpenTopoMap",attribution:"Map: © OpenTopoMap (CC-BY-SA) — © OpenStreetMap contributors, SRTM",missingFill:"#d8d8d8",tileUrl(r,e,t){const a=nt(e,r),n=["https://a.tile.opentopomap.org","https://b.tile.opentopomap.org","https://c.tile.opentopomap.org"];return`${n[(a+t)%n.length]}/${r}/${a}/${t}.png`}}},Jn="satellite";rt.satellite.attribution;function er(r){return rt[r]||rt[Jn]}const tr=[{id:"grand-canyon",name:"Grand Canyon",blurb:"Carved gorge, Arizona USA",bbox:{minLat:35.95,maxLat:36.35,minLon:-112.45,maxLon:-111.95},zoom:11},{id:"everest",name:"Mount Everest",blurb:"Himalaya, Nepal / Tibet",bbox:{minLat:27.8,maxLat:28.18,minLon:86.7,maxLon:87.1},zoom:11},{id:"fuji",name:"Mount Fuji",blurb:"Stratovolcano, Japan",bbox:{minLat:35.21,maxLat:35.55,minLon:138.55,maxLon:138.93},zoom:11},{id:"matterhorn",name:"Matterhorn",blurb:"Pennine Alps, Switzerland / Italy",bbox:{minLat:45.83,maxLat:46.13,minLon:7.46,maxLon:7.86},zoom:11},{id:"grand-teton",name:"Grand Teton",blurb:"Teton Range, Wyoming USA",bbox:{minLat:43.58,maxLat:43.92,minLon:-110.98,maxLon:-110.62},zoom:11},{id:"crater-lake",name:"Crater Lake",blurb:"Caldera, Oregon USA",bbox:{minLat:42.83,maxLat:43.07,minLon:-122.27,maxLon:-121.97},zoom:11},{id:"yosemite",name:"Yosemite Valley",blurb:"Sierra Nevada, California USA",bbox:{minLat:37.62,maxLat:37.88,minLon:-119.7,maxLon:-119.4},zoom:11},{id:"big-island",name:"Hawaii (Big Island)",blurb:"Mauna Loa & Mauna Kea",bbox:{minLat:19.3,maxLat:19.9,minLon:-155.9,maxLon:-155.2},zoom:10},{id:"vatnajokull",name:"Vatnajökull",blurb:"Glacial highlands, Iceland",bbox:{minLat:64.2,maxLat:64.62,minLon:-17.25,maxLon:-16.45},zoom:10},{id:"eiger",name:"Eiger & Jungfrau",blurb:"Bernese Alps north face, Switzerland",bbox:{minLat:46.5,maxLat:46.62,minLon:7.93,maxLon:8.07},zoom:12},{id:"monte-rosa",name:"Monte Rosa",blurb:"Highest Swiss massif, Pennine Alps",bbox:{minLat:45.86,maxLat:46,minLon:7.8,maxLon:7.94},zoom:12},{id:"piz-bernina",name:"Piz Bernina",blurb:"Bernina Range glaciers, Engadin",bbox:{minLat:46.32,maxLat:46.44,minLon:9.84,maxLon:9.98},zoom:12},{id:"mont-blanc",name:"Mont Blanc",blurb:"Highest Alps summit, France / Italy",bbox:{minLat:45.78,maxLat:45.92,minLon:6.79,maxLon:6.95},zoom:12},{id:"landmannalaugar",name:"Landmannalaugar",blurb:"Rhyolite highlands, Iceland",bbox:{minLat:63.92,maxLat:64.1,minLon:-19.2,maxLon:-18.95},zoom:11},{id:"askja",name:"Askja",blurb:"Caldera & lava desert, Highlands of Iceland",bbox:{minLat:65,maxLat:65.12,minLon:-16.85,maxLon:-16.65},zoom:11},{id:"snaefellsjokull",name:"Snæfellsjökull",blurb:"Glacier-capped volcano, W Iceland",bbox:{minLat:64.74,maxLat:64.86,minLon:-23.88,maxLon:-23.7},zoom:11},{id:"taupo-volcanic",name:"Taupō Volcanic Zone",blurb:"Geothermal field & craters, NZ",bbox:{minLat:-39.3,maxLat:-39.06,minLon:175.55,maxLon:175.82},zoom:11},{id:"mount-cook",name:"Aoraki / Mount Cook",blurb:"Southern Alps, New Zealand",bbox:{minLat:-43.66,maxLat:-43.52,minLon:170.05,maxLon:170.23},zoom:11},{id:"fiordland",name:"Milford Sound",blurb:"Fiordland glacial valleys, NZ",bbox:{minLat:-44.72,maxLat:-44.54,minLon:167.78,maxLon:168.02},zoom:11},{id:"fitz-roy",name:"Monte Fitz Roy",blurb:"Granite spires, Patagonia, Argentina",bbox:{minLat:-49.36,maxLat:-49.2,minLon:-73.1,maxLon:-72.92},zoom:11},{id:"torres-del-paine",name:"Torres del Paine",blurb:"Massif & lakes, Chilean Patagonia",bbox:{minLat:-51.1,maxLat:-50.9,minLon:-73.1,maxLon:-72.8},zoom:11},{id:"denali",name:"Denali",blurb:"Highest peak in North America, Alaska USA",bbox:{minLat:63,maxLat:63.2,minLon:-151.18,maxLon:-150.8},zoom:11},{id:"kilimanjaro",name:"Kilimanjaro",blurb:"Highest peak in Africa, Tanzania",bbox:{minLat:-3.15,maxLat:-2.97,minLon:37.27,maxLon:37.47},zoom:11},{id:"k2",name:"K2",blurb:"Karakoram, Pakistan / China",bbox:{minLat:35.79,maxLat:35.97,minLon:76.41,maxLon:76.61},zoom:11},{id:"aconcagua",name:"Aconcagua",blurb:"Highest peak in the Americas, Argentina",bbox:{minLat:-32.74,maxLat:-32.56,minLon:-70.1,maxLon:-69.9},zoom:11},{id:"annapurna",name:"Annapurna",blurb:"Deep Himalayan massif, Nepal",bbox:{minLat:28.5,maxLat:28.68,minLon:83.74,maxLon:83.94},zoom:11},{id:"zion",name:"Zion Canyon",blurb:"Sandstone canyon, Utah USA",bbox:{minLat:37.18,maxLat:37.36,minLon:-113.1,maxLon:-112.9},zoom:11},{id:"monument-valley",name:"Monument Valley",blurb:"Sandstone buttes, Arizona / Utah USA",bbox:{minLat:36.94,maxLat:37.1,minLon:-110.2,maxLon:-110},zoom:11},{id:"dolomites",name:"Dolomites",blurb:"Limestone towers, Tre Cime, Italy",bbox:{minLat:46.58,maxLat:46.7,minLon:12.25,maxLon:12.4},zoom:12},{id:"mount-rainier",name:"Mount Rainier",blurb:"Glaciated stratovolcano, Washington USA",bbox:{minLat:46.78,maxLat:46.92,minLon:-121.83,maxLon:-121.65},zoom:11},{id:"etna",name:"Mount Etna",blurb:"Active volcano, Sicily, Italy",bbox:{minLat:37.68,maxLat:37.82,minLon:14.93,maxLon:15.07},zoom:11}];function fs(r){return tr.find(e=>e.id===r)||null}const ar={lat:{min:-85,max:85,step:.01},lon:{min:-180,max:180,step:.01},sizeKm:{min:4,max:160,step:1},zoom:{min:6,max:15,step:1}},It=85.051,De=(r,e,t)=>Math.min(t,Math.max(e,r)),nr=/([+-]?)(\d+(?:\.\d+)?)\s*(?:°|deg)?(?:\s*(\d+(?:\.\d+)?)\s*['′])?(?:\s*(\d+(?:\.\d+)?)\s*["″])?\s*([NnSsEeWw])?/g;function rr(r){return String(r).trim().replace(/\u00b0/g,"°").replace(/[′ʼ]/g,"'").replace(/[″ʺ]/g,'"')}function or(r,e){if(!e)return r;const t=e.toUpperCase();return t==="S"||t==="W"?-Math.abs(r):t==="N"||t==="E"?Math.abs(r):r}function sr(r,e){if(!r)return!0;const t=r.toUpperCase();return e==="lat"?t==="N"||t==="S":t==="E"||t==="W"}function zt(r,e){const t=r[1]||"",a=parseFloat(`${t}${r[2]}`),n=r[3]!=null?parseFloat(r[3]):0,o=r[4]!=null?parseFloat(r[4]):0,s=r[5]||null;if(![a,n,o].every(Number.isFinite)||!sr(s,e)||n<0||n>=60||o<0||o>=60)return null;const l=Math.abs(a)+n/60+o/3600,i=a<0||t==="-"?-l:l;return or(i,s)}function ms(r,e="degrees"){if(e==="lambert93"||e==="mercator")return Qn(r,e);if(r==null)return null;const t=rr(r);if(!t)return null;const a=[...t.matchAll(nr)].filter(i=>i[0].trim().length>0);if(a.length!==2)return null;const n=a.map(i=>i[0]).join("").replace(/[\s,;\t]+/g,""),o=t.replace(/[\s,;\t]+/g,"");if(n!==o)return null;const s=zt(a[0],"lat"),l=zt(a[1],"lon");return s==null||l==null||Math.abs(s)>90||Math.abs(l)>180?null:{lat:s,lon:l}}function ps({lat:r,lon:e},t="degrees"){if(t==="lambert93"||t==="mercator"){const{x:o,y:s}=qn({lat:r,lon:e},t);return`${o.toFixed(2)}, ${s.toFixed(2)}`}if(t==="dms")return`${Ft(r,"N","S")}, ${Ft(e,"E","W")}`;const a=r>=0?"N":"S",n=e>=0?"E":"W";return`${Math.abs(r).toFixed(5)}°${a}, ${Math.abs(e).toFixed(5)}°${n}`}function ir({lat:r,lon:e,sizeKm:t,zoom:a}){const n=ar,o=De(+r||0,n.lat.min,n.lat.max),s=De(+e||0,n.lon.min,n.lon.max),l=De(+t||n.sizeKm.min,n.sizeKm.min,n.sizeKm.max),i=l/2/110.574,c=l/2/(111.32*Math.max(Math.cos(o*Math.PI/180),.05));return{id:"custom",name:`Custom ${o.toFixed(2)}°, ${s.toFixed(2)}°`,blurb:`${Math.round(l)} km area`,bbox:{minLat:Math.max(o-i,-It),maxLat:Math.min(o+i,It),minLon:Math.max(s-c,-180),maxLon:Math.min(s+c,180)},zoom:Math.round(De(+a||n.zoom.min,n.zoom.min,n.zoom.max))}}function gs(r){const e=ir(r),t=ya(e),a=ve(e.bbox.minLon,t),n=ve(e.bbox.maxLon,t),o=ye(e.bbox.maxLat,t),s=ye(e.bbox.minLat,t),l=Math.floor(n)-Math.floor(a)+1,i=Math.floor(s)-Math.floor(o)+1,c=Math.max(1,Math.round((n-a)*G)),u=Math.max(1,Math.round((s-o)*G)),d=(e.bbox.minLat+e.bbox.maxLat)/2,h=40075016686e-3*Math.cos(d*Math.PI/180)/(G*Math.pow(2,t));return{loc:e,zoom:t,zoomClamped:t<e.zoom,tilesX:l,tilesY:i,outW:c,outH:u,metersPerPixel:h}}function ve(r,e){return(r+180)/360*Math.pow(2,e)}function ye(r,e){const t=r*Math.PI/180;return(1-Math.asinh(Math.tan(t))/Math.PI)/2*Math.pow(2,e)}function ya(r){for(let e=r.zoom;e>0;e--){const t=Math.floor(ve(r.bbox.maxLon,e))-Math.floor(ve(r.bbox.minLon,e))+1,a=Math.floor(ye(r.bbox.minLat,e))-Math.floor(ye(r.bbox.maxLat,e))+1;if(t<=Bt&&a<=Bt)return e}return 1}function xt(r,e){const t=typeof OffscreenCanvas=="function"?new OffscreenCanvas(r,e):document.createElement("canvas");return t.width=r,t.height=e,t}async function xa(r){if(typeof r.toDataURL=="function")return r.toDataURL("image/png");const e=await r.convertToBlob({type:"image/png"}),t=new Uint8Array(await e.arrayBuffer());let a="";for(const n of t)a+=String.fromCharCode(n);return`data:image/png;base64,${btoa(a)}`}async function lr(r,e,t=Ka){if(e?.aborted)throw new DOMException("Aborted","AbortError");if(typeof createImageBitmap=="function")try{const a=await t(r,{signal:e,mode:"cors"});return a.ok?await createImageBitmap(await a.blob(),{colorSpaceConversion:"none"}):null}catch(a){if(e?.aborted||a?.name==="AbortError")throw a;return null}return new Promise(a=>{const n=new Image,o=l=>{e?.removeEventListener("abort",s),n.onload=n.onerror=null,a(l)},s=()=>{n.src="",o(null)};n.crossOrigin="anonymous",n.decoding="async",n.onload=()=>o(n),n.onerror=()=>o(null),e?.addEventListener("abort",s,{once:!0}),n.src=r})}function cr(r,e,t){return`${Zn}/${r}/${nt(e,r)}/${t}.png`}async function wa(r,e,t,a,{onProgress:n,signal:o,fetch:s}={}){const l=ve(r.minLon,e),i=ve(r.maxLon,e),c=ye(r.maxLat,e),u=ye(r.minLat,e),d=Math.floor(l),h=Math.floor(i),f=Math.floor(c),p=Math.floor(u),g=h-d+1,m=p-f+1,b=xt(g*G,m*G),y=b.getContext("2d",{willReadFrequently:!0}),S=g*m;let x=0,M=0;for(let P=f;P<=p;P++)for(let L=d;L<=h;L++){if(o?.aborted)throw new DOMException("Aborted","AbortError");const F=await lr(t(e,L,P),o,s),q=(L-d)*G,ue=(P-f)*G;if(F)try{if(o?.aborted)throw new DOMException("Aborted","AbortError");y.drawImage(F,q,ue),M++}finally{F.close?.()}else y.fillStyle=a,y.fillRect(q,ue,G,G);if(o?.aborted)throw new DOMException("Aborted","AbortError");x++,n?.(x/S)}const v=Math.max(0,Math.round((l-d)*G)),w=Math.max(0,Math.round((c-f)*G)),A=Math.min(b.width-v,Math.max(1,Math.round((i-l)*G))),T=Math.min(b.height-w,Math.max(1,Math.round((u-c)*G))),R=y.getImageData(v,w,A,T);return{imageData:R,width:R.width,height:R.height,ok:M}}async function ur(r,e,t,a=160){const n=Math.min(1,a/Math.max(e,t)),o=Math.max(1,Math.round(e*n)),s=Math.max(1,Math.round(t*n)),l=xt(o,s),i=l.getContext("2d"),c=i.createImageData(o,s);for(let u=0;u<s;u++)for(let d=0;d<o;d++){const h=Math.min(e-1,Math.floor(d/n)),f=Math.min(t-1,Math.floor(u/n)),p=Math.round(r[f*e+h]*255),g=(u*o+d)*4;c.data[g]=c.data[g+1]=c.data[g+2]=p,c.data[g+3]=255}return i.putImageData(c,0,0),xa(l)}async function dr(r,e,t,a=160){const n=Math.min(1,a/Math.max(e,t)),o=Math.max(1,Math.round(e*n)),s=Math.max(1,Math.round(t*n)),l=xt(o,s),i=l.getContext("2d"),c=i.createImageData(o,s);for(let u=0;u<s;u++)for(let d=0;d<o;d++){const h=Math.min(e-1,Math.floor(d/n)),p=(Math.min(t-1,Math.floor(u/n))*e+h)*4,g=(u*o+d)*4;c.data[g]=r[p],c.data[g+1]=r[p+1],c.data[g+2]=r[p+2],c.data[g+3]=255}return i.putImageData(c,0,0),xa(l)}function bs(r){return ya(r)}async function vs(r,e,{onProgress:t,signal:a,tileUrl:n=cr,fetch:o}={}){const{imageData:s,width:l,height:i,ok:c}=await wa(r,e,n,Yn,{onProgress:t,signal:a,fetch:o});if(c===0)throw new Error("No elevation tiles could be loaded (network or CORS blocked).");const u=s.data,d=new Float32Array(l*i);for(let h=0,f=0;h<u.length;h+=4,f++)d[f]=u[h]*256+u[h+1]+u[h+2]/256-32768;return{elev:d,width:l,height:i}}async function ys(r,e,{style:t,onProgress:a,signal:n,tileUrl:o,fetch:s}={}){const l=er(t),{imageData:i,width:c,height:u,ok:d}=await wa(r,e,o??l.tileUrl.bind(l),l.missingFill,{onProgress:a,signal:n,fetch:s});if(d===0)throw new Error(`No ${l.shortLabel} tiles could be loaded (network or CORS blocked).`);return{rgba:new Uint8ClampedArray(i.data),width:c,height:u,style:l.id}}function xs(r,e,t){const a=r.maxLon-r.minLon,n=r.maxLat-r.minLat;return{minLon:r.minLon+e*a,maxLon:r.maxLon+e*a,minLat:r.minLat-t*n,maxLat:r.maxLat-t*n}}function hr(r,e,t){const{elev:a,width:n,height:o}=r,s=Math.min(Math.max(e,0),1)*(n-1),l=Math.min(Math.max(t,0),1)*(o-1),i=Math.floor(s),c=Math.floor(l),u=Math.min(i+1,n-1),d=Math.min(c+1,o-1),h=s-i,f=l-c,p=a[c*n+i]+(a[c*n+u]-a[c*n+i])*h,g=a[d*n+i]+(a[d*n+u]-a[d*n+i])*h;return p+(g-p)*f}async function ws(r,e,{maxSide:t=4096}={}){let a=1/0,n=1/0,o=-1/0,s=-1/0;for(const S of e)S.cx<a&&(a=S.cx),S.cz<n&&(n=S.cz),S.cx>o&&(o=S.cx),S.cz>s&&(s=S.cz);e.length||(a=n=o=s=0);const l=o-a+1,i=s-n+1,c=r["0,0"]??Object.values(r)[0];if(!c)throw new Error("No elevation patches to composite.");const u=Math.min(1,t/(l*c.width),t/(i*c.height)),d=Math.max(1,Math.round(c.width*u)),h=Math.max(1,Math.round(c.height*u)),f=l*d,p=i*h;let g=1/0,m=-1/0;for(const S of e){const x=r[`${S.cx},${S.cz}`];if(x)for(let M=0;M<x.elev.length;M++){const v=x.elev[M];v<g&&(g=v),v>m&&(m=v)}}Number.isFinite(g)||(g=0,m=1);const b=m>g?m-g:1,y=new Float32Array(f*p);for(const S of e){const x=r[`${S.cx},${S.cz}`];if(!x)continue;const M=(S.cx-a)*d,v=(S.cz-n)*h;for(let w=0;w<h;w++){const A=h>1?w/(h-1):0,T=(v+w)*f+M;for(let R=0;R<d;R++){const P=d>1?R/(d-1):0;y[T+R]=(hr(x,P,A)-g)/b}}}return{floatData:y,width:f,height:p,minElev:g,maxElev:m,preview:await ur(y,f,p),bounds:{minX:a,minZ:n,maxX:o,maxZ:s,cols:l,rows:i}}}function fr(r,e,t,a,n){const{rgba:o,width:s,height:l}=r,i=Math.min(Math.max(e,0),1)*(s-1),c=Math.min(Math.max(t,0),1)*(l-1),u=Math.floor(i),d=Math.floor(c),h=Math.min(u+1,s-1),f=Math.min(d+1,l-1),p=i-u,g=c-d,m=(d*s+u)*4,b=(d*s+h)*4,y=(f*s+u)*4,S=(f*s+h)*4;for(let x=0;x<3;x++){const M=o[m+x]+(o[b+x]-o[m+x])*p,v=o[y+x]+(o[S+x]-o[y+x])*p;a[n+x]=Math.round(M+(v-M)*g)}a[n+3]=255}async function Ss(r,e,{maxSide:t=4096}={}){let a=1/0,n=1/0,o=-1/0,s=-1/0;for(const m of e)m.cx<a&&(a=m.cx),m.cz<n&&(n=m.cz),m.cx>o&&(o=m.cx),m.cz>s&&(s=m.cz);e.length||(a=n=o=s=0);const l=o-a+1,i=s-n+1,c=r["0,0"]??Object.values(r)[0];if(!c)throw new Error("No imagery patches to composite.");const u=Math.min(1,t/(l*c.width),t/(i*c.height)),d=Math.max(1,Math.round(c.width*u)),h=Math.max(1,Math.round(c.height*u)),f=l*d,p=i*h,g=new Uint8ClampedArray(f*p*4);for(let m=0;m<g.length;m+=4)g[m]=216,g[m+1]=216,g[m+2]=216,g[m+3]=255;for(const m of e){const b=r[`${m.cx},${m.cz}`];if(!b)continue;const y=(m.cx-a)*d,S=(m.cz-n)*h;for(let x=0;x<h;x++){const M=h>1?x/(h-1):0;for(let v=0;v<d;v++){const w=d>1?v/(d-1):0;fr(b,w,M,g,((S+x)*f+y+v)*4)}}}return{rgba:g,width:f,height:p,preview:await dr(g,f,p),bounds:{minX:a,minZ:n,maxX:o,maxZ:s,cols:l,rows:i}}}const mr=`
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkySunColor;
uniform vec3 uSkyFogColor;
uniform vec3 uSkySunDir;
uniform float uSkyLightIntensity;
uniform float uSkyBrightness;
uniform float uSkyHaze;
uniform float uSkyStars;
uniform float uSkyHdrIntensity;
uniform float uSkySunGlow;
uniform float uSkyHorizonGlow;
uniform vec3 uSkyAtmosphereTint;
`,pr=`
vec3 evaluateProceduralSkyLinear(
  vec3 direction,
  float sunDiscStrength,
  float starStrength
) {
  vec3 dir = normalize(direction);
  float y = dir.y;

  float horizonBlend = 1.0 - pow(max(y, 0.0), 0.45);
  vec3 skyCol = mix(uSkyZenith, uSkyHorizon, horizonBlend) * uSkyAtmosphereTint;

  float hazeBand = exp(-abs(y) * 8.0);
  skyCol = mix(skyCol, uSkyFogColor, hazeBand * uSkyHaze);
  if (y < 0.0) {
    float belowBlend = clamp(-y * 5.0, 0.0, 1.0);
    skyCol = mix(skyCol, uSkyFogColor, belowBlend);
  }

  float sunDot = max(dot(dir, normalize(uSkySunDir)), 0.0);
  float sunDisc = smoothstep(0.9994, 0.9998, sunDot);
  float sunGlow = pow(sunDot, 256.0) * 0.8;
  float sunHalo = pow(sunDot, 32.0) * 0.25;
  float sunScatter = pow(sunDot, 8.0) * 0.08;
  vec3 sunCol = uSkySunColor * uSkyLightIntensity;
  skyCol += sunCol * (
    sunDisc * 3.0 * sunDiscStrength
    + sunGlow * mix(0.35, 1.0, sunDiscStrength)
    + sunHalo * uSkySunGlow
  ) * uSkySunGlow;

  float scatterMask = exp(-abs(y) * 3.0);
  skyCol += uSkySunColor * sunScatter * scatterMask * uSkyLightIntensity;

  float horizonWarmth = pow(sunDot, 4.0) * hazeBand * 0.3;
  skyCol += uSkySunColor * horizonWarmth * uSkyLightIntensity * (1.0 + uSkyHorizonGlow);
  skyCol += uSkyHorizon * hazeBand * uSkyHorizonGlow * 0.35;

  float nightFactor = smoothstep(0.15, -0.1, uSkySunDir.y)
    * uSkyStars * starStrength;
  if (nightFactor > 0.01 && y > 0.0) {
    vec3 starGrid = floor(dir * 300.0);
    vec3 p = fract(starGrid * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    float starHash = fract((p.x + p.y) * p.z);
    float star = step(0.998, starHash) * pow(max(y, 0.0), 0.3);
    float twinkle = 0.7 + 0.3 * sin(starHash * 6283.0 + starGrid.x * 0.5);
    skyCol += vec3(0.8, 0.85, 1.0) * star * twinkle * nightFactor * 0.6;
  }

  return max(skyCol * uSkyBrightness * uSkyHdrIntensity, vec3(0.0));
}
`;function gr(){return{uSkyZenith:{value:new N(.18,.35,.72)},uSkyHorizon:{value:new N(.5,.62,.78)},uSkySunColor:{value:new N(1,.98,.92)},uSkyFogColor:{value:new N(.55,.62,.75)},uSkySunDir:{value:new C(.5,.7,.3).normalize()},uSkyLightIntensity:{value:1},uSkyBrightness:{value:1},uSkyHaze:{value:.55},uSkyStars:{value:1},uSkyHdrIntensity:{value:1.08},uSkySunGlow:{value:1},uSkyHorizonGlow:{value:.35},uSkyAtmosphereTint:{value:new N(1,.98,.92)}}}const br=`
const float WATER_PI = 3.141592653589793;
const float WATER_F0 = 0.02037;

float waterSchlickFresnel(vec3 normal, vec3 viewDir, float strength) {
  float noV = clamp(dot(normal, viewDir), 0.0, 1.0);
  float schlick = WATER_F0 + (1.0 - WATER_F0) * pow(1.0 - noV, 5.0);
  return clamp(WATER_F0 + (schlick - WATER_F0) * max(strength, 0.0), 0.0, 1.0);
}

// Spectral extinction per world unit. The shallow colour is the hue light
// keeps after passing through the water, so its weakest channels are the
// ones the water eats first; pure water always removes red fastest. The most
// penetrating channel fades to ~10% over clarityDistance (Deep Distance).
vec3 waterAbsorptionCoefficients(
  vec3 shallowColor,
  float clarityDistance,
  float absorptionStrength,
  float density,
  float depthOpacityStrength
) {
  vec3 safeColor = max(shallowColor, vec3(0.0001));
  float peak = max(max(safeColor.r, safeColor.g), safeColor.b);
  vec3 penetrationTint = safeColor / max(peak, 0.0001);
  vec3 spectral = vec3(1.0)
    + (vec3(1.0) - penetrationTint) * 5.0
    + vec3(0.8, 0.15, 0.0);
  float baseRate = 2.3 / max(clarityDistance, 1.0);
  float userDensity = exp2((clamp(density, 0.0, 1.0) - 0.6) * 2.5);
  return spectral * baseRate
    * max(absorptionStrength, 0.001)
    * userDensity
    * max(depthOpacityStrength, 0.05);
}

// Cosine of the refracted (underwater) angle for a ray with surface cosine mu.
float waterRefractedCosine(float mu) {
  float sin2 = (1.0 - mu * mu) / 1.7769;
  return sqrt(max(1.0 - sin2, 0.0));
}

vec3 waterBeerLambert(vec3 absorptionRGB, float opticalDepth) {
  return exp(-absorptionRGB * max(opticalDepth, 0.0));
}

float waterVolumeOpacity(vec3 transmittance) {
  return clamp(1.0 - dot(transmittance, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
}

float waterGgxSunSpecular(
  vec3 normal,
  vec3 viewDir,
  vec3 lightDir,
  float roughness
) {
  float noV = max(dot(normal, viewDir), 0.001);
  float noL = max(dot(normal, lightDir), 0.0);
  if (noL <= 0.0) return 0.0;

  vec3 halfDir = normalize(viewDir + lightDir);
  float noH = max(dot(normal, halfDir), 0.0);
  float voH = max(dot(viewDir, halfDir), 0.0);
  float alpha = max(roughness * roughness, 0.0025);
  float alpha2 = alpha * alpha;
  float denom = noH * noH * (alpha2 - 1.0) + 1.0;
  float distribution = alpha2 / max(WATER_PI * denom * denom, 0.0001);

  float k = (roughness + 1.0);
  k = k * k * 0.125;
  float gv = noV / (noV * (1.0 - k) + k);
  float gl = noL / (noL * (1.0 - k) + k);
  float fresnel = WATER_F0 + (1.0 - WATER_F0) * pow(1.0 - voH, 5.0);
  return distribution * gv * gl * fresnel * noL / max(4.0 * noV * noL, 0.001);
}
`,Ve=Object.freeze({domainScale:.055,largeMultiplier:3.2,mediumMultiplier:7.4,tertiaryMultiplier:13}),Sa=`
vec2 waterGeometryRotateDirection(vec2 direction, float radians) {
  float c = cos(radians);
  float s = sin(radians);
  return vec2(
    direction.x * c - direction.y * s,
    direction.x * s + direction.y * c
  );
}

void waterGeometryPhases(
  vec2 xz,
  float t,
  out vec2 dirA,
  out vec2 dirB,
  out vec2 dirC,
  out float phaseA,
  out float phaseB,
  out float phaseC
) {
  dirA = normalize(uWaveDir);
  dirB = waterGeometryRotateDirection(dirA, 0.6108652);
  dirC = waterGeometryRotateDirection(dirA, 0.9250245);
  // Bend the three analytic wave trains over broad, incommensurate regions.
  // This only perturbs phase direction; the legacy-compatible local
  // frequencies below remain unchanged.
  float macroA = sin(
    dot(xz, vec2(0.00417, 0.00531))
      + t * max(uWaveSpeed, 0.0) * 0.027
  );
  float macroB = sin(
    dot(xz, vec2(-0.00613, 0.00377))
      - t * max(uWaveSpeed, 0.0) * 0.019
      + macroA * 0.43
  );
  float macroC = cos(
    dot(xz, vec2(0.00289, -0.00719))
      + t * max(uWaveSpeed, 0.0) * 0.013
      - macroB * 0.37
  );
  vec2 waveXZ = xz + vec2(
    macroA + macroC * 0.46,
    macroB - macroA * 0.38
  ) * 7.0;
  float domain = ${Ve.domainScale}
    * max(uWaveScale, 0.2);
  float speed = uWaveSpeed;
  phaseA = dot(waveXZ, dirA) * domain
    * ${Ve.largeMultiplier}
    + t * speed * 3.1
    + macroB * 0.42;
  phaseB = dot(waveXZ, dirB) * domain * 4.15
    - t * speed * 2.6
    - macroA * 0.36;
  phaseC = dot(waveXZ, dirC) * domain * 6.1
    + t * speed * 4.3
    + macroC * 0.48;
}

float waterCinematicCrest(vec2 xz, float t) {
  vec2 dirA;
  vec2 dirB;
  vec2 dirC;
  float phaseA;
  float phaseB;
  float phaseC;
  waterGeometryPhases(
    xz,
    t,
    dirA,
    dirB,
    dirC,
    phaseA,
    phaseB,
    phaseC
  );
  float combined = sin(phaseA) * 0.56
    + sin(phaseB) * 0.29
    + sin(phaseC) * 0.15;
  return clamp(combined * 0.5 + 0.5, 0.0, 1.0);
}

vec3 waterCinematicDisplacement(vec2 xz, float t, out float crest) {
  vec2 dirA;
  vec2 dirB;
  vec2 dirC;
  float phaseA;
  float phaseB;
  float phaseC;
  waterGeometryPhases(
    xz,
    t,
    dirA,
    dirB,
    dirC,
    phaseA,
    phaseB,
    phaseC
  );

  float strength = uWaveStrength * uWaveComplexity;
  float mediumWeight = mix(uLargeWaveStr, uSmallWaveStr, 0.65);
  float ampA = 0.52 * uLargeWaveStr * strength;
  float ampB = 0.30 * uLargeWaveStr * strength;
  float ampC = 0.16 * mediumWeight * strength;
  float horizontal = 0.22;
  vec2 xzOffset = dirA * cos(phaseA) * ampA * horizontal;
  xzOffset += dirB * cos(phaseB) * ampB * horizontal;
  xzOffset += dirC * cos(phaseC) * ampC * horizontal;
  float height = sin(phaseA) * ampA
    + sin(phaseB) * ampB
    + sin(phaseC) * ampC;
  crest = clamp(
    (sin(phaseA) * 0.56 + sin(phaseB) * 0.29 + sin(phaseC) * 0.15)
      * 0.5 + 0.5,
    0.0,
    1.0
  );
  return vec3(xzOffset.x, height, xzOffset.y);
}
`,vr=`
// Slope variance removed by footprint filtering in waterDirectionalNormal().
// waterFilteredRoughness() folds it back into GGX roughness (LEAN-style), so
// sub-pixel ripples become broad glitter instead of moire bands.
float waterNormalLostVariance = 0.0;

// 1 while a wave band's wavenumber (rad / world unit) is resolvable at this
// pixel footprint, fading to 0 well before the Nyquist limit.
float waterBandFilter(float wavenumber, float footprint) {
  return 1.0 - smoothstep(0.45, 1.6, wavenumber * footprint);
}

float waterFilteredRoughness(float roughness, float normalStrength) {
  float alpha = roughness * roughness;
  float alpha2 = alpha * alpha
    + 2.0 * waterNormalLostVariance * normalStrength * normalStrength;
  return clamp(sqrt(sqrt(alpha2)), roughness, 1.0);
}

vec2 waterRotateDirection(vec2 direction, float radians) {
  float c = cos(radians);
  float s = sin(radians);
  return vec2(
    direction.x * c - direction.y * s,
    direction.x * s + direction.y * c
  );
}

// Sine-free hash: stable at large world coordinates.
float waterWaveHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Quintic value noise with its analytic gradient: x = value, yz = d/dp.
// Non-periodic, so ripples built from it never line up into a visible grid.
vec3 waterNoiseD(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = waterWaveHash(i);
  float b = waterWaveHash(i + vec2(1.0, 0.0));
  float c = waterWaveHash(i + vec2(0.0, 1.0));
  float d = waterWaveHash(i + vec2(1.0, 1.0));
  float k1 = b - a;
  float k2 = c - a;
  float k4 = a - b - c + d;
  return vec3(
    a + k1 * u.x + k2 * u.y + k4 * u.x * u.y,
    du * vec2(k1 + k4 * u.y, k2 + k4 * u.x)
  );
}

// Wind gusts ("cat's paws"): drifting patches where the wind roughens the
// surface, separated by glassy slicks. Stretched along the wind so slicks form
// streaks. 0 = calm slick, 1 = full gust.
float waterGustMask(vec2 xz, vec2 primary, float t, float speed, float scale) {
  vec2 across = vec2(-primary.y, primary.x);
  vec2 windFrame = vec2(dot(xz, primary), dot(xz, across));
  vec2 gp = windFrame * vec2(0.0042, 0.0105) * mix(1.0, scale, 0.5)
    - vec2(t * max(speed, 0.0) * 0.045, 0.0);
  float broad = vnoise(gp);
  float fine = vnoise(gp * 2.7 + vec2(13.7, -7.3));
  return smoothstep(0.30, 0.78, broad * 0.68 + fine * 0.32);
}

// Short-crested ripple chop from rotated gradient-noise octaves. Each octave
// lives in its own wind-aligned, anisotropic frame (crests run across the
// wind) and drifts downwind, filling the gaps between the analytic trains.
void waterRippleOctave(
  inout vec2 slope,
  inout float lost,
  vec2 xz,
  vec2 primary,
  float angle,
  float frequency,
  float amp,
  float drift,
  float t,
  float footprint,
  vec2 seed
) {
  vec2 along = waterRotateDirection(primary, angle);
  vec2 across = vec2(-along.y, along.x);
  vec2 stretch = vec2(1.0, 0.42) * frequency;
  vec2 q = vec2(dot(xz, along), dot(xz, across)) * stretch
    - vec2(t * drift * frequency, 0.0) + seed;
  vec3 noise = waterNoiseD(q);
  // Chain rule back to world XZ: grad_xz = M^T * grad_q.
  vec2 gradQ = noise.yz * stretch;
  vec2 gradXZ = along * gradQ.x + across * gradQ.y;
  float f = waterBandFilter(6.2831853 * frequency, footprint);
  slope += gradXZ / max(frequency, 0.0001) * amp * f;
  lost += amp * amp * 0.35 * (1.0 - f * f);
}

// One wave train of the iterative ocean spectrum. Sharp exp(sin) crests,
// deep-water dispersion (short waves travel slower), a wind-aligned spread
// that widens for small waves, and a drag on the sample point so finer
// chop rides and bunches on the longer waves. Bands below the pixel
// footprint fade out and hand their slope variance to the roughness.
void waterSpectrumBand(
  inout vec2 p,
  inout vec2 slope,
  inout float lost,
  vec2 primary,
  float k,
  float kBase,
  float band,
  float index,
  float t,
  float speed,
  float footprint,
  float fineDetail,
  float mediumWeight,
  float largePatchA,
  float largePatchB,
  float mediumPatchA,
  float mediumPatchB,
  float smallPatch,
  float regionalShift,
  float dirWobble
) {
  float odd = step(0.5, fract(index * 0.5));
  // Golden-ratio direction sequence around the wind, never repeating. The
  // regional wobble swings each train a little differently across the water,
  // so crest lines curve instead of tiling as parallel rulings.
  float spread = mix(0.45, 1.55, band);
  float angle = (fract(index * 0.6180340 + 0.137) * 2.0 - 1.0) * spread
    + dirWobble * (fract(index * 0.7548777) - 0.5) * mix(0.35, 0.9, band);
  vec2 dir = waterRotateDirection(primary, angle);

  float energy = mix(uLargeWaveStr, mediumWeight, smoothstep(0.0, 0.45, band));
  energy = mix(energy, uSmallWaveStr, smoothstep(0.45, 1.0, band));
  float patchA = mix(largePatchA, mediumPatchA, smoothstep(0.0, 0.5, band));
  float patchB = mix(largePatchB, mediumPatchB, smoothstep(0.0, 0.5, band));
  float regional = mix(mix(patchA, patchB, odd), smallPatch, smoothstep(0.5, 1.0, band));
  // Finest chop follows the quality/detail knobs and distance fade.
  float amp = 0.085 * energy * regional
    * mix(1.0, fineDetail, smoothstep(0.55, 1.0, band));

  float f = waterBandFilter(k, footprint);
  float omega = 3.1 * speed * sqrt(k / kBase);
  float phase = dot(dir, p) * k
    + t * omega
    + index * 1.9173
    + regionalShift * (0.6 + band);
  float wave = exp(sin(phase) - 1.0);
  float dWave = wave * cos(phase);
  slope += dir * dWave * amp * f;
  // E[(exp(sin - 1) cos)^2] ~= 0.09
  lost += amp * amp * 0.09 * (1.0 - f * f);
  p -= dir * dWave * 0.42 / k;
}

vec3 waterDirectionalNormal(vec2 xz, float t, float cameraDistance, float roughness) {
  vec2 primary = normalize(uWaveDir);
  vec2 mediumB = waterRotateDirection(primary, 1.3089969);   // 75 degrees
  float scale = max(uWaveScale, 0.2);
  float speed = uWaveSpeed;

  // Preserve the original shader's 0.055 world-to-wave domain. The analytic
  // multipliers reproduce its roughly 18-unit primary and 7-unit secondary
  // feature spacing (half a sine cycle), so existing Wave Scale values retain
  // their previous visual size instead of producing oversized ocean swells.
  float legacyDomainScale = ${Ve.domainScale} * scale;

  // Bend the wave fronts and vary their energy over very broad regions. These
  // incommensurate fields are intentionally much larger than the visible wave
  // features: they break up ruler-straight bands without changing ripple size.
  float macroPhaseA = dot(xz, vec2(0.00417, 0.00531))
    + t * speed * 0.027;
  float macroPhaseB = dot(xz, vec2(-0.00613, 0.00377))
    - t * speed * 0.019;
  float macroPhaseC = dot(xz, vec2(0.00289, -0.00719))
    + t * speed * 0.013;
  float macroA = sin(macroPhaseA);
  float macroB = sin(macroPhaseB + macroA * 0.43);
  float macroC = cos(macroPhaseC - macroB * 0.37);
  vec2 macroWarp = vec2(
    macroA + macroC * 0.46,
    macroB - macroA * 0.38
  ) * 8.0;

  // Smooth hash noise keeps the broad energy patches aperiodic. The two
  // samples use different domains so no wave family remains dominant across
  // the full tile.
  vec2 regionalP = xz * (legacyDomainScale * 0.065)
    + primary * t * speed * 0.012;
  vec2 regionalQ = waterRotateDirection(xz, 1.1170107)
    * (legacyDomainScale * 0.093)
    - mediumB * t * speed * 0.009;
  float regionalA = smoothstep(0.08, 0.92, vnoise(regionalP));
  float regionalB = smoothstep(0.08, 0.92, vnoise(regionalQ));
  vec2 regionalWarp = (vec2(regionalA, regionalB) - 0.5) * 9.0;
  vec2 waveXZ = xz + macroWarp + regionalWarp;

  float largePatchA = mix(
    0.44,
    1.0,
    clamp(regionalA * 0.68 + (0.5 + 0.5 * macroA) * 0.32, 0.0, 1.0)
  );
  float largePatchB = mix(
    0.44,
    1.0,
    clamp(regionalB * 0.66 + (0.5 - 0.5 * macroB) * 0.34, 0.0, 1.0)
  );
  float mediumPatchA = mix(
    0.58,
    1.0,
    clamp(
      regionalB * 0.52 + regionalA * 0.18 + (0.5 + 0.5 * macroC) * 0.30,
      0.0,
      1.0
    )
  );
  float mediumPatchB = mix(
    0.58,
    1.0,
    clamp(
      regionalA * 0.48 + (1.0 - regionalB) * 0.22
        + (0.5 - 0.5 * macroA) * 0.30,
      0.0,
      1.0
    )
  );
  float smallPatch = mix(
    0.68,
    1.0,
    clamp(
      (regionalA + regionalB) * 0.33 + (0.5 + 0.5 * macroB) * 0.34,
      0.0,
      1.0
    )
  );

  // Gusts modulate the chop far more than the swell: slicks stay glassy while
  // the long waves keep rolling through them.
  float gust = waterGustMask(xz, primary, t, speed, scale);
  largePatchA *= mix(0.78, 1.0, gust);
  largePatchB *= mix(0.78, 1.0, gust);
  mediumPatchA *= mix(0.42, 1.08, gust);
  mediumPatchB *= mix(0.42, 1.08, gust);
  smallPatch *= mix(0.22, 1.12, gust);
  float dirWobble = (regionalA - regionalB) * 2.0 + macroC * 0.6;

  // Ocean spectrum: 12 wave trains from the legacy ~18-unit swell down to
  // ~1-unit capillary chop (x1.3 wavenumber per band).
  // Each train has a sharp exp(sin) crest profile, deep-water dispersion
  // (short waves travel slower) and a wind-aligned spread that widens for
  // small waves. Each band also drags the sample point for the next one, so
  // short chop rides and bunches on the longer waves instead of forming a
  // uniform grid. Bands below the pixel footprint are faded and their slope
  // variance handed to waterFilteredRoughness().
  float footprint = max(length(fwidth(xz)), 0.0001);
  float microFade = 1.0 - smoothstep(320.0, 1900.0, cameraDistance);
  microFade *= 1.0 - clamp(roughness, 0.0, 1.0) * 0.55;
  float detail = uWaterDetail * uMicroWaveDetail * step(0.5, uWaterQuality);
  float mediumWeight = mix(uLargeWaveStr, uSmallWaveStr, 0.65);
  float kBase = legacyDomainScale
    * ${Ve.largeMultiplier};
  vec2 p = waveXZ;
  vec2 slope = vec2(0.0);
  float lost = 0.0;
  // Straight-line band calls, no loop: ANGLE/FXC on Windows stalls for
  // minutes unrolling loops with loop-carried transcendental state.
  waterSpectrumBand(p, slope, lost, primary, kBase * 1.00000, kBase, 0.0000, 0.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 1.30000, kBase, 0.0909, 1.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 1.69000, kBase, 0.1818, 2.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 2.19700, kBase, 0.2727, 3.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 2.85610, kBase, 0.3636, 4.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 3.71293, kBase, 0.4545, 5.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 4.82681, kBase, 0.5455, 6.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 6.27485, kBase, 0.6364, 7.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 8.15731, kBase, 0.7273, 8.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 10.60450, kBase, 0.8182, 9.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 13.78585, kBase, 0.9091, 10.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);
  waterSpectrumBand(p, slope, lost, primary, kBase * 17.92160, kBase, 1.0000, 11.0, t, speed, footprint, detail * microFade, mediumWeight, largePatchA, largePatchB, mediumPatchA, mediumPatchB, smallPatch, regionalA - regionalB, dirWobble);

  // Gradient-noise chop between the analytic trains: aperiodic, short-crested
  // and wind-aligned. Wavelengths ~6, ~2.6 and ~1.1 units at Wave Scale 1.
  float rippleEnergy = uSmallWaveStr * smallPatch * detail * microFade;
  waterRippleOctave(slope, lost, waveXZ, primary, 0.31, 0.16 * scale, 0.050 * mix(mediumWeight, uSmallWaveStr, 0.5) * mix(0.45, 1.0, gust), 1.25 * speed, t, footprint, vec2(17.31, -4.77));
  waterRippleOctave(slope, lost, waveXZ, primary, -0.47, 0.38 * scale, 0.042 * rippleEnergy, 0.85 * speed, t, footprint, vec2(-31.9, 11.4));
  waterRippleOctave(slope, lost, waveXZ, primary, 0.83, 0.88 * scale, 0.034 * rippleEnergy, 0.55 * speed, t, footprint, vec2(5.2, 47.6));
  waterNormalLostVariance = lost;

  float strength = uNormalIntensity * uWaveStrength * uWaveComplexity;
  return normalize(vec3(-slope.x * strength, 1.0, -slope.y * strength));
}
`;function yr(r){return Object.fromEntries(Object.entries(r).map(([e,t])=>[e,Xa(t)]))}function ae(r,e){const t=qa[r];return Object.freeze({label:t.label,description:t.description,nodePreset:r,palette:yr(e)})}const Ma=Object.freeze({"terrain-alpine":ae("alpine",{deep:"#0b1b24",shallow:"#244c58",sand:"#776f5e",dune:"#887e69",dryGrass:"#6b725b",grass:"#59634e",forest:"#25362f",jungle:"#1c2c27",swamp:"#314842",tundra:"#766f62",redRock:"#695a4c",redRock2:"#877363",rock:"#766f62",rockHi:"#979186",snow:"#b7b0a2",foam:"#dce5e2"}),"terrain-temperate":ae("temperate",{deep:"#0c2027",shallow:"#315763",sand:"#80745a",dune:"#918466",dryGrass:"#596348",grass:"#40563b",forest:"#1e3128",jungle:"#172820",swamp:"#29433a",tundra:"#746b52",redRock:"#66523f",redRock2:"#806c52",rock:"#746b52",rockHi:"#918c7d",snow:"#aaa596",foam:"#d8e1dc"}),"terrain-arid":ae("arid",{deep:"#18303a",shallow:"#42616a",sand:"#a88b68",dune:"#c0aa8b",dryGrass:"#a18361",grass:"#927055",forest:"#6b5844",jungle:"#514a35",swamp:"#536054",tundra:"#9d826a",redRock:"#8a5841",redRock2:"#a46c4d",rock:"#8a5841",rockHi:"#a77d65",snow:"#c0aa8b",foam:"#e4ddd0"}),"terrain-volcanic":ae("volcanic",{deep:"#080b0d",shallow:"#202a2c",sand:"#44372f",dune:"#55443a",dryGrass:"#35352e",grass:"#2d302c",forest:"#171a18",jungle:"#101311",swamp:"#202521",tundra:"#55443a",redRock:"#744131",redRock2:"#98523a",rock:"#55443a",rockHi:"#6f685f",snow:"#928b7f",foam:"#c0b6a6"}),"terrain-coastal":ae("coastal",{deep:"#092735",shallow:"#276273",sand:"#afa37c",dune:"#c0b58e",dryGrass:"#647059",grass:"#4d6049",forest:"#34483e",jungle:"#263b32",swamp:"#34534c",tundra:"#74766c",redRock:"#6b6256",redRock2:"#83796c",rock:"#74766c",rockHi:"#92938a",snow:"#aaa99f",foam:"#e1e7e3"}),"terrain-river":ae("river",{deep:"#09292f",shallow:"#28636b",sand:"#81745a",dune:"#9a8966",dryGrass:"#687052",grass:"#536448",forest:"#183a38",jungle:"#12312f",swamp:"#183a38",tundra:"#81745a",redRock:"#6e5947",redRock2:"#88705a",rock:"#81745a",rockHi:"#8e8876",snow:"#9b9b91",foam:"#d5e2df"}),"terrain-canyon":ae("canyon",{deep:"#162c35",shallow:"#3d6670",sand:"#b98c5f",dune:"#c4a57f",dryGrass:"#8d704e",grass:"#76503c",forest:"#3a302b",jungle:"#2d2723",swamp:"#3d5147",tundra:"#a06d48",redRock:"#76503c",redRock2:"#a06d48",rock:"#a06d48",rockHi:"#ae8864",snow:"#c4a57f",foam:"#e5ded2"}),"terrain-dunes":ae("dunes",{deep:"#17323d",shallow:"#446a72",sand:"#c79a62",dune:"#e0c18e",dryGrass:"#b18859",grass:"#a47b50",forest:"#6a5541",jungle:"#514334",swamp:"#4b5a4d",tundra:"#b99163",redRock:"#8f5f3f",redRock2:"#b77849",rock:"#c79a62",rockHi:"#d2ad78",snow:"#e0c18e",foam:"#eee3ce"})}),Ms=Object.freeze(Object.entries(Ma).map(([r,e])=>Object.freeze({value:r,label:e.label,nodePreset:e.nodePreset}))),Nt={...Ma,earth:{label:"Earth",palette:la()},desert:{label:"Desert Planet",palette:{deep:[.08,.05,.03],shallow:[.35,.22,.12],sand:[.82,.68,.38],dune:[.9,.72,.4],dryGrass:[.65,.48,.22],grass:[.55,.42,.18],forest:[.42,.32,.14],jungle:[.38,.3,.12],swamp:[.35,.28,.14],tundra:[.72,.62,.42],redRock:[.72,.38,.18],redRock2:[.85,.5,.22],rock:[.55,.42,.28],rockHi:[.68,.55,.38],snow:[.95,.9,.82],foam:[.92,.85,.72]}},ice:{label:"Ice Planet",palette:{deep:[.02,.06,.14],shallow:[.12,.35,.55],sand:[.55,.62,.72],dune:[.62,.7,.8],dryGrass:[.45,.55,.65],grass:[.35,.5,.62],forest:[.22,.38,.48],jungle:[.18,.32,.42],swamp:[.15,.28,.38],tundra:[.72,.78,.85],redRock:[.45,.52,.62],redRock2:[.58,.65,.75],rock:[.38,.45,.55],rockHi:[.55,.62,.72],snow:[.92,.95,.98],foam:[.88,.94,.98]}},toxic:{label:"Toxic Alien",palette:{deep:[.02,.1,.05],shallow:[.08,.45,.22],sand:[.35,.55,.18],dune:[.42,.62,.22],dryGrass:[.28,.48,.12],grass:[.18,.55,.15],forest:[.08,.42,.1],jungle:[.05,.38,.08],swamp:[.12,.35,.18],tundra:[.25,.45,.28],redRock:[.45,.55,.12],redRock2:[.55,.65,.18],rock:[.18,.28,.15],rockHi:[.28,.38,.22],snow:[.75,.92,.55],foam:[.65,.95,.45]}},fungal:{label:"Purple Fungal",palette:{deep:[.06,.02,.12],shallow:[.28,.12,.42],sand:[.55,.35,.62],dune:[.62,.42,.68],dryGrass:[.42,.25,.48],grass:[.32,.18,.42],forest:[.22,.1,.32],jungle:[.18,.08,.28],swamp:[.25,.12,.35],tundra:[.48,.38,.55],redRock:[.58,.28,.52],redRock2:[.68,.38,.58],rock:[.32,.22,.38],rockHi:[.45,.32,.48],snow:[.85,.78,.92],foam:[.82,.72,.95]}},canyon:{label:"Red Canyon",palette:{deep:[.08,.03,.02],shallow:[.32,.12,.08],sand:[.78,.45,.22],dune:[.85,.52,.25],dryGrass:[.62,.35,.18],grass:[.48,.28,.14],forest:[.35,.2,.1],jungle:[.3,.18,.08],swamp:[.28,.18,.12],tundra:[.65,.42,.28],redRock:[.82,.32,.15],redRock2:[.92,.45,.18],rock:[.55,.28,.15],rockHi:[.72,.38,.2],snow:[.92,.85,.78],foam:[.9,.8,.72]}},volcanic:{label:"Volcanic",palette:{deep:[.02,.02,.03],shallow:[.12,.08,.06],sand:[.35,.22,.15],dune:[.42,.28,.18],dryGrass:[.28,.18,.12],grass:[.22,.15,.1],forest:[.15,.1,.08],jungle:[.12,.08,.06],swamp:[.1,.08,.06],tundra:[.32,.25,.22],redRock:[.55,.18,.08],redRock2:[.72,.28,.1],rock:[.18,.14,.12],rockHi:[.28,.22,.2],snow:[.55,.52,.5],foam:[.85,.55,.25]}},tropical:{label:"Tropical Ocean",palette:{deep:[.01,.08,.18],shallow:[.05,.42,.48],sand:[.88,.82,.62],dune:[.92,.85,.65],dryGrass:[.45,.52,.22],grass:[.15,.42,.18],forest:[.05,.32,.12],jungle:[.03,.28,.1],swamp:[.08,.25,.12],tundra:[.35,.48,.38],redRock:[.52,.32,.22],redRock2:[.62,.42,.28],rock:[.32,.35,.28],rockHi:[.45,.48,.38],snow:[.95,.98,.95],foam:[.9,.98,.95]}},cartoon:{label:"Cartoon Terrain",palette:{deep:[.02,.18,.55],shallow:[.02,.55,.85],sand:[1,.86,.32],dune:[1,.68,.24],dryGrass:[.78,.86,.2],grass:[.18,.78,.18],forest:[.02,.5,.16],jungle:[0,.4,.18],swamp:[.1,.44,.26],tundra:[.62,.86,.82],redRock:[.9,.3,.18],redRock2:[1,.48,.22],rock:[.44,.42,.48],rockHi:[.64,.62,.7],snow:[.98,.98,.92],foam:[1,1,.92]}},neon:{label:"Neon Sci-Fi",palette:{deep:[.02,0,.08],shallow:[.1,.05,.45],sand:[.55,.15,.65],dune:[.62,.22,.72],dryGrass:[.35,.12,.55],grass:[.12,.55,.45],forest:[.05,.35,.55],jungle:[.05,.28,.48],swamp:[.08,.22,.42],tundra:[.35,.25,.55],redRock:[.75,.12,.55],redRock2:[.85,.22,.62],rock:[.15,.12,.25],rockHi:[.28,.22,.38],snow:[.75,.85,.98],foam:[.55,.95,.85]}},moon:{label:"Barren Moon",palette:{deep:[.04,.04,.05],shallow:[.12,.12,.14],sand:[.52,.5,.48],dune:[.58,.56,.54],dryGrass:[.45,.43,.41],grass:[.4,.38,.36],forest:[.35,.33,.31],jungle:[.32,.3,.28],swamp:[.28,.26,.24],tundra:[.62,.6,.58],redRock:[.48,.44,.4],redRock2:[.55,.5,.45],rock:[.32,.3,.28],rockHi:[.45,.43,.41],snow:[.88,.88,.9],foam:[.85,.85,.88]}},methane:{label:"Frozen Methane",palette:{deep:[.02,.05,.12],shallow:[.08,.22,.42],sand:[.35,.55,.72],dune:[.42,.62,.78],dryGrass:[.28,.48,.65],grass:[.22,.42,.58],forest:[.15,.32,.48],jungle:[.12,.28,.42],swamp:[.1,.22,.35],tundra:[.55,.68,.82],redRock:[.32,.48,.62],redRock2:[.42,.58,.72],rock:[.22,.35,.48],rockHi:[.35,.48,.62],snow:[.82,.9,.95],foam:[.78,.88,.95]}},rust:{label:"Rust Planet",palette:{deep:[.06,.02,.01],shallow:[.28,.1,.05],sand:[.72,.35,.15],dune:[.78,.42,.18],dryGrass:[.58,.28,.12],grass:[.48,.22,.1],forest:[.38,.18,.08],jungle:[.32,.15,.06],swamp:[.25,.12,.06],tundra:[.62,.38,.22],redRock:[.85,.28,.1],redRock2:[.92,.38,.12],rock:[.48,.22,.1],rockHi:[.62,.32,.15],snow:[.88,.72,.58],foam:[.85,.65,.45]}},pastel:{label:"Pastel Alien",palette:{deep:[.55,.62,.78],shallow:[.68,.75,.88],sand:[.92,.82,.75],dune:[.95,.85,.78],dryGrass:[.85,.78,.72],grass:[.72,.88,.75],forest:[.62,.82,.72],jungle:[.58,.78,.68],swamp:[.65,.75,.82],tundra:[.88,.85,.92],redRock:[.92,.72,.78],redRock2:[.95,.78,.82],rock:[.78,.72,.75],rockHi:[.85,.8,.82],snow:[.98,.95,.98],foam:[.95,.92,.98]}},monolith:{label:"Monolith",palette:{deep:[.1,.1,.11],shallow:[.32,.32,.34],sand:[.8,.79,.77],dune:[.84,.83,.81],dryGrass:[.72,.71,.69],grass:[.68,.67,.65],forest:[.62,.61,.59],jungle:[.58,.57,.55],swamp:[.55,.54,.52],tundra:[.76,.75,.73],redRock:[.64,.5,.35],redRock2:[.74,.58,.41],rock:[.58,.46,.33],rockHi:[.78,.64,.46],snow:[.87,.74,.56],foam:[.88,.88,.87]}},obsidian:{label:"Dark Obsidian",palette:{deep:[.01,.01,.02],shallow:[.05,.05,.08],sand:[.12,.1,.12],dune:[.15,.12,.15],dryGrass:[.1,.08,.1],grass:[.08,.06,.08],forest:[.05,.04,.06],jungle:[.04,.03,.05],swamp:[.06,.05,.07],tundra:[.18,.16,.18],redRock:[.22,.08,.1],redRock2:[.32,.12,.14],rock:[.08,.07,.09],rockHi:[.15,.14,.16],snow:[.35,.32,.38],foam:[.55,.45,.5]}},biolum:{label:"Bioluminescent",palette:{deep:[.01,.03,.08],shallow:[.05,.15,.35],sand:[.15,.35,.42],dune:[.18,.42,.48],dryGrass:[.1,.38,.35],grass:[.05,.55,.42],forest:[.02,.42,.35],jungle:[.02,.38,.3],swamp:[.05,.32,.38],tundra:[.12,.35,.45],redRock:[.35,.12,.55],redRock2:[.45,.18,.62],rock:[.08,.12,.18],rockHi:[.12,.22,.28],snow:[.55,.85,.78],foam:[.45,.92,.75]}}};function Ts(r){return Nt[r]??Nt.earth}const xr=[{key:"random",label:"Random"},{key:"earth",label:"Earth-like"},{key:"alien",label:"Alien"},{key:"desert",label:"Desert"},{key:"ice",label:"Ice"},{key:"toxic",label:"Toxic"},{key:"volcanic",label:"Volcanic"},{key:"fungal",label:"Fungal"}];function wr(r){return function(){r|=0,r=r+1831565813|0;let e=Math.imul(r^r>>>15,1|r);return e=e+Math.imul(e^e>>>7,61|e)^e,((e^e>>>14)>>>0)/4294967296}}function Wt(r,e,t){const a=(1-Math.abs(2*t-1))*e,n=a*(1-Math.abs(r/60%2-1)),o=t-a/2;let s=0,l=0,i=0;return r<60?(s=a,l=n):r<120?(s=n,l=a):r<180?(l=a,i=n):r<240?(l=n,i=a):r<300?(s=n,i=a):(s=a,i=n),[s+o,l+o,i+o]}function z(r,e,t=.08){return r.map(a=>Math.max(0,Math.min(1,a+(e()-.5)*t)))}function ot(r){return r.map(e=>Math.max(0,Math.min(1,e)))}function Fe(r,e,t){return ot(r.map((a,n)=>a*(1-t)+e[n]*t))}const wt={earth:{hueBase:200,hueSpread:30,sat:[.35,.65],lit:[.35,.55],waterHue:-10},alien:{hueBase:null,hueSpread:360,sat:[.5,.9],lit:[.3,.6],waterHue:-25},desert:{hueBase:35,hueSpread:20,sat:[.4,.7],lit:[.45,.7],waterHue:15},ice:{hueBase:205,hueSpread:25,sat:[.15,.45],lit:[.55,.85],waterHue:0},toxic:{hueBase:110,hueSpread:40,sat:[.55,.85],lit:[.35,.55],waterHue:-20},volcanic:{hueBase:15,hueSpread:25,sat:[.2,.5],lit:[.2,.45],waterHue:-5},fungal:{hueBase:285,hueSpread:30,sat:[.4,.7],lit:[.35,.6],waterHue:-15}},Ot=Object.keys(wt);function Sr(r,e){return r&&r!=="random"&&wt[r]?r:Ot[Math.floor(e()*Ot.length)]}function Gt(r,[e,t]){return e+r()*(t-e)}function Mr(r,e){const t=r.hueBase!=null?r.hueBase+(e()-.5)*r.hueSpread:e()*360,a=Gt(e,r.sat),n=Gt(e,r.lit),o=(t+r.waterHue)%360,s=(c,u=1,d=1)=>Wt((t+c)%360,Math.min(1,a*u),Math.max(.05,Math.min(.92,n*d))),l=(c,u=1,d=1)=>Wt((o+c)%360,Math.min(1,a*u),Math.max(.05,Math.min(.92,n*d))),i=la(_t);i.deep=z(l(-20,1.2,.35),e,.04),i.shallow=z(l(-8,1,.55),e,.05),i.foam=z(l(5,.5,.88),e,.03),i.sand=z(s(25,.7,1.15),e,.06),i.dune=z(s(30,.65,1.2),e,.05),i.dryGrass=z(s(50,.8,.85),e,.06),i.grass=z(s(90,1,.55),e,.05),i.forest=z(s(110,1.1,.38),e,.04),i.jungle=z(s(115,1.15,.32),e,.04),i.swamp=z(s(140,.9,.35),e,.05),i.tundra=z(s(200,.25,.78),e,.04),i.redRock=z(s(-50,.85,.48),e,.05),i.redRock2=z(s(-40,.9,.58),e,.05),i.rock=z(s(0,.15,.38),e,.04),i.rockHi=z(s(5,.12,.52),e,.04),i.snow=z(s(210,.08,.92),e,.03);for(const c of Qa)i[c]||(i[c]=[..._t[c]]);return i}function Tr(r,e){const t=Fe(r.shallow,r.deep,.35),a=Fe(t,[.55,.65,.82],e==="ice"?.55:.4),n=Fe(r.sand,r.dryGrass,.5),o=Fe(n,r.rock,.35);return{skyAmbient:ot(a),groundBounce:ot(o)}}function _s(r=Date.now(),e="random"){const t=wr(r>>>0),a=Sr(e,t),n=wt[a],o=Mr(n,t),s=Tr(o,a),l=xr.find(i=>i.key===a)?.label??a;return{palette:o,skyAmbient:s.skyAmbient,groundBounce:s.groundBounce,seed:r>>>0,type:a,typeLabel:l,alien:a==="alien"||a==="toxic"||a==="fungal"}}const Ht={default:{label:"Default",params:{}},smooth:{label:"Smooth Rolling",params:{terrainSmoothing:.45,ridge:.18,warp:.6,persistence:.42,lacunarity:2,noiseStrength:.85,falloff:.4}},rugged:{label:"Rugged Mountains",params:{ridge:.92,warp:.5,persistence:.55,lacunarity:2.2,noiseStrength:1.15,heightScale:680}},eroded:{label:"Eroded Badlands",params:{ridge:.35,warp:2.2,persistence:.48,lacunarity:2.5,moistBias:-.4,tempBias:.3}},dunes:{label:"Dune Fields",params:{ridge:.08,warp:1.9,persistence:.38,noiseScale:58,moistBias:-.8,tempBias:.55,heightScale:160}},crystalline:{label:"Crystalline Spires",params:{ridge:.78,warp:1.4,persistence:.62,lacunarity:2.8,noiseStrength:1.2,octaves:8}},fractured:{label:"Fractured Plates",params:{ridge:.65,warp:2.8,persistence:.52,lacunarity:2.6,noiseScale:35,falloff:.25}},alien:{label:"Alien Terrain",params:{ridge:.55,warp:2,persistence:.58,lacunarity:2.7,noiseScale:48,biomeScale:1.4,moistBias:.1}},cartoon:{label:"Simple Cartoon",params:{terrainSmoothing:.28,ridge:.16,warp:.28,persistence:.36,lacunarity:1.85,noiseStrength:.72,noiseScale:72,octaves:4,heightScale:260,falloff:.35,biomeScale:.7,moistScale:.8,snowLine:.82,normalStrength:.8,aoStrength:.35}},flat:{label:"Low Relief",params:{terrainSmoothing:.35,ridge:.05,warp:.3,persistence:.35,noiseStrength:.6,heightScale:120,falloff:.2}}};function Rs(r){return Ht[r]??Ht.default}const _=(r,e)=>Za(r,e),St={classic:{label:"Classic Terrain",build:()=>O([_("legacy",{name:"Classic Terrain",blendMode:"replace"})])},rollingHills:{label:"Rolling Hills",build:()=>O([_("fbm",{name:"Base",blendMode:"add",strength:.5,params:{scale:1,octaves:4,persistence:.5}}),_("billow",{name:"Soft Hills",blendMode:"add",strength:.25,params:{scale:2.2,octaves:3}}),_("fbm",{name:"Detail",blendMode:"add",strength:.06,params:{scale:6,octaves:3}})])},sharpMountains:{label:"Sharp Mountains",build:()=>O([_("fbm",{name:"Continents",blendMode:"add",strength:.45,params:{scale:.6,octaves:4}}),_("domainWarp",{name:"Breakup Warp",blendMode:"add",strength:.6,params:{scale:1.2}}),_("ridged",{name:"Mountain Ridges",blendMode:"add",strength:.9,params:{scale:2.4,octaves:5,sharpness:2.5}}),_("fbm",{name:"Small Details",blendMode:"add",strength:.05,params:{scale:8,octaves:3}})])},canyonTerraces:{label:"Canyon Terraces",build:()=>O([_("fbm",{name:"Base",blendMode:"add",strength:.5,params:{scale:.8,octaves:4}}),_("ridged",{name:"Mesa Edges",blendMode:"add",strength:.35,params:{scale:2,octaves:4,sharpness:3}}),_("terrace",{name:"Strata",blendMode:"replace",strength:.9,params:{count:14,smoothness:.35}})])},desertDunes:{label:"Desert Dunes",build:()=>O([_("fbm",{name:"Base",blendMode:"add",strength:.3,params:{scale:.6,octaves:3}}),_("dune",{name:"Dunes",blendMode:"add",strength:.35,params:{scale:1.4}}),_("white",{name:"Grain",blendMode:"add",strength:.02,params:{scale:10}})])},moonCraters:{label:"Moon Craters",build:()=>O([_("fbm",{name:"Regolith",blendMode:"add",strength:.25,params:{scale:1.2,octaves:4}}),_("crater",{name:"Large Craters",blendMode:"add",strength:.7,params:{scale:1,density:.5,depth:.7,rim:.35}}),_("crater",{name:"Small Craters",blendMode:"add",strength:.35,params:{scale:3.5,density:.4,depth:.4,rim:.2}})])},alienCellular:{label:"Alien Cellular",build:()=>O([_("fbm",{name:"Base",blendMode:"add",strength:.3,params:{scale:.8,octaves:3}}),_("voronoi",{name:"Plates",blendMode:"add",strength:.5,params:{scale:1.8,jitter:1,outputMode:3}}),_("domainWarp",{name:"Twist",blendMode:"add",strength:.8,params:{scale:1.5}})])},islandContinents:{label:"Island Continents",build:()=>O([_("fbm",{name:"Continents",blendMode:"add",strength:.7,params:{scale:.4,octaves:5}}),_("billow",{name:"Coastal Hills",blendMode:"add",strength:.15,params:{scale:2,octaves:3}}),_("fbm",{name:"Detail",blendMode:"add",strength:.05,params:{scale:7,octaves:3}})])},erodedValleys:{label:"Eroded Valleys",build:()=>O([_("ridged",{name:"Highlands",blendMode:"add",strength:.7,params:{scale:1.4,octaves:5,sharpness:1.8}}),_("flow",{name:"River Carving",blendMode:"subtract",strength:.4,params:{scale:.8}}),_("fbm",{name:"Detail",blendMode:"add",strength:.06,params:{scale:8,octaves:3}})])},geologicalHybrid:{label:"Geological Hybrid",terrainParams:{heightScale:620,noiseScale:42,noiseStrength:1,terrainSmoothing:0,normalStrength:1.4,aoStrength:.88,aoRidge:.28,rockSlopeLo:.34,rockSlopeHi:.64,snowSlopeMin:.24,snowSlopeMax:.56,snowLine:.76},build:()=>O([_("domainWarp",{name:"Geological Warp",blendMode:"add",strength:.62,params:{scale:.58,octaves:4}}),_("fbm",{name:"Terraced Massif",blendMode:"add",strength:.68,params:{scale:.55,octaves:6,persistence:.51,lacunarity:2.03,erosion:.12,warp:.18}}),_("terrace",{name:"Weathered Terraces",blendMode:"replace",strength:.68,params:{count:7,smoothness:.34}}),_("fbm",{name:"Derivative Weathering",blendMode:"add",strength:.2,params:{scale:.72,octaves:6,persistence:.51,lacunarity:2.03,erosion:.62,warp:.25}}),_("ridged",{name:"Rock Ridges",blendMode:"add",strength:.12,params:{scale:1.7,octaves:6,persistence:.51,lacunarity:2.03,sharpness:2.25,erosion:.28,warp:.2}}),_("fbm",{name:"Fine Geological Detail",blendMode:"add",strength:.05,params:{scale:2.9,octaves:4,persistence:.48,lacunarity:2.08,erosion:.16,warp:0}})],{normalizeOutput:!0,outputMin:.05,outputMax:.92})},alpineRanges:{label:"Alpine Ranges",build:()=>O([_("fbm",{name:"Massif Base",blendMode:"add",strength:.42,params:{scale:.55,octaves:4,persistence:.5,erosion:.25,warp:.45}}),_("domainWarp",{name:"Range Bend",blendMode:"add",strength:.7,params:{scale:.9,octaves:3}}),_("ridged",{name:"Eroded Ridges",blendMode:"add",strength:.85,params:{scale:2,octaves:6,sharpness:2.2,erosion:.55,warp:.4}}),_("fbm",{name:"Scree Detail",blendMode:"add",strength:.07,params:{scale:7,octaves:3,erosion:.2,warp:0},masks:[{type:"slope",enabled:!0,invert:!1,params:{min:.18,max:1,falloff:.12}}]})],{normalizeOutput:!0,outputMin:0,outputMax:1.15})},graniteSpires:{label:"Granite Spires",build:()=>O([_("fbm",{name:"Valley Floor",blendMode:"add",strength:.28,params:{scale:.7,octaves:4,persistence:.48,erosion:.3,warp:.3}}),_("ridged",{name:"Spire Clusters",blendMode:"add",strength:1.05,params:{scale:2.6,octaves:6,sharpness:3.4,erosion:.3,warp:.65},masks:[{type:"noise",enabled:!0,invert:!1,params:{scale:.5,threshold:.58,softness:.14}}]}),_("fbm",{name:"Talus & Scree",blendMode:"add",strength:.09,params:{scale:6,octaves:3,erosion:.15,warp:0},masks:[{type:"slope",enabled:!0,invert:!1,params:{min:.22,max:1,falloff:.1}}]})],{normalizeOutput:!0,outputMin:0,outputMax:1.25})},foothillRanges:{label:"Foothill Ranges",build:()=>O([_("fbm",{name:"Rolling Base",blendMode:"add",strength:.45,params:{scale:1.1,octaves:5,persistence:.47,erosion:.35,warp:.35}}),_("domainWarp",{name:"Flow Warp",blendMode:"add",strength:.5,params:{scale:1.1,octaves:3}}),_("ridged",{name:"Mountain Belts",blendMode:"add",strength:.55,params:{scale:1.6,octaves:5,sharpness:1.9,erosion:.5,warp:.3},masks:[{type:"noise",enabled:!0,invert:!1,params:{scale:.35,threshold:.55,softness:.2}}]}),_("fbm",{name:"Soft Detail",blendMode:"add",strength:.05,params:{scale:8,octaves:3,erosion:.1,warp:0}})],{normalizeOutput:!0,outputMin:0,outputMax:1.05})}},ks=Object.keys(St);function As(r){const e=St[r];return e?e.build():null}function Ls(r){const e=St[r];return e?{stack:e.build(),terrainParams:{...e.terrainParams||{}}}:null}function I(r){return r<0?0:r>1?1:r}function W(r,e,t){const a=I((t-r)/(e-r||1e-4));return a*a*(3-2*a)}const se={UPRIGHT:"upright",NORMAL:"normal",BLEND:"blend"},ie={EXCLUDE:"exclude",SHORELINE:"shoreline",SHALLOW:"shallow"};function Ta(r,e){const t=e.shoreDistance;if(r.waterRule===ie.SHORELINE){const n=r.shoreMin??.2,o=r.shoreMax??6;return W(n-1.2,n+.4,t)*(1-W(o,o+2,t))}if(r.waterRule===ie.SHALLOW)return t>-(r.shallowDepth??1.5)?1:0;const a=r.waterClearance??1.5;return t>a?1:W(a-1,a,t)}function _a(r,e){const[t,a]=r.slopeRange??[0,1];return W(t-.06,t+.04,e.slope)*(1-W(a-.05,a+.08,e.slope))}function Ra(r,e){if(!r.heightRange)return 1;const[t,a]=r.heightRange;let n=1;return t!=null&&(n*=W(t-8,t+8,e.height)),a!=null&&(n*=1-W(a-8,a+8,e.height)),n}function _r(r,e){if((e.excludeProps??0)>.45||e.water)return 0;const t=Ta(r,e),a=_a(r,e),n=Ra(r,e);if(t<=0||a<=0||n<=0)return 0;const o=r.biomeScore?I(r.biomeScore(e)):1;return I(t*a*n*o*(r.density??1))}const Be=[{id:"grass",render:"grass",cellSize:8,density:.92,densityParam:"propsGrassDensity",scaleParam:"propsGrass",waterRule:ie.EXCLUDE,waterClearance:1.2,slopeRange:[0,.34],scaleRange:[.25,.75],alignMode:se.BLEND,alignAmount:.45,rootDepth:.05,biomeScore:r=>{const e=r.biomeWeights,t=Math.max(e.desert,e.canyon),a=I(1-Math.max(t,e.mountains*.55));return(1-t*.9)*(.18+r.moisture*.72+a*.34+e.wetland*.2)}},{id:"flower",render:"flower",cellSize:13,density:.34,densityParam:"propsFlowers",waterRule:ie.EXCLUDE,waterClearance:1.8,slopeRange:[0,.22],scaleRange:[.25,.9],alignMode:se.UPRIGHT,alignAmount:0,rootDepth:.04,biomeScore:r=>(1-r.biomeWeights.desert)*(1-r.biomeWeights.canyon)*(1-r.biomeWeights.mountains*.75)*W(.3,.78,r.moisture)},{id:"rock",render:"rock",cellSize:25,density:.34,densityParam:"propsRocks",scaleParam:"propsRockScale",waterRule:ie.EXCLUDE,waterClearance:.8,slopeRange:[.015,.68],scaleRange:[.4,2.05],alignMode:se.BLEND,alignAmount:.78,rootDepthRatio:.24,biomeScore:r=>.06+r.biomeWeights.desert*.78+r.biomeWeights.canyon*.92+r.biomeWeights.mountains*.72+I(r.slope*1.8)*.42-r.biomeWeights.wetland*.28-r.moisture*.12},{id:"broadleaf",render:"broadleaf",cellSize:20,density:.29,densityParam:"propsTreeDensity",scaleParam:"propsTreeScale",waterRule:ie.EXCLUDE,waterClearance:3.5,slopeRange:[0,.27],scaleRange:[8,18],alignMode:se.UPRIGHT,alignAmount:0,rootDepthRatio:.025,biomeScore:r=>{const e=r.biomeWeights,t=W(.26,.54,r.temperature)*(1-W(.82,.98,r.temperature));return I(1-Math.max(e.desert,e.canyon,e.mountains*.72))*t*W(.34,.78,r.moisture)*(1-e.wetland*.35)}},{id:"conifer",render:"conifer",cellSize:22,density:.3,densityParam:"propsTreeDensity",scaleParam:"propsTreeScale",waterRule:ie.EXCLUDE,waterClearance:3,slopeRange:[0,.34],scaleRange:[10,24],alignMode:se.UPRIGHT,alignAmount:0,rootDepthRatio:.02,biomeScore:r=>{const e=r.biomeWeights,t=1-W(.55,.82,r.temperature);return(1-Math.max(e.desert,e.canyon)*.92)*t*(.2+r.moisture*.62+e.mountains*.48)*(1-e.wetland*.55)}}];function Z(r,e,t){return[r[0]+(e[0]-r[0])*t,r[1]+(e[1]-r[1])*t,r[2]+(e[2]-r[2])*t]}function Rr(r){const e=r.biomeWeights,t=Math.max(e.desert,e.canyon);let a=Z([.82,1.02,.72],[1.2,1.03,.62],I(1-r.moisture));a=Z(a,[1.42,1.02,.55],t);const n=I(1-W(.18,.42,r.temperature));return Z(a,[1.05,1.15,1.1],n*.7)}function kr(r){const e=r.biomeWeights,t=I(1-W(.18,.42,r.temperature)),a=I((r.height||0)/Math.max(r.heightScale||560,1));let n=Z([.62,.59,.53],[.82,.79,.71],I(a+r.slope*.45));return n=Z(n,[.82,.52,.3],I(e.canyon*.9)),n=Z(n,[.72,.62,.4],I(e.desert*.72)),n=Z(n,[.42,.5,.37],I(e.wetland*r.moisture*.6)),Z(n,[.86,.88,.86],t*(.45+a*.35))}function Ut(r,e=!1){const t=I(1-W(.18,.46,r.temperature)),a=I(1-r.moisture);let n=e?[.62,.83,.68]:[.78,1,.72];return n=Z(n,e?[.74,.78,.58]:[1.02,.88,.55],a*.55),Z(n,[.82,.9,.86],t*.35)}function Ar(r){const e=[[1,.92,.68],[1,.58,.62],[.68,.72,1],[.94,.7,.96]];return e[Math.min(e.length-1,Math.floor(I(r)*e.length))]}function st(r){return r<0?0:r>1?1:r}function We(r,e,t){return r<e?e:r>t?t:r}function E(r,e,t=0){let a=Math.imul(r|0,374761393)^Math.imul(e|0,668265263)^Math.imul(t|0,1442695041);return a=a^a>>>13|0,((Math.imul(a,1274126177)^a)>>>0)/4294967295}function jt(r,e,t,a=0){const o=Math.floor(r/96),s=Math.floor(e/96),l=r/96-o,i=e/96-s,c=l*l*(3-2*l),u=i*i*(3-2*i),d=E(o+a,s-a,t),h=E(o+1+a,s-a,t),f=E(o+a,s+1-a,t),p=E(o+1+a,s+1-a,t),g=d+(h-d)*c,m=f+(p-f)*c;return g+(m-g)*u}const Vt=new Map;function Lr(r,e){if(!(e>0)||r.id!=="broadleaf"&&r.id!=="conifer"||!r.slopeRange)return r;let t=Vt.get(r);t||Vt.set(r,t=new Map);let a=t.get(e);return a||(a={...r,slopeRange:[r.slopeRange[0],r.slopeRange[1]*(1+e*.9)]},t.size>64&&t.clear(),t.set(e,a)),a}function Cr(r,e,t){const a=Lr(r,We(e.propsForest??0,0,1)),n=We(e.propsDensity??.65,0,2);let o=We(e[a.densityParam]??1,0,2);const s=t.mask;let l=0;a.id==="grass"&&s&&(l=(s.grass||0)+(s.mixed||0)*.55),a.id==="flower"&&s&&(l=(s.flowers||0)+(s.mixed||0)*.45),a.id==="rock"&&s&&(l=s.rocks||0),(a.id==="broadleaf"||a.id==="conifer")&&s&&(l=s.trees||0),o+=l;const i=n*o*_r(a,t),c=(t.excludeProps??0)>.45||t.water?0:Ta(a,t)*_a(a,t)*Ra(a,t);return st(i+n*l*c*1.15)}function $t(r,e,t,{roll:a,macro:n=.5}={}){const o=Cr(r,t,e);if(o<=0)return!1;const s=We(t.propsForest??0,0,1),l=r.id==="rock"?.35+n*.9:r.id==="broadleaf"||r.id==="conifer"?st((n-.2*(1-s))*(1.35+s*1.4)):.42+n*.72,i=r.id==="broadleaf"||r.id==="conifer"?1+s*1.2:1;return(a??0)<st(o*l*i)}function Er(){const r=new J(1,.35).normalize();return{uTime:{value:0},uWindDir:{value:r},uWindStrength:{value:.22},uWindSpeed:{value:1.6},uGustScale:{value:.012},uGustIntensity:{value:.45}}}const Pr=`
{
  #ifdef USE_INSTANCING
    vec2 iw = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
  #else
    vec2 iw = vec2(0.0);
  #endif
  float phase = dot(iw, vec2(1.0)) * uGustScale * 6.2831;
  float sway = sin(uTime * uWindSpeed + phase);
  float gust = sin(uTime * uWindSpeed * 0.37 + phase * 0.5) * uGustIntensity;
  float bend = pow(clamp(aBend, 0.0, 1.0), 1.5);
  float amt = (sway + gust) * uWindStrength * uWindStrengthMul * bend;
  transformed.x += uWindDir.x * amt;
  transformed.z += uWindDir.y * amt;
}
`,ce=(r,e,t)=>{const a=Math.min(1,Math.max(0,(t-r)/(e-r)));return a*a*(3-2*a)},Dr=r=>r<=.04045?r/12.92:((r+.055)/1.055)**2.4,ka=r=>[0,2,4].map(e=>Dr(parseInt(r.slice(e,e+2),16)/255)),Aa=ka("6b5440"),Kt=ka("5f8a3c");class Ce{constructor(){this.position=[],this.normal=[],this.color=[],this.tintMix=[],this.bend=[]}add(e,{color:t=[1,1,1],tintMix:a=1,shade:n=null,bend:o=null}){const s=e.index?e.toNonIndexed():e;s.getAttribute("normal")||s.computeVertexNormals();const l=s.getAttribute("position"),i=s.getAttribute("normal");for(let c=0;c<l.count;c++){const u=l.getX(c),d=l.getY(c),h=l.getZ(c);this.position.push(u,d,h),this.normal.push(i.getX(c),i.getY(c),i.getZ(c));const f=n?n(u,d,h):1;this.color.push(t[0]*f,t[1]*f,t[2]*f),this.tintMix.push(a),this.bend.push(o?o(u,d,h):0)}s!==e&&s.dispose(),e.dispose()}triangle(e,t,a,n,{color:o,tintMix:s=1,bends:l}){for(const[i,c]of[e,t,a].entries()){this.position.push(c[0],c[1],c[2]),this.normal.push(n[0],n[1],n[2]);const u=o[i]??o;this.color.push(u[0],u[1],u[2]),this.tintMix.push(s),this.bend.push(l[i])}}finish(e,{normalizeHeight:t=null}={}){if(t){let n=0;for(let s=1;s<this.position.length;s+=3)n=Math.max(n,this.position[s]);const o=n>0?t/n:1;for(let s=0;s<this.position.length;s++)this.position[s]*=o}const a=new Ge;return a.name=e,a.setAttribute("position",new $(this.position,3)),a.setAttribute("normal",new $(this.normal,3)),a.setAttribute("color",new $(this.color,3)),a.setAttribute("aTintMix",new $(this.tintMix,1)),a.setAttribute("aBend",new $(this.bend,1)),a.computeBoundingSphere(),a}}function ne(r,e,t,a,n,o,s){const l=new gt(1,s),i=l.getAttribute("position");for(let c=0;c<i.count;c++){const u=i.getX(c),d=i.getY(c),h=i.getZ(c),f=1+.11*Math.sin(u*4.3+h*3.1+o)+.08*Math.cos(d*5.7-u*2.3+o*1.7)+.05*Math.sin(h*7.9+d*3.3-o);i.setXYZ(c,e+u*r*f,t+d*r*f*n,a+h*r*f)}return l.computeVertexNormals(),l}function La(r,e,t,a){const n=new da(t,e,r,a,1,!0);return n.translate(0,r/2,0),n}function it({far:r=!1}={}){const e=new Ce,t=0;e.add(La(.62,.085,.05,r?5:7),{color:Aa,tintMix:0,bend:(o,s)=>s*.15});const a=r?[ne(.48,0,.96,0,.88,0,1),ne(.34,.22,.86,.12,.9,1.3,t),ne(.32,-.2,.9,-.15,.9,2.6,t)]:[ne(.44,0,.98,0,.88,0,1),ne(.31,.3,.86,.06,.9,1.3,0),ne(.29,-.17,.84,.27,.9,2.6,0),ne(.3,-.13,.88,-.29,.9,3.9,0),ne(.27,.05,1.3,-.02,.92,5.2,1)],n=[1,.9,1.04,.94,1.08];for(const[o,s]of a.entries()){const l=n[o%n.length];e.add(s,{tintMix:1,shade:(i,c,u)=>{const d=.62+.38*ce(.55,1.35,c),h=Math.hypot(i,c-.98,u);return l*d*(.82+.18*ce(.15,.55,h))},bend:(i,c)=>.25+.75*ce(.5,1.5,c)})}return e.finish(r?"prop-broadleaf-far":"prop-broadleaf",{normalizeHeight:1})}function lt({far:r=!1}={}){const e=new Ce;e.add(La(.3,.06,.035,r?5:7),{color:Aa,tintMix:0,bend:(s,l)=>l*.1});const t=r?4:6,a=r?8:10,n=Mt(r?41:17);for(let s=0;s<t;s++){const l=s/(t-1),i=(.44-.3*l)*(.94+n()*.12),c=.4-.12*l,u=.16+l*.8,d=new kt(i,c,a,r?1:2,!0),h=d.getAttribute("position");for(let p=0;p<h.count;p++){const g=h.getX(p),m=h.getY(p),b=h.getZ(p);if(Math.hypot(g,b)<1e-5)continue;const S=Math.atan2(b,g),x=m<-c*.49?1:0,M=!x&&m<c*.4?1:0,w=Math.round((S+Math.PI)/(Math.PI*2)*a)%2===0,A=x?w?1.3:.8:M?1.1:1,T=1+.07*Math.sin(S*3+s*1.9),R=x?w?-.07:.035:0;h.setXYZ(p,g*A*T,m+R,b*A*T)}d.rotateY(s*2.39996),d.computeVertexNormals(),d.translate(0,u+c*.5,0);const f=.9+.1*l;e.add(d,{tintMix:1,shade:(p,g,m)=>f*(.6+.4*ce(u,u+c*.8,g))*(.93+.07*ce(.05,.35,Math.hypot(p,m))),bend:(p,g)=>.2+.8*ce(.3,1.3,g)})}const o=new kt(.035,.16,r?3:4,1,!0);return o.translate(0,1.32,0),e.add(o,{tintMix:1,shade:()=>1,bend:()=>1}),e.finish(r?"prop-conifer-far":"prop-conifer",{normalizeHeight:1})}function ct({far:r=!1}={}){const e=new Ce,t=new gt(1,r?0:1),a=t.getAttribute("position");for(let o=0;o<a.count;o++){const s=a.getX(o),l=a.getY(o),i=a.getZ(o),c=.82+.16*Math.sin(s*3.1+i*2.3)+.1*Math.cos(l*4.2-s*1.7);a.setXYZ(o,s*c,Math.max(-.3,l*.7*c)+.3,i*c*.92)}const n=t.index?t.toNonIndexed():t;return n!==t&&t.dispose(),n.computeVertexNormals(),e.add(n,{tintMix:1,shade:(o,s,l)=>(.72+.28*ce(0,.85,s))*(.9+.1*Math.sin(o*9.1+l*6.3))}),e.finish(r?"prop-rock-far":"prop-rock")}function Mt(r){let e=r>>>0;return()=>(e=Math.imul(e^e>>>15,739982445)+2654435769>>>0,((e^e>>>13)>>>0)/4294967296)}function Ca(r,e,{seed:t,height:a=1,spread:n=.42,width:o=.07,tintMix:s=1,color:l=null,lean:i=.35}){const c=Mt(t);for(let u=0;u<e;u++){const d=c()*Math.PI*2,h=Math.sqrt(c())*n,f=Math.cos(d)*h,p=Math.sin(d)*h,g=a*(.55+c()*.45),m=c()*Math.PI*2,b=d+(c()-.5)*.8,y=Math.cos(b)*i*g,S=Math.sin(b)*i*g,x=o*(.7+c()*.6),M=Math.cos(m)*x,v=Math.sin(m)*x,w=[f+y,g,p+S],A=-Math.sin(m)*.45,T=Math.cos(m)*.45,R=Math.hypot(A,1,T),P=[A/R,1/R,T/R],L=l?l.map(q=>q*.55):[.55,.55,.55],F=l?l.map(q=>q*1.05):[1.05,1.05,1.05];r.triangle([f-M,0,p-v],[f+M,0,p+v],w,P,{color:[L,L,F],tintMix:s,bends:[0,0,1]})}}function ut({far:r=!1}={}){const e=new Ce;return Ca(e,r?7:14,{seed:r?7:11,height:1,spread:.45,width:r?.1:.07}),e.finish(r?"prop-grass-far":"prop-grass")}function Ea(){const r=new Ce;Ca(r,8,{seed:23,height:.7,spread:.32,width:.05,tintMix:0,color:Kt});const e=Mt(91);for(let t=0;t<5;t++){const a=e()*Math.PI*2,n=Math.sqrt(e())*.3,o=.62+e()*.38,s=new gt(.085+e()*.04,0);s.scale(1,.6,1),s.translate(Math.cos(a)*n,o,Math.sin(a)*n);const l=s.index?s.toNonIndexed():s;l!==s&&s.dispose(),l.computeVertexNormals(),r.add(l,{tintMix:1,shade:()=>1,bend:()=>1});const i=new da(.008,.012,o,3,1,!0);i.translate(Math.cos(a)*n,o/2,Math.sin(a)*n),r.add(i,{color:Kt,tintMix:0,bend:(c,u)=>u/o})}return r.finish("prop-flowers")}const Fr=`
attribute float aBend;
attribute float aTintMix;
uniform float uTime;
uniform vec2  uWindDir;
uniform float uWindStrength;
uniform float uWindSpeed;
uniform float uGustScale;
uniform float uGustIntensity;
uniform float uWindStrengthMul;
// Mini diorama live ground: instances are placed relative to the ground and
// stand on the live terrain height under their root (light map B), so they
// follow every relief edit in the frame it is drawn
uniform sampler2D uMiniLightTex;
uniform float uMiniHalf;
uniform float uMiniGroundShift;
uniform float uMiniTerrainBevel;
uniform float uMiniBevelRounded;
uniform float uMiniHexagon;
uniform float uBoardHalf;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vAlbedo;
varying float vTinted;

void main() {
  vec3 transformed = position;
${Pr}
  vec4 local = vec4(transformed, 1.0);
  mat3 normalBasis = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    normalBasis = normalBasis * mat3(instanceMatrix);
  #endif
  vec4 wp = modelMatrix * local;
  #ifdef USE_INSTANCING
    if (uMiniGroundShift > 0.5) {
      vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vec2 groundUv = clamp(root.xz / (uMiniHalf * 2.0) + 0.5, 0.0, 1.0);
      wp.y += textureLod(uMiniLightTex, groundUv, 0.0).b;
    }
  #endif
  vWorldPos = wp.xyz;
  vNormalW = normalize(normalBasis * normal);
  vec3 tint = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    // instance tints are display-space albedo
    tint = pow(max(instanceColor, vec3(0.0)), vec3(2.2));
  #endif
  vec3 base = vec3(1.0);
  #ifdef USE_COLOR
    base = color;
  #endif
  vAlbedo = base * mix(vec3(1.0), tint, aTintMix);
  vTinted = aTintMix;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #ifdef USE_INSTANCING
    vec3 miniRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec2 corner = max(abs(miniRoot.xz) - (uBoardHalf - uMiniTerrainBevel), 0.0);
    bool outsideMini = uMiniBevelRounded > 0.5 ? length(corner) > uMiniTerrainBevel
      : abs(miniRoot.x) + abs(miniRoot.z) > 2.0 * uBoardHalf - uMiniTerrainBevel;
    if (uMiniHexagon > 0.5) {
      vec2 q = abs(miniRoot.xz);
      outsideMini = max(q.x, dot(q, vec2(0.5, 0.866025404))) > uBoardHalf * 0.866025404;
    }
    if ((uMiniTerrainBevel > 0.0 || uMiniHexagon > 0.5) && outsideMini) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  #endif
}
`,Br=`
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uTerrainSunCol;
uniform float uTerrainSunIntensity;
uniform vec3 uTerrainSkyAmb;
uniform vec3 uTerrainBounce;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFoliage;          // 1 = leaves (wrap + back light), 0 = rock
uniform sampler2D uMiniLightTex; // optional Mini diorama sun visibility / AO
uniform float uMiniLightEnabled;
uniform float uMiniHalf;
uniform vec3 uPropFadeCenter;
uniform vec4 uPropFadeRanges;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vAlbedo;
varying float vTinted;

float propDither(vec2 p) {
  return fract(52.9829189 * fract(dot(floor(p), vec2(0.06711056, 0.00583715))));
}

void main() {
  float propDistance = distance(vWorldPos, uPropFadeCenter);
  float fadeIn = uPropFadeRanges.y <= 0.0 ? 1.0 : smoothstep(uPropFadeRanges.x, uPropFadeRanges.y, propDistance);
  float fadeOut = 1.0 - smoothstep(uPropFadeRanges.z, uPropFadeRanges.w, propDistance);
  if (propDither(gl_FragCoord.xy) > fadeIn * fadeOut) discard;

  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;
  vec3 l = normalize(uSunDir);
  vec3 v = normalize(cameraPosition - vWorldPos);
  vec2 light = vec2(1.0);
  if (uMiniLightEnabled > 0.5) {
    vec2 uv = vWorldPos.xz / (uMiniHalf * 2.0) + 0.5;
    light = texture2D(uMiniLightTex, clamp(uv, 0.0, 1.0)).rg;
  }
  float sunVis = mix(0.3, 1.0, light.r);
  float leaf = uFoliage * vTinted;
  float wrapAmount = mix(0.12, 0.45, leaf);
  float diffuse = clamp((dot(n, l) + wrapAmount) / (1.0 + wrapAmount), 0.0, 1.0);
  diffuse *= diffuse;
  vec3 sunCol = uTerrainSunCol * uTerrainSunIntensity * sunVis;
  // same split as the terrain: sun + hemispheric sky + ground bounce
  vec3 sky = uTerrainSkyAmb * 0.5 * (n.y * 0.5 + 0.5);
  vec3 bounce = uTerrainBounce * 0.25 * (1.0 - n.y * 0.5);
  vec3 col = vAlbedo * (sunCol * diffuse + (sky + bounce) * 1.25 * mix(0.7, 1.0, light.g));
  // light through thin leaves at the silhouette
  float back = pow(clamp(dot(-l, v), 0.0, 1.0), 4.0) * pow(1.0 - abs(dot(n, v)), 2.0) * leaf;
  col += vAlbedo * vec3(0.9, 1.0, 0.6) * back * 0.35 * sunVis;
  // a faint sheen on stone
  vec3 h = normalize(l + v);
  col += vec3(0.9) * pow(max(dot(n, h), 0.0), 40.0) * 0.04 * (1.0 - uFoliage) * sunVis;

  float dist = length(cameraPosition - vWorldPos);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(pow(max(col, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
}
`,Ir=()=>({uSunDir:{value:new C(.45,.8,.35).normalize()},uTerrainSunCol:{value:new C(1,.95,.86)},uTerrainSunIntensity:{value:1.1},uTerrainSkyAmb:{value:new C(.62,.7,.82)},uTerrainBounce:{value:new C(.34,.3,.24)},uFogColor:{value:new N(13620956)},uFogDensity:{value:0}});function Pa({shared:r=null,wind:e=null,windStrengthMul:t=1,foliage:a=!0,name:n="prop-lit",miniLight:o=null}={}){const s=Ir(),l=u=>r?.[u]??s[u],i={center:{value:new C},ranges:{value:new ua(0,0,1e6,1000001)},groundShift:{value:0}},c=new pt({name:n,uniforms:{uSunDir:l("uSunDir"),uTerrainSunCol:l("uTerrainSunCol"),uTerrainSunIntensity:l("uTerrainSunIntensity"),uTerrainSkyAmb:l("uTerrainSkyAmb"),uTerrainBounce:l("uTerrainBounce"),uFogColor:l("uFogColor"),uFogDensity:l("uFogDensity"),uFoliage:{value:a?1:0},uMiniLightTex:o?.tex??{value:null},uMiniLightEnabled:o?.enabled??{value:0},uMiniHalf:o?.half??{value:512},uMiniGroundShift:i.groundShift,uMiniTerrainBevel:r?.uMiniTerrainBevel??{value:0},uMiniBevelRounded:r?.uMiniBevelRounded??{value:0},uMiniHexagon:r?.uMiniHexagon??{value:0},uBoardHalf:r?.uBoardHalf??{value:512},uPropFadeCenter:i.center,uPropFadeRanges:i.ranges,uTime:e?.uTime??{value:0},uWindDir:e?.uWindDir??{value:new J(1,0)},uWindStrength:e?.uWindStrength??{value:0},uWindSpeed:e?.uWindSpeed??{value:1},uGustScale:e?.uGustScale??{value:.01},uGustIntensity:e?.uGustIntensity??{value:0},uWindStrengthMul:{value:t}},vertexShader:Fr,fragmentShader:Br,vertexColors:!0,side:Le});return c.userData.propFadeUniforms=i,c}function zr(r){const e=new Map,t=new Map,a=r.clone();return Da(r,a,function(n,o){e.set(o,n),t.set(n,o)}),a.traverse(function(n){if(!n.isSkinnedMesh)return;const o=n,s=e.get(n),l=s.skeleton.bones;o.skeleton=s.skeleton.clone(),o.bindMatrix.copy(s.bindMatrix),o.skeleton.bones=l.map(function(i){return t.get(i)}),o.bind(o.skeleton,o.bindMatrix)}),a}function Da(r,e,t){t(r,e);for(let a=0;a<r.children.length;a++)Da(r.children[a],e.children[a],t)}class Nr extends ha{constructor(e){super(e),this.dracoLoader=null,this.ktx2Loader=null,this.meshoptDecoder=null,this.pluginCallbacks=[],this.register(function(t){return new Ur(t)}),this.register(function(t){return new jr(t)}),this.register(function(t){return new Jr(t)}),this.register(function(t){return new eo(t)}),this.register(function(t){return new to(t)}),this.register(function(t){return new $r(t)}),this.register(function(t){return new Kr(t)}),this.register(function(t){return new qr(t)}),this.register(function(t){return new Xr(t)}),this.register(function(t){return new Hr(t)}),this.register(function(t){return new Qr(t)}),this.register(function(t){return new Vr(t)}),this.register(function(t){return new Yr(t)}),this.register(function(t){return new Zr(t)}),this.register(function(t){return new Or(t)}),this.register(function(t){return new qt(t,k.EXT_MESHOPT_COMPRESSION)}),this.register(function(t){return new qt(t,k.KHR_MESHOPT_COMPRESSION)}),this.register(function(t){return new ao(t)})}load(e,t,a,n){const o=this;let s;if(this.resourcePath!=="")s=this.resourcePath;else if(this.path!==""){const c=_e.extractUrlBase(e);s=_e.resolveURL(c,this.path)}else s=_e.extractUrlBase(e);this.manager.itemStart(e);const l=function(c){n?n(c):console.error(c),o.manager.itemError(e),o.manager.itemEnd(e)},i=new bt(this.manager);i.setPath(this.path),i.setResponseType("arraybuffer"),i.setRequestHeader(this.requestHeader),i.setWithCredentials(this.withCredentials),i.load(e,function(c){try{o.parse(c,s,function(u){t(u),o.manager.itemEnd(e)},l)}catch(u){l(u)}},a,l)}setDRACOLoader(e){return this.dracoLoader=e,this}setKTX2Loader(e){return this.ktx2Loader=e,this}setMeshoptDecoder(e){return this.meshoptDecoder=e,this}register(e){return this.pluginCallbacks.indexOf(e)===-1&&this.pluginCallbacks.push(e),this}unregister(e){return this.pluginCallbacks.indexOf(e)!==-1&&this.pluginCallbacks.splice(this.pluginCallbacks.indexOf(e),1),this}parse(e,t,a,n){let o;const s={},l={},i=new TextDecoder;if(typeof e=="string")o=JSON.parse(e);else if(e instanceof ArrayBuffer)if(i.decode(new Uint8Array(e,0,4))===Fa){try{s[k.KHR_BINARY_GLTF]=new no(e)}catch(d){n&&n(d);return}o=JSON.parse(s[k.KHR_BINARY_GLTF].content)}else o=JSON.parse(i.decode(e));else o=e;if(o.asset===void 0||o.asset.version[0]<2){n&&n(new Error("THREE.GLTFLoader: Unsupported asset. glTF versions >=2.0 are supported."));return}const c=new bo(o,{path:t||this.resourcePath||"",crossOrigin:this.crossOrigin,requestHeader:this.requestHeader,manager:this.manager,ktx2Loader:this.ktx2Loader,meshoptDecoder:this.meshoptDecoder});c.fileLoader.setRequestHeader(this.requestHeader);for(let u=0;u<this.pluginCallbacks.length;u++){const d=this.pluginCallbacks[u](c);d.name||console.error("THREE.GLTFLoader: Invalid plugin found: missing name"),l[d.name]=d,s[d.name]=!0}if(o.extensionsUsed)for(let u=0;u<o.extensionsUsed.length;++u){const d=o.extensionsUsed[u],h=o.extensionsRequired||[];switch(d){case k.KHR_MATERIALS_UNLIT:s[d]=new Gr;break;case k.KHR_DRACO_MESH_COMPRESSION:s[d]=new ro(o,this.dracoLoader);break;case k.KHR_TEXTURE_TRANSFORM:s[d]=new oo;break;case k.KHR_MESH_QUANTIZATION:s[d]=new so;break;default:h.indexOf(d)>=0&&l[d]===void 0&&console.warn('THREE.GLTFLoader: Unknown extension "'+d+'".')}}c.setExtensions(s),c.setPlugins(l),c.parse(a,n)}parseAsync(e,t){const a=this;return new Promise(function(n,o){a.parse(e,t,n,o)})}}function Wr(){let r={};return{get:function(e){return r[e]},add:function(e,t){r[e]=t},remove:function(e){delete r[e]},removeAll:function(){r={}}}}function D(r,e,t){const a=r.json.materials[e];return a.extensions&&a.extensions[t]?a.extensions[t]:null}const k={KHR_BINARY_GLTF:"KHR_binary_glTF",KHR_DRACO_MESH_COMPRESSION:"KHR_draco_mesh_compression",KHR_LIGHTS_PUNCTUAL:"KHR_lights_punctual",KHR_MATERIALS_CLEARCOAT:"KHR_materials_clearcoat",KHR_MATERIALS_DISPERSION:"KHR_materials_dispersion",KHR_MATERIALS_IOR:"KHR_materials_ior",KHR_MATERIALS_SHEEN:"KHR_materials_sheen",KHR_MATERIALS_SPECULAR:"KHR_materials_specular",KHR_MATERIALS_TRANSMISSION:"KHR_materials_transmission",KHR_MATERIALS_IRIDESCENCE:"KHR_materials_iridescence",KHR_MATERIALS_ANISOTROPY:"KHR_materials_anisotropy",KHR_MATERIALS_UNLIT:"KHR_materials_unlit",KHR_MATERIALS_VOLUME:"KHR_materials_volume",KHR_TEXTURE_BASISU:"KHR_texture_basisu",KHR_TEXTURE_TRANSFORM:"KHR_texture_transform",KHR_MESH_QUANTIZATION:"KHR_mesh_quantization",KHR_MATERIALS_EMISSIVE_STRENGTH:"KHR_materials_emissive_strength",EXT_MATERIALS_BUMP:"EXT_materials_bump",EXT_TEXTURE_WEBP:"EXT_texture_webp",EXT_TEXTURE_AVIF:"EXT_texture_avif",EXT_MESHOPT_COMPRESSION:"EXT_meshopt_compression",KHR_MESHOPT_COMPRESSION:"KHR_meshopt_compression",EXT_MESH_GPU_INSTANCING:"EXT_mesh_gpu_instancing"};class Or{constructor(e){this.parser=e,this.name=k.KHR_LIGHTS_PUNCTUAL,this.cache={refs:{},uses:{}}}_markDefs(){const e=this.parser,t=this.parser.json.nodes||[];for(let a=0,n=t.length;a<n;a++){const o=t[a];o.extensions&&o.extensions[this.name]&&o.extensions[this.name].light!==void 0&&e._addNodeRef(this.cache,o.extensions[this.name].light)}}_loadLight(e){const t=this.parser,a="light:"+e;let n=t.cache.get(a);if(n)return n;const o=t.json,i=((o.extensions&&o.extensions[this.name]||{}).lights||[])[e];let c;const u=new N(16777215);i.color!==void 0&&u.setRGB(i.color[0],i.color[1],i.color[2],ee);const d=i.range!==void 0?i.range:0;switch(i.type){case"directional":c=new cn(u),c.target.position.set(0,0,-1),c.add(c.target);break;case"point":c=new ln(u),c.distance=d;break;case"spot":c=new sn(u),c.distance=d,i.spot=i.spot||{},i.spot.innerConeAngle=i.spot.innerConeAngle!==void 0?i.spot.innerConeAngle:0,i.spot.outerConeAngle=i.spot.outerConeAngle!==void 0?i.spot.outerConeAngle:Math.PI/4,c.angle=i.spot.outerConeAngle,c.penumbra=1-i.spot.innerConeAngle/i.spot.outerConeAngle,c.target.position.set(0,0,-1),c.add(c.target);break;default:throw new Error("THREE.GLTFLoader: Unexpected light type: "+i.type)}return c.position.set(0,0,0),Q(c,i),i.intensity!==void 0&&(c.intensity=i.intensity),c.name=t.createUniqueName(i.name||"light_"+e),n=Promise.resolve(c),t.cache.add(a,n),n}getDependency(e,t){if(e==="light")return this._loadLight(t)}createNodeAttachment(e){const t=this,a=this.parser,o=a.json.nodes[e],l=(o.extensions&&o.extensions[this.name]||{}).light;return l===void 0?null:this._loadLight(l).then(function(i){return a._getNodeRef(t.cache,l,i)})}}class Gr{constructor(){this.name=k.KHR_MATERIALS_UNLIT}getMaterialType(){return Me}extendParams(e,t,a){const n=[];e.color=new N(1,1,1),e.opacity=1;const o=t.pbrMetallicRoughness;if(o){if(Array.isArray(o.baseColorFactor)){const s=o.baseColorFactor;e.color.setRGB(s[0],s[1],s[2],ee),e.opacity=s[3]}o.baseColorTexture!==void 0&&n.push(a.assignTexture(e,"map",o.baseColorTexture,be))}return Promise.all(n)}}class Hr{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_EMISSIVE_STRENGTH}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);return a===null||a.emissiveStrength!==void 0&&(t.emissiveIntensity=a.emissiveStrength),Promise.resolve()}}class Ur{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_CLEARCOAT}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);if(a===null)return Promise.resolve();const n=[];if(a.clearcoatFactor!==void 0&&(t.clearcoat=a.clearcoatFactor),a.clearcoatTexture!==void 0&&n.push(this.parser.assignTexture(t,"clearcoatMap",a.clearcoatTexture)),a.clearcoatRoughnessFactor!==void 0&&(t.clearcoatRoughness=a.clearcoatRoughnessFactor),a.clearcoatRoughnessTexture!==void 0&&n.push(this.parser.assignTexture(t,"clearcoatRoughnessMap",a.clearcoatRoughnessTexture)),a.clearcoatNormalTexture!==void 0&&(n.push(this.parser.assignTexture(t,"clearcoatNormalMap",a.clearcoatNormalTexture)),a.clearcoatNormalTexture.scale!==void 0)){const o=a.clearcoatNormalTexture.scale;t.clearcoatNormalScale=new J(o,o)}return Promise.all(n)}}class jr{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_DISPERSION}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);return a===null||(t.dispersion=a.dispersion!==void 0?a.dispersion:0),Promise.resolve()}}class Vr{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_IRIDESCENCE}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);if(a===null)return Promise.resolve();const n=[];return a.iridescenceFactor!==void 0&&(t.iridescence=a.iridescenceFactor),a.iridescenceTexture!==void 0&&n.push(this.parser.assignTexture(t,"iridescenceMap",a.iridescenceTexture)),a.iridescenceIor!==void 0&&(t.iridescenceIOR=a.iridescenceIor),t.iridescenceThicknessRange===void 0&&(t.iridescenceThicknessRange=[100,400]),a.iridescenceThicknessMinimum!==void 0&&(t.iridescenceThicknessRange[0]=a.iridescenceThicknessMinimum),a.iridescenceThicknessMaximum!==void 0&&(t.iridescenceThicknessRange[1]=a.iridescenceThicknessMaximum),a.iridescenceThicknessTexture!==void 0&&n.push(this.parser.assignTexture(t,"iridescenceThicknessMap",a.iridescenceThicknessTexture)),Promise.all(n)}}class $r{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_SHEEN}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);if(a===null)return Promise.resolve();const n=[];if(t.sheenColor=new N(0,0,0),t.sheenRoughness=0,t.sheen=1,a.sheenColorFactor!==void 0){const o=a.sheenColorFactor;t.sheenColor.setRGB(o[0],o[1],o[2],ee)}return a.sheenRoughnessFactor!==void 0&&(t.sheenRoughness=a.sheenRoughnessFactor),a.sheenColorTexture!==void 0&&n.push(this.parser.assignTexture(t,"sheenColorMap",a.sheenColorTexture,be)),a.sheenRoughnessTexture!==void 0&&n.push(this.parser.assignTexture(t,"sheenRoughnessMap",a.sheenRoughnessTexture)),Promise.all(n)}}class Kr{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_TRANSMISSION}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);if(a===null)return Promise.resolve();const n=[];return a.transmissionFactor!==void 0&&(t.transmission=a.transmissionFactor),a.transmissionTexture!==void 0&&n.push(this.parser.assignTexture(t,"transmissionMap",a.transmissionTexture)),Promise.all(n)}}class qr{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_VOLUME}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);if(a===null)return Promise.resolve();const n=[];t.thickness=a.thicknessFactor!==void 0?a.thicknessFactor:0,a.thicknessTexture!==void 0&&n.push(this.parser.assignTexture(t,"thicknessMap",a.thicknessTexture)),t.attenuationDistance=a.attenuationDistance||1/0;const o=a.attenuationColor||[1,1,1];return t.attenuationColor=new N().setRGB(o[0],o[1],o[2],ee),Promise.all(n)}}class Xr{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_IOR}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);return a===null||(t.ior=a.ior!==void 0?a.ior:1.5,t.ior===0&&(t.ior=1e3)),Promise.resolve()}}class Qr{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_SPECULAR}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);if(a===null)return Promise.resolve();const n=[];t.specularIntensity=a.specularFactor!==void 0?a.specularFactor:1,a.specularTexture!==void 0&&n.push(this.parser.assignTexture(t,"specularIntensityMap",a.specularTexture));const o=a.specularColorFactor||[1,1,1];return t.specularColor=new N().setRGB(o[0],o[1],o[2],ee),a.specularColorTexture!==void 0&&n.push(this.parser.assignTexture(t,"specularColorMap",a.specularColorTexture,be)),Promise.all(n)}}class Zr{constructor(e){this.parser=e,this.name=k.EXT_MATERIALS_BUMP}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);if(a===null)return Promise.resolve();const n=[];return t.bumpScale=a.bumpFactor!==void 0?a.bumpFactor:1,a.bumpTexture!==void 0&&n.push(this.parser.assignTexture(t,"bumpMap",a.bumpTexture)),Promise.all(n)}}class Yr{constructor(e){this.parser=e,this.name=k.KHR_MATERIALS_ANISOTROPY}getMaterialType(e){return D(this.parser,e,this.name)!==null?Y:null}extendMaterialParams(e,t){const a=D(this.parser,e,this.name);if(a===null)return Promise.resolve();const n=[];return a.anisotropyStrength!==void 0&&(t.anisotropy=a.anisotropyStrength),a.anisotropyRotation!==void 0&&(t.anisotropyRotation=a.anisotropyRotation),a.anisotropyTexture!==void 0&&n.push(this.parser.assignTexture(t,"anisotropyMap",a.anisotropyTexture)),Promise.all(n)}}class Jr{constructor(e){this.parser=e,this.name=k.KHR_TEXTURE_BASISU}loadTexture(e){const t=this.parser,a=t.json,n=a.textures[e];if(!n.extensions||!n.extensions[this.name])return null;const o=n.extensions[this.name],s=t.options.ktx2Loader;if(!s){if(a.extensionsRequired&&a.extensionsRequired.indexOf(this.name)>=0)throw new Error("THREE.GLTFLoader: setKTX2Loader must be called before loading KTX2 textures");return null}return t.loadTextureImage(e,o.source,s)}}class eo{constructor(e){this.parser=e,this.name=k.EXT_TEXTURE_WEBP}loadTexture(e){const t=this.name,a=this.parser,n=a.json,o=n.textures[e];if(!o.extensions||!o.extensions[t])return null;const s=o.extensions[t],l=n.images[s.source];let i=a.textureLoader;if(l.uri){const c=a.options.manager.getHandler(l.uri);c!==null&&(i=c)}return a.loadTextureImage(e,s.source,i)}}class to{constructor(e){this.parser=e,this.name=k.EXT_TEXTURE_AVIF}loadTexture(e){const t=this.name,a=this.parser,n=a.json,o=n.textures[e];if(!o.extensions||!o.extensions[t])return null;const s=o.extensions[t],l=n.images[s.source];let i=a.textureLoader;if(l.uri){const c=a.options.manager.getHandler(l.uri);c!==null&&(i=c)}return a.loadTextureImage(e,s.source,i)}}class qt{constructor(e,t){this.name=t,this.parser=e}loadBufferView(e){const t=this.parser.json,a=t.bufferViews[e];if(a.extensions&&a.extensions[this.name]){const n=a.extensions[this.name],o=this.parser.getDependency("buffer",n.buffer),s=this.parser.options.meshoptDecoder;if(!s||!s.supported){if(t.extensionsRequired&&t.extensionsRequired.indexOf(this.name)>=0)throw new Error("THREE.GLTFLoader: setMeshoptDecoder must be called before loading compressed files");return null}return o.then(function(l){const i=n.byteOffset||0,c=n.byteLength||0,u=n.count,d=n.byteStride,h=new Uint8Array(l,i,c);return s.decodeGltfBufferAsync?s.decodeGltfBufferAsync(u,d,h,n.mode,n.filter).then(function(f){return f.buffer}):s.ready.then(function(){const f=new ArrayBuffer(u*d);return s.decodeGltfBuffer(new Uint8Array(f),u,d,h,n.mode,n.filter),f})})}else return null}}class ao{constructor(e){this.name=k.EXT_MESH_GPU_INSTANCING,this.parser=e}createNodeMesh(e){const t=this.parser.json,a=t.nodes[e];if(!a.extensions||!a.extensions[this.name]||a.mesh===void 0)return null;const n=t.meshes[a.mesh];for(const c of n.primitives)if(c.mode!==V.TRIANGLES&&c.mode!==V.TRIANGLE_STRIP&&c.mode!==V.TRIANGLE_FAN&&c.mode!==void 0)return null;const s=a.extensions[this.name].attributes,l=[],i={};for(const c in s)l.push(this.parser.getDependency("accessor",s[c]).then(u=>(i[c]=u,i[c])));return l.length<1?null:(l.push(this.parser.createNodeMesh(e)),Promise.all(l).then(c=>{const u=c.pop(),d=u.isGroup?u.children:[u],h=c[0].count,f=[];for(const p of d){const g=new te,m=new C,b=new me,y=new C(1,1,1),S=new vt(p.geometry,p.material,h);for(let x=0;x<h;x++)i.TRANSLATION&&m.fromBufferAttribute(i.TRANSLATION,x),i.ROTATION&&b.fromBufferAttribute(i.ROTATION,x),i.SCALE&&y.fromBufferAttribute(i.SCALE,x),S.setMatrixAt(x,g.compose(m,b,y));for(const x in i)if(x==="_COLOR_0"){const M=i[x];S.instanceColor=new un(M.array,M.itemSize,M.normalized)}else x!=="TRANSLATION"&&x!=="ROTATION"&&x!=="SCALE"&&p.geometry.setAttribute(x,i[x]);fa.prototype.copy.call(S,p),this.parser.assignFinalMaterial(S),f.push(S)}return u.isGroup?(u.clear(),u.add(...f),u):f[0]}))}}const Fa="glTF",xe=12,Xt={JSON:1313821514,BIN:5130562};class no{constructor(e){this.name=k.KHR_BINARY_GLTF,this.content=null,this.body=null;const t=new DataView(e,0,xe),a=new TextDecoder;if(this.header={magic:a.decode(new Uint8Array(e.slice(0,4))),version:t.getUint32(4,!0),length:t.getUint32(8,!0)},this.header.magic!==Fa)throw new Error("THREE.GLTFLoader: Unsupported glTF-Binary header.");if(this.header.version<2)throw new Error("THREE.GLTFLoader: Legacy binary file detected.");const n=this.header.length-xe,o=new DataView(e,xe);let s=0;for(;s<n;){const l=o.getUint32(s,!0);s+=4;const i=o.getUint32(s,!0);if(s+=4,i===Xt.JSON){const c=new Uint8Array(e,xe+s,l);this.content=a.decode(c)}else if(i===Xt.BIN){const c=xe+s;this.body=e.slice(c,c+l)}s+=l}if(this.content===null)throw new Error("THREE.GLTFLoader: JSON content not found.")}}class ro{constructor(e,t){if(!t)throw new Error("THREE.GLTFLoader: No DRACOLoader instance provided.");this.name=k.KHR_DRACO_MESH_COMPRESSION,this.json=e,this.dracoLoader=t,this.dracoLoader.preload()}decodePrimitive(e,t){const a=this.json,n=this.dracoLoader,o=e.extensions[this.name].bufferView,s=e.extensions[this.name].attributes,l={},i={},c={};for(const u in s){const d=dt[u]||u.toLowerCase();l[d]=s[u]}for(const u in e.attributes){const d=dt[u]||u.toLowerCase();if(s[u]!==void 0){const h=a.accessors[e.attributes[u]],f=ge[h.componentType];c[d]=f.name,i[d]=h.normalized===!0}}return t.getDependency("bufferView",o).then(function(u){return new Promise(function(d,h){n.decodeDracoFile(u,function(f){for(const p in f.attributes){const g=f.attributes[p],m=i[p];m!==void 0&&(g.normalized=m)}d(f)},l,c,ee,h)})})}}class oo{constructor(){this.name=k.KHR_TEXTURE_TRANSFORM}extendTexture(e,t){return(t.texCoord===void 0||t.texCoord===e.channel)&&t.offset===void 0&&t.rotation===void 0&&t.scale===void 0||(e=e.clone(),t.texCoord!==void 0&&(e.channel=t.texCoord),t.offset!==void 0&&e.offset.fromArray(t.offset),t.rotation!==void 0&&(e.rotation=t.rotation),t.scale!==void 0&&e.repeat.fromArray(t.scale),e.needsUpdate=!0),e}}class so{constructor(){this.name=k.KHR_MESH_QUANTIZATION}}class Ba extends Pn{constructor(e,t,a,n){super(e,t,a,n)}copySampleValue_(e){const t=this.resultBuffer,a=this.sampleValues,n=this.valueSize,o=e*n*3+n;for(let s=0;s!==n;s++)t[s]=a[o+s];return t}interpolate_(e,t,a,n){const o=this.resultBuffer,s=this.sampleValues,l=this.valueSize,i=l*2,c=l*3,u=n-t,d=(a-t)/u,h=d*d,f=h*d,p=e*c,g=p-c,m=-2*f+3*h,b=f-h,y=1-m,S=b-h+d;for(let x=0;x!==l;x++){const M=s[g+x+l],v=s[g+x+i]*u,w=s[p+x+l],A=s[p+x]*u;o[x]=y*M+S*v+m*w+b*A}return o}}const io=new me;class lo extends Ba{interpolate_(e,t,a,n){const o=super.interpolate_(e,t,a,n);return io.fromArray(o).normalize().toArray(o),o}}const V={POINTS:0,LINES:1,LINE_LOOP:2,LINE_STRIP:3,TRIANGLES:4,TRIANGLE_STRIP:5,TRIANGLE_FAN:6},ge={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array},Qt={9728:pa,9729:Ye,9984:gn,9985:pn,9986:mn,9987:ma},Zt={33071:vn,33648:bn,10497:Je},Ke={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16},dt={POSITION:"position",NORMAL:"normal",TANGENT:"tangent",TEXCOORD_0:"uv",TEXCOORD_1:"uv1",TEXCOORD_2:"uv2",TEXCOORD_3:"uv3",COLOR_0:"color",WEIGHTS_0:"skinWeight",JOINTS_0:"skinIndex"},re={scale:"scale",translation:"position",rotation:"quaternion",weights:"morphTargetInfluences"},co={CUBICSPLINE:void 0,LINEAR:ga,STEP:Ln},qe={OPAQUE:"OPAQUE",MASK:"MASK",BLEND:"BLEND"};function uo(r){return r.DefaultMaterial===void 0&&(r.DefaultMaterial=new yt({color:16777215,emissive:0,metalness:1,roughness:1,transparent:!1,depthTest:!0,side:En})),r.DefaultMaterial}function oe(r,e,t){for(const a in t.extensions)r[a]===void 0&&(e.userData.gltfExtensions=e.userData.gltfExtensions||{},e.userData.gltfExtensions[a]=t.extensions[a])}function Q(r,e){e.extras!==void 0&&(typeof e.extras=="object"?Object.assign(r.userData,e.extras):console.warn("THREE.GLTFLoader: Ignoring primitive type .extras, "+e.extras))}function ho(r,e,t){let a=!1,n=!1,o=!1;for(let c=0,u=e.length;c<u;c++){const d=e[c];if(d.POSITION!==void 0&&(a=!0),d.NORMAL!==void 0&&(n=!0),d.COLOR_0!==void 0&&(o=!0),a&&n&&o)break}if(!a&&!n&&!o)return Promise.resolve(r);const s=[],l=[],i=[];for(let c=0,u=e.length;c<u;c++){const d=e[c];if(a){const h=d.POSITION!==void 0?t.getDependency("accessor",d.POSITION):r.attributes.position;s.push(h)}if(n){const h=d.NORMAL!==void 0?t.getDependency("accessor",d.NORMAL):r.attributes.normal;l.push(h)}if(o){const h=d.COLOR_0!==void 0?t.getDependency("accessor",d.COLOR_0):r.attributes.color;i.push(h)}}return Promise.all([Promise.all(s),Promise.all(l),Promise.all(i)]).then(function(c){const u=c[0],d=c[1],h=c[2];return a&&(r.morphAttributes.position=u),n&&(r.morphAttributes.normal=d),o&&(r.morphAttributes.color=h),r.morphTargetsRelative=!0,r})}function fo(r,e){if(r.updateMorphTargets(),e.weights!==void 0)for(let t=0,a=e.weights.length;t<a;t++)r.morphTargetInfluences[t]=e.weights[t];if(e.extras&&Array.isArray(e.extras.targetNames)){const t=e.extras.targetNames;if(r.morphTargetInfluences.length===t.length){r.morphTargetDictionary={};for(let a=0,n=t.length;a<n;a++)r.morphTargetDictionary[t[a]]=a}else console.warn("THREE.GLTFLoader: Invalid extras.targetNames length. Ignoring names.")}}function mo(r){let e;const t=r.extensions&&r.extensions[k.KHR_DRACO_MESH_COMPRESSION];if(t?e="draco:"+t.bufferView+":"+t.indices+":"+Xe(t.attributes):e=r.indices+":"+Xe(r.attributes)+":"+r.mode,r.targets!==void 0)for(let a=0,n=r.targets.length;a<n;a++)e+=":"+Xe(r.targets[a]);return e}function Xe(r){let e="";const t=Object.keys(r).sort();for(let a=0,n=t.length;a<n;a++)e+=t[a]+":"+r[t[a]]+";";return e}function ht(r){switch(r){case Int8Array:return 1/127;case Uint8Array:return 1/255;case Int16Array:return 1/32767;case Uint16Array:return 1/65535;default:throw new Error("THREE.GLTFLoader: Unsupported normalized accessor component type.")}}function po(r){return r.search(/\.jpe?g($|\?)/i)>0||r.search(/^data\:image\/jpeg/)===0?"image/jpeg":r.search(/\.webp($|\?)/i)>0||r.search(/^data\:image\/webp/)===0?"image/webp":r.search(/\.ktx2($|\?)/i)>0||r.search(/^data\:image\/ktx2/)===0?"image/ktx2":"image/png"}const go=new te;class bo{constructor(e={},t={}){this.json=e,this.extensions={},this.plugins={},this.options=t,this.cache=new Wr,this.associations=new Map,this.primitiveCache={},this.nodeCache={},this.meshCache={refs:{},uses:{}},this.cameraCache={refs:{},uses:{}},this.lightCache={refs:{},uses:{}},this.sourceCache={},this.textureCache={},this.nodeNamesUsed={};let a=!1,n=-1,o=!1,s=-1;if(typeof navigator<"u"&&typeof navigator.userAgent<"u"){const l=navigator.userAgent;a=/^((?!chrome|android).)*safari/i.test(l)===!0;const i=l.match(/Version\/(\d+)/);n=a&&i?parseInt(i[1],10):-1,o=l.indexOf("Firefox")>-1,s=o?l.match(/Firefox\/([0-9]+)\./)[1]:-1}typeof createImageBitmap>"u"||a&&n<17||o&&s<98?this.textureLoader=new dn(this.options.manager):this.textureLoader=new hn(this.options.manager),this.textureLoader.setCrossOrigin(this.options.crossOrigin),this.textureLoader.setRequestHeader(this.options.requestHeader),this.fileLoader=new bt(this.options.manager),this.fileLoader.setResponseType("arraybuffer"),this.options.crossOrigin==="use-credentials"&&this.fileLoader.setWithCredentials(!0)}setExtensions(e){this.extensions=e}setPlugins(e){this.plugins=e}parse(e,t){const a=this,n=this.json,o=this.extensions;this.cache.removeAll(),this.nodeCache={},this._invokeAll(function(s){return s._markDefs&&s._markDefs()}),Promise.all(this._invokeAll(function(s){return s.beforeRoot&&s.beforeRoot()})).then(function(){return Promise.all([a.getDependencies("scene"),a.getDependencies("animation"),a.getDependencies("camera")])}).then(function(s){const l={scene:s[0][n.scene||0],scenes:s[0],animations:s[1],cameras:s[2],asset:n.asset,parser:a,userData:{}};return oe(o,l,n),Q(l,n),Promise.all(a._invokeAll(function(i){return i.afterRoot&&i.afterRoot(l)})).then(function(){for(const i of l.scenes)i.updateMatrixWorld();e(l)})}).catch(t)}_markDefs(){const e=this.json.nodes||[],t=this.json.skins||[],a=this.json.meshes||[];for(let n=0,o=t.length;n<o;n++){const s=t[n].joints;for(let l=0,i=s.length;l<i;l++)e[s[l]].isBone=!0}for(let n=0,o=e.length;n<o;n++){const s=e[n];s.mesh!==void 0&&(this._addNodeRef(this.meshCache,s.mesh),s.skin!==void 0&&(a[s.mesh].isSkinnedMesh=!0)),s.camera!==void 0&&this._addNodeRef(this.cameraCache,s.camera)}}_addNodeRef(e,t){t!==void 0&&(e.refs[t]===void 0&&(e.refs[t]=e.uses[t]=0),e.refs[t]++)}_getNodeRef(e,t,a){if(e.refs[t]<=1)return a;const n=a.clone(),o=(s,l)=>{const i=this.associations.get(s);i!=null&&this.associations.set(l,i);for(const[c,u]of s.children.entries())o(u,l.children[c])};return o(a,n),n.name+="_instance_"+e.uses[t]++,n}_invokeOne(e){const t=Object.values(this.plugins);t.push(this);for(let a=0;a<t.length;a++){const n=e(t[a]);if(n)return n}return null}_invokeAll(e){const t=Object.values(this.plugins);t.unshift(this);const a=[];for(let n=0;n<t.length;n++){const o=e(t[n]);o&&a.push(o)}return a}getDependency(e,t){const a=e+":"+t;let n=this.cache.get(a);if(!n){switch(e){case"scene":n=this.loadScene(t);break;case"node":n=this._invokeOne(function(o){return o.loadNode&&o.loadNode(t)});break;case"mesh":n=this._invokeOne(function(o){return o.loadMesh&&o.loadMesh(t)});break;case"accessor":n=this.loadAccessor(t);break;case"bufferView":n=this._invokeOne(function(o){return o.loadBufferView&&o.loadBufferView(t)});break;case"buffer":n=this.loadBuffer(t);break;case"material":n=this._invokeOne(function(o){return o.loadMaterial&&o.loadMaterial(t)});break;case"texture":n=this._invokeOne(function(o){return o.loadTexture&&o.loadTexture(t)});break;case"skin":n=this.loadSkin(t);break;case"animation":n=this._invokeOne(function(o){return o.loadAnimation&&o.loadAnimation(t)});break;case"camera":n=this.loadCamera(t);break;default:if(n=this._invokeOne(function(o){return o!=this&&o.getDependency&&o.getDependency(e,t)}),!n)throw new Error("Unknown type: "+e);break}this.cache.add(a,n)}return n}getDependencies(e){let t=this.cache.get(e);if(!t){const a=this,n=this.json[e+(e==="mesh"?"es":"s")]||[];t=Promise.all(n.map(function(o,s){return a.getDependency(e,s)})),this.cache.add(e,t)}return t}loadBuffer(e){const t=this.json.buffers[e],a=this.fileLoader;if(t.type&&t.type!=="arraybuffer")throw new Error("THREE.GLTFLoader: "+t.type+" buffer type is not supported.");if(t.uri===void 0&&e===0)return Promise.resolve(this.extensions[k.KHR_BINARY_GLTF].body);const n=this.options;return new Promise(function(o,s){a.load(_e.resolveURL(t.uri,n.path),o,void 0,function(){s(new Error('THREE.GLTFLoader: Failed to load buffer "'+t.uri+'".'))})})}loadBufferView(e){const t=this.json.bufferViews[e];return this.getDependency("buffer",t.buffer).then(function(a){const n=t.byteLength||0,o=t.byteOffset||0;return a.slice(o,o+n)})}loadAccessor(e){const t=this,a=this.json,n=this.json.accessors[e];if(n.bufferView===void 0&&n.sparse===void 0){const s=Ke[n.type],l=ge[n.componentType],i=n.normalized===!0,c=new l(n.count*s);return Promise.resolve(new $e(c,s,i))}const o=[];return n.bufferView!==void 0?o.push(this.getDependency("bufferView",n.bufferView)):o.push(null),n.sparse!==void 0&&(o.push(this.getDependency("bufferView",n.sparse.indices.bufferView)),o.push(this.getDependency("bufferView",n.sparse.values.bufferView))),Promise.all(o).then(function(s){const l=s[0],i=Ke[n.type],c=ge[n.componentType],u=c.BYTES_PER_ELEMENT,d=u*i,h=n.byteOffset||0,f=n.bufferView!==void 0?a.bufferViews[n.bufferView].byteStride:void 0,p=n.normalized===!0;let g,m;if(f&&f!==d){const b=Math.floor(h/f),y="InterleavedBuffer:"+n.bufferView+":"+n.componentType+":"+b+":"+n.count;let S=t.cache.get(y);S||(g=new c(l,b*f,n.count*f/u),S=new fn(g,f/u),t.cache.add(y,S)),m=new Cn(S,i,h%f/u,p)}else l===null?g=new c(n.count*i):g=new c(l,h,n.count*i),m=new $e(g,i,p);if(n.sparse!==void 0){const b=Ke.SCALAR,y=ge[n.sparse.indices.componentType],S=n.sparse.indices.byteOffset||0,x=n.sparse.values.byteOffset||0,M=new y(s[1],S,n.sparse.count*b),v=new c(s[2],x,n.sparse.count*i);l!==null&&(m=new $e(m.array.slice(),m.itemSize,m.normalized)),m.normalized=!1;for(let w=0,A=M.length;w<A;w++){const T=M[w];if(m.setX(T,v[w*i]),i>=2&&m.setY(T,v[w*i+1]),i>=3&&m.setZ(T,v[w*i+2]),i>=4&&m.setW(T,v[w*i+3]),i>=5)throw new Error("THREE.GLTFLoader: Unsupported itemSize in sparse BufferAttribute.")}m.normalized=p}return m})}loadTexture(e){const t=this.json,a=this.options,o=t.textures[e].source,s=t.images[o];let l=this.textureLoader;if(s.uri){const i=a.manager.getHandler(s.uri);i!==null&&(l=i)}return this.loadTextureImage(e,o,l)}loadTextureImage(e,t,a){const n=this,o=this.json,s=o.textures[e],l=o.images[t],i=(l.uri||l.bufferView)+":"+s.sampler;if(this.textureCache[i])return this.textureCache[i];const c=this.loadImageSource(t,a).then(function(u){u.flipY=!1,u.name=s.name||l.name||"",u.name===""&&typeof l.uri=="string"&&l.uri.startsWith("data:image/")===!1&&(u.name=l.uri);const h=(o.samplers||{})[s.sampler]||{};return u.magFilter=Qt[h.magFilter]||Ye,u.minFilter=Qt[h.minFilter]||ma,u.wrapS=Zt[h.wrapS]||Je,u.wrapT=Zt[h.wrapT]||Je,u.generateMipmaps=!u.isCompressedTexture&&u.minFilter!==pa&&u.minFilter!==Ye,n.associations.set(u,{textures:e}),u}).catch(function(){return null});return this.textureCache[i]=c,c}loadImageSource(e,t){const a=this,n=this.json,o=this.options;if(this.sourceCache[e]!==void 0)return this.sourceCache[e].then(d=>d.clone());const s=n.images[e],l=self.URL||self.webkitURL;let i=s.uri||"",c=!1;if(s.bufferView!==void 0)i=a.getDependency("bufferView",s.bufferView).then(function(d){c=!0;const h=new Blob([d],{type:s.mimeType});return i=l.createObjectURL(h),i});else if(s.uri===void 0)throw new Error("THREE.GLTFLoader: Image "+e+" is missing URI and bufferView");const u=Promise.resolve(i).then(function(d){return new Promise(function(h,f){let p=h;t.isImageBitmapLoader===!0&&(p=function(g){const m=new At(g);m.needsUpdate=!0,h(m)}),t.load(_e.resolveURL(d,o.path),p,void 0,f)})}).then(function(d){return c===!0&&l.revokeObjectURL(i),Q(d,s),d.userData.mimeType=s.mimeType||po(s.uri),d}).catch(function(d){throw console.error("THREE.GLTFLoader: Couldn't load texture",i),d});return this.sourceCache[e]=u,u}assignTexture(e,t,a,n){const o=this;return this.getDependency("texture",a.index).then(function(s){if(!s)return null;if(a.texCoord!==void 0&&a.texCoord>0&&(s=s.clone(),s.channel=a.texCoord),o.extensions[k.KHR_TEXTURE_TRANSFORM]){const l=a.extensions!==void 0?a.extensions[k.KHR_TEXTURE_TRANSFORM]:void 0;if(l){const i=o.associations.get(s);s=o.extensions[k.KHR_TEXTURE_TRANSFORM].extendTexture(s,l),o.associations.set(s,i)}}return n!==void 0&&(s.colorSpace=n),e[t]=s,s})}assignFinalMaterial(e){const t=e.geometry;let a=e.material;const n=t.attributes.tangent===void 0,o=t.attributes.color!==void 0,s=t.attributes.normal===void 0;if(e.isPoints){const l="PointsMaterial:"+a.uuid;let i=this.cache.get(l);i||(i=new Se,Re.prototype.copy.call(i,a),i.color.copy(a.color),i.map=a.map,i.sizeAttenuation=!1,this.cache.add(l,i)),a=i}else if(e.isLine){const l="LineBasicMaterial:"+a.uuid;let i=this.cache.get(l);i||(i=new ze,Re.prototype.copy.call(i,a),i.color.copy(a.color),i.map=a.map,this.cache.add(l,i)),a=i}if(n||o||s){let l="ClonedMaterial:"+a.uuid+":";n&&(l+="derivative-tangents:"),o&&(l+="vertex-colors:"),s&&(l+="flat-shading:");let i=this.cache.get(l);i||(i=a.clone(),o&&(i.vertexColors=!0),s&&(i.flatShading=!0),n&&(i.normalScale&&(i.normalScale.y*=-1),i.clearcoatNormalScale&&(i.clearcoatNormalScale.y*=-1)),this.cache.add(l,i),this.associations.set(i,this.associations.get(a))),a=i}e.material=a}getMaterialType(){return yt}loadMaterial(e){const t=this,a=this.json,n=this.extensions,o=a.materials[e];let s;const l={},i=o.extensions||{},c=[];if(i[k.KHR_MATERIALS_UNLIT]){const d=n[k.KHR_MATERIALS_UNLIT];s=d.getMaterialType(),c.push(d.extendParams(l,o,t))}else{const d=o.pbrMetallicRoughness||{};if(l.color=new N(1,1,1),l.opacity=1,Array.isArray(d.baseColorFactor)){const h=d.baseColorFactor;l.color.setRGB(h[0],h[1],h[2],ee),l.opacity=h[3]}d.baseColorTexture!==void 0&&c.push(t.assignTexture(l,"map",d.baseColorTexture,be)),l.metalness=d.metallicFactor!==void 0?d.metallicFactor:1,l.roughness=d.roughnessFactor!==void 0?d.roughnessFactor:1,d.metallicRoughnessTexture!==void 0&&(c.push(t.assignTexture(l,"metalnessMap",d.metallicRoughnessTexture)),c.push(t.assignTexture(l,"roughnessMap",d.metallicRoughnessTexture))),s=this._invokeOne(function(h){return h.getMaterialType&&h.getMaterialType(e)}),c.push(Promise.all(this._invokeAll(function(h){return h.extendMaterialParams&&h.extendMaterialParams(e,l)})))}o.doubleSided===!0&&(l.side=Le);const u=o.alphaMode||qe.OPAQUE;if(u===qe.BLEND?(l.transparent=!0,l.depthWrite=!1):(l.transparent=!1,u===qe.MASK&&(l.alphaTest=o.alphaCutoff!==void 0?o.alphaCutoff:.5)),o.normalTexture!==void 0&&s!==Me&&(c.push(t.assignTexture(l,"normalMap",o.normalTexture)),l.normalScale=new J(1,1),o.normalTexture.scale!==void 0)){const d=o.normalTexture.scale;l.normalScale.set(d,d)}if(o.occlusionTexture!==void 0&&s!==Me&&(c.push(t.assignTexture(l,"aoMap",o.occlusionTexture)),o.occlusionTexture.strength!==void 0&&(l.aoMapIntensity=o.occlusionTexture.strength)),o.emissiveFactor!==void 0&&s!==Me){const d=o.emissiveFactor;l.emissive=new N().setRGB(d[0],d[1],d[2],ee)}return o.emissiveTexture!==void 0&&s!==Me&&c.push(t.assignTexture(l,"emissiveMap",o.emissiveTexture,be)),Promise.all(c).then(function(){const d=new s(l);return o.name&&(d.name=o.name),Q(d,o),t.associations.set(d,{materials:e}),o.extensions&&oe(n,d,o),d})}createUniqueName(e){const t=yn.sanitizeNodeName(e||"");return t in this.nodeNamesUsed?t+"_"+ ++this.nodeNamesUsed[t]:(this.nodeNamesUsed[t]=0,t)}loadGeometries(e){const t=this,a=this.extensions,n=this.primitiveCache;function o(l){return a[k.KHR_DRACO_MESH_COMPRESSION].decodePrimitive(l,t).then(function(i){return Yt(i,l,t)})}const s=[];for(let l=0,i=e.length;l<i;l++){const c=e[l],u=mo(c),d=n[u];if(d)s.push(d.promise);else{let h;c.extensions&&c.extensions[k.KHR_DRACO_MESH_COMPRESSION]?h=o(c):h=Yt(new Ge,c,t),n[u]={primitive:c,promise:h},s.push(h)}}return Promise.all(s)}loadMesh(e){const t=this,a=this.json,n=this.extensions,o=a.meshes[e],s=o.primitives,l=[];for(let i=0,c=s.length;i<c;i++){const u=s[i].material===void 0?uo(this.cache):this.getDependency("material",s[i].material);l.push(u)}return l.push(t.loadGeometries(s)),Promise.all(l).then(function(i){const c=i.slice(0,i.length-1),u=i[i.length-1],d=[];for(let f=0,p=u.length;f<p;f++){const g=u[f],m=s[f];let b;const y=c[f];if(m.mode===V.TRIANGLES||m.mode===V.TRIANGLE_STRIP||m.mode===V.TRIANGLE_FAN||m.mode===void 0)b=o.isSkinnedMesh===!0?new xn(g,y):new He(g,y),b.isSkinnedMesh===!0&&b.normalizeSkinWeights(),m.mode===V.TRIANGLE_STRIP?b.geometry=Dt(b.geometry,Fn):m.mode===V.TRIANGLE_FAN&&(b.geometry=Dt(b.geometry,Bn));else if(m.mode===V.LINES)b=new et(g,y);else if(m.mode===V.LINE_STRIP)b=new wn(g,y);else if(m.mode===V.LINE_LOOP)b=new Sn(g,y);else if(m.mode===V.POINTS)b=new Ne(g,y);else throw new Error("THREE.GLTFLoader: Primitive mode unsupported: "+m.mode);Object.keys(b.geometry.morphAttributes).length>0&&fo(b,o),b.name=t.createUniqueName(o.name||"mesh_"+e),Q(b,o),m.extensions&&oe(n,b,m),t.assignFinalMaterial(b),d.push(b)}for(let f=0,p=d.length;f<p;f++)t.associations.set(d[f],{meshes:e,primitives:f});if(d.length===1)return o.extensions&&oe(n,d[0],o),d[0];const h=new pe;o.extensions&&oe(n,h,o),t.associations.set(h,{meshes:e});for(let f=0,p=d.length;f<p;f++)h.add(d[f]);return h})}loadCamera(e){let t;const a=this.json.cameras[e],n=a[a.type];if(!n){console.warn("THREE.GLTFLoader: Missing camera parameters.");return}return a.type==="perspective"?t=new Mn(Tn.radToDeg(n.yfov),n.aspectRatio||1,n.znear||1,n.zfar||2e6):a.type==="orthographic"&&(t=new _n(-n.xmag,n.xmag,n.ymag,-n.ymag,n.znear,n.zfar)),a.name&&(t.name=this.createUniqueName(a.name)),Q(t,a),Promise.resolve(t)}loadSkin(e){const t=this.json.skins[e],a=[];for(let n=0,o=t.joints.length;n<o;n++)a.push(this._loadNodeShallow(t.joints[n]));return t.inverseBindMatrices!==void 0?a.push(this.getDependency("accessor",t.inverseBindMatrices)):a.push(null),Promise.all(a).then(function(n){const o=n.pop(),s=n,l=[],i=[];for(let c=0,u=s.length;c<u;c++){const d=s[c];if(d){l.push(d);const h=new te;o!==null&&h.fromArray(o.array,c*16),i.push(h)}else console.warn('THREE.GLTFLoader: Joint "%s" could not be found.',t.joints[c])}return new Rn(l,i)})}loadAnimation(e){const t=this.json,a=this,n=t.animations[e],o=n.name?n.name:"animation_"+e,s=[],l=[],i=[],c=[],u=[];for(let d=0,h=n.channels.length;d<h;d++){const f=n.channels[d],p=n.samplers[f.sampler],g=f.target,m=g.node,b=n.parameters!==void 0?n.parameters[p.input]:p.input,y=n.parameters!==void 0?n.parameters[p.output]:p.output;g.node!==void 0&&(s.push(this.getDependency("node",m)),l.push(this.getDependency("accessor",b)),i.push(this.getDependency("accessor",y)),c.push(p),u.push(g))}return Promise.all([Promise.all(s),Promise.all(l),Promise.all(i),Promise.all(c),Promise.all(u)]).then(function(d){const h=d[0],f=d[1],p=d[2],g=d[3],m=d[4],b=[];for(let S=0,x=h.length;S<x;S++){const M=h[S],v=f[S],w=p[S],A=g[S],T=m[S];if(M===void 0)continue;M.updateMatrix&&M.updateMatrix();const R=a._createAnimationTracks(M,v,w,A,T);if(R)for(let P=0;P<R.length;P++)b.push(R[P])}const y=new kn(o,void 0,b);return Q(y,n),y})}createNodeMesh(e){const t=this.json,a=this,n=t.nodes[e];return n.mesh===void 0?null:a.getDependency("mesh",n.mesh).then(function(o){const s=a._getNodeRef(a.meshCache,n.mesh,o);return n.weights!==void 0&&s.traverse(function(l){if(l.isMesh)for(let i=0,c=n.weights.length;i<c;i++)l.morphTargetInfluences[i]=n.weights[i]}),s})}loadNode(e){const t=this.json,a=this,n=t.nodes[e],o=a._loadNodeShallow(e),s=[],l=n.children||[];for(let c=0,u=l.length;c<u;c++)s.push(a.getDependency("node",l[c]));const i=n.skin===void 0?Promise.resolve(null):a.getDependency("skin",n.skin);return Promise.all([o,Promise.all(s),i]).then(function(c){const u=c[0],d=c[1],h=c[2];h!==null&&u.traverse(function(f){f.isSkinnedMesh&&f.bind(h,go)});for(let f=0,p=d.length;f<p;f++)u.add(d[f]);if(u.userData.pivot!==void 0&&d.length>0){const f=u.userData.pivot,p=d[0];u.pivot=new C().fromArray(f),u.position.x-=f[0],u.position.y-=f[1],u.position.z-=f[2],p.position.set(0,0,0),delete u.userData.pivot}return u})}_loadNodeShallow(e){const t=this.json,a=this.extensions,n=this;if(this.nodeCache[e]!==void 0)return this.nodeCache[e];const o=t.nodes[e],s=o.name?n.createUniqueName(o.name):"",l=[],i=n._invokeOne(function(c){return c.createNodeMesh&&c.createNodeMesh(e)});return i&&l.push(i),o.camera!==void 0&&l.push(n.getDependency("camera",o.camera).then(function(c){return n._getNodeRef(n.cameraCache,o.camera,c)})),n._invokeAll(function(c){return c.createNodeAttachment&&c.createNodeAttachment(e)}).forEach(function(c){l.push(c)}),this.nodeCache[e]=Promise.all(l).then(function(c){let u;if(o.isBone===!0?u=new An:c.length>1?u=new pe:c.length===1?u=c[0]:u=new fa,u!==c[0])for(let d=0,h=c.length;d<h;d++)u.add(c[d]);if(o.name&&(u.userData.name=o.name,u.name=s),Q(u,o),o.extensions&&oe(a,u,o),o.matrix!==void 0){const d=new te;d.fromArray(o.matrix),u.applyMatrix4(d)}else o.translation!==void 0&&u.position.fromArray(o.translation),o.rotation!==void 0&&u.quaternion.fromArray(o.rotation),o.scale!==void 0&&u.scale.fromArray(o.scale);if(!n.associations.has(u))n.associations.set(u,{});else if(o.mesh!==void 0&&n.meshCache.refs[o.mesh]>1){const d=n.associations.get(u);n.associations.set(u,{...d})}return n.associations.get(u).nodes=e,u}),this.nodeCache[e]}loadScene(e){const t=this.extensions,a=this.json.scenes[e],n=this,o=new pe;a.name&&(o.name=n.createUniqueName(a.name)),Q(o,a),a.extensions&&oe(t,o,a);const s=a.nodes||[],l=[];for(let i=0,c=s.length;i<c;i++)l.push(n.getDependency("node",s[i]));return Promise.all(l).then(function(i){for(let u=0,d=i.length;u<d;u++){const h=i[u];h.parent!==null?o.add(zr(h)):o.add(h)}const c=u=>{const d=new Map;for(const[h,f]of n.associations)(h instanceof Re||h instanceof At)&&d.set(h,f);return u.traverse(h=>{const f=n.associations.get(h);f!=null&&d.set(h,f)}),d};return n.associations=c(o),o})}_createAnimationTracks(e,t,a,n,o){const s=[],l=e.name?e.name:e.uuid,i=[];function c(f){f.morphTargetInfluences&&i.push(f.name?f.name:f.uuid)}re[o.path]===re.weights?(c(e),e.isGroup&&e.children.forEach(c)):i.push(l);let u;switch(re[o.path]){case re.weights:u=Ct;break;case re.rotation:u=Et;break;case re.translation:case re.scale:u=Lt;break;default:switch(a.itemSize){case 1:u=Ct;break;case 2:case 3:default:u=Lt;break}break}const d=n.interpolation!==void 0?co[n.interpolation]:ga,h=this._getArrayFromAccessor(a);for(let f=0,p=i.length;f<p;f++){const g=new u(i[f]+"."+re[o.path],t.array,h,d);n.interpolation==="CUBICSPLINE"&&this._createCubicSplineTrackInterpolant(g),s.push(g)}return s}_getArrayFromAccessor(e){let t=e.array;if(e.normalized){const a=ht(t.constructor),n=new Float32Array(t.length);for(let o=0,s=t.length;o<s;o++)n[o]=t[o]*a;t=n}return t}_createCubicSplineTrackInterpolant(e){e.createInterpolant=function(a){const n=this instanceof Et?lo:Ba;return new n(this.times,this.values,this.getValueSize()/3,a)},e.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline=!0}}function vo(r,e,t){const a=e.attributes,n=new ba;if(a.POSITION!==void 0){const l=t.json.accessors[a.POSITION],i=l.min,c=l.max;if(i!==void 0&&c!==void 0){if(n.set(new C(i[0],i[1],i[2]),new C(c[0],c[1],c[2])),l.normalized){const u=ht(ge[l.componentType]);n.min.multiplyScalar(u),n.max.multiplyScalar(u)}}else{console.warn("THREE.GLTFLoader: Missing min/max properties for accessor POSITION.");return}}else return;const o=e.targets;if(o!==void 0){const l=new C,i=new C;for(let c=0,u=o.length;c<u;c++){const d=o[c];if(d.POSITION!==void 0){const h=t.json.accessors[d.POSITION],f=h.min,p=h.max;if(f!==void 0&&p!==void 0){if(i.setX(Math.max(Math.abs(f[0]),Math.abs(p[0]))),i.setY(Math.max(Math.abs(f[1]),Math.abs(p[1]))),i.setZ(Math.max(Math.abs(f[2]),Math.abs(p[2]))),h.normalized){const g=ht(ge[h.componentType]);i.multiplyScalar(g)}l.max(i)}else console.warn("THREE.GLTFLoader: Missing min/max properties for accessor POSITION.")}}n.expandByVector(l)}r.boundingBox=n;const s=new Dn;n.getCenter(s.center),s.radius=n.min.distanceTo(n.max)/2,r.boundingSphere=s}function Yt(r,e,t){const a=e.attributes,n=[];function o(s,l){return t.getDependency("accessor",s).then(function(i){r.setAttribute(l,i)})}for(const s in a){const l=dt[s]||s.toLowerCase();l in r.attributes||n.push(o(a[s],l))}if(e.indices!==void 0&&!r.index){const s=t.getDependency("accessor",e.indices).then(function(l){r.setIndex(l)});n.push(s)}return Pt.workingColorSpace!==ee&&"COLOR_0"in a&&console.warn(`THREE.GLTFLoader: Converting vertex colors from "srgb-linear" to "${Pt.workingColorSpace}" not supported.`),Q(r,e),vo(r,e,t),Promise.all(n).then(function(){return e.targets!==void 0?ho(r,e.targets,t):r})}const yo=/^[og]\s*(.+)?/,xo=/^mtllib /,wo=/^usemtl /,So=/^usemap /,Jt=/\s+/,ea=new C,Qe=new C,ta=new C,aa=new C,U=new C,Ie=new N;function Mo(){const r={objects:[],object:{},vertices:[],normals:[],colors:[],uvs:[],materials:{},materialLibraries:[],startObject:function(e,t){if(this.object&&this.object.fromDeclaration===!1){this.object.name=e,this.object.fromDeclaration=t!==!1;return}const a=this.object&&typeof this.object.currentMaterial=="function"?this.object.currentMaterial():void 0;if(this.object&&typeof this.object._finalize=="function"&&this.object._finalize(!0),this.object={name:e||"",fromDeclaration:t!==!1,geometry:{vertices:[],normals:[],colors:[],uvs:[],hasUVIndices:!1},materials:[],smooth:!0,startMaterial:function(n,o){const s=this._finalize(!1);s&&(s.inherited||s.groupCount<=0)&&this.materials.splice(s.index,1);const l={index:this.materials.length,name:n||"",mtllib:Array.isArray(o)&&o.length>0?o[o.length-1]:"",smooth:s!==void 0?s.smooth:this.smooth,groupStart:s!==void 0?s.groupEnd:0,groupEnd:-1,groupCount:-1,inherited:!1,clone:function(i){const c={index:typeof i=="number"?i:this.index,name:this.name,mtllib:this.mtllib,smooth:this.smooth,groupStart:0,groupEnd:-1,groupCount:-1,inherited:!1};return c.clone=this.clone.bind(c),c}};return this.materials.push(l),l},currentMaterial:function(){if(this.materials.length>0)return this.materials[this.materials.length-1]},_finalize:function(n){const o=this.currentMaterial();if(o&&o.groupEnd===-1&&(o.groupEnd=this.geometry.vertices.length/3,o.groupCount=o.groupEnd-o.groupStart,o.inherited=!1),n&&this.materials.length>1)for(let s=this.materials.length-1;s>=0;s--)this.materials[s].groupCount<=0&&this.materials.splice(s,1);return n&&this.materials.length===0&&this.materials.push({name:"",smooth:this.smooth}),o}},a&&a.name&&typeof a.clone=="function"){const n=a.clone(0);n.inherited=!0,this.object.materials.push(n)}this.objects.push(this.object)},finalize:function(){this.object&&typeof this.object._finalize=="function"&&this.object._finalize(!0)},parseVertexIndex:function(e,t){const a=parseInt(e,10);return(a>=0?a-1:a+t/3)*3},parseNormalIndex:function(e,t){const a=parseInt(e,10);return(a>=0?a-1:a+t/3)*3},parseUVIndex:function(e,t){const a=parseInt(e,10);return(a>=0?a-1:a+t/2)*2},addVertex:function(e,t,a){const n=this.vertices,o=this.object.geometry.vertices;o.push(n[e+0],n[e+1],n[e+2]),o.push(n[t+0],n[t+1],n[t+2]),o.push(n[a+0],n[a+1],n[a+2])},addVertexPoint:function(e){const t=this.vertices;this.object.geometry.vertices.push(t[e+0],t[e+1],t[e+2])},addVertexLine:function(e){const t=this.vertices;this.object.geometry.vertices.push(t[e+0],t[e+1],t[e+2])},addNormal:function(e,t,a){const n=this.normals,o=this.object.geometry.normals;o.push(n[e+0],n[e+1],n[e+2]),o.push(n[t+0],n[t+1],n[t+2]),o.push(n[a+0],n[a+1],n[a+2])},addFaceNormal:function(e,t,a){const n=this.vertices,o=this.object.geometry.normals;ea.fromArray(n,e),Qe.fromArray(n,t),ta.fromArray(n,a),U.subVectors(ta,Qe),aa.subVectors(ea,Qe),U.cross(aa),U.normalize(),o.push(U.x,U.y,U.z),o.push(U.x,U.y,U.z),o.push(U.x,U.y,U.z)},addColor:function(e,t,a){const n=this.colors,o=this.object.geometry.colors;n[e]!==void 0&&o.push(n[e+0],n[e+1],n[e+2]),n[t]!==void 0&&o.push(n[t+0],n[t+1],n[t+2]),n[a]!==void 0&&o.push(n[a+0],n[a+1],n[a+2])},addUV:function(e,t,a){const n=this.uvs,o=this.object.geometry.uvs;o.push(n[e+0],n[e+1]),o.push(n[t+0],n[t+1]),o.push(n[a+0],n[a+1])},addDefaultUV:function(){const e=this.object.geometry.uvs;e.push(0,0),e.push(0,0),e.push(0,0)},addUVLine:function(e){const t=this.uvs;this.object.geometry.uvs.push(t[e+0],t[e+1])},addFace:function(e,t,a,n,o,s,l,i,c){const u=this.vertices.length;let d=this.parseVertexIndex(e,u),h=this.parseVertexIndex(t,u),f=this.parseVertexIndex(a,u);if(this.addVertex(d,h,f),this.addColor(d,h,f),l!==void 0&&l!==""){const p=this.normals.length;d=this.parseNormalIndex(l,p),h=this.parseNormalIndex(i,p),f=this.parseNormalIndex(c,p),this.addNormal(d,h,f)}else this.addFaceNormal(d,h,f);if(n!==void 0&&n!==""){const p=this.uvs.length;d=this.parseUVIndex(n,p),h=this.parseUVIndex(o,p),f=this.parseUVIndex(s,p),this.addUV(d,h,f),this.object.geometry.hasUVIndices=!0}else this.addDefaultUV()},addPointGeometry:function(e){this.object.geometry.type="Points";const t=this.vertices.length;for(let a=0,n=e.length;a<n;a++){const o=this.parseVertexIndex(e[a],t);this.addVertexPoint(o),this.addColor(o)}},addLineGeometry:function(e,t){this.object.geometry.type="Line";const a=this.vertices.length,n=this.uvs.length;for(let o=0,s=e.length;o<s;o++)this.addVertexLine(this.parseVertexIndex(e[o],a));for(let o=0,s=t.length;o<s;o++)this.addUVLine(this.parseUVIndex(t[o],n))}};return r.startObject("",!1),r}class To extends ha{constructor(e){super(e),this.materials=null}load(e,t,a,n){const o=this,s=new bt(this.manager);s.setPath(this.path),s.setRequestHeader(this.requestHeader),s.setWithCredentials(this.withCredentials),s.load(e,function(l){try{t(o.parse(l))}catch(i){n?n(i):console.error(i),o.manager.itemError(e)}},a,n)}setMaterials(e){return this.materials=e,this}parse(e){const t=new Mo;e.indexOf(`\r
`)!==-1&&(e=e.replace(/\r\n/g,`
`)),e.indexOf(`\\
`)!==-1&&(e=e.replace(/\\\n/g,""));const a=e.split(`
`);let n=[];for(let l=0,i=a.length;l<i;l++){const c=a[l].trimStart();if(c.length===0)continue;const u=c.charAt(0);if(u!=="#")if(u==="v"){const d=c.split(Jt);switch(d[0]){case"v":t.vertices.push(parseFloat(d[1]),parseFloat(d[2]),parseFloat(d[3])),d.length>=7?(Ie.setRGB(parseFloat(d[4]),parseFloat(d[5]),parseFloat(d[6]),be),t.colors.push(Ie.r,Ie.g,Ie.b)):t.colors.push(void 0,void 0,void 0);break;case"vn":t.normals.push(parseFloat(d[1]),parseFloat(d[2]),parseFloat(d[3]));break;case"vt":t.uvs.push(parseFloat(d[1]),parseFloat(d[2]));break}}else if(u==="f"){const h=c.slice(1).trim().split(Jt),f=[];for(let g=0,m=h.length;g<m;g++){const b=h[g];if(b.length>0){const y=b.split("/");f.push(y)}}const p=f[0];for(let g=1,m=f.length-1;g<m;g++){const b=f[g],y=f[g+1];t.addFace(p[0],b[0],y[0],p[1],b[1],y[1],p[2],b[2],y[2])}}else if(u==="l"){const d=c.substring(1).trim().split(" ");let h=[];const f=[];if(c.indexOf("/")===-1)h=d;else for(let p=0,g=d.length;p<g;p++){const m=d[p].split("/");m[0]!==""&&h.push(m[0]),m[1]!==""&&f.push(m[1])}t.addLineGeometry(h,f)}else if(u==="p"){const h=c.slice(1).trim().split(" ");t.addPointGeometry(h)}else if((n=yo.exec(c))!==null){const d=(" "+n[0].slice(1).trim()).slice(1);t.startObject(d)}else if(wo.test(c))t.object.startMaterial(c.substring(7).trim(),t.materialLibraries);else if(xo.test(c))t.materialLibraries.push(c.substring(7).trim());else if(So.test(c))console.warn('THREE.OBJLoader: Rendering identifier "usemap" not supported. Textures must be defined in MTL files.');else if(u==="s"){if(n=c.split(" "),n.length>1){const h=n[1].trim().toLowerCase();t.object.smooth=h!=="0"&&h!=="off"}else t.object.smooth=!0;const d=t.object.currentMaterial();d&&(d.smooth=t.object.smooth)}else{if(c==="\0")continue;console.warn('THREE.OBJLoader: Unexpected line: "'+c+'"')}}t.finalize();const o=new pe;if(o.materialLibraries=[].concat(t.materialLibraries),!(t.objects.length===1&&t.objects[0].geometry.vertices.length===0)===!0)for(let l=0,i=t.objects.length;l<i;l++){const c=t.objects[l],u=c.geometry,d=c.materials,h=u.type==="Line",f=u.type==="Points";let p=!1;if(u.vertices.length===0)continue;const g=new Ge;g.setAttribute("position",new $(u.vertices,3)),u.normals.length>0&&g.setAttribute("normal",new $(u.normals,3)),u.colors.length>0&&(p=!0,g.setAttribute("color",new $(u.colors,3))),u.hasUVIndices===!0&&g.setAttribute("uv",new $(u.uvs,2));const m=[];for(let y=0,S=d.length;y<S;y++){const x=d[y],M=x.name+"_"+x.smooth+"_"+p;let v=t.materials[M];if(this.materials!==null){if(v=this.materials.create(x.name),h&&v&&!(v instanceof ze)){const w=new ze;Re.prototype.copy.call(w,v),w.color.copy(v.color),v=w}else if(f&&v&&!(v instanceof Se)){const w=new Se({size:10,sizeAttenuation:!1});Re.prototype.copy.call(w,v),w.color.copy(v.color),w.map=v.map,v=w}}v===void 0&&(h?v=new ze:f?v=new Se({size:1,sizeAttenuation:!1}):v=new In,v.name=x.name,v.flatShading=!x.smooth,v.vertexColors=p,t.materials[M]=v),m.push(v)}let b;if(m.length>1){for(let y=0,S=d.length;y<S;y++){const x=d[y];g.addGroup(x.groupStart,x.groupCount,y)}h?b=new et(g,m):f?b=new Ne(g,m):b=new He(g,m)}else h?b=new et(g,m[0]):f?b=new Ne(g,m[0]):b=new He(g,m[0]);b.name=c.name,o.add(b)}else if(t.vertices.length>0){const l=new Se({size:1,sizeAttenuation:!1}),i=new Ge;i.setAttribute("position",new $(t.vertices,3)),t.colors.length>0&&t.colors[0]!==void 0&&(i.setAttribute("color",new $(t.colors,3)),l.vertexColors=!0);const c=new Ne(i,l);o.add(c)}return o}}const Ia=new Set(["glb","gltf","obj"]);function za(r){const e=r.indexOf(",");if(e<0)throw new Error("The imported model data is incomplete.");const t=r.slice(0,e),a=r.slice(e+1);if(t.includes(";base64")){const n=atob(a),o=new Uint8Array(n.length);for(let s=0;s<n.length;s++)o[s]=n.charCodeAt(s);return o.buffer}return decodeURIComponent(a)}function _o(r,e){const t=za(r),a=e==="glb"?typeof t=="string"?new TextEncoder().encode(t).buffer:t:typeof t=="string"?t:new TextDecoder().decode(t);return new Promise((n,o)=>{new Nr().parse(a,"",s=>n(s.scene),o)})}function Ro(r){const e=r?.clone?.()??new yt({color:16777215,roughness:.8});return e.side=Le,"vertexColors"in e&&!e.vertexColors&&(e.vertexColors=!1),e}function ko(r){r.updateMatrixWorld(!0);const e=new ba().setFromObject(r);if(e.isEmpty())throw new Error("The model does not contain any renderable meshes.");const t=e.getSize(new C),a=1/Math.max(t.y,t.x,t.z,1e-6),n=(e.min.x+e.max.x)*.5,o=(e.min.z+e.max.z)*.5,s=new te().makeTranslation(-n,-e.min.y,-o).premultiply(new te().makeScale(a,a,a)),l=[];if(r.traverse(i=>{if(!i.isMesh||!i.geometry?.getAttribute("position"))return;const c=Array.isArray(i.material)?i.material:[i.material],u=i.geometry.groups.length?i.geometry.groups:[{start:0,count:i.geometry.index?.count??i.geometry.getAttribute("position").count,materialIndex:0}],d=i.geometry.clone();d.applyMatrix4(s.clone().multiply(i.matrixWorld)),d.computeBoundingBox(),d.computeBoundingSphere();for(const h of u){const f=d.clone();f.clearGroups(),f.setDrawRange(h.start,h.count),l.push({geometry:f,material:Ro(c[h.materialIndex]??c[0])})}d.dispose()}),!l.length)throw new Error("The model does not contain any renderable meshes.");return l}function Ao(r=""){const e=String(r).split(".").pop()?.toLowerCase()??"";return Ia.has(e)?e:""}async function Na(r){const e=String(r?.format??Ao(r?.name)).toLowerCase();if(!Ia.has(e))throw new Error("Choose a GLB, glTF, or OBJ model.");if(typeof r?.data!="string"||!r.data.startsWith("data:"))throw new Error("The imported model data is missing.");let t;if(e==="obj"){const a=za(r.data),n=typeof a=="string"?a:new TextDecoder().decode(a);t=new To().parse(n)}else t=await _o(r.data,e);return ko(t)}function Lo(r,e="imported-prop"){const t=new pe;t.name=e;for(const a of r)t.add(new He(a.geometry,a.material));return t}function Te(r){const e=new Set;for(const t of r??[]){t.geometry?.dispose?.();const a=Array.isArray(t.material)?t.material:[t.material];for(const n of a)if(n){for(const o of Object.values(n))o?.isTexture&&e.add(o);n.dispose?.()}}for(const t of e)t.dispose()}function B(r,e,t){return Math.max(e,Math.min(t,r))}function X(r,e,t){return r+(e-r)*t}const Co=5,na=Object.freeze([Object.freeze({grass:900,flowers:80,rocks:180,trees:440,distanceScale:.65,buildMs:1.5,grassDistance:140,nearDistance:80}),Object.freeze({grass:1800,flowers:180,rocks:320,trees:900,distanceScale:1,buildMs:2.5,grassDistance:220,nearDistance:180}),Object.freeze({grass:2800,flowers:260,rocks:480,trees:1400,distanceScale:1.15,buildMs:3,grassDistance:320,nearDistance:280}),Object.freeze({grass:5e3,flowers:450,rocks:800,trees:2500,distanceScale:1.35,buildMs:4,grassDistance:480,nearDistance:420})]);function Eo(r){const e=r.onBeforeCompile,t=r.customProgramCacheKey?.bind(r),a={center:{value:new C},ranges:{value:new ua(0,0,1e6,1000001)}};return r.userData.propFadeUniforms=a,r.onBeforeCompile=(n,o)=>{e?.(n,o),n.uniforms.uPropFadeCenter=a.center,n.uniforms.uPropFadeRanges=a.ranges,n.vertexShader=`varying vec3 vPropWorldPosition;
${n.vertexShader}`.replace("#include <project_vertex>",`vec4 propWorldPosition = vec4(transformed, 1.0);
      #ifdef USE_BATCHING
        propWorldPosition = batchingMatrix * propWorldPosition;
      #endif
      #ifdef USE_INSTANCING
        propWorldPosition = instanceMatrix * propWorldPosition;
      #endif
      vPropWorldPosition = (modelMatrix * propWorldPosition).xyz;
      #include <project_vertex>`),n.fragmentShader=`
      uniform vec3 uPropFadeCenter;
      uniform vec4 uPropFadeRanges;
      varying vec3 vPropWorldPosition;
      float propDither(vec2 p) {
        return fract(52.9829189 * fract(dot(floor(p), vec2(0.06711056, 0.00583715))));
      }
    ${n.fragmentShader}`.replace("#include <alphatest_fragment>",`#include <alphatest_fragment>
      float propDistance = distance(vPropWorldPosition, uPropFadeCenter);
      float propFadeIn = uPropFadeRanges.y <= 0.0
        ? 1.0 : smoothstep(uPropFadeRanges.x, uPropFadeRanges.y, propDistance);
      float propFadeOut = 1.0 - smoothstep(
        uPropFadeRanges.z, uPropFadeRanges.w, propDistance
      );
      if (propDither(gl_FragCoord.xy) > propFadeIn * propFadeOut) discard;`)},r.customProgramCacheKey=()=>`${t?.()??r.type}:prop-distance-fade-v1`,r}function Po(r){return Number.isFinite(Number(r?.propQuality))?B(Math.round(r.propQuality),0,3):{performance:0,balanced:1,high:2,ultra:3}[r?.preset]??2}async function Cs(r){const e=Ya(r);if(e.model){const o=await Na(e.model),s=Lo(o,`prop-asset-preview-${e.id}`);return s.scale.set(e.scale*e.width,e.scale*e.height,e.scale*e.width),s.userData.disposePreview=()=>Te(o),s}const t=Do(e.type),a=Pa({foliage:e.type!=="rock",name:`prop-preview-${e.type}`}),n=new vt(t,a,1);return n.setMatrixAt(0,new te),n.setColorAt(0,new N().fromArray(ca(e))),n.name=`prop-asset-preview-${e.id}`,n.scale.set(e.scale*e.width,e.scale*e.height,e.scale*e.width),n.userData.disposePreview=()=>{t.dispose(),a.dispose()},n}function Do(r){return r==="rock"?ct():r==="grass"?ut():r==="flower"?Ea():r==="conifer"?lt():it()}function we(){return{grass:[],flower:[],rock:[],broadleaf:[],conifer:[]}}class Es{constructor(e,t=null){this.scene=e,this.group=new pe,this.group.name="procedural-props",this.scene.add(this.group),this.grassNearGeometry=ut(),this.grassMidGeometry=ut({far:!0}),this.flowerGeometry=Ea(),this.rockNearGeometry=ct(),this.rockFarGeometry=ct({far:!0}),this.broadleafNearGeometry=it(),this.broadleafFarGeometry=it({far:!0}),this.coniferNearGeometry=lt(),this.coniferFarGeometry=lt({far:!0}),this.windUniforms=Er(),this._miniLight={tex:{value:null},enabled:{value:0},half:{value:512}},this._liveGround=!1,this._groundDirty=!1,this.suspended=!1;const a=(n,o,s=!0)=>Pa({shared:t,wind:this.windUniforms,windStrengthMul:o,foliage:s,name:n,miniLight:this._miniLight});this.grassNearMaterial=a("grass-near",1),this.grassMidMaterial=a("grass-mid",.72),this.flowerMaterial=a("flowers",.62),this.treeMaterial=a("trees",.18),this.rockMaterial=a("rocks",0,!1),this.meshes=[],this._meshPool=new Map,this._customModels=new Map,this._sectors=new Map,this._shown=null,this._rebuildPending=!1,this._scatterRevision=-1,this._desiredSectors=new Set,this._buildQueue=[],this._queued=new Set,this._scatterKey="",this._assetLibrarySource=null,this._normalizedAssets=[],this._assetLibraryRevision=0,this._centerSectorKey="",this._lastPaintRevision=-1,this._lastPlanetKey="",this._planetBuildState=null,this._lastCenter=new C(1/0,1/0,1/0),this._sectorSize=192,this._quality=2,this._qualityBudget=na[2],this._containsPoint=null,this._tmpMat=new te,this._tmpPos=new C,this._tmpScale=new C,this._qAlign=new me,this._qFull=new me,this._qYaw=new me,this._qIdentity=new me,this._up=new C(0,1,0),this._tmpNormal=new C,this._tmpColor=new N,this._centerScratch=new C,this._planetCamDir=new C,this._planetRef=new C,this._planetT1=new C,this._planetT2=new C,this._planetDir=new C,this._diagnostics={instances:{grass:0,flowers:0,rocks:0,trees:0},lod:{},buildMs:0,samples:0,sectors:0,queuedSectors:0,cacheHits:0,cacheMisses:0,surfaceReadbacks:0,triangles:0,drawCalls:0},this._disposed=!1}update({mode:e,camera:t,params:a,perf:n=null,boardSize:o,sampler:s,planetSampler:l,paintLayers:i,splineRevision:c=-1,terrainRevision:u=-1,containsPoint:d=null,centerOverride:h=null,dirtyBounds:f=null,immediate:p=!1,bounds:g=null}){Number.isInteger(a.propsSeed)&&a.propsSeed>=0&&(a={...a,seed:a.propsSeed});const m=!!a.propsEnabled;if(this.group.visible=m&&!this.suspended,!m||!t)return;const b=performance.now();this._quality=Po(n),this._qualityBudget=na[this._quality],this._sectorSize=B((a.chunkSize||128)*1.5,128,256),this._containsPoint=d;const y=this._resolveCenter(e,t,o,h),S=i?.revision??-1;a.propsAssets!==this._assetLibrarySource&&(this._assetLibrarySource=a.propsAssets,this._normalizedAssets=Ja(a.propsAssets),this._assetLibraryRevision++);const x=this._normalizedAssets;this._syncCustomModels(x),this._assetsByType=Object.fromEntries(Be.map(T=>[T.id,en(x,T.id)]));const M=[e,a.seed,a.propsDensity,a.propsGrassDensity,a.propsForest,a.propsGrass,a.propsFlowers,a.propsRocks,a.propsRockScale,a.propsTreeDensity,a.propsTreeScale,a.seaLevel,o,this._assetLibraryRevision,c,u].join("|"),v=M!==this._scatterKey,w=S!==this._lastPaintRevision,A=v||w&&(!f||f.all);this._scatterKey=M,this._lastPaintRevision=S,this._pendingRevision=u,!v&&w&&f&&!f.all&&e!=="planet"&&this._invalidateBounds(f),e==="planet"?this._updatePlanet({camera:t,center:y,params:a,planetSampler:l,scatterChanged:A}):this._updateFlat({mode:e,center:y,params:a,sampler:s,scatterChanged:A,synchronous:!n||p,bounds:g,swap:p}),this._diagnostics.buildMs=performance.now()-b,this._diagnostics.surfaceReadbacks=s?.surfaceField?.readbackCount??s?.surfaceReadbacks??0}_syncCustomModels(e){const t=new Set;for(const a of e){if(!a.model)continue;t.add(a.id);const n=this._customModels.get(a.id);if(n?.source===a.model.data)continue;n?.parts&&Te(n.parts);const o={source:a.model.data,parts:null,error:null};this._customModels.set(a.id,o),Na(a.model).then(s=>{if(this._disposed||this._customModels.get(a.id)!==o){Te(s);return}o.parts=s.map(l=>({geometry:l.geometry,material:Eo(l.material)})),this._scatterKey=""}).catch(s=>{this._customModels.get(a.id)===o&&(o.error=s,console.warn(`Could not load imported prop ${a.model.name}:`,s))})}for(const[a,n]of this._customModels)t.has(a)||(n.parts&&Te(n.parts),this._customModels.delete(a))}_resolveCenter(e,t,a,n=null){if(e==="studio"){if(n)return this._centerScratch.set(n.x,0,n.z);const o=a/2;return this._centerScratch.set(B(t.position.x,-o,o),0,B(t.position.z,-o,o))}return this._centerScratch.copy(t.position)}_updateFlat({mode:e,center:t,params:a,sampler:n,scatterChanged:o,synchronous:s,bounds:l=null,swap:i=!1}){if(!n)return;!i&&this._shown&&(this._shown=null,this._rebuildPending=!1),o&&i&&this._shown?this._rebuildPending=!0:o&&(i&&this._sectors.size&&this.scatterSettled?(this._shown=this._sectors,this._sectors=new Map):this._sectors.clear(),this._scatterRevision=this._pendingRevision,this._buildQueue.length=0,this._queued.clear(),this._sectorJob=null);const u=Math.max(32,a.propsCullDistance||760)*this._qualityBudget.distanceScale,d=this._lastCenter.distanceToSquared(t)>=16,h=Math.floor(t.x/this._sectorSize),f=Math.floor(t.z/this._sectorSize),p=`${h}:${f}:${this._quality}`,g=new Set,m=Math.ceil(u/this._sectorSize)+1,b=[];for(let T=f-m;T<=f+m;T++)for(let R=h-m;R<=h+m;R++){const P=(R+.5)*this._sectorSize,L=(T+.5)*this._sectorSize;if(Math.hypot(P-t.x,L-t.z)>u+this._sectorSize*.72||l&&(R*this._sectorSize>=l.maxX||(R+1)*this._sectorSize<=l.minX||T*this._sectorSize>=l.maxZ||(T+1)*this._sectorSize<=l.minZ))continue;const F=`${R},${T}`;g.add(F),!this._sectors.has(F)&&!this._queued.has(F)&&b.push({key:F,sx:R,sz:T,d:Math.hypot(P-t.x,L-t.z)})}for(const T of this._sectors.keys())g.has(T)||this._sectors.delete(T);b.sort((T,R)=>T.d-R.d);for(const T of b)this._buildQueue.push(T),this._queued.add(T.key);this._desiredSectors=g;const y=o||d||p!==this._centerSectorKey||b.length>0||this._groundDirty;this._centerSectorKey=p,this._lastCenter.copy(t);let S=!1;const x=performance.now(),M=this._shown?x+Co:s?1/0:x+this._qualityBudget.buildMs,v=this._buildQueue.length>0;v&&n.beginBatch?.(t.x,t.z);try{for(;this._buildQueue.length&&!(S&&performance.now()>=M);){const T=this._buildQueue[0];if(!this._desiredSectors.has(T.key)){this._buildQueue.shift(),this._queued.delete(T.key),this._sectorJob?.key===T.key&&(this._sectorJob=null);continue}if(this._sectorJob?.key!==T.key&&(this._sectorJob=this._beginFlatSector(T.key,T.sx,T.sz,a)),!this._stepFlatSector(this._sectorJob,a,n,M))break;this._buildQueue.shift(),this._queued.delete(T.key),this._sectors.set(T.key,this._sectorJob.buckets),this._sectorJob=null,S=!0}}finally{v&&n.endBatch?.()}let w=!1;this._shown&&!this._buildQueue.length&&!this._sectorJob&&(this._shown=null,w=!0,this._rebuildPending&&(this._rebuildPending=!1,this._shown=this._sectors,this._sectors=new Map,this._scatterRevision=this._pendingRevision));const A=!!this._shown&&!w&&!d&&!this._groundDirty;w||(y||S)&&!A?this._commitFlat(t,u,a):this._diagnostics.cacheHits++,this._diagnostics.sectors=this._sectors.size,this._diagnostics.queuedSectors=this._buildQueue.length}get scatterSettled(){return!this._buildQueue.length&&!this._sectorJob&&!this._shown}get scatterRevision(){return this._scatterRevision}_invalidateBounds(e){const t=Math.floor(e.minX/this._sectorSize),a=Math.floor(e.maxX/this._sectorSize),n=Math.floor(e.minZ/this._sectorSize),o=Math.floor(e.maxZ/this._sectorSize);for(let s=n;s<=o;s++)for(let l=t;l<=a;l++){const i=`${l},${s}`;this._sectors.delete(i),this._sectorJob?.key===i&&(this._sectorJob=null),this._queued.has(i)&&(this._queued.delete(i),this._buildQueue=this._buildQueue.filter(c=>c.key!==i))}}_buildFlatSector(e,t,a,n){const o=this._beginFlatSector(`${e},${t}`,e,t,a);return this._stepFlatSector(o,a,n,1/0),o.buckets}_beginFlatSector(e,t,a,n){const o=t*this._sectorSize,s=a*this._sectorSize;return{key:e,buckets:we(),minX:o,minZ:s,maxX:o+this._sectorSize,maxZ:s+this._sectorSize,master:B(n.propsDensity??.65,0,2),typeIndex:0,gz:null,gx:null,candidates:0}}_stepFlatSector(e,t,a,n){const{buckets:o,minX:s,minZ:l,maxX:i,maxZ:c,master:u}=e;for(;e.typeIndex<Be.length;e.typeIndex++,e.gz=null){const d=e.typeIndex,h=Be[d],f=this._assetsByType?.[h.id]||[],p=f.length?1:0,g=h.cellSize,m=Math.floor(s/g),b=Math.ceil(i/g),y=Math.floor(l/g),S=Math.ceil(c/g),x=B(t[h.densityParam]??1,0,2);if(!(u<=0||x<=0||p<=0))for(e.gz==null&&(e.gz=y,e.gx=m);e.gz<S;e.gz++,e.gx=m){const M=e.gz;for(;e.gx<b;e.gx++){if(!(++e.candidates&31)&&performance.now()>=n)return!1;const v=e.gx,w=31+d*101,A=E(v+w,M-17,t.seed),T=E(v-43,M+w,t.seed),R=v*g+(A-.5)*g*.84,P=M*g+(T-.5)*g*.84;if(R<s||R>=i||P<l||P>=c||this._containsPoint&&!this._containsPoint(R,P)||(h.id==="broadleaf"||h.id==="conifer")&&!(E(v*3+w,M*7-w,t.seed)<(t.propsForest??0)*.7)&&!this._treeSpacingWinner(v,M,t.seed,w))continue;const L=E(v+w*2,M-w*3,t.seed),F=a.paintDensityForTypeAt?.(h.id,R,P)??(h.id==="grass"||h.id==="flower"?a.paintDensityAt?.(R,P)??0:0),q=h.id==="broadleaf"||h.id==="conifer"?1+B(t.propsForest??0,0,1)*1.2:1,ue=B(u*(x+F)*p*(h.density??1)*q,0,1);if(L>ue)continue;const de=a.sampleAt(R,P);this._diagnostics.samples++;const H=jt(R,P,t.seed,w);if(!$t(h,de,t,{roll:L,macro:H}))continue;const he=Rt(f,E(v-w*5,M+w*7,t.seed));he&&o[h.render].push(this._composeItem(h,de,v,M,t,L,null,he))}}}return this._diagnostics.cacheMisses++,!0}_treeSpacingWinner(e,t,a,n){const o=E(e+n,t-n,a);return o>=E(e-1+n,t-n,a)&&o>=E(e+1+n,t-n,a)&&o>=E(e+n,t-1-n,a)&&o>=E(e+n,t+1-n,a)}_composeItem(e,t,a,n,o,s,l=null,i=null){const c=E(a+29,n+11,o.seed);let u=X(e.scaleRange[0],e.scaleRange[1],c);e.scaleParam&&(u*=B(o[e.scaleParam]??1,.05,2.5));const d=e.rootDepth??u*(e.rootDepthRatio??0);let h,f,p=null,g=e.alignAmount??(e.alignMode===se.NORMAL?1:0);if(l){const w=t.surfaceRadius-d;h=[l.x*w,l.y*w,l.z*w],e.alignMode===se.UPRIGHT?f=[l.x,l.y,l.z]:f=[X(l.x,t.normal.x,g),X(l.y,t.normal.y,g),X(l.z,t.normal.z,g)],g=1}else{const[w,A,T]=t.position;h=[w,A-d,T],f=[t.normal.x,t.normal.y,t.normal.z],p=A}let m=u;if(e.id==="grass"){const w=X(.85,1.8,E(a+61,n-23,o.seed));m=[w,u,w]}else e.id==="rock"&&(m=[u*X(.75,1.45,E(a+61,n-23,o.seed)),u*X(.55,.95,E(a-19,n+67,o.seed)),u*X(.7,1.35,E(a+101,n+7,o.seed))]);if(i){const w=i.scale,A=i.width,T=i.height;Array.isArray(m)?m=[m[0]*w*A,m[1]*w*T,m[2]*w*A]:A===T?m*=w*A:m=[m*w*A,m*w*T,m*w*A]}const b=e.id==="grass"?Rr(t):e.id==="rock"?kr(t):e.id==="broadleaf"?Ut(t,!1):e.id==="conifer"?Ut(t,!0):Ar(E(a+3,n+41,o.seed)),y=X(.86,1.1,E(a-71,n+13,o.seed)),S=(E(a+37,n-59,o.seed)-.5)*(e.id==="rock"?.05:.1),x=e.id==="flower"?b:[b[0]*(y+S),b[1]*y,b[2]*(y-S)],M=ca(i),v=i?.model?M:i?x.map((w,A)=>X(w,M[A],.68)):x;return{render:e.render,pos:h,normal:f,yaw:E(a,n,o.seed)*Math.PI*2,scale:m,alignAmount:g,tint:v,priority:s,assetId:i?.id,ground:p}}_commitFlat(e,t,a){const n=we();for(const o of(this._shown??this._sectors).values())for(const s of Object.keys(n))n[s].push(...o[s]);this._groundDirty=!1,this._commitBuckets(n,e,t,a,!1)}_updatePlanet({camera:e,params:t,planetSampler:a,scatterChanged:n}){if(!a)return;const o=this._planetCamDir.copy(e.position).normalize(),s=Math.max(32,t.propsCullDistance||760)*this._qualityBudget.distanceScale,l=Math.max(1,t.planetRadius||16e3),i=Math.max(0,e.position.length()-l),c=this._sectorSize/Math.max(1,t.planetRadius||16e3),u=Math.asin(B(o.y,-1,1)),d=Math.atan2(o.z,o.x),h=i<=Math.max(1e3,s*1.5),f=h?Math.round(i/Math.max(8,s*.08)):"orbit",p=`${Math.round(u/c)}:${Math.round(d/c)}:${f}:${this._quality}:${this._scatterKey}`;if(!h){n||p!==this._lastPlanetKey||this._planetBuildState?(this._planetBuildState=null,this._lastPlanetKey=p,this._commitBuckets(we(),e.position,s,t,!0),this._diagnostics.sectors=0,this._diagnostics.queuedSectors=0):this._diagnostics.cacheHits++;return}const g=n||p!==this._lastPlanetKey;if(!g&&!this._planetBuildState){this._diagnostics.cacheHits++;return}if(this._lastPlanetKey=p,g){const y=Math.abs(o.y)<.96?this._planetRef.set(0,1,0):this._planetRef.set(1,0,0),S=this._planetT1.crossVectors(y,o).normalize(),x=this._planetT2.crossVectors(o,S).normalize();this._commitBuckets(we(),e.position,s,t,!0),this._planetBuildState=this._createPlanetBuildState({key:p,dir:o,t1:S,t2:x,radius:s,params:t,planetSampler:a})}const m=this._planetBuildState;(this._processPlanetBuild(m)||m.complete)&&this._commitBuckets(m.buckets,e.position,s,t,!0),this._diagnostics.sectors=1,this._diagnostics.queuedSectors=m.complete?0:1,m.complete&&(this._diagnostics.cacheMisses++,this._planetBuildState=null)}_createPlanetBuildState({key:e,dir:t,t1:a,t2:n,radius:o,params:s,planetSampler:l}){const i=B(s.propsDensity??.65,0,2),c=[Math.ceil(this._qualityBudget.trees*.55),Math.floor(this._qualityBudget.trees*.45)],u={grass:this._qualityBudget.grass,flower:this._qualityBudget.flowers,rock:this._qualityBudget.rocks,broadleaf:c[0],conifer:c[1]},d=Be.map((h,f)=>{const p=Math.ceil(o/h.cellSize),g=B(s[h.densityParam]??1,0,2),m=this._assetsByType?.[h.id]||[],b=m.length?1:0,y=B(i*g*b*(h.density??1),0,1),S=Math.max(1,Math.PI*(o/h.cellSize)**2);return{desc:h,assets:m,typeIndex:f,range:p,gx:-p,gy:-p,salt:31+f*101,preGate:Math.min(y,u[h.id]*1.7/S)}});return{key:e,dir:t.clone(),t1:a.clone(),t2:n.clone(),radius:o,params:s,planetSampler:l,types:d,typeIndex:0,buckets:we(),complete:!1}}_processPlanetBuild(e){if(!e||e.complete)return!1;const t=performance.now();let a=!1,n=0;for(;e.typeIndex<e.types.length;){const o=e.types[e.typeIndex],{desc:s,range:l,salt:i}=o;if(o.gy>l){e.typeIndex++;continue}const c=o.gx,u=o.gy;if(o.gx++,o.gx>l&&(o.gx=-l,o.gy++),n++,o.preGate>0&&(!(s.id==="broadleaf"||s.id==="conifer")||this._treeSpacingWinner(c,u,e.params.seed,i))){const d=c*s.cellSize+(E(c+i,u-17,e.params.seed)-.5)*s.cellSize*.84,h=u*s.cellSize+(E(c-43,u+i,e.params.seed)-.5)*s.cellSize*.84;if(Math.hypot(d,h)<=e.radius){const f=E(c+i*2,u-i*3,e.params.seed);if(f<=o.preGate){const p=this._planetDir.copy(e.dir).multiplyScalar(e.params.planetRadius).addScaledVector(e.t1,d).addScaledVector(e.t2,h).normalize(),g=e.planetSampler.sampleAt3D(p.x,p.y,p.z);this._diagnostics.samples++;const m=jt(c*s.cellSize,u*s.cellSize,e.params.seed,i);if($t(s,g,e.params,{roll:f,macro:m})){const b=Rt(o.assets,E(c-i*5,u+i*7,e.params.seed));if(!b)continue;e.buckets[s.render].push(this._composeItem(s,g,c,u,e.params,f,p,b)),a=!0}}}}if(!(n&63)&&performance.now()-t>=this._qualityBudget.buildMs)return a}return e.complete=!0,a}_commitBuckets(e,t,a,n,o=!1){const s=this._qualityBudget,l=o?H=>Math.hypot(H.pos[0]-t.x,H.pos[1]-t.y,H.pos[2]-t.z):H=>Math.hypot(H.pos[0]-t.x,H.pos[2]-t.z),i=(H,he,Ee=a)=>H.filter(fe=>l(fe)<=Ee).sort((fe,Pe)=>Pe.priority-fe.priority).slice(0,he),c=Math.min(a,s.grassDistance),u=Math.min(c,s.grassDistance*.78),d=i(e.grass,s.grass,c),h=i(e.flower,s.flowers,u),f=i(e.rock,s.rocks),p=Math.ceil(s.trees*.55),g=i(e.broadleaf,p),m=i(e.conifer,Math.max(0,s.trees-p)),b=Math.max(24,n.propsLodDistance||280),y=Math.min(b,s.nearDistance),S=(H,he=y)=>{const Ee=[],fe=[];for(const Pe of H)(l(Pe)<he?Ee:fe).push(Pe);return[Ee,fe]},[x,M]=S(d,Math.min(y,c*.6)),[v,w]=S(f),[A,T]=S(g),[R,P]=S(m),L=B(y*.12,6,28),F=Math.min(y,c*.6),q=B(c*.1,8,36),ue=B(u*.12,6,28),de=B(a*.06,10,42);this._fadeRanges={grassNear:[0,0,F-L,F+L],grassMid:[F-L,F+L,c-q,c],flowers:[0,0,u-ue,u],rocksNear:[0,0,y-L,y+L],rocksFar:[y-L,y+L,a-de,a],broadleafNear:[0,0,y-L,y+L],broadleafFar:[y-L,y+L,a-de,a],coniferNear:[0,0,y-L,y+L],coniferFar:[y-L,y+L,a-de,a]},this._replaceMeshes({grassNear:x,grassMid:M,flowers:h,rockNear:v,rockFar:w,broadleafNear:A,broadleafFar:T,coniferNear:R,coniferFar:P})}_replaceMeshes(e){const t=new Set,a=l=>!!this._customModels.get(l.assetId)?.parts,n=[["grass-near",this.grassNearGeometry,this.grassNearMaterial,e.grassNear.filter(l=>!a(l)),"grassNear"],["grass-mid",this.grassMidGeometry,this.grassMidMaterial,e.grassMid.filter(l=>!a(l)),"grassMid"],["flowers",this.flowerGeometry,this.flowerMaterial,e.flowers.filter(l=>!a(l)),"flowers"],["rocks-near",this.rockNearGeometry,this.rockMaterial,e.rockNear.filter(l=>!a(l)),"rocksNear"],["rocks-far",this.rockFarGeometry,this.rockMaterial,e.rockFar.filter(l=>!a(l)),"rocksFar"],["broadleaf-near",this.broadleafNearGeometry,this.treeMaterial,e.broadleafNear.filter(l=>!a(l)),"broadleafNear"],["broadleaf-far",this.broadleafFarGeometry,this.treeMaterial,e.broadleafFar.filter(l=>!a(l)),"broadleafFar"],["conifer-near",this.coniferNearGeometry,this.treeMaterial,e.coniferNear.filter(l=>!a(l)),"coniferNear"],["conifer-far",this.coniferFarGeometry,this.treeMaterial,e.coniferFar.filter(l=>!a(l)),"coniferFar"]];for(const[l,i]of Object.entries(e)){const c=new Map;for(const u of i)a(u)&&(c.has(u.assetId)||c.set(u.assetId,[]),c.get(u.assetId).push(u));for(const[u,d]of c){const h=u.replace(/[^a-z0-9_-]/gi,"_");this._customModels.get(u).parts.forEach((p,g)=>{n.push([`custom-${h}-${l}-${g}`,p.geometry,p.material,d,l])})}}let o=0,s=0;for(const[l,i,c,u,d]of n){const h=this._liveGround&&!l.startsWith("custom-")?1:0;if(this._updateInstanced(l,i,c,u,t,d,h),u.length){s++;const f=i.index?i.index.count:i.getAttribute("position").count,p=Math.min(f,i.drawRange.count)/3;o+=p*u.length}}for(const[l,i]of this._meshPool)t.has(l)||(i.count=0);this.meshes=[...this._meshPool.values()],this._diagnostics.instances={grass:e.grassNear.length+e.grassMid.length,flowers:e.flowers.length,rocks:e.rockNear.length+e.rockFar.length,trees:e.broadleafNear.length+e.broadleafFar.length+e.coniferNear.length+e.coniferFar.length},this._diagnostics.lod=Object.fromEntries(Object.entries(e).map(([l,i])=>[l,i.length])),this._diagnostics.triangles=o,this._diagnostics.drawCalls=s}_updateInstanced(e,t,a,n,o,s=null,l=0){let i=this._meshPool.get(e);if(!i&&!n.length)return;if(!i||i.instanceMatrix.count<n.length||i.geometry!==t||i.material!==a){const d=Math.max(16,2**Math.ceil(Math.log2(n.length||1)));i&&(this.group.remove(i),i.dispose?.()),i=new vt(t,a,d),i.name=`procedural-${e}`,i.frustumCulled=!1,i.instanceMatrix.setUsage(zn),this._meshPool.set(e,i),this.group.add(i)}i.count=n.length,o.add(e),i.userData.propGrounded=l;const c=s||e.replace(/-([a-z])/g,(d,h)=>h.toUpperCase()),u=this._fadeRanges?.[c]||[0,0,1e6,1000001];i.userData.propFadeRanges=u,i.onBeforeRender=(d,h,f)=>{const p=i.material.userData.propFadeUniforms;p&&(p.center.value.copy(f.position),p.ranges.value.fromArray(i.userData.propFadeRanges),p.groundShift&&(p.groundShift.value=i.userData.propGrounded),i.material.uniformsNeedUpdate=!0)};for(let d=0;d<n.length;d++){const h=n[d];this._tmpPos.fromArray(h.pos),l&&h.ground!=null&&(this._tmpPos.y-=h.ground),this._tmpNormal.fromArray(h.normal).normalize(),this._qFull.setFromUnitVectors(this._up,this._tmpNormal),this._qAlign.copy(this._qIdentity).slerp(this._qFull,h.alignAmount??1),this._qYaw.setFromAxisAngle(this._up,h.yaw),this._qAlign.multiply(this._qYaw),Array.isArray(h.scale)?this._tmpScale.fromArray(h.scale):this._tmpScale.setScalar(h.scale),this._tmpMat.compose(this._tmpPos,this._qAlign,this._tmpScale),i.setMatrixAt(d,this._tmpMat),this._tmpColor.fromArray(h.tint||[1,1,1]),i.setColorAt(d,this._tmpColor)}i.instanceMatrix.needsUpdate=!0,i.instanceColor&&(i.instanceColor.needsUpdate=!0)}setMiniLightMap(e,t=512,a=!1){this._miniLight.tex.value=e||null,this._miniLight.enabled.value=e?1:0,this._miniLight.half.value=t;const n=!!(a&&e);n!==this._liveGround&&(this._groundDirty=!0),this._liveGround=n}tickWind(e,t){const a=this.windUniforms;a.uTime.value=e,a.uWindStrength.value=.3*Math.max(0,t?.propsWind??.6),a.uWindSpeed.value=t?.propsWindSpeed??1.6,a.uGustIntensity.value=t?.propsGust??.45}getDiagnostics(){return{...this._diagnostics,instances:{...this._diagnostics.instances},lod:{...this._diagnostics.lod},quality:this._quality}}_clearMeshes(){for(const e of this._meshPool.values())this.group.remove(e);this._meshPool.clear(),this.meshes=[]}dispose(){this._disposed=!0,this._clearMeshes(),this._sectors.clear(),this._shown=null,this._liveGround=!1,this._planetBuildState=null,this._buildQueue.length=0,this.scene.remove(this.group),[this.grassNearGeometry,this.grassMidGeometry,this.flowerGeometry,this.rockNearGeometry,this.rockFarGeometry,this.broadleafNearGeometry,this.broadleafFarGeometry,this.coniferNearGeometry,this.coniferFarGeometry].forEach(e=>e.dispose()),[this.grassNearMaterial,this.grassMidMaterial,this.flowerMaterial,this.treeMaterial,this.rockMaterial].forEach(e=>e.dispose());for(const e of this._customModels.values())e.parts&&Te(e.parts);this._customModels.clear()}}const Wa=Un(tn()),Oa=`
uniform float uTime;
uniform float uWaterAnim;
uniform float uWaterTier;
uniform float uWaveComplexity;
uniform float uWaveSpeed;
uniform float uWaveScale;
uniform float uWaveStrength;
uniform float uSmallWaveStr;
uniform float uLargeWaveStr;
uniform vec2 uWaveDir;
uniform float uAnimSpeed;
uniform vec2 uGeometryFocus;
uniform float uGeometryDisplacementEnabled;
${Wn}

varying vec3 vWorldPos;

${Sa}

float waterConcentratedGridAxis(float coordinate, float focus) {
  float u = coordinate + 0.5;
  float densityPower = 1.72;
  if (u < 0.5) {
    float sideT = u * 2.0;
    return focus - (focus + 0.5)
      * pow(max(1.0 - sideT, 0.0), densityPower);
  }
  float sideT = (u - 0.5) * 2.0;
  return focus + (0.5 - focus)
    * pow(max(sideT, 0.0), densityPower);
}

void main() {
  float geometryEnabled = uGeometryDisplacementEnabled
    * step(2.5, uWaterTier);
  vec3 localPosition = position;
  if (geometryEnabled > 0.5) {
    localPosition.x = waterConcentratedGridAxis(
      position.x,
      clamp(uGeometryFocus.x, -0.42, 0.42)
    );
    localPosition.z = waterConcentratedGridAxis(
      position.z,
      clamp(uGeometryFocus.y, -0.42, 0.42)
    );
  }

  vec4 wp = modelMatrix * vec4(localPosition, 1.0);
  if (geometryEnabled > 0.5) {
    float crest;
    float t = uTime * uWaterAnim * uAnimSpeed;
    vec3 displacement = waterCinematicDisplacement(wp.xz, t, crest);
    float distanceFade = 1.0 - smoothstep(
      900.0,
      2200.0,
      length(cameraPosition.xz - wp.xz)
    );
    wp.xyz += displacement * distanceFade;
  }
  vWorldPos = wp.xyz;
  gl_Position = waterClipPosition(wp);
}
`,Fo=(r,e=!1)=>{const{dependencies:t,terrainHeightFunction:a}=jn(r,e);return`
precision highp float;

${On}
${Gn}
${t}
${Vn}
${Hn}
${a}
${mr}
${$n}

uniform float uWaterAnim;
uniform float uWaterFadeStart;
uniform float uWaterFadeEnd;

uniform float uWaterQuality;
uniform float uWaterDetail;
uniform float uWaterReflection;
uniform float uWaveComplexity;
uniform float uRoughness;
uniform float uReflectionQuality;
uniform float uMicroWaveDetail;
uniform float uSkyReflectionEnabled;
uniform float uBiomeColorEnabled;
uniform float uBiomeColorStrength;
uniform float uWaterNaturalColor;

// realistic water controls
uniform float uWaterTier;          // 1=realistic, 2=volumetric, 3=cinematic
uniform float uWaterOpacity;
uniform float uFresnelStrength;
uniform float uRefractionStrength;
uniform float uSpecularStrength;
uniform float uDepthColorStr;
uniform float uDepthOpacityStr;
uniform float uMaxVisibleDepth;
uniform float uDepthFalloff;
uniform float uShallowDist;
uniform float uDeepDist;
uniform float uAbsorptionStr;
uniform float uWaveSpeed;
uniform float uWaveScale;
uniform float uWaveStrength;
uniform float uSmallWaveStr;
uniform float uLargeWaveStr;
uniform float uNormalIntensity;
uniform vec2  uWaveDir;
uniform float uAnimSpeed;
uniform float uFoamEnabled;
uniform float uFoamStrength;
uniform float uFoamWidth;
uniform float uFoamSoftness;
uniform float uFoamAnimSpeed;
uniform float uSlopeFoam;
uniform float uCliffFoam;
uniform float uCausticsStr;
uniform float uCausticMinDepth;
uniform float uCausticMinDepthFalloff;
uniform float uRefractionQual;
uniform float uFoamQual;
uniform float uCausticsQual;
uniform sampler2D uSceneColor;
uniform sampler2D uSceneDepth;
uniform vec2 uSceneTexelSize;
uniform vec2 uSceneViewportInv;
uniform float uSceneNear;
uniform float uSceneFar;
uniform float uSceneRefractionEnabled;
uniform sampler2D uPlanarReflection;
uniform mat4 uPlanarReflectionMatrix;
uniform vec2 uPlanarReflectionTexelSize;
uniform float uPlanarReflectionEnabled;
uniform vec2 uGeometryFocus;
uniform float uGeometryDisplacementEnabled;
uniform float uDebugMode;          // see WaterDebugViews / setWaterDebugMode
uniform float uVisualFoamBreakup;
uniform float uVisualWetSandRange;
uniform float uVisualShallowWaterSoftness;
uniform int uWaterTraceSteps;      // reflection height-field march, 0 = off
uniform mat4 projectionMatrix;

varying vec3 vWorldPos;

${pr}
${br}
${Sa}
${vr}
${e?`
vec4 waterBiomeClimateAt(vec2 xz) {
  float available = 0.0;
  vec4 field = infiniteFieldSampleAt(xz, available);
  vec4 result = vec4(0.0);
  if (available > 0.5) {
    float region = fbm3((xz * uFrequency + uSeedOffset) * 0.700 + vec2(631.4, 199.2));
    result = vec4(field.g, field.b, field.a, region);
  } else {
    Climate climate = climateAt(xz * uFrequency + uSeedOffset);
    result = vec4(climate.temp, climate.moist, climate.cont, climate.region);
  }
  return result;
}

float waterBiomeClimateAvailable() {
  return 1.0;
}
`:`
vec4 waterBiomeClimateAt(vec2 xz) {
  vec4 result = vec4(0.0);
  if (uUseWaterTerrainBiomeTex > 0.5) {
    // the bake holds temp, moist, cont, erosion; region jitter is evaluated live
    vec4 baked = textureLod(uWaterTerrainBiomeTex, waterBakedUvAt(xz), 0.0);
    float region = fbm3((xz * uFrequency + uSeedOffset) * 0.700 + vec2(631.4, 199.2));
    result = vec4(baked.r, baked.g, baked.b, region);
  } else {
    Climate climate = climateAt(xz * uFrequency + uSeedOffset);
    result = vec4(climate.temp, climate.moist, climate.cont, climate.region);
  }
  return result;
}

float waterBiomeClimateAvailable() {
  return 1.0;
}
`}

float terrainHeightAt(vec2 xz) {
  return waterTerrainHeightAt(xz);
}

vec4 waterPaintedBiomeAt(vec2 xz) {
  if (uPaintEnabled < 0.5) return vec4(0.0);
  vec2 uv = xz / max(uPaintBoardSize, 1.0) + vec2(0.5);
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) {
    return vec4(0.0);
  }
  return textureLod(uPaintBiomeTexture, uv, 0.0) * uPaintOpacity;
}

// Broad biome weights for the water above each point. The climate fields and
// filtered Studio bake keep transitions gradual across biome borders.
// x = desert, y = tropical, z = wetland, w = alpine; canyon comes from paint.
vec4 waterBiomeWeights(vec2 xz, out float canyon, out float strength) {
  vec4 climate = waterBiomeClimateAt(xz);
  float borderJitter = (climate.a - 0.5) * 0.16;
  float hot = smoothstep(0.52, 0.76, climate.r + borderJitter);
  float cold = smoothstep(0.34, 0.12, climate.r + borderJitter);
  float dry = smoothstep(0.56, 0.28, climate.g - borderJitter);
  float wet = smoothstep(0.54, 0.80, climate.g + borderJitter);
  float coastal = smoothstep(0.58, 0.30, climate.b);
  float inland = smoothstep(0.42, 0.72, climate.b);

  vec4 painted = waterPaintedBiomeAt(xz);
  vec4 weights = vec4(
    max(hot * dry, painted.r),
    hot * wet,
    max(wet * coastal * (1.0 - hot * 0.35), painted.b),
    max(cold * inland, painted.a)
  );
  canyon = painted.g;

  float paintedAvailable = max(max(painted.r, painted.g), max(painted.b, painted.a));
  float available = max(waterBiomeClimateAvailable(), paintedAvailable);
  strength = uBiomeColorEnabled * clamp(available, 0.0, 1.0);
  return weights;
}

// Relative tint for the palette colours, so custom palettes and water presets
// remain authoritative when Natural Water Color is lowered.
vec3 waterBiomeColorMultiplier(vec4 weights, float canyon, float strength) {
  vec3 tint = vec3(1.0);
  tint = mix(tint, vec3(0.88, 1.07, 1.12), weights.x * 0.70);
  tint = mix(tint, vec3(0.76, 1.12, 1.01), weights.y * 0.78);
  tint = mix(tint, vec3(0.72, 0.99, 0.76), weights.z * 0.82);
  tint = mix(tint, vec3(0.82, 0.94, 1.11), weights.w * 0.72);
  tint = mix(tint, vec3(0.94, 1.03, 0.92), canyon * 0.55);
  return mix(
    vec3(1.0),
    tint,
    clamp(strength * uBiomeColorStrength, 0.0, 1.5)
  );
}

// Physically plausible clear-water colours (linear). Shallow is sunlit sand
// seen through a few metres of water; deep is the open-water body. Each biome
// swaps in its own water: lagoon turquoise, clear desert aqua, murky wetland,
// milky glacial melt and silty canyon rivers.
void waterNaturalColors(
  vec4 weights,
  float canyon,
  float strength,
  out vec3 natShallow,
  out vec3 natDeep
) {
  // Lake/coastal water: green penetrates about as far as blue, so sand
  // reads turquoise; open water is a deep teal rather than electric blue.
  natShallow = vec3(0.020, 0.400, 0.380);
  natDeep = vec3(0.006, 0.070, 0.100);
  float amount = clamp(strength * uBiomeColorStrength / 0.55, 0.0, 1.0);
  vec4 w = weights * amount;
  float c = canyon * amount;
  natShallow = mix(natShallow, vec3(0.010, 0.520, 0.500), w.y);
  natDeep = mix(natDeep, vec3(0.004, 0.100, 0.150), w.y);
  natShallow = mix(natShallow, vec3(0.030, 0.430, 0.540), w.x);
  natDeep = mix(natDeep, vec3(0.006, 0.072, 0.135), w.x);
  natShallow = mix(natShallow, vec3(0.085, 0.150, 0.055), w.z);
  natDeep = mix(natDeep, vec3(0.018, 0.042, 0.022), w.z);
  natShallow = mix(natShallow, vec3(0.110, 0.330, 0.380), w.w);
  natDeep = mix(natDeep, vec3(0.040, 0.150, 0.180), w.w);
  natShallow = mix(natShallow, vec3(0.120, 0.210, 0.150), c);
  natDeep = mix(natDeep, vec3(0.026, 0.062, 0.058), c);
}

// Cheap cross-kernel smoothing for depth tint. Reuses center sample when provided.
// The taps run in a loop with a uniform bound (always 4) so the compiled
// program keeps ONE inlined height lookup instead of one per tap.
uniform int uWaterHeightTaps;

float smoothedFloorHeight(vec2 xz, float centerH) {
  float e = mix(8.0, 16.0, clamp(uVisualShallowWaterSoftness, 0.0, 1.0));
  float sum = centerH;
  for (int tap = 0; tap < uWaterHeightTaps; tap++) {
    vec2 offset = tap == 0 ? vec2(e, 0.0)
      : tap == 1 ? vec2(-e, 0.0)
      : tap == 2 ? vec2(0.0, e)
      : vec2(0.0, -e);
    sum += waterTerrainKernelHeightAt(xz + offset);
  }
  return sum * 0.2;
}

float slopeFromCenter(vec2 xz, float centerH) {
  float e = 4.0;
  vec2 heights = vec2(centerH);
  for (int tap = 0; tap < uWaterHeightTaps / 2; tap++) {
    heights[tap] = waterTerrainKernelHeightAt(xz + (tap == 0 ? vec2(e, 0.0) : vec2(0.0, e)));
  }
  return length(heights - vec2(centerH)) / e;
}

// Sine-free hash (stable at large world coordinates).
float waterGlintHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float waterLinearSceneDepth(float rawDepth) {
  float z = rawDepth * 2.0 - 1.0;
  return (2.0 * uSceneNear * uSceneFar)
    / max(uSceneFar + uSceneNear - z * (uSceneFar - uSceneNear), 0.0001);
}


float waterReflectionTraceAvailable() {
#ifdef INFINITE_MODE
  return 0.0;
#else
  // Only the published bake makes the march cheap enough to run per pixel.
  return uUseWaterTerrainBiomeTex;
#endif
}

// March a mirrored ray through the baked terrain height field. Each step
// advances by a fraction of the ray's height above the terrain, so it races
// across open air and slows near banks and ridges instead of skipping thin
// features; a short bisection then pins the hit. Returns 1 on a hit.
float waterTraceTerrain(
  vec3 origin,
  vec3 dir,
  float jitter,
  out vec3 hitPos,
  out float traveled
) {
  hitPos = origin;
  traveled = 0.0;
  float rise = max(dir.y, 0.002);
  float tEnd = (uHeightScale * 1.05 - origin.y) / rise;
  // Leave the march where the ray exits the baked area.
  vec2 bakeMin = uBakeOrigin;
  vec2 bakeMax = uBakeOrigin + uBakeSpan;
  vec2 safeDir = vec2(
    abs(dir.x) < 1e-5 ? 1e-5 : dir.x,
    abs(dir.z) < 1e-5 ? 1e-5 : dir.z
  );
  vec2 exitT = max(
    (bakeMin - origin.xz) / safeDir,
    (bakeMax - origin.xz) / safeDir
  );
  tEnd = min(tEnd, min(exitT.x, exitT.y));
  if (tEnd <= 0.0) return 0.0;
  float prevT = 0.0;
  float tCur = 0.4 + jitter * 0.6;
  for (int i = 0; i < uWaterTraceSteps; i++) {
    vec3 pos = origin + dir * tCur;
    float gap = pos.y - waterBakedHeightAt(pos.xz);
    if (gap < 0.0) {
      float lo = prevT;
      float hi = tCur;
      for (int r = 0; r < 5; r++) {
        float mid = 0.5 * (lo + hi);
        vec3 midPos = origin + dir * mid;
        if (midPos.y < waterBakedHeightAt(midPos.xz)) hi = mid;
        else lo = mid;
      }
      traveled = hi;
      hitPos = origin + dir * hi;
      return 1.0;
    }
    prevT = tCur;
    tCur += max(gap * 0.55, 0.5 + tCur * 0.012);
    if (tCur > tEnd) return 0.0;
  }
  return 0.0;
}

// Lit palette estimate for reflected terrain the scene capture cannot see
// (off screen, or Realistic tier without a capture). Height bands follow the
// terrain shader loosely; distance hazes it into the fog like the real thing.
vec3 waterReflectedTerrainEstimate(vec3 hitPos, float pathLength) {
  float h01 = clamp(hitPos.y / max(uHeightScale, 1.0), 0.0, 1.0);
  vec3 albedo = mix(uColGrass, uColForest, 0.55);
  albedo = mix(albedo, uColDryGrass, smoothstep(0.22, 0.45, h01) * 0.6);
  albedo = mix(albedo, uColRock, smoothstep(0.35, 0.70, h01));
  albedo = mix(
    albedo,
    uColSnow,
    smoothstep(uSnowLine - 0.04, uSnowLine + 0.10, h01)
  );
  albedo *= uPaletteTint;
  vec3 light = uTerrainSunCol * uTerrainSunIntensity * 0.45
    + uTerrainSkyAmb * 0.5
    + uTerrainBounce * 0.2;
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * pathLength * pathLength);
  return mix(albedo * light, uFogColor, clamp(fogF, 0.0, 1.0));
}

void main() {
  vec2 xz = vWorldPos.xz;

#ifndef INFINITE_MODE
  if (waterTileOccupiedAt(xz) < 0.5) discard;
#endif

  float floorH = terrainHeightAt(xz);
  // Mean sea level and the exact terrain field are the single shoreline
  // authority. Geometry waves are visual displacement only and cannot turn a
  // dry mountain into water or detach the foam band from the coast.
  float depth = uSeaLevel - floorH;
  if (depth <= 0.02) discard;

  // Smoothed bathymetry for depth tint — 4 extra samples max (not 20+).
  float visualDepth = depth;
  if (uDepthColorStr > 0.05 || uDepthOpacityStr > 0.05) {
    visualDepth = uSeaLevel - smoothedFloorHeight(xz, floorH);
  }
  visualDepth = max(visualDepth, 0.0);

  float camDist = length(cameraPosition - vWorldPos);
  float farWater = smoothstep(700.0, 2400.0, camDist);
  // The wave spectrum now resolves chop down to sub-unit scale, so the
  // Roughness setting only needs to cover the unresolved micro-facets. A low
  // base keeps the sun highlight broken into sharp glints on every wavelet.
  float roughness = clamp(uRoughness * 0.5 + farWater * 0.08, 0.03, 1.0);
  float t = uTime * uWaterAnim * uAnimSpeed;
  vec3 n = waterDirectionalNormal(xz, t, camDist, roughness);
  // Ripples too small for this pixel were filtered out of n; their slope
  // variance widens the sun lobe and reflection blur instead.
  roughness = waterFilteredRoughness(
    roughness,
    uNormalIntensity * uWaveStrength * uWaveComplexity
  );
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  if (dot(n, viewDir) < 0.0) n = -n;

  // Water colours. Deep is the colour of the water itself — what an
  // infinitely deep column scatters back. Shallow is the hue light keeps
  // after travelling through it, which sets the spectral absorption. Shallow
  // is never painted onto the surface: shallow water shows the floor through
  // a tinted column, deep water converges to the body colour.
  float shoreSoft = clamp(uVisualShallowWaterSoftness, 0.0, 1.0);
  vec3 shallowColor = mix(
    vec3(dot(uColShallow, vec3(0.299, 0.587, 0.114))),
    uColShallow,
    uPaletteSaturation
  ) * uPaletteTint;
  vec3 deepColor = mix(
    vec3(dot(uColDeep, vec3(0.299, 0.587, 0.114))),
    uColDeep,
    uPaletteSaturation
  ) * uPaletteTint;
  float biomeCanyon;
  float biomeStrength;
  vec4 biomeWeights = waterBiomeWeights(xz, biomeCanyon, biomeStrength);
  vec3 biomeColorMultiplier = waterBiomeColorMultiplier(
    biomeWeights,
    biomeCanyon,
    biomeStrength
  );
  shallowColor *= biomeColorMultiplier;
  deepColor *= mix(vec3(1.0), biomeColorMultiplier, 0.68);
  vec3 naturalShallow;
  vec3 naturalDeep;
  waterNaturalColors(
    biomeWeights,
    biomeCanyon,
    biomeStrength,
    naturalShallow,
    naturalDeep
  );
  float naturalColor = clamp(uWaterNaturalColor, 0.0, 1.0);
  shallowColor = mix(shallowColor, naturalShallow, naturalColor);
  deepColor = mix(deepColor, naturalDeep, naturalColor);
  // Water-leaving reflectance of real water is a few percent; the palette
  // deep colour is authored brighter so it reads as a swatch.
  vec3 bodyAlbedo = deepColor * 0.45;

  // Light path through the column: down along the refracted sun ray, back
  // up along the refracted view ray. Snell's law caps both slants, so
  // grazing views get denser without the old 1/cos blow-up.
  vec3 skySunDir = normalize(uSkySunDir);
  float viewMu = waterRefractedCosine(clamp(abs(viewDir.y), 0.0, 1.0));
  float sunMu = waterRefractedCosine(clamp(skySunDir.y, 0.08, 1.0));
  float opticalDepth = visualDepth
    * (1.0 / max(viewMu, 0.2) + 1.0 / max(sunMu, 0.2))
    * max(uDepthColorStr, 0.1);
  vec3 absorptionRGB = waterAbsorptionCoefficients(
    shallowColor,
    uDeepDist * (1.0 + shoreSoft * 0.3),
    uAbsorptionStr,
    uWaterOpacity,
    uDepthOpacityStr
  );
  vec3 transmittance = waterBeerLambert(absorptionRGB, opticalDepth);
  // Water Clarity keeps its meaning: higher values let more floor through.
  float transmissionExponent = pow(
    0.45 / max(uRefractionStrength, 0.05),
    0.18
  );
  transmittance = pow(
    transmittance,
    vec3(clamp(transmissionExponent, 0.72, 1.45))
  );

  // Schlick Fresnel follows the animated wave normal.
  float fres = waterSchlickFresnel(n, viewDir, uFresnelStrength);

  // Screen-space refraction for Volumetric/Cinematic modes. The water-free
  // capture is decoded back to linear space before optical composition.
  float sceneCaptureEnabled = uSceneRefractionEnabled
    * step(1.5, uWaterTier);
  // Once no channel reaches the floor, the explicit composite and the plain
  // blend agree; skip the capture there.
  float visibleFloor = smoothstep(
    0.0005,
    0.004,
    max(max(transmittance.r, transmittance.g), transmittance.b)
  );
  float sceneRefractionWeight = sceneCaptureEnabled * visibleFloor;
  // Derive capture UVs from the rasterized pixel. Interpolating clip
  // coordinates across the water plane's two triangles can differ by a few
  // ulps on their shared diagonal, which becomes a visible refraction cut.
  vec2 screenUv = gl_FragCoord.xy * uSceneViewportInv;
  vec2 refractedUv = screenUv;
  vec3 refractedSceneLinear = vec3(0.0);
  if (sceneCaptureEnabled > 0.5) {
    float refractionDetail = clamp(uRefractionQual, 0.0, 1.5) / 1.5;
    // Deeper water bends the floor further; the contact line stays put.
    float distortionScale = mix(0.018, 0.065, refractionDetail)
      * uRefractionStrength
      * (1.0 - fres)
      * smoothstep(0.0, 3.0, visualDepth);
    vec2 uvMargin = uSceneTexelSize * 1.5;
    vec2 distortedUv = clamp(
      screenUv + n.xz * distortionScale,
      uvMargin,
      vec2(1.0) - uvMargin
    );

    // Reject samples that cross a terrain/prop silhouette. Sampling the
    // undistorted pixel instead prevents cliffs from smearing across the sea.
    float centerDepth = waterLinearSceneDepth(
      textureLod(uSceneDepth, screenUv, 0.0).r
    );
    float distortedDepth = waterLinearSceneDepth(
      textureLod(uSceneDepth, distortedUv, 0.0).r
    );
    float rejectStart = max(
      1.5,
      min(centerDepth, distortedDepth) * 0.035
    );
    float silhouetteReject = smoothstep(
      rejectStart,
      rejectStart * 3.0,
      abs(distortedDepth - centerDepth)
    );
    refractedUv = mix(distortedUv, screenUv, silhouetteReject);
    vec3 encodedScene = textureLod(uSceneColor, refractedUv, 0.0).rgb;
    refractedSceneLinear = pow(
      max(encodedScene, vec3(0.0)),
      vec3(2.2)
    );
  }

  // Evaluate the same live procedural sky as the sky dome. Rough water blends
  // toward a broad reflection direction; distant water trends toward horizon
  // radiance and suppresses micro detail through waterDirectionalNormal().
  vec3 reflectedDirection = reflect(-viewDir, n);
  float reflectionDetail = clamp(uReflectionQuality, 0.0, 1.0);
  float reflectionBlur = clamp(
    roughness * roughness + (1.0 - reflectionDetail) * 0.32,
    0.0,
    1.0
  );
  vec3 broadDirection = normalize(vec3(
    reflectedDirection.x * 0.42,
    max(reflectedDirection.y, 0.08),
    reflectedDirection.z * 0.42
  ));
  vec3 reflectedSkySharp = evaluateProceduralSkyLinear(
    reflectedDirection,
    mix(1.0, 0.12, reflectionBlur),
    mix(0.35, 0.0, reflectionBlur)
  );
  vec3 reflectedSkyBroad = evaluateProceduralSkyLinear(broadDirection, 0.0, 0.0);
  vec3 reflectedSky = mix(
    reflectedSkySharp,
    reflectedSkyBroad,
    reflectionBlur * 0.82
  );
  if (farWater > 0.001) {
    vec3 horizonDirection = normalize(vec3(
      reflectedDirection.x,
      0.06,
      reflectedDirection.z
    ));
    reflectedSky = mix(
      reflectedSky,
      evaluateProceduralSkyLinear(horizonDirection, 0.0, 0.0),
      farWater * 0.42
    );
  }
  // Facets tilted so their mirror ray points below the horizon see the next
  // wave, not the pale below-horizon fog. Darken toward the water body so
  // grazing views keep their colour instead of turning into white stripes.
  float reflectionHorizon = smoothstep(-0.12, 0.05, reflectedDirection.y);
  reflectedSky = mix(
    reflectedSky * mix(vec3(0.55), deepColor * 1.6 + 0.2, 0.5),
    reflectedSky,
    reflectionHorizon
  );
  vec3 fallbackReflection = mix(
    uSkyFogColor,
    vec3(0.12, 0.24, 0.38),
    clamp(reflectedDirection.y, 0.0, 1.0)
  );
  float liveSkyAmount = uSkyReflectionEnabled
    * mix(0.35, 1.0, reflectionDetail);
  reflectedSky = mix(fallbackReflection, reflectedSky, liveSkyAmount);

  // Planar reflection quality gate for Cinematic (terrain, props, clouds).
  float planarReflectionWeight = uPlanarReflectionEnabled
    * step(2.5, uWaterTier);
  float planarQuality = clamp(
    (uReflectionQuality - 1.0) * 2.0,
    0.0,
    1.0
  );

  // Terrain reflections: march the mirrored ray through the baked height
  // field. Hits take their colour from the water-free scene capture where it
  // is on screen (Volumetric/Cinematic) and from a lit palette estimate
  // elsewhere, so mountains and shore banks mirror into the water on every
  // tier instead of the lake reflecting only sky.
  float terrainReflection = 0.0;
  vec3 terrainReflectionColor = vec3(0.0);
  if (
    uWaterTraceSteps > 0
    && planarReflectionWeight * planarQuality < 0.99
    && waterReflectionTraceAvailable() > 0.5
  ) {
    float traceJitter = fract(52.9829189 * fract(dot(
      gl_FragCoord.xy,
      vec2(0.06711056, 0.00583715)
    )));
    vec3 traceHit;
    float traveled;
    terrainReflection = waterTraceTerrain(
      vec3(vWorldPos.x, max(vWorldPos.y, uSeaLevel), vWorldPos.z),
      reflectedDirection,
      traceJitter,
      traceHit,
      traveled
    );
    if (terrainReflection > 0.0) {
      terrainReflectionColor = waterReflectedTerrainEstimate(
        traceHit,
        camDist + traveled
      );
      if (sceneCaptureEnabled > 0.5) {
        vec4 hitClip = projectionMatrix * (viewMatrix * vec4(traceHit, 1.0));
        if (hitClip.w > 0.0) {
          vec2 hitUv = hitClip.xy / hitClip.w * 0.5 + 0.5;
          vec2 edge = min(hitUv, vec2(1.0) - hitUv);
          float onScreen = smoothstep(0.0, 0.06, min(edge.x, edge.y));
          if (onScreen > 0.0) {
            vec2 blurStep = uSceneTexelSize
              * mix(0.75, 5.0, reflectionBlur);
            vec3 hitScene = textureLod(uSceneColor, hitUv, 0.0).rgb * 0.36;
            hitScene += textureLod(uSceneColor, hitUv + vec2(blurStep.x, 0.0), 0.0).rgb * 0.16;
            hitScene += textureLod(uSceneColor, hitUv - vec2(blurStep.x, 0.0), 0.0).rgb * 0.16;
            hitScene += textureLod(uSceneColor, hitUv + vec2(0.0, blurStep.y), 0.0).rgb * 0.16;
            hitScene += textureLod(uSceneColor, hitUv - vec2(0.0, blurStep.y), 0.0).rgb * 0.16;
            terrainReflectionColor = mix(
              terrainReflectionColor,
              pow(max(hitScene, vec3(0.0)), vec3(2.2)),
              onScreen
            );
          }
        }
      }
    }
  }
  reflectedSky = mix(reflectedSky, terrainReflectionColor, terrainReflection);

  // Cinematic planar reflection captures terrain, props, clouds, and the live
  // sky from a sea-level mirrored camera. Roughness broadens the four-tap
  // sample, while invalid projected coordinates retain analytical sky.
  vec3 reflectedSurface = reflectedSky;
  if (planarReflectionWeight > 0.5) {
    vec4 planarProjected = uPlanarReflectionMatrix * vec4(vWorldPos, 1.0);
    vec2 planarUv = planarProjected.xy
      / max(planarProjected.w, 0.0001)
      * 0.5 + 0.5;
    float planarValid = step(0.0001, planarProjected.w)
      * step(0.0, planarUv.x)
      * step(planarUv.x, 1.0)
      * step(0.0, planarUv.y)
      * step(planarUv.y, 1.0);
    float planarDistortion = mix(0.012, 0.045, reflectionDetail)
      * (1.0 - roughness * 0.45);
    vec2 planarMargin = uPlanarReflectionTexelSize * 4.0;
    planarUv = clamp(
      planarUv + n.xz * planarDistortion,
      planarMargin,
      vec2(1.0) - planarMargin
    );
    vec2 blurOffset = uPlanarReflectionTexelSize
      * mix(1.0, 8.0, roughness * roughness);
    vec3 planarEncoded = textureLod(uPlanarReflection, planarUv, 0.0).rgb * 0.40;
    planarEncoded += textureLod(
      uPlanarReflection,
      planarUv + vec2(blurOffset.x, 0.0),
      0.0
    ).rgb * 0.15;
    planarEncoded += textureLod(
      uPlanarReflection,
      planarUv - vec2(blurOffset.x, 0.0),
      0.0
    ).rgb * 0.15;
    planarEncoded += textureLod(
      uPlanarReflection,
      planarUv + vec2(0.0, blurOffset.y),
      0.0
    ).rgb * 0.15;
    planarEncoded += textureLod(
      uPlanarReflection,
      planarUv - vec2(0.0, blurOffset.y),
      0.0
    ).rgb * 0.15;
    vec3 planarLinear = pow(max(planarEncoded, vec3(0.0)), vec3(2.2));
    float planarBlend = planarReflectionWeight
      * planarValid
      * planarQuality
      * (1.0 - roughness * 0.38);
    reflectedSurface = mix(reflectedSky, planarLinear, planarBlend);
  }

  float reflectionScale = clamp(uWaterReflection, 0.0, 1.5);
  vec3 reflectionTerm = reflectedSurface * fres * reflectionScale;

  // Roughness-aware GGX sunlight uses the current sky sun color/intensity.
  float sunSpecular = waterGgxSunSpecular(n, viewDir, skySunDir, roughness);
  // Sun glitter: on real water individual micro-facets flash the sun, so the
  // highlight is a scatter of sharp glints rather than one smooth blob. A
  // sparse animated mask with mean ~1 redistributes a wider lobe into glints
  // and fades back to the smooth lobe where glints would be sub-pixel.
  // Glints are pinpoint sparkles: each cell holds at most one small, sharp
  // facet at a random spot that twinkles on and off. Two cell sizes cover
  // close-ups and the usual editor distance; each fades before it aliases.
  float glintFootprint = length(fwidth(xz));
  float fineGlints = waterBandFilter(6.0, glintFootprint);
  float coarseGlints = waterBandFilter(1.1, glintFootprint)
    * (1.0 - fineGlints);
  float glitterVisible = fineGlints + coarseGlints;
  if (glitterVisible > 0.001) {
    float cellSize = mix(2.2, 0.45, fineGlints);
    // Glints ride the wave slopes instead of sliding over them.
    vec2 glintUv = (xz + n.xz * cellSize * 3.0) / cellSize;
    vec2 glintCell = floor(glintUv);
    vec2 glintLocal = fract(glintUv);
    float glintSeed = waterGlintHash(glintCell);
    float glintSeedB = waterGlintHash(glintCell + vec2(17.3, 41.9));
    vec2 glintCenter = 0.25 + 0.5 * vec2(glintSeed, glintSeedB);
    float twinkle = fract(glintSeed * 7.13 + t * (0.6 + glintSeedB * 0.9));
    float alive = step(0.35, glintSeedB)
      * smoothstep(0.0, 0.12, twinkle)
      * smoothstep(0.55, 0.3, twinkle);
    float glitterMask = alive
      * (1.0 - smoothstep(0.06, 0.16, length(glintLocal - glintCenter)));
    float wideLobe = waterGgxSunSpecular(
      n,
      viewDir,
      skySunDir,
      max(roughness, 0.3)
    );
    sunSpecular = mix(
      sunSpecular,
      sunSpecular * 0.45 + wideLobe * glitterMask * 40.0,
      glitterVisible * clamp(uSpecularStrength, 0.0, 1.0)
    );
  }
  // Mirrored terrain blocks the sun's reflection too.
  sunSpecular = min(sunSpecular, 24.0) * (1.0 - terrainReflection);
  vec3 sunSpecularTerm = waterResolveSunLight(
    uSkySunColor * uSkyLightIntensity
  )
    * sunSpecular
    * uSpecularStrength
    * reflectionScale;

  // The water body is lit by the light falling on the flat surface, not by
  // the wave normal: Lambert shading of ripples is what made the old surface
  // read as painted plastic. Waves show through reflection and glints.
  float diff = max(uSunDir.y, 0.0);
  vec3 waterLight = waterResolveLighting(
    vec3(0.0, 1.0, 0.0),
    vec3(0.0, 1.0, 0.0),
    diff,
    vec3(0.62 + 0.38 * diff)
  );
  // Forward subsurface scattering: sunlight transmitted through thin, steep
  // wave faces toward the viewer gives backlit slopes their turquoise glow.
  vec3 sunLightColor = waterResolveSunLight(
    uSkySunColor * uSkyLightIntensity
  );
  float sunBehind = clamp(dot(-viewDir, skySunDir) * 0.5 + 0.5, 0.0, 1.0);
  float waveThin = clamp((1.0 - n.y) * 14.0, 0.0, 1.0);
  float sssAmount = (sunBehind * sunBehind * sunBehind * (0.35 + waveThin)
      + waveThin * 0.18)
    * (1.0 - abs(viewDir.y) * 0.6)
    * smoothstep(-0.05, 0.25, skySunDir.y);
  float scatterPeak = max(max(shallowColor.r, shallowColor.g), shallowColor.b);
  vec3 scatterHue = shallowColor / max(scatterPeak, 0.0001);
  vec3 subsurface = scatterHue * max(bodyAlbedo, shallowColor * 0.1)
    * sunLightColor * sssAmount * 0.6;
  vec3 scatteringColor = bodyAlbedo * waterLight + subsurface;
  vec3 inScatter = scatteringColor * (vec3(1.0) - transmittance);

  // Realistic mode keeps the transparent single-pass approximation: the
  // blend can only dim the floor uniformly, so the least-transmitted channel
  // goes through the blend and the chromatic remainder is rebuilt from the
  // palette sand. Shallow floors then pick up the water hue.
  float volumeAlpha = waterVolumeOpacity(transmittance);
  float neutralPass = min(min(transmittance.r, transmittance.g), transmittance.b);
  float chromaSplit = 1.0 - sceneCaptureEnabled;
  volumeAlpha = mix(volumeAlpha, 1.0 - neutralPass, chromaSplit);
  vec3 chromaTransmission = max(transmittance - vec3(neutralPass), vec3(0.0))
    * chromaSplit;

  vec3 bodyPremultiplied = (
      inScatter
      + uColSand * 0.8 * waterLight * chromaTransmission
    )
    * (1.0 - fres);
  vec3 premultipliedColor = bodyPremultiplied + reflectionTerm + sunSpecularTerm;
  float reflectionAlpha = clamp(fres * reflectionScale, 0.0, 0.98);
  float alpha = 1.0 - (1.0 - volumeAlpha) * (1.0 - reflectionAlpha);
  // Submerged ground is wet, so it is darker than the dry capture.
  vec3 sceneTransmittance = transmittance * 0.82;
  vec3 refractedVolume = refractedSceneLinear * sceneTransmittance
    + inScatter;
  vec3 sceneComposite = refractedVolume * (1.0 - fres)
    + reflectionTerm
    + sunSpecularTerm;
  premultipliedColor = mix(
    premultipliedColor,
    sceneComposite,
    sceneRefractionWeight
  );
  alpha = mix(alpha, 1.0, sceneRefractionWeight);

  // shoreline foam — depth-based only; slope foam restricted to very shallow water
  float shoreDist = depth;
  float foamNoise = 0.0;
  if (uFoamEnabled > 0.5 && uFoamQual > 0.1) {
    foamNoise = vnoise(xz * 0.18 + vec2(t * uFoamAnimSpeed * 1.4, -t * uFoamAnimSpeed * 1.1));
  }
  float breakup = clamp(uVisualFoamBreakup, 0.0, 1.0);
  float foamEdgeNoise = foamNoise * mix(1.4, 4.2, breakup);
  float foamPatch = mix(1.0, smoothstep(0.18, 0.82, vnoise(xz * 0.055 + vec2(t * 0.35, t * -0.28))), breakup);
  float shoreFoam = smoothstep(uFoamWidth + uFoamSoftness + uVisualWetSandRange * 0.05, uFoamSoftness, shoreDist + foamEdgeNoise);
  // Lace: solid at the waterline, breaking into drifting cells farther out.
  // Fades to its mean before the finer octave can alias.
  if (uFoamEnabled > 0.5 && uFoamQual > 0.1) {
    vec2 foamFlow = vec2(t * uFoamAnimSpeed * 0.35, -t * uFoamAnimSpeed * 0.27);
    float lace = vnoise(xz * 0.85 + foamFlow) * 0.6
      + vnoise(xz * 2.1 - foamFlow * 1.7) * 0.4;
    float laceVisible = waterBandFilter(13.2, glintFootprint);
    lace = mix(0.62, smoothstep(0.36, 0.70, lace), laceVisible);
    float edgeSolid = 1.0 - smoothstep(
      uFoamSoftness,
      uFoamSoftness + 0.9,
      shoreDist
    );
    shoreFoam *= mix(lace, 1.0, edgeSolid);
  }
  float nearShore = smoothstep(10.0 + uVisualWetSandRange * 0.35, 0.0, shoreDist);
  float slopeFoam = 0.0;
  float cliffFoam = 0.0;
  if (uFoamEnabled > 0.5 && nearShore > 0.01 && (uSlopeFoam > 0.01 || uCliffFoam > 0.01)) {
    float slope = slopeFromCenter(xz, floorH);
    slopeFoam = smoothstep(0.35, 1.1, slope) * uSlopeFoam * nearShore;
    cliffFoam = smoothstep(0.85, 1.8, slope) * uCliffFoam * nearShore;
  }
  // Cinematic whitecaps follow the same Gerstner phases as vertex movement.
  // A delayed sample leaves a short advected trail, approximating temporal
  // foam persistence without another history render target.
  float crestFoam = 0.0;
  float breakingFoam = 0.0;
  if (
    uWaterTier > 2.5
    && uGeometryDisplacementEnabled > 0.5
    && uFoamEnabled > 0.5
    && uFoamQual > 0.75
  ) {
    float crestNow = waterCinematicCrest(xz, t);
    float crestPrevious = waterCinematicCrest(
      xz - normalize(uWaveDir) * 1.8,
      t - 0.42 * uFoamAnimSpeed
    );
    float foamPersistence = max(crestNow, crestPrevious * 0.78);
    float crestAa = max(fwidth(foamPersistence) * 1.35, 0.018);
    crestFoam = smoothstep(
      0.86 - crestAa,
      0.86 + crestAa,
      foamPersistence
    );
    // Break the remaining crests into sparse streaks. Reusing the existing
    // foam fields avoids a new noise lookup and keeps whitecaps from forming
    // repeated rows over a large ocean.
    float crestBreakup = smoothstep(
      0.42,
      0.76,
      foamNoise * 0.62 + foamPatch * 0.38
    );
    crestFoam *= crestBreakup;
    float waveEnergy = smoothstep(
      0.82,
      1.72,
      uWaveStrength * uLargeWaveStr
    );
    float crestDistanceFade = 1.0 - smoothstep(520.0, 1750.0, camDist);
    crestFoam *= waveEnergy * crestDistanceFade;

    float breakingBand = 1.0 - smoothstep(
      max(uFoamWidth * 0.7, 1.0),
      max(uShallowDist * 1.65, uFoamWidth * 2.0),
      visualDepth
    );
    float shoreApproach = smoothstep(0.35, 0.82, foamPatch);
    breakingFoam = crestFoam * breakingBand * shoreApproach;
  }
  float foam = clamp(
    (
      shoreFoam * foamPatch
      + slopeFoam * 0.2
      + cliffFoam * 0.15
      + crestFoam * 0.13
      + breakingFoam * 0.48
    ) * uFoamStrength,
    0.0,
    1.0
  );
  // Keep the authored foam hue, but let its brightness and tint follow the
  // active atmosphere. uWaterFoamLighting retains a readable unlit component
  // at night instead of leaving a pure-white emissive-looking shoreline.
  vec3 litFoamColor = waterResolveFoamColor(uColFoam, waterLight);
  premultipliedColor = mix(premultipliedColor, litFoamColor, foam);
  alpha = mix(alpha, 1.0, foam);

  vec3 refractionTerm = mix(
    transmittance,
    refractedSceneLinear * sceneTransmittance,
    sceneRefractionWeight
  ) * (1.0 - fres);

  // The refracted scene already contains caustics on the terrain. Keep this
  // inexpensive fallback only where that scene sample is unavailable.
  if (uCausticsQual > 0.05 && uWaterTier > 1.5 && sceneCaptureEnabled < 0.5) {
    float shallowMask = 1.0 - smoothstep(uShallowDist * 0.5, uDeepDist, visualDepth);
    float c1 = vnoise(xz * 0.09 + vec2(t * 0.9, -t * 0.7));
    float c2 = vnoise(xz * 0.14 - vec2(t * 0.6, t * 0.5));
    float caust = pow(max(c1 * c2, 0.0), 2.2) * shallowMask;
    premultipliedColor += vec3(0.9, 0.95, 1.0)
      * caust * uCausticsStr * uCausticsQual * 0.28 * alpha;
  }

  // Soft contact line: the last few decimetres fade into the real floor
  // instead of ending in a hard reflective rim.
  float contactFade = smoothstep(0.02, 0.7, depth);
  premultipliedColor *= contactFade;
  alpha *= contactFade;

  float edgeFade = 1.0 - smoothstep(uWaterFadeStart, uWaterFadeEnd, camDist);
  premultipliedColor *= edgeFade;
  alpha *= edgeFade;
  if (alpha < 0.01) discard;

  // debug views
  if (uDebugMode > 0.5) {
    if (uDebugMode < 1.5) {
      float dv = clamp(depth / max(uMaxVisibleDepth, 1.0), 0.0, 1.0);
      gl_FragColor = vec4(vec3(1.0 - dv, dv * 0.5, dv), 1.0);
      return;
    }
    if (uDebugMode < 2.5) {
      float sv = smoothstep(uFoamWidth + 2.0, 0.5, depth);
      gl_FragColor = vec4(vec3(sv), 1.0);
      return;
    }
    if (uDebugMode < 3.5) {
      gl_FragColor = vec4(vec3(foam), 1.0);
      return;
    }
    if (uDebugMode < 4.5) {
      gl_FragColor = vec4(0.1, 0.45, 0.95, 1.0);
      return;
    }
    if (uDebugMode < 5.5) {
      gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
      return;
    }
    if (uDebugMode < 6.5) {
      float od = 1.0 - exp(-opticalDepth / max(uMaxVisibleDepth, 1.0));
      gl_FragColor = vec4(vec3(od), 1.0);
      return;
    }
    if (uDebugMode < 7.5) {
      gl_FragColor = vec4(transmittance, 1.0);
      return;
    }
    if (uDebugMode < 8.5) {
      gl_FragColor = vec4(vec3(fres), 1.0);
      return;
    }
    if (uDebugMode < 9.5) {
      gl_FragColor = vec4(min(reflectedSurface, vec3(1.0)), 1.0);
      return;
    }
    if (uDebugMode < 10.5) {
      gl_FragColor = vec4(clamp(refractionTerm, 0.0, 1.0), 1.0);
      return;
    }
    if (uDebugMode < 11.5) {
      gl_FragColor = vec4(vec3(alpha), 1.0);
      return;
    }
    gl_FragColor = vec4(1.0, 0.0, 1.0, 1.0);
    return;
  }

  vec3 straightColor = premultipliedColor / max(alpha, 0.001);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * camDist * camDist);
  fogF *= mix(0.82, 0.68, farWater);
  straightColor = mix(straightColor, uFogColor, clamp(fogF, 0.0, 1.0));
  straightColor = pow(max(straightColor, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(straightColor * alpha, alpha);
}
`},Tt=(r,e=!1)=>Nn(Fo(r,e));function Ga(r,e){const t=e??gr();return{...r,...t,uWaterHeightTaps:{value:4},uWaterTraceSteps:{value:0},uWaterQuality:{value:2},uWaterDetail:{value:1},uWaterReflection:{value:1},uWaveComplexity:{value:1},uRoughness:{value:.35},uReflectionQuality:{value:1},uMicroWaveDetail:{value:1},uSkyReflectionEnabled:{value:1},uBiomeColorEnabled:{value:1},uBiomeColorStrength:{value:.55},uWaterNaturalColor:{value:.7},...Kn(),uWaterAnim:{value:1},uWaterFadeStart:{value:99999},uWaterFadeEnd:{value:1e5},uWaterTier:{value:1},uWaterOpacity:{value:.72},uFresnelStrength:{value:1},uRefractionStrength:{value:.45},uSpecularStrength:{value:1},uDepthColorStr:{value:1},uDepthOpacityStr:{value:1},uMaxVisibleDepth:{value:120},uDepthFalloff:{value:1},uShallowDist:{value:8},uDeepDist:{value:55},uAbsorptionStr:{value:1},uWaveSpeed:{value:1},uWaveScale:{value:1},uWaveStrength:{value:1},uSmallWaveStr:{value:.65},uLargeWaveStr:{value:1},uNormalIntensity:{value:1},uWaveDir:{value:new J(1,0)},uAnimSpeed:{value:1},uFoamEnabled:{value:1},uFoamStrength:{value:.75},uFoamWidth:{value:3.2},uFoamSoftness:{value:.6},uFoamAnimSpeed:{value:1},uSlopeFoam:{value:.5},uCliffFoam:{value:.65},uCausticsStr:{value:.4},uCausticMinDepth:{value:1},uCausticMinDepthFalloff:{value:1},uRefractionQual:{value:.6},uFoamQual:{value:1},uCausticsQual:{value:.5},uSceneColor:{value:null},uSceneDepth:{value:null},uSceneTexelSize:{value:new J(1,1)},uSceneViewportInv:{value:new J(1,1)},uSceneNear:{value:1},uSceneFar:{value:5e4},uSceneRefractionEnabled:{value:0},uPlanarReflection:{value:null},uPlanarReflectionMatrix:{value:new te},uPlanarReflectionTexelSize:{value:new J(1,1)},uPlanarReflectionEnabled:{value:0},uGeometryFocus:{value:new J(0,0)},uGeometryDisplacementEnabled:{value:0},uDebugMode:{value:0}}}function Ps(r,e=7,t=Wa,a=null){return new pt({uniforms:Ga(r,a),defines:{OCTAVES:e},vertexShader:Oa,fragmentShader:Tt(t,!1),transparent:!0,premultipliedAlpha:!0,depthTest:!0,depthWrite:!1,side:Le,forceSinglePass:!0})}function Ds(r,e=7,t=Wa,a=null){const n=new pt({uniforms:Ga(r,a),defines:{OCTAVES:e,INFINITE_MODE:1},vertexShader:Oa,fragmentShader:Tt(t,!0),transparent:!0,premultipliedAlpha:!0,depthTest:!0,depthWrite:!1,side:Le,forceSinglePass:!0});return n.uniforms.uWaterFadeStart.value=2e3,n.uniforms.uWaterFadeEnd.value=2500,n}function Fs(r,e){const t=Object.hasOwn(r.defines??{},"INFINITE_MODE");r.fragmentShader=Tt(e,t),r.needsUpdate=!0}function Bs(r,e,t){if(!r?.uniforms)return;const a=r.uniforms,n=t==="cinematic"?3:t==="volumetric"?2:1,o=(e.waterWaveDirection??0)*Math.PI/180;a.uWaterTier.value=n,a.uWaterOpacity.value=e.waterOpacity??.72,a.uRoughness.value=e.waterRoughness??.35,a.uReflectionQuality.value=e.waterReflectionQuality??1,a.uMicroWaveDetail.value=e.waterNormalResolution??1,a.uSkyReflectionEnabled.value=e.skyboxEnabled!==!1?1:0,a.uBiomeColorEnabled.value=e.waterBiomeColorEnabled!==!1?1:0,a.uBiomeColorStrength.value=e.waterBiomeColorStrength??.55,a.uWaterNaturalColor.value=e.waterNaturalColor??.7,a.uFresnelStrength.value=e.waterFresnelStrength??1,a.uRefractionStrength.value=e.waterRefractionStrength??.45,a.uSpecularStrength.value=e.waterSpecularStrength??1,a.uDepthColorStr.value=e.waterDepthColorStrength??1,a.uDepthOpacityStr.value=e.waterDepthOpacityStrength??1,a.uMaxVisibleDepth.value=e.waterMaxVisibleDepth??120,a.uDepthFalloff.value=e.waterDepthFalloff??1,a.uShallowDist.value=e.waterShallowDistance??8,a.uDeepDist.value=e.waterDeepDistance??55,a.uAbsorptionStr.value=e.waterAbsorptionStrength??1,a.uWaveSpeed.value=e.waterWaveSpeed??1,a.uWaveScale.value=e.waterWaveScale??1,a.uWaveStrength.value=e.waterWaveStrength??1,a.uSmallWaveStr.value=e.waterSmallWaveStrength??.65,a.uLargeWaveStr.value=e.waterLargeWaveStrength??1,a.uNormalIntensity.value=e.waterNormalIntensity??1,a.uWaveDir.value.set(Math.cos(o),Math.sin(o)),a.uAnimSpeed.value=e.waterAnimSpeed??1,a.uFoamEnabled.value=e.waterFoamEnabled!==!1?1:0,a.uFoamStrength.value=e.waterFoamStrength??.75,a.uFoamWidth.value=e.waterFoamWidth??3.2,a.uFoamSoftness.value=e.waterFoamSoftness??.6,a.uFoamAnimSpeed.value=e.waterFoamAnimSpeed??1,a.uSlopeFoam.value=e.waterSlopeFoam??.5,a.uCliffFoam.value=e.waterCliffFoam??.65,a.uCausticsStr.value=e.waterUnderwaterCaustics??.4,a.uCausticMinDepth.value=e.waterUnderwaterCausticMinDepth??1,a.uCausticMinDepthFalloff.value=e.waterUnderwaterCausticMinDepthFalloff??1,a.uRefractionQual.value=(e.waterRefractionQuality??.6)*(n>=2?1:.5),a.uFoamQual.value=e.waterFoamQuality??1,a.uCausticsQual.value=(e.waterCausticsQuality??.5)*(n>=2?1:.25),a.uGeometryDisplacementEnabled.value=n>=3?1:0,a.uWaterTraceSteps.value=Bo(n,e.waterReflectionQuality??1)}function Bo(r,e=1){const t=r>=3?40:r>=2?32:20,a=Math.min(Math.max(Number(e)||0,0),1.5);return a<.15?0:Math.round(t*Math.min(Math.max(a,.5),1.25))}function Io(r,e){if(!r?.uniforms?.uDebugMode)return;const t={off:0,depth:1,shoreline:2,foam:3,mask:4,normal:5,opticalDepth:6,transmittance:7,fresnel:8,reflection:9,refraction:10,opacity:11};r.uniforms.uDebugMode.value=t[e]??0}const Is=[{value:"off",label:"Off"},{value:"depth",label:"Depth Map"},{value:"shoreline",label:"Shoreline Mask"},{value:"foam",label:"Foam Mask"},{value:"mask",label:"Water Mask"},{value:"normal",label:"Surface Normal"},{value:"opticalDepth",label:"Optical Depth"},{value:"transmittance",label:"Transmittance"},{value:"fresnel",label:"Fresnel"},{value:"reflection",label:"Sky Reflection"},{value:"refraction",label:"Transmission / Refraction"},{value:"opacity",label:"Final Opacity"}];function zs(r,e){for(const t of r)t?.uniforms?.uDebugMode&&Io(t,e)}const ra={enabled:!1,mode:"elevation",display:"overlay",opacity:.72,min:0,max:600,thresholdA:35,thresholdB:55,contourSpacing:50,contourStrength:.35,legend:!0,quality:"high"},Ha=["elevation","slope","normals","curvature","waterDepth","biome","contribution"],zo=Object.fromEntries(Ha.map((r,e)=>[r,e+1]));class Ns{constructor({uniforms:e,getParams:t,onChange:a}){this.uniforms=e,this.getParams=t,this.onChange=a,this.state={...ra},this._sync()}setMode(e){this.setSettings({mode:Ha.includes(e)?e:"elevation",enabled:!0})}setSettings(e){Object.assign(this.state,e),this.state.opacity=Math.max(0,Math.min(1,this.state.opacity)),this._sync(),this.onChange?.({...this.state})}_sync(){const e=this.getParams(),t=this.state;this.uniforms.uAnalysisEnabled.value=t.enabled?1:0,this.uniforms.uAnalysisMode.value=zo[t.mode]||1,this.uniforms.uAnalysisOpacity.value=t.opacity,this.uniforms.uAnalysisMin.value=t.min,this.uniforms.uAnalysisMax.value=t.max||e.heightScale,this.uniforms.uAnalysisThresholdA.value=t.thresholdA,this.uniforms.uAnalysisThresholdB.value=t.thresholdB,this.uniforms.uAnalysisContourSpacing.value=t.contourSpacing,this.uniforms.uAnalysisContourStrength.value=t.contourStrength}serialize(){return{...this.state}}load(e){this.state={...ra,...e||{}},this._sync(),this.onChange?.({...this.state})}}const Ws={elevation:"Low  ─────────  High",slope:"Flat · Walkable · Steep · Cliff",normals:"World-space normals",curvature:"Valley  ─ Flat ─ Ridge",waterDepth:"Shallow  ─────────  Deep",biome:"Biome distribution",contribution:"Base · Paint · Splines"},No={id:"unity",label:"Unity Terrain",description:"Versioned runtime document, Unity vertex-grid RAW heightmaps, and terrain masks.",defaults:{format:"glb",meshRes:"512",texRes:"2048",includeMesh:!1,heightRes:"1025",heightmapVertexGrid:!0,exportTileMode:"separate",bakeColor:!0,bakeNormal:!0,exportHeightmap:!0,exportSplat:!0,exportCollision:!0,collisionRes:"128",exportWater:!0,exportWaterMask:!0,exportWaterMetadata:!0,exportPreset:!1},layout:{root:"Terrain",heightmapRawPath:"Terrain/heightmap.raw",runtimeDocumentPath:"Terrain/project.ptrterrain",paths:{"terrain.glb":"Terrain/terrain.glb","terrain.obj":"Terrain/terrain.obj","collision.glb":"Terrain/collision.glb","textures/terrain_color.png":"Terrain/textures/terrain_color.png","textures/terrain_normal.png":"Terrain/textures/terrain_normal.png","textures/terrain_splat.png":"Terrain/splatmaps/biomes.png"}}},Wo={id:"unreal",label:"Unreal Landscape",description:"16-bit landscape heightmap, weightmaps, and centimetre world scale.",defaults:{format:"glb",meshRes:"512",texRes:"2048",includeMesh:!1,bakeColor:!0,bakeNormal:!0,exportHeightmap:!0,exportSplat:!0,exportCollision:!0,collisionRes:"128",exportWater:!0,exportWaterMask:!0,exportWaterMetadata:!0},layout:{root:"Landscape",heightmapRawPath:"Landscape/heightmap.r16",paths:{"terrain.glb":"Landscape/terrain.glb","terrain.obj":"Landscape/terrain.obj","collision.glb":"Landscape/collision.glb","textures/terrain_color.png":"Landscape/textures/terrain_color.png","textures/terrain_normal.png":"Landscape/textures/terrain_normal.png","textures/terrain_splat.png":"Landscape/weightmaps/biomes.png"}}},Oo={id:"godot",label:"Godot Terrain3D",description:"Import-ready heightmap, texture layers, and navigation/water masks.",defaults:{format:"glb",meshRes:"512",texRes:"2048",includeMesh:!0,bakeColor:!0,bakeNormal:!0,exportHeightmap:!0,exportSplat:!0,exportWater:!0,exportWaterMask:!0,exportWaterMetadata:!0},layout:{root:"Terrain3D",heightmapRawPath:"Terrain3D/heightmap.r16",paths:{"terrain.glb":"Terrain3D/terrain.glb","terrain.obj":"Terrain3D/terrain.obj","collision.glb":"Terrain3D/collision.glb","textures/terrain_color.png":"Terrain3D/textures/albedo.png","textures/terrain_normal.png":"Terrain3D/textures/normal.png","textures/terrain_splat.png":"Terrain3D/textures/biomes.png"}}},Go={id:"blender",label:"Blender Scene",description:"Validated heightfields, baked material maps, and a Blender 5.2 importer document.",defaults:{format:"glb",meshRes:"512",texRes:"2048",includeMesh:!1,includeSkirts:!1,includeBase:!1,heightRes:"1025",heightmapVertexGrid:!0,exportTileMode:"separate",bakeColor:!0,bakeNormal:!0,exportHeightmap:!0,exportSplat:!0,exportWater:!0,exportCollision:!1,exportPreset:!1},layout:{root:"Blender",heightmapRawPath:"Blender/heightmap.raw",runtimeDocumentPath:"Blender/project.ptrterrain",paths:{"terrain.glb":"Blender/terrain.glb","terrain.obj":"Blender/terrain.obj","textures/terrain_color.png":"Blender/textures/terrain_color.png","textures/terrain_normal.png":"Blender/textures/terrain_normal.png","textures/terrain_heightmap.png":"Blender/textures/terrain_heightmap.png","textures/terrain_splat.png":"Blender/splatmaps/biomes.png"}}},Ho={id:"three",label:"Three.js Viewer Assets",description:"Web-ready GLB and texture package for a Three.js viewer.",defaults:{format:"glb",meshRes:"256",texRes:"1024",includeMesh:!0,bakeColor:!0,bakeNormal:!0,exportHeightmap:!0,exportWater:!0,exportWaterMask:!0},layout:{root:"terrain-viewer",paths:{"terrain.glb":"terrain-viewer/assets/terrain.glb","terrain.obj":"terrain-viewer/assets/terrain.obj","textures/terrain_color.png":"terrain-viewer/assets/terrain_color.png","textures/terrain_normal.png":"terrain-viewer/assets/terrain_normal.png","textures/terrain_heightmap.png":"terrain-viewer/assets/terrain_heightmap.png","textures/terrain_splat.png":"terrain-viewer/assets/terrain_splat.png"}}},Uo="2.0.1",jo={version:Uo},ft="procedural-terrains",Oe=1,Ua=Object.freeze([513,1025,2049,4097]),j=r=>typeof r=="number"&&Number.isFinite(r);function oa(r){return typeof r!="string"||r.length===0||r.includes("\\")||r.startsWith("/")||/^[a-z][a-z0-9+.-]*:/i.test(r)?!1:r.split("/").every(t=>t.length>0&&t!=="."&&t!=="..")}function Vo(r){return Number.isInteger(r)&&Ua.includes(r)}function $o(r){const e=[],t=(s,l,i,c="")=>e.push({status:s,code:l,message:i,path:c});if(!r||typeof r!="object"||Array.isArray(r))return t("error","document.invalid","Runtime terrain document must be a JSON object."),e;if(r.format!==ft&&t("error","format.unsupported",`Expected format “${ft}”.`,"format"),r.schemaVersion!==Oe){const s=Number(r.schemaVersion)>Oe?"newer":"unsupported";t("error","schema.unsupported",`Runtime terrain schema ${r.schemaVersion??"missing"} is ${s}; this exporter supports schema ${Oe}.`,"schemaVersion")}(!r.producer||typeof r.producer.name!="string"||!r.producer.name||typeof r.producer.appVersion!="string"||!r.producer.appVersion||!Number.isInteger(r.producer.generatorVersion)||r.producer.generatorVersion<1)&&t("error","producer.invalid","Producer name, app version, and generator version are required.","producer");const a=r.project;!a||typeof a!="object"?t("error","project.missing","Project metadata is required.","project"):(["procedural","nodes","manual"].includes(a.mode)||t("error","project.mode","Project mode must be procedural, nodes, or manual.","project.mode"),a.world!=="studio"&&t("error","project.world","Runtime document v1 supports studio worlds only.","project.world"),(a.tileShape??"square")!=="square"&&t("error","project.tileShape","Runtime document v1 supports square tile assemblies only.","project.tileShape"),(!Number.isInteger(a.seed)||a.seed<-2147483648||a.seed>2147483647)&&t("error","project.seed","Project seed must be a 32-bit integer.","project.seed"));const n=r.coordinates;(!n||n.units!=="meters"||n.upAxis!=="+Y"||n.xAxis!=="+X"||n.zAxis!=="+Z"||n.unityMapping!=="x,y,z"||n.tilePivot!=="center")&&t("error","coordinates.unsupported","Coordinate convention must use meter units, +Y up, identity XYZ mapping, and center tile pivots.","coordinates");const o=r.bounds;if((!o||!j(o.minX)||!j(o.minZ)||!j(o.sizeX)||o.sizeX<=0||!j(o.sizeZ)||o.sizeZ<=0||!j(o.minHeight)||!j(o.maxHeight)||o.maxHeight<=o.minHeight||!j(o.seaLevel))&&t("error","bounds.invalid","Bounds must contain finite, positive horizontal sizes and an increasing height range.","bounds"),!Array.isArray(r.tiles)||r.tiles.length===0)t("error","tiles.missing","At least one terrain tile is required.","tiles");else{const s=new Set;let l=null;for(let i=0;i<r.tiles.length;i++){const c=r.tiles[i],u=`tiles[${i}]`;if(!c||typeof c!="object"){t("error","tile.invalid","Tile entry must be an object.",u);continue}if(!Number.isInteger(c.cx)||!Number.isInteger(c.cz)||c.cx<-2147483648||c.cx>2147483647||c.cz<-2147483648||c.cz>2147483647)t("error","tile.coordinate","Tile coordinates must be 32-bit integers.",u);else{const h=`${c.cx},${c.cz}`;s.has(h)&&t("error","tile.duplicate",`Duplicate tile coordinate ${h}.`,u),s.add(h),l&&(c.cz<l.cz||c.cz===l.cz&&c.cx<l.cx)&&t("error","tile.order","Tiles must be sorted by cz, then cx.",u),l=c}(!j(c.centerX)||!j(c.centerZ)||!j(c.size)||c.size<=0)&&t("error","tile.bounds","Tile center and positive size are required.",u);const d=c.heightfield;if(!d||typeof d!="object"?t("error","heightfield.missing","Every tile requires a heightfield.",`${u}.heightfield`):(oa(d.path)||t("error","artifact.path","Heightfield path must be a safe forward-slash relative path.",`${u}.heightfield.path`),Vo(d.resolution)||t("error","heightfield.resolution",`Heightfield resolution must be one of ${Ua.join(", ")}.`,`${u}.heightfield.resolution`),(d.encoding!=="uint16-normalized"||d.byteOrder!=="little-endian"||d.sampleLayout!=="vertex-grid-inclusive"||d.rowOrder!=="negative-z-to-positive-z"||d.columnOrder!=="negative-x-to-positive-x")&&t("error","heightfield.encoding","Heightfield encoding or sample orientation is unsupported.",`${u}.heightfield`),(!j(d.minHeight)||!j(d.maxHeight)||d.maxHeight<=d.minHeight)&&t("error","heightfield.range","Heightfield requires an increasing finite height range.",`${u}.heightfield`)),c.splat!=null){oa(c.splat.path)||t("error","artifact.path","Splat path must be a safe forward-slash relative path.",`${u}.splat.path`),(!Number.isInteger(c.splat.width)||c.splat.width<=0||!Number.isInteger(c.splat.height)||c.splat.height<=0)&&t("error","splat.resolution","Splat dimensions must be positive integers.",`${u}.splat`);const h=c.splat.channels;(!Array.isArray(h)||h.join(",")!=="desert,canyon,wetland,mountains")&&t("error","splat.channels","Splat channels must be desert, canyon, wetland, and mountains in RGBA order.",`${u}.splat.channels`)}}}return r.generation!=null&&(typeof r.generation!="object"||Array.isArray(r.generation)||r.generation.sourceVersion!==1||r.generation.authoritative!=="baked"||!["procedural","nodes","manual"].includes(r.generation.kind))&&t("error","generation.invalid","Generation source must be a version 1 baked-authoritative procedural, nodes, or manual descriptor.","generation"),(!r.features||typeof r.features!="object"||Array.isArray(r.features))&&t("error","features.missing","Feature summary is required.","features"),r.unsupportedFeatures!=null&&(!Array.isArray(r.unsupportedFeatures)||r.unsupportedFeatures.some(s=>typeof s!="string"))&&t("error","features.unsupported","unsupportedFeatures must be an array of strings.","unsupportedFeatures"),e}const Ko=Object.freeze(["noiseScale","noiseStrength","terrainSmoothing","octaves","persistence","lacunarity","ridge","warp","falloff","edgeFalloffMode","terrainFormationSeaLevel","moistScale","moistBias","biomeScale","tempBias"]),Ae=r=>r==null?r:structuredClone(r),K=(r,e=0)=>Number.isFinite(Number(r))?Number(r):e,qo=r=>Math.trunc(K(r))|0;function ja(r){const e=nn(r);return{version:e.version,globalSeed:K(e.globalSeed),normalizeOutput:e.normalizeOutput===!0,outputMin:K(e.outputMin),outputMax:K(e.outputMax,1.35),layers:e.layers.map(t=>({type:t.type,enabled:t.enabled!==!1,blendMode:t.blendMode,strength:K(t.strength,1),opacity:K(t.opacity,1),seedOffset:K(t.seedOffset),params:Ae(t.params??{}),masks:(t.masks??[]).map(a=>({type:a.type,enabled:a.enabled!==!1,invert:a.invert===!0,params:Ae(a.params??{})}))}))}}function Xo(r){const e=Array.isArray(r?.nodes)?r.nodes:[],t=Array.isArray(r?.edges)?r.edges:[];return{version:Number.isInteger(r?.version)?r.version:1,mode:r?.mode==="noise"?"noise":"terrain",nodes:e.filter(a=>a&&typeof a.id=="string"&&typeof a.type=="string").map(a=>({id:a.id,type:a.type,params:a.type==="currentTerrain"&&a.params?.stack?{...Ae(a.params),stack:ja(a.params.stack)}:Ae(a.params??{})})).sort((a,n)=>a.id.localeCompare(n.id)),edges:t.filter(a=>a&&typeof a.source=="string"&&typeof a.target=="string").map(a=>({source:a.source,sourceHandle:String(a.sourceHandle??""),target:a.target,targetHandle:String(a.targetHandle??""),type:String(a.type??"")})).sort((a,n)=>`${a.target}:${a.targetHandle}:${a.source}:${a.sourceHandle}`.localeCompare(`${n.target}:${n.targetHandle}:${n.source}:${n.sourceHandle}`))}}function Qo(r){return Object.fromEntries(Ko.filter(e=>r?.[e]!==void 0).map(e=>[e,Ae(r[e])]))}function Ze(r,e){const t=r?.params??{},a={kind:e,parameters:Qo(t),noiseStack:ja(t.noiseStack)};return e==="nodes"&&(a.graph=Xo(r?.graph)),a}function Zo(r,e,t){const a={sourceVersion:1,authoritative:"baked",kind:e,seed:t,...Ze(r,e==="nodes"?"nodes":"procedural")};if(a.kind=e,e==="manual"){const n=an(r?.manualTerrain);a.manualTerrain=n,a.base=n.baseSource==="nodes"?Ze(r,"nodes"):n.baseSource==="procedural"?Ze(r,"procedural"):{kind:"flat"}}return a}function Yo(r,e){const t=r?.params??{},n=r?.manualTerrain?.surfacePaint,o=n?.version===2?n.materials:n,s=n?.version===2?n.props:null,l=r?.creatorTools?.splines,i={heightfield:!0,splat:e.exportSplat===!0,paint:r?.paint!=null,erosion:r?.erosion!=null||t.erosionEnabled===!0,splines:Array.isArray(l)&&l.length>0,importedMaps:r?.realWorldSource!=null,surfaces:typeof t.surfaceTextureSource=="string"&&t.surfaceTextureSource!=="procedural"||t.surfaceTextureMode===!0||o!=null,water:t.waterEnabled!==!1&&K(t.seaLevel)>.5,props:t.propsEnabled===!0||s!=null},c=[["paint",i.paint],["erosion",i.erosion],["splines",i.splines],["imported-maps",i.importedMaps],["surface-materials",i.surfaces],["water",i.water],["props",i.props]].filter(([,u])=>u).map(([u])=>u);return{features:i,unsupportedFeatures:c}}function sa(r,e,t){return e?`tiles/tile_${r.cx}_${r.cz}/${t}`:t}function Jo(r={},e={}){const t=r.projectPayload??{},a=t.params??{},n=["procedural","nodes","manual"].includes(t.editorMode)?t.editorMode:["procedural","nodes","manual"].includes(r.projectMode)?r.projectMode:"procedural",o=t.worldMode??r.worldMode??"studio",s=r.tileAssemblyShape==="circle"?"circle":"square",l=K(r.boardSize),i=K(a.heightScale??r.heightScale),c=K(a.seaLevel??r.seaLevel),u=qo(a.seed??r.seed),d=Number(e.heightRes),h=Number(e.texRes),f=(Array.isArray(r.tiles)&&r.tiles.length?r.tiles:[{cx:0,cz:0}]).map(({cx:v,cz:w})=>({cx:Number(v),cz:Number(w)})).sort((v,w)=>v.cz-w.cz||v.cx-w.cx),p=f.length>1,g=Math.min(...f.map(v=>v.cx)),m=Math.max(...f.map(v=>v.cx)),b=Math.min(...f.map(v=>v.cz)),y=Math.max(...f.map(v=>v.cz)),{features:S,unsupportedFeatures:x}=Yo(t,e);return{format:ft,schemaVersion:Oe,producer:{name:"Procedural Terrains",appVersion:jo.version,generatorVersion:1},project:{mode:n,world:o,tileShape:s,seed:u},coordinates:{units:"meters",upAxis:"+Y",xAxis:"+X",zAxis:"+Z",unityMapping:"x,y,z",tilePivot:"center"},bounds:{minX:(g-.5)*l,minZ:(b-.5)*l,sizeX:(m-g+1)*l,sizeZ:(y-b+1)*l,minHeight:0,maxHeight:i,seaLevel:c},tiles:f.map(v=>({cx:v.cx,cz:v.cz,centerX:v.cx*l,centerZ:v.cz*l,size:l,heightfield:{path:sa(v,p,"heightmap.raw"),resolution:d,encoding:"uint16-normalized",byteOrder:"little-endian",sampleLayout:"vertex-grid-inclusive",rowOrder:"negative-z-to-positive-z",columnOrder:"negative-x-to-positive-x",minHeight:0,maxHeight:i},...e.exportSplat?{splat:{path:sa(v,p,"splatmaps/biomes.png"),width:h,height:h,channels:["desert","canyon","wetland","mountains"]}}:{}})),generation:Zo(t,n,u),features:S,unsupportedFeatures:x}}function mt(r){return Array.isArray(r)?r.map(mt):!r||typeof r!="object"?r:Object.fromEntries(Object.keys(r).sort().map(e=>[e,mt(r[e])]))}function es(r){return`${JSON.stringify(mt(r),null,2)}
`}function ts(r,e){const t=Jo(r,e),a=$o(t),n=a.filter(o=>o.status==="error");if(n.length)throw new Error(n.map(o=>o.message).join(" "));return{document:t,diagnostics:a,bytes:new TextEncoder().encode(es(t))}}const Va=[No,Wo,Oo,Go,Ho],Os=[{value:"custom",label:"Custom export"},...Va.map(({id:r,label:e})=>({value:r,label:e}))];function $a(r){return Va.find(e=>e.id===r)??null}function Gs(r,e){const t=$a(e),a={...r,heightRes:null,heightmapVertexGrid:!1,runtimeDocumentPath:null};return t?{...a,...t.defaults,exportPresetId:t.id,packageRoot:t.layout.root,packagePaths:t.layout.paths,heightmapRawPath:t.layout.heightmapRawPath??null,runtimeDocumentPath:t.layout.runtimeDocumentPath??null}:{...a,exportPresetId:"custom",packageRoot:null,packagePaths:null,heightmapRawPath:null}}function Hs(r,e){const t=$a(r.exportPresetId);if(!t)return{};const a=t.layout.root,n=i=>new TextEncoder().encode(i);if(t.layout.runtimeDocumentPath){const i=ts(e,r),c=t.id==="unity"?`${t.label}

Extract this Terrain folder inside a Unity project's Assets folder.
The Procedural Terrains Unity package imports project.ptrterrain automatically.
`:`${t.label}

Install the Procedural Terrains Blender extension, then choose File > Import > Procedural Terrains (.zip/.ptrterrain).
The extension validates project.ptrterrain and builds editable Blender meshes with baked materials.
`;return{[t.layout.runtimeDocumentPath]:i.bytes,[`${a}/README.txt`]:n(c)}}const o=Number(e.boardSize)||0,s={app:"Procedural Terrains",version:1,preset:t.id,generatedAt:new Date().toISOString(),seed:e.seed,worldSizeMeters:o,heightRangeMeters:Number(e.heightScale)||0,coordinateSystem:t.id==="unreal"?"Unreal centimeters (Z-up import)":"Y-up meters",files:t.layout.paths},l=`${t.label}

Import the files in this folder using your engine's terrain import workflow.
World size: ${o} m. Height range: ${s.heightRangeMeters} m.
`;return{[`${a}/terrain.json`]:n(JSON.stringify(s,null,2)),[`${a}/README.txt`]:n(l)}}const as=4096,ns=1024,ia=[513,1025,2049,4097];function Us(r={},e={}){const t=[],a=(u,d)=>t.push({status:u,message:d}),n=Number(r.texRes)||0,o=Number(r.meshRes)||0,s=r.runtimeDocumentPath!=null,l=r.exportPresetId==="blender"?"Blender":"Unity",i=Number(r.heightRes)||0;s&&e.worldMode!=="studio"?a("error",`${l} runtime document v1 supports Tile mode only.`):e.worldMode==="planet"&&r.exportPresetId&&r.exportPresetId!=="custom"&&a("warning","Engine presets currently package studio terrain exports; planet export keeps its native layout."),s&&e.tileAssemblyShape==="circle"&&a("error",`${l} runtime document v1 supports square tile assemblies only.`),s&&(e.tiles?.length??1)>1&&r.exportTileMode!=="separate"&&a("error",`${l} multi-tile exports require Separate tiles.`),s&&!r.exportHeightmap&&a("error",`${l} runtime document v1 requires a RAW heightfield for every tile.`),Number(e.boardSize)>0?a("success",`Terrain scale valid (${Math.round(e.boardSize)} m board).`):a("error","Terrain scale is invalid."),!r.includeMesh&&!r.exportHeightmap&&a("error","Select a terrain mesh or a heightmap to export."),s&&r.exportHeightmap&&!ia.includes(i)?a("error",`${l} height grid must be ${ia.join(", ")}.`):s&&r.exportHeightmap?a(i===4097?"warning":"success",`${l} height grid ${i} × ${i}${i===4097?" can require substantial GPU memory.":"."}`):r.exportHeightmap&&![512,1024,2048,4096].includes(n)?a("error","Heightmap resolution must be 512, 1024, 2048, or 4096."):r.exportHeightmap&&a("success",`Heightmap ${n} × ${n}.`),n>as?a("error","Texture resolution exceeds the supported 4096 limit."):n>=4096&&a("warning","4K maps can require substantial GPU memory."),o>ns?a("error","Mesh density exceeds the supported 1024 limit."):r.includeMesh&&a("success",`Mesh density ${o} × ${o}.`),r.exportWater&&!r.exportWaterMask?a("warning","Water is included without a water mask."):r.exportWaterMask&&a("success","Water mask available."),r.exportSplat&&a("success","Biome splat map available.");const c=rn(r,e);return c.large&&a("warning",on(c)),t}function js(r){return r.some(e=>e.status==="error")}export{ws as $,Ws as A,Rs as B,ds as C,Ts as D,hs as E,_s as F,Bs as G,Io as H,rt as I,Ds as J,Ps as K,Fs as L,zs as M,ks as N,Jn as O,xr as P,Es as Q,Ns as R,fs as S,Ma as T,ir as U,bs as V,Is as W,vs as X,ys as Y,Ls as Z,Hs as _,ar as a,Ss as a0,tr as b,Nt as c,gs as d,Ms as e,ps as f,Te as g,Cs as h,Ao as i,St as j,As as k,Na as l,js as m,$a as n,Os as o,ms as p,Ht as q,er as r,Gs as s,xs as t,gr as u,Us as v,mr as w,pr as x,br as y,vr as z};
