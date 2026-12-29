const u=[{id:"height",label:"Height"},{id:"noise",label:"Noise"},{id:"slope",label:"Slope"},{id:"biome",label:"Biome",soon:!0}];function b(a){switch(a){case"height":return{type:a,enabled:!0,invert:!1,params:{min:0,max:1.35,falloff:.06}};case"noise":return{type:a,enabled:!0,invert:!1,params:{scale:1,threshold:.5,softness:.12}};case"slope":return{type:a,enabled:!0,invert:!1,params:{min:0,max:1,falloff:.1}};case"biome":return{type:a,enabled:!0,invert:!1,params:{biome:0}};default:return{type:a,enabled:!0,invert:!1,params:{}}}}const k=`
float maskHeight(float h, vec4 a) {
  float lo = smoothstep(a.x - a.z, a.x + a.z, h);
  float hi = smoothstep(a.y + a.z, a.y - a.z, h);
  float mm = clamp(lo * hi, 0.0, 1.0);
  if (a.w >= 0.5) mm = 1.0 - mm;
  return mm;
}
float maskNoise2(vec2 pw, vec4 b) {
  float n = vnoise(pw * b.x + vec2(53.2, 11.7));
  float mm = smoothstep(b.y - b.z, b.y + b.z, n);
  if (b.w >= 0.5) mm = 1.0 - mm;
  return mm;
}
float stackSlope(float h, float hDX, float hDZ) {
  return length(vec2(hDX - h, hDZ - h)) * max(uAmplitude, 0.0) * max(uHeightScale, 1.0) / 8.0;
}
float maskSlope(float slope, vec4 c) {
  float lo = smoothstep(c.x - c.z, c.x + c.z, slope);
  float hi = smoothstep(c.y + c.z, c.y - c.z, slope);
  float mm = clamp(lo * hi, 0.0, 1.0);
  if (c.w >= 0.5) mm = 1.0 - mm;
  return mm;
}
`,v=`
float maskNoise3(vec3 pw, vec4 b) {
  float n = vnoise3(pw * b.x + vec3(53.2, 11.7, 31.3));
  float mm = smoothstep(b.y - b.z, b.y + b.z, n);
  if (b.w >= 0.5) mm = 1.0 - mm;
  return mm;
}
`;function d(a,s,m,t="0.0"){const n=(a.masks||[]).filter(e=>e.enabled!==!1);if(n.length===0)return"1.0";const o=[];return n.some(e=>e.type==="height")&&o.push(`maskHeight(h, uLayerMaskA[${s}])`),n.some(e=>e.type==="noise")&&o.push(m?`maskNoise3(pw, uLayerMaskB[${s}])`:`maskNoise2(pw, uLayerMaskB[${s}])`),!m&&n.some(e=>e.type==="slope")&&o.push(`maskSlope(${t}, uLayerMaskC[${s}])`),o.length?`clamp(${o.join(" * ")}, 0.0, 1.0)`:"1.0"}function S(a,s){const m=(a.masks||[]).filter(e=>e.enabled!==!1);if(m.length===0)return 1;let t=1;const n=m.find(e=>e.type==="height");if(n){const{min:e=0,max:f=1.35,falloff:l=.06}=n.params,c=r(e-l,e+l,s.h),h=r(f+l,f-l,s.h);let i=p(c*h);n.invert&&(i=1-i),t*=i}const o=m.find(e=>e.type==="slope");if(o&&Number.isFinite(s.slope)){const{min:e=0,max:f=1,falloff:l=.1}=o.params,c=r(e-l,e+l,s.slope),h=r(f+l,f-l,s.slope);let i=p(c*h);o.invert&&(i=1-i),t*=i}return t}function r(a,s,m){const t=Math.max(0,Math.min(1,(m-a)/(s-a)));return t*t*(3-2*t)}function p(a){return a<0?0:a>1?1:a}export{u as M,v as N,k as a,d as b,b as d,S as e};
