import{WebGLRenderTarget as oe,LinearFilter as D,ShaderMaterial as C,NoBlending as re,Mesh as le,PlaneGeometry as ie,Scene as ue,Camera as ne,Vector2 as i,Vector3 as n,DataTexture as R,DoubleSide as _,Vector4 as u,DataArrayTexture as se,Color as L,RGBAFormat as ce}from"./three-BmFnT5so.js";import{installSurfaceMaterialBackend as de}from"./SurfaceArrayGLSL-D5Kfjido.js";import{b as v,C as S,e as z,d as F,N as B,M as fe,f as he,I as O,g as me,h as pe,i as ve,j as A}from"./terrainGLSL-BXvku66B.js";import{P as E,B as W,T as ge}from"./terrainColor.glsl-CHNaiMTi.js";import{g as xe}from"./noiseStackCodegen-D6aNz4i_.js";import{M as we,S as Ce,a as Se}from"./terrainSurfaceTextureGLSL-COvFRVkA.js";import{r as I,b$ as be,dU as ye,dV as k,aB as f,cl as Te,bJ as De}from"./index-CAkPgY5s.js";const Le=`
#ifndef TERRAIN_LOOP_GUARD
#define TERRAIN_LOOP_GUARD
uniform int uLoopGuard;   // always 0: keeps the loops below as real loops
#endif

// --- 3D hash (Dave Hoskins) --------------------------------------------------
float cl_hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 cl_hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

// Stable spatial hash for the experimental chunk march (no temporal crawl).
float cl_ign(vec2 pix) {
  vec3 p = fract(vec3(pix.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

// --- quintic trilinear value noise -------------------------------------------
float cl_vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = cl_hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = cl_hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = cl_hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = cl_hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = cl_hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = cl_hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = cl_hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = cl_hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

// orthonormal rotation to decorrelate FBM octaves
const mat3 CL_ROT = mat3(
   0.00,  0.80,  0.60,
  -0.80,  0.36, -0.48,
  -0.60, -0.48,  0.64
);

// Base FBM value noise
float cl_fbm_base(vec3 p) {
  float amp = 0.5, sum = 0.0, norm = 0.0;
  #ifndef CLOUD_OCTAVES
  #define CLOUD_OCTAVES 5
  #endif
  for (int i = 0; i < CLOUD_OCTAVES + uLoopGuard; i++) {
    sum += amp * cl_vnoise(p);
    norm += amp;
    amp *= 0.5;
    p = CL_ROT * p * 2.02;
  }
  return sum / max(norm, 1e-4);
}

// Lighting probes do not affect the visible silhouette. Keep them deliberately
// smooth and cheap: three base octaves, no detail FBM, and no Worley erosion.
float cl_fbm_light(vec3 p) {
  float amp = 0.5, sum = 0.0, norm = 0.0;
  for (int i = 0; i < 3 + uLoopGuard; i++) {
    sum += amp * cl_vnoise(p);
    norm += amp;
    amp *= 0.5;
    p = CL_ROT * p * 2.02;
  }
  return sum / max(norm, 1e-4);
}

// Detail FBM value noise (compiled out if detail octaves is 0)
#if defined(CLOUD_DETAIL_OCTAVES) && CLOUD_DETAIL_OCTAVES > 0
float cl_fbm_detail(vec3 p) {
  float amp = 0.5, sum = 0.0, norm = 0.0;
  for (int i = 0; i < CLOUD_DETAIL_OCTAVES + uLoopGuard; i++) {
    sum += amp * cl_vnoise(p);
    norm += amp;
    amp *= 0.5;
    p = CL_ROT * p * 2.02;
  }
  return sum / max(norm, 1e-4);
}
#endif

// Worley / cellular noise (F1) over a fixed 3×3×3 neighbourhood — returns the
// distance to the nearest feature point. Used to erode wispy cloud edges.
float cl_worley(vec3 p) {
  vec3 id = floor(p);
  vec3 f = fract(p);
  float md = 1.0;
  for (int z = -1; z <= 1 + uLoopGuard; z++)
  for (int y = -1; y <= 1 + uLoopGuard; y++)
  for (int x = -1; x <= 1 + uLoopGuard; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = cl_hash33(id + g);
    vec3 r = g + o - f;
    md = min(md, dot(r, r));
  }
  return sqrt(md);
}

uniform float uCloudNoiseType; // 0 = soft, 1 = billowy, 2 = wispy

vec3 cl_formationPoint(vec3 p) {
  return uCloudNoiseType > 1.5 ? p * vec3(0.55, 1.7, 1.4) : p;
}

float cl_formationBase(vec3 p, float base) {
  float result = base;
  if (uCloudNoiseType > 1.5) {
    float fibers = cl_vnoise(p * vec3(0.65, 2.4, 1.6) + 19.7);
    // Keep coverage centred on the common field; wisps stay thin through
    // their vertical profile and opacity rather than losing the whole layer.
    result = base + 0.04 - 0.08 * smoothstep(0.25, 0.75, fibers);
  } else if (uCloudNoiseType > 0.5) {
    // One initialized return value avoids ANGLE/FXC's branch-return warning.
    float billows = 0.67 - abs(cl_vnoise(p * 1.5 + 13.7) - 0.5) * 1.4;
    result = mix(base, billows, 0.65);
  }
  return result;
}
`,Ae=`
uniform float uCloudCoverage;     // 0..1, higher = more cloud
uniform float uCloudSoftness;
uniform float uCloudScale;        // pre-scaled large-shape frequency
uniform float uCloudDetailScale;
uniform float uCloudDetailStrength;
uniform float uCloudErosionScale;
uniform float uCloudErosionStrength;
uniform float uCloudExtinction;   // optical-depth gain (folds in cloudDensity)
uniform float uCloudLightAbsorption;
uniform float uCloudShadowStrength;
uniform float uCloudScattering;
uniform vec3  uCloudColor;
uniform vec3  uCloudShadowColor;
uniform vec3  uCloudDirectLight;
uniform vec3  uCloudAmbientTop;
uniform vec3  uCloudAmbientBottom;
uniform vec3  uCloudGroundBounce;
uniform float uCloudAtmosphereInfluence;
uniform float uCloudSunResponse;
uniform float uCloudAmbientResponse;
uniform float uCloudSilverLining;
uniform vec3  uCloudWind;          // domain drift vector (already × speed)
uniform vec3  uCloudNoiseOffset;   // accumulated noise-space offset for rebasing
uniform vec3  uCloudVariationOffset;
uniform vec3  uCloudDomainOrigin;  // world-space origin subtracted before domain rotation
uniform float uCloudRotation;      // domain rotation angle (radians)
uniform float uCloudTime;
uniform float uCloudSelfShadow;    // 0/1 toggle
uniform vec3  uCloudSunDir;        // normalized, surface -> sun
uniform float uCloudStepScale;     // 0.4..1 — distance LOD on the primary march
uniform float uCloudEvolve;        // noise-space units/sec: scroll through the
                                   // field so clouds FORM / MORPH / DISSIPATE in
                                   // place instead of only translating (wind).

// rotate the sample domain slowly around the up (Y) axis (seamless — no UVs)
vec3 cl_domain(vec3 P) {
  float c = cos(uCloudRotation), s = sin(uCloudRotation);
  return vec3(c * P.x + s * P.z, P.y, -s * P.x + c * P.z);
}

// cloud coverage fraction in [0,1] from the 3D noise stack at a domain point
// (BEFORE altitude falloff — each shader applies its own).
float cloudShape(vec3 q) {
  vec3 drift = uCloudWind * uCloudTime;
  // Evolution: scroll the sample point along a 3rd noise axis over time. Because
  // the field is genuinely 3D, moving the sampled slice makes the 2D cloud
  // pattern continuously re-form and dissipate (NOT just slide like wind does).
  // The falloff in cloudDensity uses the REAL altitude, so this only morphs the
  // shape — it never moves the shell.
  float evoT = uCloudTime * uCloudEvolve;
  vec3 baseP = q * uCloudScale + uCloudNoiseOffset + uCloudVariationOffset
    + drift + vec3(0.0, evoT, 0.0);
  baseP = cl_formationPoint(baseP);
  // coverage: higher slider -> lower threshold -> more cloud
  float threshold = 1.0 - uCloudCoverage;
  float soft = max(uCloudSoftness, 0.06);
  float base = cl_formationBase(baseP, cl_fbm_base(baseP));

  // Soft base coverage from the LARGE-scale shape first. This is the smooth
  // volume; detail/erosion below are folded in only across the transition band
  // so raw high-frequency noise never maps straight to opacity (that direct
  // mapping was the source of the salt-and-pepper grain, and it compounded when
  // a ray crossed several cloud masses).
  float cov = smoothstep(threshold, threshold + soft, base);
  if (cov <= 0.0) return 0.0;

  // Edge mask: ~1 across the soft transition band, ~0 in solid cores and in
  // clear sky (cov*(1-cov) peaks at cov=0.5). Detail and erosion act ONLY here,
  // so cloud cores stay smooth, clear sky stays empty, and the wisps live on the
  // edges where they read as shape variation rather than visible pixels.
  float edge = 4.0 * cov * (1.0 - cov);

  // Smaller features churn faster than the large masses → "boiling" edges. The
  // detail/erosion octaves get their own, quicker evolution offset.
  float evoD = uCloudTime * uCloudEvolve * 2.5;
  float carve = 0.0;
  // carve only acts through edge, which is exactly 0 in solid cores
  // (cov == 1): skip the detail FBM and the 27-cell Worley there.
  if (edge > 0.0) {
  #if defined(CLOUD_DETAIL_OCTAVES) && CLOUD_DETAIL_OCTAVES > 0
  // centered (detail - 0.5): redistributes density instead of biasing brightness
  float detailRatio = uCloudDetailScale / max(uCloudScale, 1e-6);
  float detail = cl_fbm_detail(q * uCloudDetailScale
    + (uCloudNoiseOffset + uCloudVariationOffset) * detailRatio
    + drift * 1.7 + vec3(0.0, evoD, 0.0));
  carve += (detail - 0.5) * uCloudDetailStrength;
  #endif
  #if defined(CLOUD_USE_EROSION) && CLOUD_USE_EROSION > 0
  float erosionRatio = uCloudErosionScale / max(uCloudScale, 1e-6);
  float ero = cl_worley(q * uCloudErosionScale
    + (uCloudNoiseOffset + uCloudVariationOffset) * erosionRatio
    + vec3(0.0, evoD, 0.0));
  carve -= ero * uCloudErosionStrength;
  #endif
  }

  float dens = clamp(cov + carve * edge, 0.0, 1.0);
  // final soft ease so density ramps in gently — never a binary threshold
  return dens * dens * (3.0 - 2.0 * dens) * (uCloudNoiseType > 1.5 ? 0.62 : 1.0);
}

float cloudShapeForLight(vec3 q) {
  vec3 drift = uCloudWind * uCloudTime;
  float evoT = uCloudTime * uCloudEvolve;
  vec3 baseP = q * uCloudScale + uCloudNoiseOffset + uCloudVariationOffset
    + drift + vec3(0.0, evoT, 0.0);
  baseP = cl_formationPoint(baseP);
  float threshold = 1.0 - uCloudCoverage;
  float soft = max(uCloudSoftness, 0.08);
  float base = cl_formationBase(baseP, cl_fbm_light(baseP));
  float cov = smoothstep(threshold, threshold + soft, base);
  return cov * cov * (3.0 - 2.0 * cov) * (uCloudNoiseType > 1.5 ? 0.62 : 1.0);
}
`,ke=`
uniform float uCloudInner;        // inner shell radius (world units)
uniform float uCloudOuter;        // outer shell radius (world units)

// Cloud fraction + normalized layer height at a planet-local world position.
// Returning both avoids a second length(P) in the primary lighting loop.
vec2 cloudSample(vec3 P) {
  float r = length(P);
  float hf = (r - uCloudInner) / max(uCloudOuter - uCloudInner, 1e-3);
  if (hf <= 0.0 || hf >= 1.0) return vec2(0.0, clamp(hf, 0.0, 1.0));
  float fall = smoothstep(0.0, 0.18, hf) * smoothstep(1.0, 0.78, hf);
  if (uCloudNoiseType > 1.5) fall = smoothstep(0.0, 0.12, hf) * (1.0 - smoothstep(0.30, 0.62, hf));
  return vec2(cloudShape(cl_domain(P)) * fall, hf);
}

float cloudDensity(vec3 P) {
  return cloudSample(P).x;
}

float cl_sunVisibility(vec3 P, float cloudHeight) {
  float r = mix(uCloudInner, uCloudOuter, clamp(cloudHeight, 0.0, 1.0));
  float localSun = dot(P, uCloudSunDir) / max(r, 1e-3);
  return smoothstep(-0.08, 0.05, localSun);
}

float cloudDensityForLight(vec3 P) {
  float r = length(P);
  float hf = (r - uCloudInner) / max(uCloudOuter - uCloudInner, 1e-3);
  if (hf <= 0.0 || hf >= 1.0) return 0.0;
  float fall = smoothstep(0.0, 0.18, hf) * smoothstep(1.0, 0.78, hf);
  if (uCloudNoiseType > 1.5) fall = smoothstep(0.0, 0.12, hf) * (1.0 - smoothstep(0.30, 0.62, hf));
  return cloudShapeForLight(cl_domain(P)) * fall;
}

// ray vs sphere centered at the origin; returns (tNear, tFar), tNear > tFar
// means no intersection. ro/rd in planet-local world space, rd normalized.
vec2 cl_raySphere(vec3 ro, vec3 rd, float R) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - R * R;
  float disc = b * b - c;
  if (disc < 0.0) return vec2(1.0, -1.0);
  float s = sqrt(disc);
  return vec2(-b - s, -b + s);
}

// soft secondary lighting toward the sun for self-shadowing
float cl_lightTransmittance(vec3 P) {
  float span = uCloudOuter - uCloudInner;
#if defined(CLOUD_LIGHT_MODE) && CLOUD_LIGHT_MODE == 1
  // cheap 2-tap analytic shadow: probe density toward the sun at two fixed
  // offsets and fold into a single Beer term (no secondary march loop). The
  // 0.65 span factor matches the marched path's effective optical depth so
  // cloud brightness stays consistent with the full-march mode.
  float d0 = cloudDensityForLight(P + uCloudSunDir * span * 0.12);
  float d1 = cloudDensityForLight(P + uCloudSunDir * span * 0.40);
  float dsum = d0 * 0.65 + d1 * 0.35;
  return exp(-dsum * span * 0.65 * uCloudExtinction * uCloudLightAbsorption);
#else
  float stepLen = span / float(CLOUD_LIGHT_STEPS) * 0.65;
  float dsum = 0.0;
  vec3 sp = P;
  for (int i = 0; i < CLOUD_LIGHT_STEPS + uLoopGuard; i++) {
    sp += uCloudSunDir * stepLen;
    dsum += cloudDensityForLight(sp);
  }
  return exp(-dsum * stepLen * uCloudExtinction * uCloudLightAbsorption);
#endif
}
`,Me=`
uniform float uCloudBottom;       // slab bottom world Y
uniform float uCloudTop;          // slab top world Y
uniform float uCloudRadius;       // horizontal fade radius
uniform float uCloudFar;          // clamp marched distance (horizon bound)
uniform vec3  uCloudCenter;       // board center (xz used)

vec2 cloudSample(vec3 P) {
  float hf = (P.y - uCloudBottom) / max(uCloudTop - uCloudBottom, 1e-3);
  if (hf <= 0.0 || hf >= 1.0) return vec2(0.0, clamp(hf, 0.0, 1.0));
  float fall = smoothstep(0.0, 0.18, hf) * smoothstep(1.0, 0.78, hf);
  if (uCloudNoiseType > 1.5) fall = smoothstep(0.0, 0.12, hf) * (1.0 - smoothstep(0.30, 0.62, hf));
  float rad = length(P.xz - uCloudCenter.xz);
  float edge = 1.0 - smoothstep(uCloudRadius * 0.65, uCloudRadius, rad);
  if (edge <= 0.0) return vec2(0.0, hf);
  return vec2(cloudShape(cl_domain(P - uCloudDomainOrigin)) * fall * edge, hf);
}
float cloudDensity(vec3 P) {
  return cloudSample(P).x;
}
float cl_sunVisibility(vec3 P, float cloudHeight) {
  return smoothstep(-0.08, 0.08, uCloudSunDir.y);
}
float cloudDensityForLight(vec3 P) {
  float hf = (P.y - uCloudBottom) / max(uCloudTop - uCloudBottom, 1e-3);
  if (hf <= 0.0 || hf >= 1.0) return 0.0;
  float fall = smoothstep(0.0, 0.18, hf) * smoothstep(1.0, 0.78, hf);
  if (uCloudNoiseType > 1.5) fall = smoothstep(0.0, 0.12, hf) * (1.0 - smoothstep(0.30, 0.62, hf));
  float rad = length(P.xz - uCloudCenter.xz);
  float edge = 1.0 - smoothstep(uCloudRadius * 0.65, uCloudRadius, rad);
  return cloudShapeForLight(cl_domain(P - uCloudDomainOrigin)) * fall * max(edge, 0.0);
}



float cl_lightTransmittance(vec3 P) {
  float span = uCloudTop - uCloudBottom;
#if defined(CLOUD_LIGHT_MODE) && CLOUD_LIGHT_MODE == 1
  // cheap 2-tap analytic shadow (see the spherical shader for rationale)
  float d0 = cloudDensityForLight(P + uCloudSunDir * span * 0.12);
  float d1 = cloudDensityForLight(P + uCloudSunDir * span * 0.40);
  float dsum = d0 * 0.65 + d1 * 0.35;
  return exp(-dsum * span * 0.65 * uCloudExtinction * uCloudLightAbsorption);
#else
  float stepLen = span / float(CLOUD_LIGHT_STEPS) * 0.65;
  float dsum = 0.0;
  vec3 sp = P;
  for (int i = 0; i < CLOUD_LIGHT_STEPS + uLoopGuard; i++) {
    sp += uCloudSunDir * stepLen;
    dsum += cloudDensityForLight(sp);
  }
  return exp(-dsum * stepLen * uCloudExtinction * uCloudLightAbsorption);
#endif
}
`,M=128,Pe=`
#ifndef PI
#define PI 3.141592653589793
#endif

float sat(float x) { return clamp(x, 0.0, 1.0); }
vec3 srgbToLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }

float remap(float v, float a, float b, float c, float d) {
  return c + (v - a) / max(b - a, 1e-5) * (d - c);
}

float phaseHG(float mu, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5));
}

vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

// ray / sphere at the origin: (tNear, tFar); tNear > tFar means miss.
// Factored radial difference keeps metre-scale clearance on large planets.
vec2 raySphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float eyeRadius = length(ro);
  float c = (eyeRadius - r) * (eyeRadius + r);
  float h = b * b - c;
  if (h < 0.0) return vec2(1e20, -1e20);
  h = sqrt(h);
  float q = -b - (b < 0.0 ? -h : h);
  float other = abs(q) > 1e-20 ? c / q : -b;
  return vec2(min(q, other), max(q, other));
}
`,oa=`
precision highp float;
uniform float uLayer;
uniform float uSize;

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float worleyTile(vec3 p, float F) {
  vec3 q = p * F;
  vec3 i = floor(q);
  vec3 f = fract(q);
  float d = 1.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = hash33(mod(i + g, F) + 13.7);
    vec3 r = g + o - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - clamp(sqrt(d), 0.0, 1.0);
}

float gradTile(vec3 p, float F) {
  vec3 q = p * F;
  vec3 i = floor(q);
  vec3 f = fract(q);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define G(c) dot(hash33(mod(i + c, F)) * 2.0 - 1.0, f - c)
  float v000 = G(vec3(0.0, 0.0, 0.0)), v100 = G(vec3(1.0, 0.0, 0.0));
  float v010 = G(vec3(0.0, 1.0, 0.0)), v110 = G(vec3(1.0, 1.0, 0.0));
  float v001 = G(vec3(0.0, 0.0, 1.0)), v101 = G(vec3(1.0, 0.0, 1.0));
  float v011 = G(vec3(0.0, 1.0, 1.0)), v111 = G(vec3(1.0, 1.0, 1.0));
  #undef G
  return mix(mix(mix(v000, v100, u.x), mix(v010, v110, u.x), u.y),
             mix(mix(v001, v101, u.x), mix(v011, v111, u.x), u.y), u.z);
}

float worleyFbm(vec3 p, float F) {
  return worleyTile(p, F) * 0.625 + worleyTile(p, F * 2.0) * 0.25 + worleyTile(p, F * 4.0) * 0.125;
}

void main() {
  vec3 p = vec3(gl_FragCoord.xy, uLayer + 0.5) / uSize;
  float perlin = gradTile(p, 4.0) + 0.5 * gradTile(p, 8.0) + 0.25 * gradTile(p, 16.0);
  perlin = clamp(0.5 + perlin * 0.75, 0.0, 1.0);
  float w1 = worleyFbm(p, 4.0);
  // Perlin dilated by Worley: billowy cells with connected bodies
  float pw = clamp((perlin - (w1 - 1.0)) / (2.0 - w1), 0.0, 1.0);
  float low = w1 * 0.625 + worleyFbm(p, 8.0) * 0.25 + worleyFbm(p, 16.0) * 0.125;
  gl_FragColor = vec4(low, pw, 0.0, 1.0);
}
`,N=`
precision highp float;
uniform vec3 uSeedOffset;
uniform float uWeatherTime;
uniform float uFaceSize;
uniform int uLoopGuard;

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx) * 2.0 - 1.0;
}

float gnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float va = dot(hash33(i), f);
  float vb = dot(hash33(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));
  float vc = dot(hash33(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));
  float vd = dot(hash33(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));
  float ve = dot(hash33(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));
  float vf = dot(hash33(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));
  float vg = dot(hash33(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));
  float vh = dot(hash33(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(va, vb, u.x), mix(vc, vd, u.x), u.y),
             mix(mix(ve, vf, u.x), mix(vg, vh, u.x), u.y), u.z);
}

const mat3 OCT_ROT = mat3( 0.00,  0.80,  0.60,
                          -0.80,  0.36, -0.48,
                          -0.60, -0.48,  0.64);

float fbmN(vec3 p, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 6 + uLoopGuard; i++) {
    if (i >= oct) break;
    s += a * gnoise(p);
    n += a;
    a *= 0.52;
    p = OCT_ROT * p * 2.03;
  }
  return s / n;
}

// warped field + frontal bands; t = weather time, e = evolution axis
float weatherField(vec3 p, float t, vec3 e) {
  vec3 q = vec3(fbmN(p * 0.55 + e * t, 3),
                fbmN(p * 0.55 + vec3(5.2, 1.3, 0.0) - e * t, 3),
                fbmN(p * 0.55 + vec3(2.8, 7.7, 0.0) + e * (t * 0.7), 3));
  vec3 pw = p + q * 3.2;
  float f = fbmN(pw + e * (t * 0.3), 6);
  float fb = 1.0 - abs(fbmN(pw * 0.7 + vec3(19.1, 7.3, 3.9) - e * (t * 0.2), 5)) * 5.5;
  return 0.47 + f * 1.6 + max(fb, 0.0) * 0.2;
}
`,ra=`
${N}
uniform float uFace;
uniform float uCloudScale;

vec3 faceDir(float face, vec2 st) {
  if (face < 0.5) return vec3(1.0, -st.y, -st.x);
  if (face < 1.5) return vec3(-1.0, -st.y, st.x);
  if (face < 2.5) return vec3(st.x, 1.0, st.y);
  if (face < 3.5) return vec3(st.x, -1.0, -st.y);
  if (face < 4.5) return vec3(st.x, -st.y, 1.0);
  return vec3(-st.x, -st.y, -1.0);
}

void main() {
  vec2 st = gl_FragCoord.xy / uFaceSize * 2.0 - 1.0;
  vec3 d = normalize(faceDir(uFace, st));
  // systems are stretched east-west (zonal flow)
  vec3 p = d * uCloudScale * vec3(1.0, 1.7, 1.0) + uSeedOffset * 0.37;
  float v = weatherField(p, uWeatherTime, vec3(0.0, 0.0, 1.0));
  // Hadley / Ferrel circulation: cloudy ITCZ and storm tracks, clear highs
  float lat = asin(clamp(d.y, -1.0, 1.0));
  v += cos(lat * 6.0) * 0.05;
  // cloud type: tall convective cells (tropics) vs flat stratiform decks
  float type = clamp(0.45 + gnoise(p * 1.6 + 31.0) * 1.3 + (1.0 - abs(d.y)) * 0.25 - 0.12, 0.0, 1.0);
  gl_FragColor = vec4(clamp(v, 0.0, 1.0), type, 0.0, 1.0);
}
`,la=`
${N}
uniform vec2 uWindowCenter;   // field-space centre of the baked window
uniform float uWindowHalf;    // half width (world units)
uniform float uCloudScale;    // weather frequency per world unit

void main() {
  vec2 st = gl_FragCoord.xy / uFaceSize * 2.0 - 1.0;
  vec2 F = uWindowCenter + st * uWindowHalf;
  vec3 p = vec3(F.x, 0.0, F.y) * uCloudScale + uSeedOffset * 0.37;
  // the field evolves through the axis normal to the plane
  float v = weatherField(p, uWeatherTime, vec3(0.0, 1.0, 0.0));
  float type = clamp(0.45 + gnoise(p * 1.6 + 31.0) * 1.3 + 0.01, 0.0, 1.0);
  gl_FragColor = vec4(clamp(v, 0.0, 1.0), type, 0.0, 1.0);
}
`,ia=`
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`,G=`
precision highp float;
precision highp sampler3D;
${Pe}

varying vec3 vWorldPos;

uniform int uLoopGuard;
uniform highp sampler3D uCloudNoise;     // Worley fbm (r) + Perlin-Worley (g)
uniform highp sampler3D uCloudErosion;   // Worley fbm alone (detail taps)
uniform float uWeatherBlend;
uniform float uCloudShapeFreq;
uniform float uCloudDetailFreq;
uniform float uCloudCellFreq;
uniform vec3  uCloudWind;
uniform vec3  uCloudVariationOffset;
uniform float uCloudNoiseType; // 0 = soft, 1 = billowy, 2 = wispy
uniform float uCloudCoverage;
uniform float uCloudSoftness;
uniform float uCloudDensity;
uniform float uCloudDetail;
uniform float uCloudTowering;
uniform float uCloudShear;
uniform float uCloudBottom;
uniform float uCloudTop;
uniform float uCloudSilver;
uniform vec3  uCloudColor;      // sRGB albedo tint
uniform vec3  uCloudSkyTint;    // sRGB tint of the sky-lit (ambient) part
uniform float uCloudSteps;
uniform float uExposure;

uniform vec3 uSunDir;
uniform vec3 uSunLight;         // linear sun irradiance (HDR)
uniform vec3 uSkyTop;           // linear sky irradiance above / below the layer
uniform vec3 uSkyBottom;

uniform sampler2D tSceneDepth;
uniform vec2 uDepthResolution;
uniform mat4 uProjectionMatrixInverse;
uniform mat4 uViewMatrixInverse;
uniform float uDepthBias;
uniform float uUseDepth;

#ifdef CLOUD_PLANET
uniform samplerCube uWeatherMap;
uniform samplerCube uWeatherMapNext;
uniform vec2 uCloudRotCS;       // drift rotation around the pole (cos, sin)
uniform float uGroundRadius;    // sea level radius
#else
uniform sampler2D uWeatherMap;
uniform sampler2D uWeatherMapNext;
uniform vec2 uFieldShift;       // accumulated wind drift: field = world - shift
uniform vec2 uWeatherCenter;    // field-space centre of the baked window
uniform float uWeatherInvSpan;  // 1 / window width
uniform float uWeatherSize;     // weather map texels per side
uniform vec2 uShearDir;         // downwind direction (XZ)
uniform vec2 uCloudCenter;      // XZ centre of the cloud disc
uniform float uCloudRadius;
uniform float uCloudFar;
#endif

// 0..1 cloud cover from the weather field and the coverage slider
float cloudCover(vec4 w) {
  float cut = 1.0 - uCloudCoverage;
  float soft = max(uCloudSoftness, 0.01);
  return smoothstep(cut - soft * 0.15, cut + soft + 0.05, w.r);
}

// Vertical extent of the cloud types as fractions of the layer: x / y base
// ramp, z / w top ramp. Stratiform decks stay low and flat, cumulus are as
// tall as wide, cumulonimbus fill the layer; dense cores build higher than
// their fringes, which shapes domes.
vec4 cloudGradient(float type, float cov) {
  float tt = sat(type * (0.4 + 1.2 * uCloudTowering));
  float top = mix(0.3, 1.0, sat(tt * 0.75 + cov * 0.45));
  if (uCloudNoiseType > 1.5) top *= 0.6;
  else if (uCloudNoiseType > 0.5) top = mix(top, 1.0, 0.25);
  return vec4(0.0, 0.07, top * mix(0.3, 0.15, tt), top);
}

// per-cell tower heights (w.w = column noise)
vec4 cloudColumnGradient(vec4 w) {
  vec4 g = cloudGradient(w.y, w.x);
  float tt = sat(w.y * (0.4 + 1.2 * uCloudTowering));
  g.w = min(g.w * mix(1.0, mix(0.62, 1.18, w.w), 0.3 + 0.7 * tt), 1.0);
  g.z = min(g.z, g.w * 0.8);
  return g;
}

float cloudProfile(float hf, vec4 g) {
  return smoothstep(g.x, g.y, hf) * (1.0 - smoothstep(g.z, g.w, hf));
}

#ifdef CLOUD_PLANET
vec3 cloudRotate(vec3 d) {
  return vec3(d.x * uCloudRotCS.x - d.z * uCloudRotCS.y, d.y, d.x * uCloudRotCS.y + d.z * uCloudRotCS.x);
}

// Zonal wind shear: the upper part of a cloud is carried downstream, so
// towers lean. Trade-wind easterlies in the tropics, westerlies at mid
// latitudes.
vec3 shearOffset(vec3 d, float hf) {
  float lat = abs(d.y);
  float s = mix(-1.0, 1.0, smoothstep(0.42, 0.58, lat)) * (1.0 - smoothstep(0.85, 0.97, lat));
  return vec3(-d.z, 0.0, d.x) * (s * uCloudShear * hf);
}

vec4 weatherRotated(vec3 dr) {
  return mix(textureLod(uWeatherMap, dr, 0.0), textureLod(uWeatherMapNext, dr, 0.0), uWeatherBlend);
}

vec3 cloudUp(vec3 p) { return normalize(p); }

float heightFrac(vec3 p) {
  return (length(p) - uCloudBottom) / (uCloudTop - uCloudBottom);
}

// weather at p: x cover, y type, z unused, w column noise (-1 = not fetched)
vec4 cloudWeather(vec3 p, float hf) {
  vec3 d = normalize(p);
  vec4 w = weatherRotated(cloudRotate(d + shearOffset(d, hf)));
  return vec4(cloudCover(w), w.g, 0.0, -1.0);
}

vec4 cloudWeatherLight(vec3 p, float hf) {
  vec4 w = cloudWeather(p, hf);
  w.w = 0.5;
  return w;
}

// position of the billow noise (the billows ride a little of the shear)
vec3 billowPos(vec3 p, float hf) {
  float r = length(p);
  vec3 d = p / r;
  return cloudRotate(d + shearOffset(d, 0.3) * hf) * r;
}

// per-column tower height noise: sampled at the base radius so it is
// constant up a column
float columnNoise(vec3 p, float hf) {
  vec3 d = normalize(p);
  return textureLod(uCloudNoise, cloudRotate(d + shearOffset(d, hf)) * uCloudBottom * uCloudCellFreq + uCloudWind * 0.2 + uCloudVariationOffset, 0.0).r;
}

// direct sun reaching p: planet shadow with a soft penumbra and reddening
// toward the terminator (stands in for the transmittance LUT)
vec3 sunIrradiance(vec3 p) {
  float r = length(p);
  float mu = dot(p / r, uSunDir);
  float muH = -sqrt(max(1.0 - (uGroundRadius * uGroundRadius) / (r * r), 0.0));
  float lit = smoothstep(muH - 0.035, muH + 0.012, mu);
  float air = min(1.0 / max(mu - muH + 0.02, 0.02), 25.0);
  return uSunLight * lit * exp(-vec3(0.06, 0.14, 0.32) * air * 0.35);
}

vec3 skyIrradiance(vec3 p, float hf) {
  float mu = dot(normalize(p), uSunDir);
  float day = smoothstep(-0.22, 0.35, mu);
  return mix(uSkyBottom, uSkyTop, sat(hf)) * day + vec3(0.004, 0.005, 0.008) * 6.0;
}
#else
vec3 cloudUp(vec3 p) { return vec3(0.0, 1.0, 0.0); }

float heightFrac(vec3 p) {
  return (p.y - uCloudBottom) / (uCloudTop - uCloudBottom);
}

// Cubic B-spline reconstruction from four bilinear taps. Bilinear leaves a
// crease at every texel edge; the coverage threshold amplifies it, and since
// the cover is the same at every height each crease shows as a vertical
// streak on the cloud sides.
vec4 weatherBSpline(sampler2D tex, vec2 uv) {
  vec2 st = uv * uWeatherSize - 0.5;
  vec2 i = floor(st);
  vec2 f = st - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (-f3 + 3.0 * f2 - 3.0 * f + 1.0) / 6.0;
  vec2 w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = 1.0 - g0;
  vec2 h0 = (i - 0.5 + w1 / g0) / uWeatherSize;
  vec2 h1 = (i + 1.5 + w3 / g1) / uWeatherSize;
  return g0.y * (g0.x * textureLod(tex, h0, 0.0) + g1.x * textureLod(tex, vec2(h1.x, h0.y), 0.0))
       + g1.y * (g0.x * textureLod(tex, vec2(h0.x, h1.y), 0.0) + g1.x * textureLod(tex, h1, 0.0));
}

vec4 weatherAt2D(vec2 F) {
  vec2 uv = (F - uWeatherCenter) * uWeatherInvSpan + 0.5;
  return mix(weatherBSpline(uWeatherMap, uv), weatherBSpline(uWeatherMapNext, uv), uWeatherBlend);
}

// the clouds fade out toward the edge of the disc over the board
float edgeFade(vec3 p) {
  float d = length(p.xz - uCloudCenter) / max(uCloudRadius, 1.0);
  return 1.0 - smoothstep(0.72, 1.0, d);
}

// bilinear weather for the light march (a coarse lookup is enough there)
vec2 weatherWarp(vec3 p) {
  // A weather map is 2D. Warp it with a genuinely 3D field so the edges of
  // thick clouds round off at each height instead of forming vertical walls.
  vec2 n = textureLod(uCloudNoise, p * uCloudShapeFreq * 0.7
    + uCloudVariationOffset + uCloudWind * 0.35, 0.0).rg;
  return (n - vec2(0.65, 0.55)) * (0.35 / max(uCloudShapeFreq, 1e-6));
}

vec4 cloudWeatherLight(vec3 p, float hf) {
  vec2 F = p.xz - uFieldShift - uShearDir * (uCloudShear * hf);
  F += weatherWarp(p);
  vec2 uv = (F - uWeatherCenter) * uWeatherInvSpan + 0.5;
  vec4 w = mix(textureLod(uWeatherMap, uv, 0.0), textureLod(uWeatherMapNext, uv, 0.0), uWeatherBlend);
  return vec4(cloudCover(w) * edgeFade(p), w.g, 0.0, 0.5);
}

vec4 cloudWeather(vec3 p, float hf) {
  vec2 F = p.xz - uFieldShift;
  F += weatherWarp(p);
  vec4 w = weatherAt2D(F - uShearDir * (uCloudShear * hf));
  return vec4(cloudCover(w) * edgeFade(p), w.g, 0.0, -1.0);
}

vec3 billowPos(vec3 p, float hf) {
  vec2 F = p.xz - uFieldShift - uShearDir * (uCloudShear * 0.3 * hf);
  return vec3(F.x, p.y, F.y);
}

float columnNoise(vec3 p, float hf) {
  vec2 F = p.xz - uFieldShift - uShearDir * (uCloudShear * hf);
  return textureLod(uCloudNoise, vec3(F.x, uCloudBottom, F.y) * uCloudCellFreq + uCloudWind * 0.2 + uCloudVariationOffset, 0.0).r;
}

vec3 sunIrradiance(vec3 p) { return uSunLight; }

vec3 skyIrradiance(vec3 p, float hf) {
  return mix(uSkyBottom, uSkyTop, sat(hf)) + vec3(0.004, 0.005, 0.008) * 6.0;
}
#endif

#define TOP_JITTER 0.09

// Density at height fraction hf of column g / cover cov; pr = billow position.
float cloudShape(vec3 pr, float hf, vec4 g, float cov, float detail) {
  if (hf <= 0.0 || hf >= 1.0 || hf >= g.w + 1.1 * TOP_JITTER) return 0.0;
  vec3 noisePoint = pr * uCloudShapeFreq + uCloudWind * 0.35 + uCloudVariationOffset;
  if (uCloudNoiseType > 1.5) noisePoint *= vec3(0.55, 1.7, 1.4);
  else if (uCloudNoiseType > 0.5) noisePoint *= 0.75;
  vec2 n = textureLod(uCloudNoise, noisePoint, 0.0).rg;
  // The billows move the top ramp: per-column top heights alone have no
  // vertical structure, and seen from the side they read as vertical
  // streaks running down the whole body. The flat bases stay flat.
  float hTop = hf + (n.x - 0.55) * (2.0 * TOP_JITTER);
  float prof = smoothstep(g.x, max(g.y, 0.12), hf) * (1.0 - smoothstep(max(g.z, g.w * 0.4), g.w, hTop));
  if (prof <= 0.0) return 0.0;
  float base = sat(remap(n.y, mix(0.24, 0.38, n.x), 0.82, 0.0, 1.0));
  if (uCloudNoiseType > 1.5) base = pow(base, 1.35);
  else if (uCloudNoiseType > 0.5) base = mix(base, 0.35 + 0.65 * smoothstep(0.25, 0.75, n.x), 0.55);
  // profile BEFORE the coverage remap: each column gets its own top height
  // (cauliflower tops); coverage thresholds the billows so system fringes
  // break into cumulus fields and turn translucent
  float dens = sat(remap(base * prof, 1.0 - cov, 1.0, 0.0, 1.0)) * cov;
  if (uCloudNoiseType > 1.5) dens *= 0.62;
  if (detail <= 0.0 || dens <= 0.0) return dens;
  // erosion: wispy bottoms, billowy tops
  float hfb = textureLod(uCloudErosion, pr * uCloudDetailFreq + uCloudWind + uCloudVariationOffset, 0.0).r;
  float m = mix(hfb, 1.0 - hfb, sat(hf * 4.0));
  return sat(remap(dens, m * 0.8 * uCloudDetail * detail, 1.0, 0.0, 1.0));
}

float cloudDensityAt(vec3 p, float detail) {
  float hf = heightFrac(p);
  if (hf <= 0.0 || hf >= 1.0) return 0.0;
  vec4 w = cloudWeather(p, hf);
  if (w.x <= 0.01) return 0.0;
  w.w = columnNoise(p, hf);
  return cloudShape(billowPos(p, hf), hf, cloudColumnGradient(w), w.x, detail);
}
`,ua=`
${G}

vec3 reconstructWorldPosition(vec2 uv, float depth) {
  vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 view = uProjectionMatrixInverse * clip;
  view.xyz /= view.w;
  return (uViewMatrixInverse * vec4(view.xyz, 1.0)).xyz;
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorldPos - cameraPosition);
  float thick = uCloudTop - uCloudBottom;

  // ---- the layer segment [t0, t1] along the ray
  float t0 = 0.0, t1 = -1.0;
#ifdef CLOUD_PLANET
  float camR = length(ro);
  vec2 tOut = raySphere(ro, rd, uCloudTop);
  vec2 tIn = raySphere(ro, rd, uCloudBottom);
  bool hitsIn = tIn.x < tIn.y && tIn.x > 0.0;
  if (tOut.x < tOut.y && tOut.y > 0.0) {
    if (camR > uCloudTop)          { t0 = tOut.x; t1 = hitsIn ? tIn.x : tOut.y; }
    else if (camR > uCloudBottom)  { t0 = 0.0;    t1 = hitsIn ? tIn.x : tOut.y; }
    else                           { t0 = tIn.y;  t1 = tOut.y; }
  }
  // the sea sphere occludes the layer even where nothing wrote depth
  vec2 tg = raySphere(ro, rd, uGroundRadius);
  if (tg.x < tg.y && tg.x > 0.0) t1 = min(t1, tg.x);
#else
  if (abs(rd.y) < 1e-5) {
    if (ro.y > uCloudBottom && ro.y < uCloudTop) { t0 = 0.0; t1 = uCloudFar; }
  } else {
    float ta = (uCloudBottom - ro.y) / rd.y;
    float tb = (uCloudTop - ro.y) / rd.y;
    t0 = max(min(ta, tb), 0.0);
    t1 = min(max(ta, tb), uCloudFar);
  }
  // clamp to the cloud disc (zero cover past it)
  {
    vec2 oc = ro.xz - uCloudCenter;
    float A = dot(rd.xz, rd.xz);
    if (A > 1e-8) {
      float B = dot(oc, rd.xz);
      float C = dot(oc, oc) - uCloudRadius * uCloudRadius;
      float disc = B * B - A * C;
      if (disc < 0.0) discard;
      float sq = sqrt(disc);
      t0 = max(t0, (-B - sq) / A);
      t1 = min(t1, (-B + sq) / A);
    } else if (dot(oc, oc) > uCloudRadius * uCloudRadius) {
      discard;
    }
  }
#endif
  if (t1 <= t0) discard;

  // The unclipped segment sets the sample lattice; the opaque scene only
  // shortens it (redistributing samples per pixel would make the field jump
  // at terrain silhouettes).
  float segLen = t1 - t0;
  float tEnd = t1;
  vec2 depthUv = gl_FragCoord.xy / max(uDepthResolution, vec2(1.0));
  if (uUseDepth > 0.5 && depthUv.x >= 0.0 && depthUv.x <= 1.0 && depthUv.y >= 0.0 && depthUv.y <= 1.0) {
    float sceneDepth = texture2D(tSceneDepth, depthUv).x;
    if (sceneDepth < 0.99999) {
      vec3 sceneHit = reconstructWorldPosition(depthUv, sceneDepth);
      float hitT = dot(sceneHit - ro, rd) - uDepthBias;
      tEnd = min(tEnd, hitT);
    }
  }
  if (tEnd <= t0) discard;

  // Use the requested quality budget. The old billow-based estimate fell to
  // 12–24 steps in thick clouds even at 96-step quality, leaving horizontal
  // contour bands at their bases. Integrate complete, disjoint intervals.
  float steps = clamp(uCloudSteps, 12.0, float(${M}));

  float T = 1.0;
  vec3 L = vec3(0.0);

  // extinction per world unit: a full-thickness dense column is ~OD 14
  float sigma = 14.0 / thick * uCloudDensity;
  float cosT = dot(rd, uSunDir);
  vec3 tint = srgbToLinear(uCloudColor);
  vec3 ambTint = srgbToLinear(uCloudSkyTint);
  // multiple-scattering octaves: forward lobe = silver linings, back lobe
  // keeps the sides lit; the phases only depend on the view / sun angle
  vec3 msPh = vec3(mix(phaseHG(cosT, 0.7), phaseHG(cosT, -0.25), 0.4) + phaseHG(cosT, 0.88) * 0.3 * uCloudSilver,
                   mix(phaseHG(cosT, 0.35), phaseHG(cosT, -0.125), 0.4) * 0.5,
                   mix(phaseHG(cosT, 0.175), phaseHG(cosT, -0.0625), 0.4) * 0.25);
  // powder darkening eases off looking toward the sun, where thin edges glow
  float powderView = 1.0 - 0.7 * sat(cosT);

  for (int i = 0; i < ${M} + uLoopGuard; i++) {
    float intervalStart = t0 + segLen * float(i) / steps;
    if (float(i) >= steps || T < 0.01 || intervalStart >= tEnd) break;
    float ds = segLen / steps;
    float dsi = min(ds, tEnd - intervalStart);
    float t = intervalStart + dsi * 0.5;
    vec3 p = ro + rd * t;
    float hf = heightFrac(p);
    if (hf > 0.0 && hf < 1.0) {
      // one weather lookup per sample, reused by the light march
      vec4 w = cloudWeather(p, hf);
      float dens = 0.0;
      vec4 g = vec4(0.0);
      if (w.x > 0.01) {
        // Use the same column at every height; conditionally changing its
        // height partway through the march created a visible horizontal shelf.
        w.w = columnNoise(p, hf);
        g = cloudColumnGradient(w);
        // erosion fades out where the step is longer than its cells: under-
        // sampled detail only adds aliasing (streaks on long grazing rays)
        float detailW = sat(2.0 - ds * uCloudDetailFreq * 4.0);
        // Two symmetric density taps, each with its own weather and profile.
        // Lighting stays at the interval centre, so surface brightness cannot
        // turn a pixel's random sampling phase into visible grain or stripes.
        vec3 offset = rd * (dsi * 0.288675);
        dens = 0.5 * (cloudDensityAt(p - offset, detailW) + cloudDensityAt(p + offset, detailW));
      }
      if (dens > 0.003) {
        // light march toward the sun (cone-ish growing steps)
        float odL = 0.0;
        float ls = thick * 0.06;
        vec3 lp = p;
        for (int j = 0; j < 5 + uLoopGuard; j++) {
          lp += uSunDir * ls;
          float hj = heightFrac(lp);
          // past the first step the sun ray has left this column: its own
          // cover and profile (reusing the sample's column, as on a thin
          // planet shell, lit thick slabs in vertical bands per column)
          if (hj > 0.0 && hj < 1.0) {
            vec4 wl = cloudWeatherLight(lp, hj);
            wl.w = columnNoise(lp, hj);
            if (wl.x > 0.01) odL += cloudShape(billowPos(lp, hj), hj, cloudColumnGradient(wl), wl.x, j < 2 ? 1.0 : 0.0) * ls;
          }
          ls *= 1.6;
        }
        odL *= sigma;

        float ms = dot(msPh, exp(-odL * vec3(1.0, 0.55, 0.3025)));
        float powder = 1.0 - exp(-dens * sigma * thick * 0.15);
        vec3 up = cloudUp(p);
        vec3 sunC = sunIrradiance(p);
        // less of the sky dome reaches deep under a tall top
        float skyVis = mix(0.4, 1.0, sat(hf / max(g.w, 0.05)));
        vec3 amb = skyIrradiance(p, hf) / PI * skyVis * ambTint;
        // light bounced off the sunlit ground below the bases
        vec3 bounce = sunC * (max(dot(up, uSunDir), 0.0) * 0.05 * (1.0 - hf));
        vec3 S = (sunC * ms * mix(1.0, mix(0.45, 1.0, powder), powderView) * 2.8 + amb * 1.1 + bounce) * tint;

        float Tr = exp(-dens * sigma * dsi);
        L += T * S * (1.0 - Tr);
        T *= Tr;
      }
    }
  }

  float alpha = 1.0 - T;
  if (alpha < 0.003) discard;
  // the layer is drawn over an already display-encoded frame: expose + ACES +
  // sRGB here (Procedural Planets does it once in its composite)
  vec3 col = aces(L / alpha * uExposure * 0.85);
  gl_FragColor = vec4(linearToSrgb(col), alpha);
}
`,b=`
// Tile occupancy occupies R; cloud optical depth uses its otherwise unused G.
// Sharing the map keeps the terrain within the WebGL texture-unit budget.
#define uTerrainCloudShadowTex uTileOccupancy
uniform float uTerrainCloudShadowEnabled;
uniform float uTerrainCloudShadowStrength;
uniform vec2 uTerrainCloudShadowCenter;
uniform float uTerrainCloudShadowExtent;
uniform float uTerrainCloudShadowAltitude;
uniform float uTerrainCloudShadowPlanet;

vec2 cloudShadowOctUV(vec3 d) {
  d /= abs(d.x) + abs(d.y) + abs(d.z);
  vec2 p = d.xy;
  if (d.z < 0.0) p = (1.0 - abs(p.yx)) * mix(vec2(-1.0), vec2(1.0), step(vec2(0.0), p));
  return p * 0.5 + 0.5;
}

float terrainCloudShadow(vec3 worldPos) {
  if (uTerrainCloudShadowEnabled < 0.5) return 0.0;
  vec2 uv;
  if (uTerrainCloudShadowPlanet > 0.5) {
    vec3 up = normalize(worldPos);
    if (dot(up, uSunDir) <= 0.01) return 0.0;
    float b = dot(worldPos, uSunDir);
    float r = uTerrainCloudShadowAltitude;
    float t = max(0.0, -b + sqrt(max(b * b - dot(worldPos, worldPos) + r * r, 0.0)));
    uv = cloudShadowOctUV(normalize(worldPos + uSunDir * t));
  } else {
    if (uSunDir.y <= 0.01 || worldPos.y >= uTerrainCloudShadowAltitude) return 0.0;
    float rise = uTerrainCloudShadowAltitude - worldPos.y;
    vec2 xz = worldPos.xz + uSunDir.xz * rise / max(uSunDir.y, 0.05);
    uv = (xz - uTerrainCloudShadowCenter) / (2.0 * uTerrainCloudShadowExtent) + 0.5;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
  }
  vec2 texel = 1.5 / vec2(textureSize(uTerrainCloudShadowTex, 0));
  float shadow = 0.25 * (
    texture2D(uTerrainCloudShadowTex, uv + texel).g
    + texture2D(uTerrainCloudShadowTex, uv - texel).g
    + texture2D(uTerrainCloudShadowTex, uv + texel * vec2(1.0, -1.0)).g
    + texture2D(uTerrainCloudShadowTex, uv + texel * vec2(-1.0, 1.0)).g);
  return shadow * uTerrainCloudShadowStrength;
}
`,Re=`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;function _e(e,a){return`
precision highp float;
${e?G:`
#define CLOUD_OCTAVES 3
#define CLOUD_DETAIL_OCTAVES 0
#define CLOUD_USE_EROSION 0
#define CLOUD_LIGHT_STEPS 1
${Le}
${Ae}
${a?ke:Me}`}
varying vec2 vUv;
uniform vec2 uShadowCenter;
uniform float uShadowExtent;
uniform vec3 uShadowSun;
uniform float uShadowBottom;
uniform float uShadowTop;
uniform sampler2D uShadowTileOccupancy;

vec3 shadowOctDir(vec2 p) {
  vec3 d = vec3(p, 1.0 - abs(p.x) - abs(p.y));
  if (d.z < 0.0) d.xy = (1.0 - abs(d.yx)) * mix(vec2(-1.0), vec2(1.0), step(vec2(0.0), d.xy));
  return normalize(d);
}

void main() {
  float tile = texture2D(uShadowTileOccupancy, vUv).r;
  float span = uShadowTop - uShadowBottom;
  vec3 ro;
  float distance;
  ${a?`
  vec3 up = shadowOctDir(vUv * 2.0 - 1.0);
  ro = up * uShadowBottom;
  float mu = dot(up, uShadowSun);
  if (mu <= 0.01) { gl_FragColor = vec4(tile, 0.0, 0.0, 1.0); return; }
  float b = dot(ro, uShadowSun);
  distance = -b + sqrt(max(b*b - dot(ro, ro) + uShadowTop*uShadowTop, 0.0));
  `:`
  vec2 xz = uShadowCenter + (vUv * 2.0 - 1.0) * uShadowExtent;
  ro = vec3(xz.x, uShadowBottom, xz.y);
  distance = span / max(uShadowSun.y, 0.05);
  `}
  float od = 0.0;
  for (int i = 0; i < 12 + uLoopGuard; i++) {
    vec3 p = ro + uShadowSun * (distance * (float(i) + 0.5) / 12.0);
    od += ${e?"cloudDensityAt(p, 0.0)":"cloudDensity(p)"};
  }
  float sigma = ${e?"14.0 * uCloudDensity / max(span, 1.0)":"uCloudExtinction"};
  float shadow = 1.0 - exp(-od * distance / 12.0 * sigma);
  gl_FragColor = vec4(tile, shadow, 0.0, 1.0);
}
`}class ze{constructor({realistic:a=!1,planet:t=!1}={}){this.planet=t;const r=t?384:192;this.target=new oe(r,r,{minFilter:D,magFilter:D,depthBuffer:!1,generateMipmaps:!1}),this.material=new C({vertexShader:Re,fragmentShader:_e(a,t),defines:t&&a?{CLOUD_PLANET:1}:{},depthTest:!1,depthWrite:!1,blending:re}),this.material.name=`cloud-shadow.${a?"realistic":"legacy"}.${t?"planet":"flat"}`,this.mesh=new le(new ie(2,2),this.material),this.mesh.frustumCulled=!1,this.scene=new ue,this.scene.add(this.mesh),this.camera=new ne,this.state={texture:this.target.texture,center:new i,extent:1,altitude:0,planet:t},this.uniforms={uShadowCenter:{value:this.state.center},uShadowExtent:{value:1},uShadowSun:{value:new n},uShadowBottom:{value:0},uShadowTop:{value:1},uShadowTileOccupancy:{value:null}},this._emptyTiles=new R(new Uint8Array([255,0,0,255]),1,1),this._emptyTiles.needsUpdate=!0}render(a,t,r,l){if(!a||!r||!this.planet&&r.y<=.01)return null;const o=this.uniforms,c=(t.uCloudBottom||t.uCloudInner).value,s=(t.uCloudTop||t.uCloudOuter).value,d=t.uCloudCenter?.value;d&&this.state.center.set(d.x,d.z??d.y);const w=t.uCloudRadius?.value??1;this.state.extent=w+(s-c)*Math.min(8,Math.hypot(r.x,r.z)/Math.max(r.y,.05)),this.state.altitude=c,o.uShadowExtent.value=this.state.extent,o.uShadowBottom.value=c,o.uShadowTop.value=s,o.uShadowSun.value.copy(r).normalize(),o.uShadowTileOccupancy.value=l||this._emptyTiles,this.material.uniforms={...t,...o};const Q=a.getRenderTarget(),J=a.getActiveCubeFace?.()??0,ee=a.getActiveMipmapLevel?.()??0,ae=a.xr.enabled,te=a.autoClear;try{a.xr.enabled=!1,a.autoClear=!0,a.setRenderTarget(this.target),a.render(this.scene,this.camera)}finally{a.setRenderTarget(Q,J,ee),a.xr.enabled=ae,a.autoClear=te}return this.state}dispose(){this.target.dispose(),this.material.dispose(),this.mesh.geometry.dispose(),this._emptyTiles.dispose()}}function na(e,a,t=!1,r=null){return!e._renderer||!e.active||e.renderMode==="realistic"&&!e.material.uniforms.uCloudNoise.value?null:(e._shadowPass??=new ze({realistic:e.renderMode==="realistic",planet:t}),e._shadowPass.render(e._renderer,e.material.uniforms,a,r))}const H=`
uniform float uMiniCut;
uniform float uMiniHexagon;
uniform vec3  uMiniCutTopsoil;
uniform vec3  uMiniCutBandA;
uniform vec3  uMiniCutBandB;
uniform vec3  uMiniCutDeep;
uniform vec3  uMiniCutSediment;
uniform vec4  uMiniCutParams;   // bands, base Y, topsoil depth, relief height

float miniCutHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float miniCutNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = miniCutHash(i);
  float b = miniCutHash(i + vec2(1.0, 0.0));
  float c = miniCutHash(i + vec2(0.0, 1.0));
  float d = miniCutHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Linear colour of the cut at world position wp under a surface of height rimH.
vec3 miniCutAlbedo(vec3 wp, float rimH, float seaLevel) {
  bool xFace = abs(wp.x) > abs(wp.z);
  float along = xFace ? wp.z : wp.x;
  // round footprint (bevel = half-width): seamless noise around the wall
  bool roundWall = uMiniBevelRounded > 0.5 && uMiniTerrainBevel > uBoardHalf - 0.5;
  float baseY = uMiniCutParams.y;
  float reliefH = max(uMiniCutParams.w, 1.0);
  float t = clamp((wp.y - baseY) / (reliefH * 1.15), 0.0, 1.0);

  // gently undulating strata: low-frequency warp along the face
  float warp = (miniCutNoise(vec2(along * 0.010, 3.7)) - 0.5) * 0.9
             + sin(along * 0.0055 + 1.3) * 0.30;
  if (roundWall) {
    float lobes = max(1.0, floor(uBoardHalf * 0.0055 + 0.5));
    warp = (miniCutNoise(wp.xz * 0.010 + 3.7) - 0.5) * 0.9
         + sin(atan(wp.z, wp.x) * lobes + 1.3) * 0.30;
    along = atan(wp.z, wp.x) * uBoardHalf;
  }
  float band = fract(t * uMiniCutParams.x + warp * 0.22);
  float stripe = smoothstep(0.30, 0.46, band) - smoothstep(0.80, 0.97, band);
  vec3 col = mix(uMiniCutBandA, uMiniCutBandB, stripe);
  // thin darker seams between layers
  col *= 1.0 - 0.10 * (smoothstep(0.92, 1.0, band) + smoothstep(0.08, 0.0, band));
  col = mix(uMiniCutDeep, col, smoothstep(0.02, 0.32, t));

  // topsoil under land, sandy sediment under water
  float below = rimH - wp.y;
  float submerged = smoothstep(seaLevel + 1.5, seaLevel - 3.0, rimH);
  vec3 top = mix(uMiniCutTopsoil, uMiniCutSediment, submerged);
  float topNoise = roundWall ? miniCutNoise(wp.xz * 0.03 + 9.1) : miniCutNoise(vec2(along * 0.03, 9.1));
  float topDepth = uMiniCutParams.z * (0.75 + 0.5 * topNoise);
  col = mix(col, top, 1.0 - smoothstep(topDepth * 0.55, topDepth, below));

  // fine grain so large faces never read as flat plastic
  col *= 0.93 + 0.12 * miniCutNoise(vec2(along * 0.22, wp.y * 0.30));
  return col;
}

// Final display colour (manual gamma, matching the terrain output).
vec3 miniCutShade(vec3 wp, float rimH, float seaLevel, vec3 sunDir) {
  vec3 albedo = miniCutAlbedo(wp, rimH, seaLevel);
  vec3 n = abs(wp.x) > abs(wp.z) ? vec3(sign(wp.x), 0.0, 0.0) : vec3(0.0, 0.0, sign(wp.z));
  if (uMiniTerrainBevel > 0.0 && min(abs(wp.x), abs(wp.z)) > uBoardHalf - uMiniTerrainBevel + 0.01) {
    n = normalize(vec3(sign(wp.x), 0.0, sign(wp.z)));
    if (uMiniBevelRounded > 0.5) {
      vec2 radial = sign(wp.xz) * max(abs(wp.xz) - (uBoardHalf - uMiniTerrainBevel), 0.0);
      n = normalize(vec3(radial.x, 0.0, radial.y));
    }
  }
  if (uMiniHexagon > 0.5) {
    vec2 q = abs(wp.xz);
    n = q.x > dot(q, vec2(0.5, 0.866025404))
      ? vec3(sign(wp.x), 0.0, 0.0)
      : vec3(sign(wp.x) * 0.5, 0.0, sign(wp.z) * 0.866025404);
  }
  float ndl = max(dot(n, normalize(sunDir)), 0.0);
  // soft ambient with a slight sky/ground split + key light
  float ambient = 0.46 + 0.08 * clamp((wp.y - uMiniCutParams.y) / max(uMiniCutParams.w, 1.0), 0.0, 1.0);
  vec3 lit = albedo * (uTerrainSkyAmb * ambient + uTerrainBounce * 0.25
    + uTerrainSunCol * uTerrainSunIntensity * 0.72 * ndl);
  return pow(max(lit, vec3(0.0)), vec3(1.0 / 2.2));
}
`,Fe=e=>e<=.04045?e/12.92:((e+.055)/1.055)**2.4;function sa(e){return e.map(a=>Fe(Math.max(0,Math.min(1,a))))}const Be=`
uniform float uTerrainDetailQuality;        // 0 off, 1 low, 2 medium, 3 high
uniform float uTerrainDetailScale;          // world-space noise frequency
uniform float uTerrainDetailStrength;       // albedo detail strength
uniform float uTerrainDetailNormalStrength; // procedural normal strength
uniform float uTerrainDetailNear;
uniform float uTerrainDetailFar;
uniform float uTerrainRockSlope;
uniform float uTerrainRockSharpness;
uniform float uTerrainTriplanar;
uniform float uTerrainShoreRange;
uniform float uTerrainShoreWetness;
uniform float uTerrainDetailOpacity;        // 0..1 master mix over the whole detail layer
uniform float uTerrainMicroDetail;          // 0..1 high-frequency close-up grain amount
uniform float uTerrainMacroVariation;       // 0..1 large-scale weathering / patch breakup
uniform float uTerrainDetailDebug;          // 0 off, 1 slope, 2 rock, 3 shore, 4 fade, 5 detail, 6 albedo, 7 normal
uniform float uVisualTerrainColorVariation;
uniform float uVisualTerrainHeightDetail;
uniform float uVisualWetShoreStrength;
uniform float uVisualRockDetail;
uniform float uVisualSoilDetail;
uniform float uVisualSandDetail;
uniform float uVisualWetSandRange;
uniform highp sampler2DArray uDetailPageArray;
uniform vec3 uDetailPageCoords[16];
uniform float uDetailPageBasis;
uniform float uDetailGlobalBlend;

vec2 detailPagePosition(vec3 p) {
  if (uDetailPageBasis > 1.5) return p.xy;
  if (uDetailPageBasis > 0.5) return p.yz;
  return p.xz;
}

float detailPageSlot(vec2 tile) {
  return mod(tile.x, 4.0) + mod(tile.y, 4.0) * 4.0;
}

float detailPageAvailable(vec3 p) {
  vec2 tile = floor(detailPagePosition(p) / 128.0);
  int slot = int(detailPageSlot(tile));
  vec3 page = uDetailPageCoords[slot];
  return (1.0 - step(0.1, length(page.xy - tile))) * page.z;
}

vec4 detailPageSample(vec3 p) {
  vec2 coord = detailPagePosition(p);
  vec2 tile = floor(coord / 128.0);
  int slot = int(detailPageSlot(tile));
  vec3 page = uDetailPageCoords[slot];
  if (length(page.xy - tile) > 0.1) return vec4(0.5);
  vec2 uv = fract(coord / 128.0);
  // Explicit LOD: the page array has no mips, and an implicit-derivative
  // fetch here would force the compiler to flatten the detail branches.
  return textureLod(uDetailPageArray, vec3(uv, float(slot)), 0.0);
}

float terrainDetailEnabled() {
  return step(0.5, uTerrainDetailQuality) * uDetailGlobalBlend;
}

float terrainDetailFadeAt(vec3 worldPos) {
  float d = length(cameraPosition - worldPos);
  float fade = 1.0 - smoothstep(uTerrainDetailNear, max(uTerrainDetailNear + 1.0, uTerrainDetailFar), d);
  // master opacity scales the whole layer — albedo strength and the normal pass
  // both gate on this fade, so one dial fades the entire detail contribution.
  return fade * terrainDetailEnabled() * detailPageAvailable(worldPos)
    * clamp(uTerrainDetailOpacity, 0.0, 1.0);
}

float terrainDetailQualityFactor() {
  return clamp(uTerrainDetailQuality / 3.0, 0.0, 1.0);
}

float terrainDetailNoise(vec3 worldPos, vec3 n, float scale) {
  return detailPageSample(worldPos).r;
}

// Relief height for the normal pass — the broad fine band plus an optional
// crisp micro band so close-up bumps gain high-frequency structure on top of
// the larger shape. Shared by both the flat-board and planet normal helpers so
// they read identical surface detail. Sampled 3x by the caller (center + 2
// neighbours) to derive the gradient.
float terrainDetailRelief(vec3 worldPos, vec3 n, float scale) {
  vec4 page = detailPageSample(worldPos);
  float fine = page.r;
  float micro = clamp(uTerrainMicroDetail, 0.0, 1.0);
  float heightDetail = clamp(uVisualTerrainHeightDetail, 0.0, 1.0);
  if (micro <= 0.001 && heightDetail <= 0.001) return fine;
  float coarse = page.g;
  float hi = page.b;
  return fine
    + (hi - 0.5) * micro * 0.55
    + (coarse - 0.5) * heightDetail * 0.42;
}

// Multi-octave detail sample: four decorrelated frequency bands reused across
// every biome path so albedo variation has both crisp grain and large organic
// patches without recomputing noise per material.
struct DetailSample {
  float fine;    // primary close grain
  float coarse;  // broad clumping
  float micro;   // high-frequency speckle / crisp detail
  float macro;   // very low frequency weathering patches
};

DetailSample terrainDetailSampleAt(vec3 worldPos, vec3 n, float scale) {
  vec4 page = detailPageSample(worldPos);
  DetailSample d;
  d.fine   = page.r;
  d.coarse = page.g;
  d.micro  = page.b;
  d.macro  = page.a;
  return d;
}

float terrainRockMask(float slope, float jitter) {
  float width = max(0.04, uTerrainRockSharpness);
  return smoothstep(uTerrainRockSlope - width, uTerrainRockSlope + width, slope + jitter * 0.06);
}

float terrainShoreMask(float hRel) {
  float shoreRange = max(uTerrainShoreRange + uVisualWetSandRange * 0.35, 0.01);
  return 1.0 - smoothstep(0.0, shoreRange, abs(hRel));
}

struct TerrainDetailResult {
  vec3 albedo;
  float detail;
  float fade;
  float rockMask;
  float shoreMask;
};

TerrainDetailResult applyTerrainDetailLayer(
  TerrainColorResult tc,
  Climate cl,
  BiomeWeights bw,
  vec3 worldPos,
  vec3 normalGeo,
  float hC,
  float hRel,
  float h01,
  float slope,
  float jitter
) {
  TerrainDetailResult outD;
  float fade = terrainDetailFadeAt(worldPos);
  if (fade <= 0.001) {
    outD.albedo = tc.albedo;
    outD.detail = 0.5;
    outD.fade = 0.0;
    outD.rockMask = tc.rockBlend;
    outD.shoreMask = terrainShoreMask(hRel);
    return outD;
  }
  float quality = terrainDetailQualityFactor();
  float scale = uTerrainDetailScale * mix(0.55, 1.25, quality);

  DetailSample ds = terrainDetailSampleAt(worldPos, normalGeo, scale);
  float fine = ds.fine;
  float coarse = ds.coarse;
  float micro = clamp(uTerrainMicroDetail, 0.0, 1.0);
  float macroAmt = clamp(uTerrainMacroVariation + uVisualTerrainColorVariation * 0.45, 0.0, 1.35);

  // close bands form the base grain; the micro band adds crisp speckle that
  // the Micro Detail slider dials up for sharper close-up texture.
  float grain = clamp(fine * 0.60 + coarse * 0.26 + ds.micro * (0.14 + 0.10 * micro), 0.0, 1.0);
  float signedGrain = grain * 2.0 - 1.0;
  float microSigned = ds.micro * 2.0 - 1.0;
  float macroSigned = ds.macro * 2.0 - 1.0;   // -1..1 large weathering patch field

  float rockMask = max(tc.rockBlend, terrainRockMask(slope, jitter));
  float shoreMask = terrainShoreMask(hRel);
  float desertGround = clamp(max(bw.desert, tc.sandBand > 0.0 ? 1.0 - smoothstep(tc.sandBand * 0.4, tc.sandBand, hRel) : 0.0), 0.0, 1.0);
  float wetGround = clamp(max(bw.wetland, shoreMask * 0.65), 0.0, 1.0);
  float vegGround = clamp((1.0 - desertGround) * (1.0 - bw.canyon) * (1.0 - tc.snow) * tc.flatness * smoothstep(0.20, 0.72, cl.moist), 0.0, 1.0);

  // desert wind ripples: anisotropic crests along a fixed wind axis, meandered
  // by the coarse/macro bands so they curve organically instead of striping.
  vec2 windDir = normalize(vec2(0.86, 0.51));
  float ripplePhase = dot(worldPos.xz, windDir) * scale * 7.5 + coarse * 6.5 + ds.macro * 3.0;
  float ripple = sin(ripplePhase) * 0.5 + 0.5;
  ripple *= ripple;                                   // sharpen crests
  float dunes = (ripple - 0.5) * desertGround * (1.0 - rockMask);

  // rock stratification + canyon banding driven by height with macro warble
  float strata = 0.5 + 0.5 * sin(h01 * 120.0 + coarse * 4.0 + macroSigned * 2.0);
  float canyonBands = 0.5 + 0.5 * sin(h01 * 210.0 + coarse * 5.0);

  // large-scale weathering: sign carries a faint hue drift, magnitude the value
  float weather = macroSigned * macroAmt;

  float sandDetail = 1.0 + clamp(uVisualSandDetail, 0.0, 1.0) * 0.45;
  float soilDetail = 1.0 + clamp(uVisualSoilDetail, 0.0, 1.0) * 0.40;
  float rockDetail = 1.0 + clamp(uVisualRockDetail, 0.0, 1.0) * 0.55;

  vec3 sandTint = mix(uColSand * 0.78, uColDune * 1.12, clamp((grain - 0.5) * sandDetail + 0.5, 0.0, 1.0));
  sandTint *= 1.0 + dunes * 0.22;                     // ripple crest/trough shading
  vec3 grassTint = mix(uColDryGrass * 0.82, uColForest * 0.92, clamp((grain - 0.5) * soilDetail + 0.5, 0.0, 1.0)) * mix(0.96, 1.08, coarse);
  grassTint = mix(grassTint, mix(uColDryGrass, uColGrass, grain),
    smoothstep(0.40, 0.70, ds.macro) * 0.35);         // dry vs. lush clumps
  vec3 mudTint = mix(uColSwamp * 0.62, uColSand * 0.55, clamp((grain - 0.5) * soilDetail + 0.5, 0.0, 1.0));
  vec3 rockTint = mix(uColRock * 0.68, uColRockHi * 1.10, clamp((grain - 0.5) * rockDetail + 0.5, 0.0, 1.0));
  rockTint = mix(rockTint, rockTint * mix(0.82, 1.12, strata), 0.55);  // strata banding
  vec3 canyonTint = mix(uColRedRock * 0.70, uColRedRock2 * 1.12, canyonBands);
  vec3 snowTint = mix(uColSnow * 0.84, vec3(0.90, 0.97, 1.0), grain);

  vec3 materialTint = mix(tc.albedo, grassTint, vegGround * 0.42);
  materialTint = mix(materialTint, sandTint, desertGround * (1.0 - rockMask) * 0.52);
  materialTint = mix(materialTint, mudTint, wetGround * (1.0 - rockMask) * 0.38);
  materialTint = mix(materialTint, mix(rockTint, canyonTint, bw.canyon), rockMask * 0.66);
  materialTint = mix(materialTint, snowTint, tc.snow * 0.42);

  // weathering breakup so each biome shows organic patches, not a flat wash
  materialTint *= 1.0 + weather * (0.16 + 0.10 * rockMask);
  materialTint *= vec3(1.0 + weather * 0.05, 1.0, 1.0 - weather * 0.04);

  float crack = smoothstep(0.16, 0.0, abs(microSigned)) * rockMask;
  float fleck = (ds.micro - 0.5) * 2.0;
  vec3 detailed = materialTint;
  detailed *= 1.0 + signedGrain * (0.055 + 0.085 * rockMask + 0.030 * vegGround);
  detailed *= 1.0 + microSigned * micro * (0.05 + 0.06 * rockMask);   // crisp close grain
  detailed *= 1.0 - crack * 0.22;
  detailed += fleck * 0.028 * (desertGround + vegGround * 0.5) * (1.0 - rockMask);
  float wetShore = clamp(uTerrainShoreWetness + uVisualWetShoreStrength * 0.55, 0.0, 1.4);
  detailed = mix(detailed, detailed * mix(0.68, 0.92, grain), shoreMask * wetShore);

  float strength = clamp(uTerrainDetailStrength, 0.0, 2.0) * fade;
  outD.albedo = mix(tc.albedo, max(detailed, vec3(0.0)), strength);
  outD.detail = grain;
  outD.fade = fade;
  outD.rockMask = rockMask;
  outD.shoreMask = shoreMask;
  return outD;
}
`,U={deep:"uColDeep",shallow:"uColShallow",sand:"uColSand",dune:"uColDune",dryGrass:"uColDryGrass",grass:"uColGrass",forest:"uColForest",jungle:"uColJungle",swamp:"uColSwamp",tundra:"uColTundra",redRock:"uColRedRock",redRock2:"uColRedRock2",rock:"uColRock",rockHi:"uColRockHi",snow:"uColSnow",foam:"uColFoam"};function Oe(){const e={uPaletteSaturation:{value:1},uPaletteContrast:{value:1},uPaletteTint:{value:new n(1,1,1)},uTerrainSunCol:{value:new n(1,.94,.82)},uTerrainSunIntensity:{value:1.25},uTerrainSkyAmb:{value:new n(.36,.46,.62)},uTerrainBounce:{value:new n(.2,.16,.11)}};for(const a of I)e[U[a]]={value:new n(0,0,0)};return e}function Ee(e,a){if(!e||!a)return;const t=a.palette;for(const r of I){const l=U[r];e[l]&&t[r]&&e[l].value.set(t[r][0],t[r][1],t[r][2])}e.uPaletteSaturation&&(e.uPaletteSaturation.value=a.paletteSaturation??1),e.uPaletteContrast&&(e.uPaletteContrast.value=a.paletteContrast??1),e.uPaletteTint&&a.paletteTint&&e.uPaletteTint.value.set(a.paletteTint[0],a.paletteTint[1],a.paletteTint[2]),e.uTerrainSunCol&&a.sunColor&&e.uTerrainSunCol.value.set(a.sunColor[0],a.sunColor[1],a.sunColor[2]),e.uTerrainSunIntensity&&(e.uTerrainSunIntensity.value=a.sunIntensity??1.25),e.uTerrainSkyAmb&&a.skyAmbient&&e.uTerrainSkyAmb.value.set(a.skyAmbient[0],a.skyAmbient[1],a.skyAmbient[2]),e.uTerrainBounce&&a.groundBounce&&e.uTerrainBounce.value.set(a.groundBounce[0],a.groundBounce[1],a.groundBounce[2])}const We=new Set(["uPaintBiomeTexture","uPaintPropsTexture","uManualHeightTexture","uTileOccupancy","uDestructionTexture"]),V=S.replace(/^uniform sampler2D ([A-Za-z0-9_]+);.*$/gm,(e,a)=>We.has(a)?e:""),q=S.replace(/^uniform sampler2D (uManualSurfaceTextureA|uManualSurfaceTextureB|uSplineAuxTexture);.*$/gm,""),Ie=O.replace(`  return heightAt(xz);
}`,`  return 0.0;
}`),$=`
${fe}

float manualHeightOffsetAt(vec2 xz) {
  if (uManualEnabled < 0.5) return 0.0;
  vec2 uv = (xz - uManualOrigin) / max(uManualSpan, vec2(1.0));
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
  return textureLod(uManualHeightTexture, uv, 0.0).r;
}

// Manual Terrain owns its complete height and surface fields. These stubs keep
// shared analysis/debug code source-compatible without activating the standard
// paint, spline, import, erosion, Studio bake, or Infinite cache samplers.
float paintHeightOffsetAt(vec2 xz) { return 0.0; }
vec4 paintBiomeAt(vec2 xz) { return vec4(0.0); }
float splineHeightOffsetAt(vec2 xz) { return 0.0; }
vec4 splineMaskAt(vec2 xz) { return vec4(0.0); }

vec2 destructionSampleAt(vec2 xz) {
  if (uDestructionEnabled < 0.5) return vec2(0.0);
  vec2 uv = (xz - uDestructionOrigin) / max(uDestructionSpan, vec2(1.0));
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec2(0.0);
  return textureLod(uDestructionTexture, uv, 0.0).rg;
}
float destructionOffsetAt(vec2 xz) { return destructionSampleAt(xz).r; }
float destructionScorchAt(vec2 xz) { return destructionSampleAt(xz).g; }

float heightAtWithClimate(vec2 xz, Climate climate) {
  return manualHeightOffsetAt(xz) + destructionOffsetAt(xz);
}

float heightAt(vec2 xz) {
  return manualHeightOffsetAt(xz) + destructionOffsetAt(xz);
}

float moistureAt(vec2 xz) {
  return climateAt(xz * uFrequency + uSeedOffset).moist;
}

float stackHeight2D(vec2 xz, Climate climate) {
  return clamp(manualHeightOffsetAt(xz) / max(uHeightScale, 1e-3), 0.0, 1.0);
}
`,Ne=`
float terrainCachedHeightAt(vec2 xz) {
  return manualHeightOffsetAt(xz);
}
`,Ge=`
float terrainCachedHeightAt(vec2 xz) {
  return heightAt(xz);
}
`,He=`
Climate terrainCachedClimateAt(vec2 xz) {
  return climateAt(xz * uFrequency + uSeedOffset);
}
`,m=`
vec3 applyTerrainGraphColor(vec3 fallback, vec2 xz, float h01, float slope, float detail, float moisture) {
  return fallback;
}
`,j=`
uniform float uTerrainDetailDebug;
uniform float uTerrainDetailNormalStrength;
uniform float uTerrainDetailScale;

struct TerrainDetailResult {
  vec3 albedo;
  float detail;
  float fade;
  float rockMask;
  float shoreMask;
};

float terrainDetailQualityFactor() { return 0.0; }
float terrainDetailEnabled() { return 0.0; }
float terrainDetailRelief(vec3 worldPos, vec3 n, float scale) { return 0.5; }

TerrainDetailResult applyTerrainDetailLayer(
  TerrainColorResult tc, Climate cl, BiomeWeights bw, vec3 worldPos,
  vec3 normalGeo, float hC, float hRel, float h01, float slope, float jitter
) {
  TerrainDetailResult result;
  result.albedo = tc.albedo;
  result.detail = 0.5;
  result.fade = 0.0;
  result.rockMask = tc.rockBlend;
  result.shoreMask = 0.0;
  return result;
}
`,Ue=`
uniform float uSurfReveal;
struct SurfaceTexResult {
  vec3 albedo;
  vec3 normal;
  float ao;
  float rough;
  float amount;
};

SurfaceTexResult applySurfaceMaterials(
  vec3 baseAlbedo, vec3 n, vec3 baseNormal, vec3 nGeo, vec3 wpos, float dist,
  TerrainColorResult tc, Climate cl, BiomeWeights bw, float slope, float hRel,
  float h01, float detail, float jitter
) {
  SurfaceTexResult result;
  result.albedo = baseAlbedo;
  result.normal = n;
  result.ao = 1.0;
  result.rough = 0.8;
  result.amount = 0.0;
  return result;
}
`;function h(e="full"){return e==="manual-empty-base"||e==="manual-base"?{name:e,detail:!0,surface:!1,manual:!0,manualSurface:!1}:e==="manual-surface"?{name:"manual-surface",detail:!0,surface:!0,manual:!0,manualSurface:!0}:e==="hybrid-base"?{name:"hybrid-base",detail:!0,surface:!1,manual:!1,manualSurface:!1,tileOnly:!0}:e==="manual-empty"?{name:"manual-empty",detail:!0,surface:!1,manual:!0,manualSurface:!1}:e==="manual"?{name:"manual",detail:!0,surface:!0,manual:!0,manualSurface:!0}:e==="hybrid-surface"?{name:"hybrid-surface",detail:!0,surface:!0,manual:!1,manualSurface:!0,tileOnly:!0}:e==="hybrid"?{name:"hybrid",detail:!0,surface:!0,manual:!1,manualSurface:!0,tileOnly:!0}:e==="base"?{name:"base",detail:!0,surface:!1,manualSurface:!1}:e==="detail"?{name:"detail",detail:!0,surface:!1,manualSurface:!1}:e==="surface"?{name:"surface",detail:!0,surface:!0,manualSurface:!1}:{name:"full",detail:!0,surface:!0,manual:!1,manualSurface:!1}}function y(e){return{base:"base",detail:"base",surface:"surface",full:"surface","manual-empty-base":"manual-empty","manual-base":"manual-empty","manual-empty":"manual-empty","manual-surface":"manual-surface",manual:"manual-surface","hybrid-base":"hybrid-base","hybrid-surface":"hybrid-surface",hybrid:"hybrid-surface"}[e]??e}const g=e=>e==="infinite"||e==="shared"?e:"studio",X=(e,a)=>e.manual?Ne:e.tileOnly||a==="studio"?Ge:a==="infinite"?Ie:O,x=(e,a="full",t="studio")=>{const r=g(t),l=h(a),o=l.manual,c=X(l,r),s=o?V:q,d=a==="preview";return`
${s}
${b}
${B}
${W}
${e}
${c}

${we}
uniform float uSkirtDepth;
uniform float uPlinthBaseY;
uniform float uWallThickness;
${d?"uniform float uEps;":""}

attribute float aSkirt;
attribute float aLod;
attribute float aWall;   // 1 on the dedicated circular radial-wall mesh, else 0
attribute float aMorph;  // 1 on the shared per-LOD chunk grids (absent = 0)
#ifdef USE_INSTANCING
attribute float aMorphK; // Infinite World: per-chunk temporal geomorph factor
#endif

// CDLOD geomorphing. A vertex of LOD L slides its odd grid indices onto the
// even neighbours (= the LOD L+1 grid) as its distance goes from
// uLodMorphStart[L] to uLodMorphEnd[L]. The engine places that band strictly
// between the chunk switch distances (half a chunk diagonal inside each), so a
// chunk is already exactly the coarser shape when it swaps geometry and still
// exactly the finer shape when it swaps back: LOD changes never pop. The
// metric matches the CPU selection: horizontal distance + camera height.
uniform vec3 uLodMorphStart;
uniform vec3 uLodMorphEnd;
uniform vec4 uLodGridSegments;   // quads per chunk side, LOD 0..3

vec3 terrainMorphedGrid(vec3 grid) {
  if (aMorph < 0.5 || aLod > 2.5) return grid;
  float segments = aLod < 0.5 ? uLodGridSegments.x : aLod < 1.5 ? uLodGridSegments.y : uLodGridSegments.z;
  float coarser = aLod < 0.5 ? uLodGridSegments.y : aLod < 1.5 ? uLodGridSegments.z : uLodGridSegments.w;
  // only an exact 2:1 ladder collapses onto the next level's vertices
  if (abs(coarser * 2.0 - segments) > 0.5) return grid;
  #ifdef USE_INSTANCING
    // Infinite World chunks are instanced: their LOD changes are animated per
    // chunk by InfiniteWorld (temporal geomorph), settled chunks sit at 0.
    float morph = clamp(aMorphK, 0.0, 1.0);
    if (morph <= 0.0) return grid;
  #else
    vec4 base = modelMatrix * vec4(grid, 1.0);
    float viewDistance = length(vec3(base.x - cameraPosition.x, cameraPosition.y, base.z - cameraPosition.z));
    float morphStart = aLod < 0.5 ? uLodMorphStart.x : aLod < 1.5 ? uLodMorphStart.y : uLodMorphStart.z;
    float morphEnd = aLod < 0.5 ? uLodMorphEnd.x : aLod < 1.5 ? uLodMorphEnd.y : uLodMorphEnd.z;
    if (morphEnd <= morphStart) return grid;
    float morph = clamp((viewDistance - morphStart) / (morphEnd - morphStart), 0.0, 1.0);
  #endif
  vec2 index = floor(grid.xz * segments + 0.5);
  grid.xz -= mod(index, 2.0) / segments * morph;
  return grid;
}

varying vec3  vWorldPos;
varying float vLod;
varying float vSkirt;
varying float vWall;
varying float vWallMesh;
varying float vCutRimH;   // surface height above this column (Mini cut strata)
${d?"varying vec3 vTerrainPreviewNormal;":""}

void main() {
  vec4 localPosition = vec4(terrainMorphedGrid(position), 1.0);
  #ifdef USE_INSTANCING
    localPosition = instanceMatrix * localPosition;
  #endif
  vec4 wp = modelMatrix * localPosition;
  vec2 squareXZ = wp.xz;
  if ((uMiniTerrainBevel > 0.0 || uMiniHexagon > 0.5) && uInfiniteMode < 0.5) {
    wp.xz = miniBevelPoint(wp.xz, uBoardHalf, uMiniTerrainBevel, uMiniBevelRounded);
  }
  float h = terrainCachedHeightAt(wp.xz);
${d?`
  // Smooth lighting for the lightweight Node preview. Two extra height
  // samples per vertex are much cheaper than evaluating the graph per pixel,
  // and interpolate cleanly across the visible terrain triangles.
  float normalEps = max(uEps, 0.001);
  float hNormalX = terrainCachedHeightAt(wp.xz + vec2(normalEps, 0.0));
  float hNormalZ = terrainCachedHeightAt(wp.xz + vec2(0.0, normalEps));
  vTerrainPreviewNormal = normalize(vec3(
    -(hNormalX - h) / normalEps,
    1.0,
    -(hNormalZ - h) / normalEps
  ));
`:""}

  float skirt = aSkirt;
  float wall = 0.0;   // outer-perimeter skirt -> plinth wall
  if (uInfiniteMode < 0.5) {
    if (uUseTiles > 0.5) {
      if (uTileShape > 0.5) {
        if (aWall > 0.5) {
          // Dedicated radial wall: top follows the same single analytic
          // terrain sample; the base ring drops to the plinth.
          wall = aSkirt;
          skirt = 0.0;
        } else {
          // Retain both terrain-toned crack covers. Either neighbour can be
          // the finer LOD, so fixed-side ownership can expose a T-junction.
          skirt = aSkirt;
          wall = 0.0;
        }
      } else {
        // multi-cell square assembly: only skirts on a cell edge facing empty
        // space become the plinth wall; shared seams stay continuous terrain.
        vec3 tw = tileWall(squareXZ);
        float onOuter = step(0.5, tw.x);
        skirt = aSkirt;
        wall = aSkirt * onOuter;
        skirt *= 1.0 - onOuter;
        wp.xz += tw.yz * (wall * uWallThickness);
      }
    } else {
      float bx = abs(squareXZ.x);
      float bz = abs(squareXZ.y);
      float onOuter = step(uBoardHalf - 1.0, bx) + step(uBoardHalf - 1.0, bz);
      // outer-edge skirt verts become the plinth wall; interior skirts unchanged
      wall = skirt * step(0.5, onOuter);
      skirt *= 1.0 - step(0.5, onOuter);
      // flare the wall base outward (away from the board) so it sits OUTSIDE the
      // water plane edge — no z-fighting with the water, and it leans over any
      // terrain edge that dips below the waterline so the side never shows through.
      vec2 outDir = vec2(step(uBoardHalf - 1.0, bx) * sign(wp.x),
                         step(uBoardHalf - 1.0, bz) * sign(wp.z));
      wp.xz += outDir * (wall * uWallThickness);
    }
  }

  // interior skirt drops by uSkirtDepth; the perimeter wall drops all the way to
  // the plinth base so the terrain's own edge masks the under-the-map view at
  // whatever LOD the border chunks are rendered at.
  wp.y = mix(h - skirt * uSkirtDepth, uPlinthBaseY, wall);

  vWorldPos = wp.xyz;
  vLod = aLod;
  vSkirt = max(skirt, wall);
  vWall = wall;
  vWallMesh = aWall;
  vCutRimH = h;

  gl_Position = projectionMatrix * viewMatrix * wp;
}
`},Ve=(e,a=m,t="full",r="studio")=>{const l=g(r),o=h(t),c=X(o,l),s=o.manual?V:q,d=o.manual||l==="infinite"?"":`${z}
${F}${l==="studio"?`
${me}`:""}`,w=o.manual?He:l==="shared"&&!o.tileOnly?pe:l==="infinite"?ve:"";return`
precision highp float;

${s}
${b}
${o.manual?"":o.manualSurface&&o.tileOnly?`
#ifdef SURFACE_ARRAYS
vec3 applyImportedImageryAlbedo(vec3 baseAlbedo, vec2 xz) { return baseAlbedo; }
#else
${A}
#endif
`:A}
${B}
${W}
${e}
${d}
${c}
${w}
${E}
${ge}
${a}
${o.surface?Ce:""}
${o.surface?Se:Ue}
${o.detail?Be:j}

uniform float uNormalStrength;
uniform float uAO;
uniform float uGrid;
uniform float uLodDebug;
uniform float uMergeDebug;   // 1 = tint merged-group / macro-proxy meshes
uniform float uColorMode;
uniform float uEps;
${l==="studio"&&!o.manual?"uniform int uTerrainNormalSampleCount;":""}
uniform vec3  uPlinthColor;
${H}
uniform float uAnalysisEnabled;
uniform float uAnalysisMode;
uniform float uAnalysisOpacity;
uniform float uAnalysisMin;
uniform float uAnalysisMax;
uniform float uAnalysisThresholdA;
uniform float uAnalysisThresholdB;
uniform float uAnalysisContourSpacing;
uniform float uAnalysisContourStrength;

// Underwater caustics — focused sunlight projected on submerged terrain,
// visible through the surface as well as when diving. World-XZ projection
// keeps them seamless across chunks (Tile + Infinite).
// Wave uniforms mirror the active water material so floor caustics drift with
// the surface ripples (refraction through the wavy water plane).
uniform float uCausticStrength;  // user strength (0 = off)
uniform float uCausticBlend;     // projected caustic activation 0..1
uniform float uCausticScale;     // user scale multiplier
uniform float uCausticSpeed;     // user speed multiplier
uniform vec3  uCausticColor;
uniform float uCausticDepthFade; // depth (world units) over which caustics fade
uniform float uCausticMinDepth;  // no caustics closer than this to the surface
uniform float uCausticMinDepthFalloff;
uniform float uCausticWaterAnim;
uniform float uCausticAnimSpeed;
uniform float uCausticWaveSpeed;
uniform float uCausticWaveScale;
uniform float uCausticWaveStrength;
uniform float uCausticLargeWaveStr;
uniform float uCausticSmallWaveStr;
uniform float uCausticRippleLegacy; // 1 = legacy water ripples, 0 = realistic
uniform vec2  uCausticWaveDir;

varying vec3  vWorldPos;
varying float vLod;
varying float vSkirt;
varying float vWall;
varying float vWallMesh;
varying float vCutRimH;

const vec3 LOD_COLORS[4] = vec3[4](
  vec3(0.90, 0.28, 0.30),
  vec3(0.96, 0.65, 0.14),
  vec3(0.96, 0.85, 0.04),
  vec3(0.23, 0.51, 0.96)
);

// Merge-debug colour ramp keyed off aLod (4..8 = quadtree fold tier). Small
// folds (2x2) read green, then yellow → orange → red → magenta as larger
// blocks fold, so the nested quadtree structure is legible.
vec3 mergeTierColor(float vlod) {
  float t = clamp(vlod - 4.0, 0.0, 4.0);
  if (t < 1.0)      return mix(vec3(0.18, 0.95, 0.45), vec3(0.95, 0.95, 0.15), t);
  else if (t < 2.0) return mix(vec3(0.95, 0.95, 0.15), vec3(0.98, 0.55, 0.10), t - 1.0);
  else if (t < 3.0) return mix(vec3(0.98, 0.55, 0.10), vec3(0.95, 0.20, 0.20), t - 2.0);
  else              return mix(vec3(0.95, 0.20, 0.20), vec3(0.95, 0.20, 0.95), t - 3.0);
}

// Moving Voronoi boundaries approximate the light focused between neighboring
// wave lenses. The distance between the two closest sites produces connected
// cells rather than isolated blobs or a repeating interference tile.
float causticCellEdges(vec2 uv, float t, float defocus) {
  vec2 cell = floor(uv);
  vec2 f = fract(uv);
  float nearest = 10.0;
  float second = 10.0;
  vec2 nearestDelta = vec2(0.0);
  vec2 secondDelta = vec2(1.0);
  for (int y = -1; y <= 1 + uLoopGuard; y++) {
    for (int x = -1; x <= 1 + uLoopGuard; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 id = cell + offset;
      vec2 phase = 6.28318 * vec2(
        hash12(id + vec2(17.3, 41.7)),
        hash12(id + vec2(83.1, 13.9))
      );
      vec2 site = offset + 0.5 + 0.30 * sin(phase + t * vec2(0.61, 0.79));
      vec2 delta = site - f;
      float d = dot(delta, delta);
      if (d < nearest) {
        second = nearest;
        secondDelta = nearestDelta;
        nearest = d;
        nearestDelta = delta;
      } else if (d < second) {
        second = d;
        secondDelta = delta;
      }
    }
  }
  // Distance to the bisector avoids broad white blobs when two sites approach.
  float edgeDistance = (second - nearest)
    / max(2.0 * length(secondDelta - nearestDelta), 0.001);
  float footprint = length(fwidth(uv)) * 0.45;
  float coreWidth = mix(0.014, 0.032, defocus);
  float haloWidth = mix(0.048, 0.080, defocus);
  float coreFilter = sqrt(coreWidth * coreWidth + footprint * footprint);
  float haloFilter = sqrt(haloWidth * haloWidth + footprint * footprint);
  float core = exp2(-2.0 * edgeDistance * edgeDistance / (coreFilter * coreFilter))
    * (0.014 / coreFilter);
  float halo = exp2(-2.0 * edgeDistance * edgeDistance / (haloFilter * haloFilter))
    * (0.048 / haloFilter);
  // Preserve light energy as lines become subpixel, then fade unresolved cells.
  // Widening a full-bright line with fwidth made distant water look milky.
  float resolved = 1.0 - smoothstep(0.16, 0.48, footprint);
  return (core * 0.82 + halo * 0.18) * resolved;
}

// Ripple height at the water surface — matches legacy or realistic water shaders.
float causticRippleLayer(vec2 p, float t, float scale, float speed) {
  vec2 drift = uCausticWaveDir * t * speed;
  float h = vnoise(p * scale + drift);
  h += 0.45 * vnoise(p * scale * 2.4 - drift * 1.3);
  return h;
}

float causticRippleHeight(vec2 rp, float t) {
  float legacyH = vnoise(rp + vec2(t * 0.6, t * 0.45));
  legacyH += 0.5 * uCausticSmallWaveStr * vnoise(rp * 2.7 - vec2(t * 0.8, t * 0.3));
  float realisticH =
      causticRippleLayer(rp, t, 1.0, uCausticWaveSpeed) * uCausticLargeWaveStr
    + causticRippleLayer(rp, t, 2.6, uCausticWaveSpeed * 1.3) * uCausticSmallWaveStr;
  return mix(realisticH, legacyH, step(0.5, uCausticRippleLegacy));
}

// Surface slope refracts sunlight — shift caustic sampling to follow the waves.
vec2 causticSurfaceRefraction(vec2 xz, float t) {
  vec2 rp = xz * 0.055 * uCausticWaveScale;
  float e = (uCausticRippleLegacy > 0.5)
    ? 1.6
    : (1.4 / max(uCausticWaveScale, 0.2));
  float r0 = causticRippleHeight(rp, t);
  float rX = causticRippleHeight(rp + vec2(e * 0.055, 0.0), t);
  float rZ = causticRippleHeight(rp + vec2(0.0, e * 0.055), t);
  return vec2(-(rX - r0), -(rZ - r0)) * uCausticWaveStrength;
}

// Bend the cell boundaries with broad surface waves, then overlay a weaker,
// smaller lens network. Both layers stay anchored in world space.
float causticPattern(vec2 xz, float t, vec2 refr, float depthSpread, float defocus) {
  // About eleven world units per cell at the default scale (formerly 33).
  float s = 0.09 / max(uCausticScale, 0.05);
  vec2 uv = (xz + refr * 2.8 * depthSpread) * s;
  vec2 warp = vec2(
    vnoise(uv * 0.78 + vec2(t * 0.035, 7.1)),
    vnoise(uv * 0.78 + vec2(4.3, 2.1 - t * 0.029))
  ) - 0.5;
  vec2 bent = uv + warp * 0.72;
  float broad = causticCellEdges(bent, t * 0.68, defocus);
  float fine = causticCellEdges(ROT2 * (bent * 1.57) + vec2(4.7, 1.3), t * 0.91, defocus);
  float lightVariation = vnoise(uv * 0.23 + vec2(13.2, 6.8));
  float filamentVariation = vnoise(bent * 2.1 + vec2(t * 0.08, -t * 0.05));
  float focus = smoothstep(0.20, 0.78, filamentVariation);
  float illumination = broad * (0.18 + 1.22 * focus) + fine * 0.16
    + broad * fine * 0.24;
  return clamp(illumination * (0.48 + 0.65 * lightVariation), 0.0, 1.0);
}

// Project caustics onto the submerged, upward-facing sea floor. World-XZ space
// → seamless across chunks (Tile + Infinite). Modulated by sun lighting and
// water depth so it genuinely sits in the environment, not on the lens.
vec3 applyTerrainCaustics(vec3 col, vec2 xz, float visibleHeight, vec3 nGeo, vec3 lightN) {
  float amt = uCausticStrength * uCausticBlend;
  if (amt < 0.001) return col;

  // Structural skirt and perimeter-wall geometry is not sea floor. Use the
  // visible faceted height because the analytic/baked height can be submerged
  // while a coarse rendered triangle is visibly above the water.
  if (vSkirt > 0.0001 || vWallMesh > 0.5) return col;
  float below = uSeaLevel - visibleHeight; // >0 only when the rendered surface is submerged
  if (below <= 0.0) return col;

  // shallow terrain near the shoreline catches the most light; deep fades out
  float depthFade = 1.0 - clamp(below / max(uCausticDepthFade, 1.0), 0.0, 1.0);
  depthFade *= depthFade;
  // upward-facing surfaces catch the light; vertical cliffs stay dark
  float upFace = clamp(nGeo.y * 1.1, 0.0, 1.0);
  upFace *= upFace;
  // sunlight drives the caustics — facets toward the sun are brightest, and the
  // whole effect dims when the sun is low (no light = no caustics)
  float sunFace = max(dot(lightN, uSunDir), 0.0);
  float sunUp = clamp(uSunDir.y * 2.0, 0.0, 1.0);
  float light = (0.35 + 0.65 * sunFace) * sunUp;

  float t = uTime * uCausticWaterAnim * uCausticAnimSpeed * uCausticSpeed;
  vec2 refr = causticSurfaceRefraction(xz, t);
  float depthSpread = 1.0 + below * 0.012;
  float defocus = smoothstep(4.0, max(uCausticDepthFade * 0.65, 5.0), below);
  float c = causticPattern(xz, t, refr, depthSpread, defocus);

  // Focused light reveals the floor's texture; a small scattered contribution
  // keeps dark rock readable without painting opaque white lines over it.
  float illumination = c * amt * depthFade * upFace * light;
  return col + (col * 1.65 + vec3(0.12)) * uCausticColor * illumination;
}

vec3 applyTerrainDetailNormal2D(vec3 n, vec3 nGeo, vec3 worldPos, float fade, float rockMask, float shoreMask) {
  float strength = uTerrainDetailNormalStrength * fade * (0.45 + 0.55 * terrainDetailQualityFactor());
  if (strength <= 0.0001) return n;
  float scale = uTerrainDetailScale * mix(0.55, 1.25, terrainDetailQualityFactor());
  float e = max(0.45, 0.55 / max(scale, 0.0001));
  float c = terrainDetailRelief(worldPos, nGeo, scale);
  float dx = terrainDetailRelief(worldPos + vec3(e, 0.0, 0.0), nGeo, scale) - c;
  float dz = terrainDetailRelief(worldPos + vec3(0.0, 0.0, e), nGeo, scale) - c;
  float matStrength = strength * (0.55 + rockMask * 1.05 + shoreMask * 0.25);
  vec3 detailN = normalize(n + vec3(-dx * matStrength * 5.5, 0.0, -dz * matStrength * 5.5));
  return normalize(mix(n, detailN, terrainDetailEnabled()));
}

void main() {
  vec2 xz = vWorldPos.xz;

  // Circular assemblies still use square chunk meshes. Remove every chunk
  // fragment outside the disk so the original board cannot show through at zero
  // height. The radial wall (vWallMesh) sits ON the perimeter, so it is exempt.
  if (uInfiniteMode < 0.5 && uTileShape > 0.5 && vWallMesh < 0.5 && tileOccupiedAt(xz) < 0.5) discard;

  // Procedural terrain shading uses the same climate function as terrain
  // formation. Tile mode reads its four slow fields from the half-float,
  // generation-matched climate bake (exact at texel centres; the old 8-bit
  // cache quantized biome thresholds into visible colour steps) and keeps the
  // region jitter live; without the bake the exact live function runs.
${o.manual?`
  Climate cl = terrainCachedClimateAt(xz);
`:`
${l==="infinite"?`
  float infiniteFieldAvailable = 0.0;
  vec4 infiniteField = infiniteFieldSampleAt(xz, infiniteFieldAvailable);
  Climate cl = terrainInfiniteClimateAt(xz, infiniteField, infiniteFieldAvailable);
`:`
#ifdef TERRAIN_CLIMATE_CACHE
  Climate cl = terrainStudioClimateAt(xz);
#else
  Climate cl = climateAt(xz * uFrequency + uSeedOffset);
#endif
`}
`}
  BiomeWeights bw = biomeWeightsAt(cl);
  vec4 paintedBiome = ${o.manual?"vec4(0.0)":"paintBiomeAt(xz)"};
  vec4 splineMask = ${o.manual?"vec4(0.0)":"splineMaskAt(xz)"};
  bw.desert = clamp(max(bw.desert, paintedBiome.r), 0.0, 1.0);
  bw.canyon = clamp(max(bw.canyon, max(paintedBiome.g, splineMask.r * (1.0 - splineMask.b))), 0.0, 1.0);
  bw.wetland = clamp(max(bw.wetland, max(paintedBiome.b, splineMask.r * splineMask.b)), 0.0, 1.0);
  bw.mountains = clamp(max(bw.mountains, paintedBiome.a), 0.0, 1.0);
${o.manual?"":`
  if (uInfiniteMode < 0.5 && uImportBiomeMode > 1.5) {
    float b = importedMapValue(uImportBiomeTex, tileUvAt(xz));
    BiomeWeights importedBw;
    importedBw.desert = 1.0 - smoothstep(0.18, 0.32, b);
    importedBw.canyon = smoothstep(0.22, 0.42, b) * (1.0 - smoothstep(0.43, 0.58, b));
    importedBw.wetland = smoothstep(0.44, 0.60, b) * (1.0 - smoothstep(0.62, 0.78, b));
    importedBw.mountains = smoothstep(0.66, 0.86, b);
    if (uImportBiomeMode > 2.5) {
      bw.desert = mix(bw.desert, importedBw.desert, uImportBiomeBlend);
      bw.canyon = mix(bw.canyon, importedBw.canyon, uImportBiomeBlend);
      bw.wetland = mix(bw.wetland, importedBw.wetland, uImportBiomeBlend);
      bw.mountains = mix(bw.mountains, importedBw.mountains, uImportBiomeBlend);
    } else {
      bw = importedBw;
    }
  }
`}

  float eps = uEps;
  float hC, hX, hZ;
  vec3 nGeo;
${o.manual?`
  hC = terrainCachedHeightAt(xz);
  hX = terrainCachedHeightAt(xz + vec2(eps, 0.0));
  hZ = terrainCachedHeightAt(xz + vec2(0.0, eps));
  nGeo = normalize(vec3(-(hX - hC) / eps, 1.0, -(hZ - hC) / eps));
`:l==="infinite"?`
  // same field sample as the climate above (terrainCachedHeightAt, strict)
  if (infiniteFieldAvailable > 0.5) hC = infiniteField.r * uHeightScale;
  else hC = 0.0;
  float normalDistance = length(cameraPosition - vWorldPos);
  bool farInfiniteNormal = vLod > 1.5 || normalDistance > max(uChunkSize * 7.0, 900.0);
  // Screen derivatives are taken in uniform control flow: a gradient inside the
  // divergent branch would make the compiler flatten it and always pay for the
  // two neighbour samples below.
  vec3 faceNormal = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
  if (farInfiniteNormal) {
    hX = hC;
    hZ = hC;
    nGeo = faceNormal;
    if (nGeo.y < 0.0) nGeo = -nGeo;
  } else {
    hX = terrainCachedHeightAt(xz + vec2(eps, 0.0));
    hZ = terrainCachedHeightAt(xz + vec2(0.0, eps));
    nGeo = normalize(vec3(-(hX - hC) / eps, 1.0, -(hZ - hC) / eps));
  }
`:`
  // Live/baked hybrid (see terrainBakeBlendWeight). Near the camera the exact
  // procedural field is evaluated per pixel; once a pixel spans about a bake
  // texel the packed bake (exact values at texel centres) replaces it. Both
  // are real branches: nothing in either path uses implicit derivatives.
  hC = 0.0;
  hX = 0.0;
  hZ = 0.0;
  nGeo = vec3(0.0, 1.0, 0.0);
  float viewDistanceForBake = length(cameraPosition - vWorldPos);
  float bakeWeight = terrainBakeWeight(viewDistanceForBake);
  // the near level serves what the board bake would magnify
  float nearWeight = 0.0;
#ifdef TERRAIN_NEAR_BAKE
  if (bakeWeight < 1.0 && uUseTerrainHeightTex > 0.5 && uInfiniteMode < 0.5) {
    nearWeight = terrainNearBakeBlendWeight(xz, viewDistanceForBake) * (1.0 - bakeWeight);
  }
#endif
  float bakedWeight = bakeWeight + nearWeight;
${l==="studio"?"":`
  vec3 faceNormal = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
`}
  if (bakedWeight < 1.0) {
${l==="studio"?`
    // Keep one copy of the procedural field in the driver program. Three
    // separate calls inline the entire noise/biome graph three times in ANGLE.
    // This uniform is always 3; only the outer sampling loop is dynamic, while
    // the noise octave loops retain their compiler-safe constant bounds.
    vec3 samples = vec3(0.0);
    for (int sampleIndex = 0; sampleIndex < uTerrainNormalSampleCount; sampleIndex++) {
      vec2 offset = sampleIndex == 1 ? vec2(eps, 0.0) : sampleIndex == 2 ? vec2(0.0, eps) : vec2(0.0);
      samples[sampleIndex] = terrainCachedHeightAt(xz + offset);
    }
    hC = samples.x; hX = samples.y; hZ = samples.z;
    nGeo = normalize(vec3(-(hX - hC) / eps, 1.0, -(hZ - hC) / eps));
`:`
    hC = terrainCachedHeightAt(xz);
    float normalDistance = length(cameraPosition - vWorldPos);
    bool farInfiniteNormal = uInfiniteMode > 0.5
      && (vLod > 1.5 || normalDistance > max(uChunkSize * 7.0, 900.0));
    if (farInfiniteNormal) {
      hX = hC;
      hZ = hC;
      nGeo = faceNormal;
      if (nGeo.y < 0.0) nGeo = -nGeo;
    } else {
      hX = terrainCachedHeightAt(xz + vec2(eps, 0.0));
      hZ = terrainCachedHeightAt(xz + vec2(0.0, eps));
      nGeo = normalize(vec3(-(hX - hC) / eps, 1.0, -(hZ - hC) / eps));
    }
`}
  }
  if (bakedWeight > 0.0) {
    vec4 bakeTexel;
#ifdef TERRAIN_NEAR_BAKE
    if (nearWeight > 0.0) {
      vec4 nearTexel = textureLod(uNearBakeTex, nearBakedUvAt(xz), 0.0);
      if (bakeWeight > 0.0) {
        vec4 boardTexel = textureLod(uTerrainHeightTex, bakedUvAt(xz), 0.0);
        bakeTexel = (boardTexel * bakeWeight + nearTexel * nearWeight) / bakedWeight;
      } else {
        bakeTexel = nearTexel;
      }
    } else {
      bakeTexel = textureLod(uTerrainHeightTex, bakedUvAt(xz), 0.0);
    }
#else
    bakeTexel = textureLod(uTerrainHeightTex, bakedUvAt(xz), 0.0);
#endif
    float liveCurvature = ((hX + hZ) * 0.5 - hC) / eps;
    float curvature = mix(liveCurvature, bakeTexel.b, bakedWeight);
    hC = mix(hC, bakeTexel.a * uHeightScale, bakedWeight);
    nGeo = normalize(mix(nGeo, bakedNormalFromTexel(bakeTexel), bakedWeight));
    // Neighbour heights only feed the curvature terms (concavity AO, ridge
    // accent, curvature analysis); rebuild them from the blended curvature.
    hX = hC + curvature * eps;
    hZ = hX;
  }
`}

  if (uTileDebugView > 0.5) {
    float h01 = clamp(hC / max(uHeightScale, 1e-3), 0.0, 1.0);
    if (uTileDebugView < 1.5) {
      float n = stackHeight2D(xz, cl);
${o.manual?"":`
      if (uInfiniteMode < 0.5 && uImportNoiseMode > 1.5) {
        float importedNoise = importedMapValue(uImportNoiseTex, tileUvAt(xz)) * uAmplitude;
        n = (uImportNoiseMode > 2.5) ? mix(n, importedNoise, uImportNoiseBlend) : importedNoise;
      }
`}
      gl_FragColor = vec4(vec3(clamp(n, 0.0, 1.0)), 1.0);
    } else if (uTileDebugView < 2.5) {
      gl_FragColor = vec4(vec3(h01), 1.0);
    } else {
      vec3 dbg = terrainBiomeDebugColor(bw, h01);
      gl_FragColor = vec4(dbg, 1.0);
    }
    return;
  }

  if (uColorMode > 0.5) {
    // mode 3 packs the ACTUAL rendered (faceted) surface height — the
    // interpolated displaced vertex Y — so prop placement matches the visible
    // LOD mesh exactly, not the smooth analytic field that floats above crests.
    float hSrc = (uColorMode > 2.5) ? vWorldPos.y : hC;
    float h01 = clamp(hSrc / max(uHeightScale, 1e-3), 0.0, 1.0);
    if (uColorMode > 1.5) {
      // modes 2 & 3: 16-bit height packed into RG (collision / prop surface tile)
      float hi = floor(h01 * 255.0) / 255.0;
      float lo = fract(h01 * 255.0);
      gl_FragColor = vec4(hi, lo, 0.0, 1.0);
    } else {
      // mode 1: 8-bit grayscale (heightmap export)
      gl_FragColor = vec4(vec3(h01), 1.0);
    }
    return;
  }

  // perimeter plinth wall: flat plinth colour (with fog), no terrain shading.
  // Placed after the export/debug early-outs so heightmap/minimap stay clean.
  // vWall interpolates 0 (surface rim vertex) -> 1 (skirt vertex at the base),
  // so a small threshold colours the whole wall, leaving only a hairline of
  // terrain colour at the rim where it meets the surface (a natural transition).
  if (vWall > 0.02) {
    if (uMiniCut > 0.5) {
      gl_FragColor = vec4(miniCutShade(vWorldPos, vCutRimH, uSeaLevel, uSunDir), 1.0);
      return;
    }
    float wd = length(cameraPosition - vWorldPos);
    float wfog = 1.0 - exp(-uFogDensity * uFogDensity * wd * wd);
    vec3 wcol = mix(uPlinthColor, uFogColor, clamp(wfog, 0.0, 1.0));
    gl_FragColor = vec4(wcol, 1.0);
    return;
  }

  vec3 n = normalize(vec3(nGeo.x * uNormalStrength, 1.0, nGeo.z * uNormalStrength));
  vec3 surfaceBaseNormal = n;

  float slope = 1.0 - nGeo.y;
  // Wet/dry color classification follows the surface actually rasterized by
  // the active LOD mesh. Using the higher-resolution bake here colored visible
  // terrain blue when its interpolated triangle sat above the water plane.
  float hRel = vWorldPos.y - uSeaLevel;
  float h01 = hC / max(uHeightScale, 1e-3);

  if (uBiomeDebug > 0.5) {
    vec3 dbg = terrainBiomeDebugColor(bw, h01);
    float shade = 0.55 + 0.45 * max(dot(n, uSunDir), 0.0);
    gl_FragColor = vec4(pow(dbg * shade, vec3(1.0 / 2.2)), 1.0);
    return;
  }

  float jitter = (cl.region - 0.5) * 0.8 + (vnoise(xz * 0.045 + uSeedOffset) - 0.5) * 0.6;
  float detail = vnoise(xz * 0.35 + uSeedOffset.yx);

  TerrainColorResult tc = computeTerrainAlbedo(cl, bw, hC, hRel, h01, slope, detail, jitter, vnoise(xz * 0.9));
  tc.albedo = applyTerrainGraphColor(tc.albedo, xz, clamp(h01, 0.0, 1.0), slope, detail, cl.moist);
  TerrainDetailResult td = applyTerrainDetailLayer(tc, cl, bw, vWorldPos, nGeo, hC, hRel, h01, slope, jitter);
  n = applyTerrainDetailNormal2D(n, nGeo, vWorldPos, td.fade, td.rockMask, td.shoreMask);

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

  // Surface textures: replace / tint the procedural biome colour with real
  // material textures (triplanar, blended by the same signals). No-op cost when
  // the mode is off or the camera is far (uSurfMode/uSurfAmount uniform branch).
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

${o.manual?"":`
  // Geo-aligned OpenTopoMap (or file) imagery — same UV region as the real-world
  // height import. Applied after surface materials so the map reads as true albedo.
  td.albedo = applyImportedImageryAlbedo(td.albedo, xz);
`}

  float destructionScorch = destructionScorchAt(xz);
  if (destructionScorch > 0.001) {
    vec3 charColor = vec3(0.055, 0.036, 0.025);
    td.albedo = mix(td.albedo, charColor, destructionScorch * 0.84);
    surf.rough = mix(surf.rough, 1.0, destructionScorch * 0.72);
  }

  float concave = clamp(((hX + hZ) * 0.5 - hC) / (eps * 0.9), 0.0, 1.0);
  float valley = 1.0 - smoothstep(0.0, uHeightScale * 0.55, hC);
  float ao = (1.0 - uAO * (concave * 0.45 + valley * 0.22)) * surf.ao;
  ao = applyRidgeAccent(ao, (hC - (hX + hZ) * 0.5) / (eps * 0.9));

  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float proceduralSheen = 1.0 - clamp(surf.amount, 0.0, 1.0);
  vec3 col = terrainLighting(
    td.albedo, n, uSunDir, ao,
    tc.snow, tc.sandBand, hRel, tc.flatness, bw.wetland,
    proceduralSheen, viewDir
  );

  // Attenuate direct sun while preserving sky light and ground bounce.
  col -= td.albedo * uTerrainSunCol * uTerrainSunIntensity
    * max(dot(n, uSunDir), 0.0) * ao * terrainCloudShadow(vWorldPos);

  // sampled roughness -> subtle view-dependent sheen (smoother materials glint)
  if (surf.amount > 0.001) {
    float ssp = pow(max(dot(reflect(-uSunDir, n), viewDir), 0.0), 24.0);
    float gloss = 1.0 - clamp(surf.rough, 0.0, 1.0);
    col += ssp * gloss * gloss * surf.amount * 0.08 * max(uSunDir.y, 0.0);
  }

  // Caustics illuminate submerged terrain; dry fragments return immediately.
  col = applyTerrainCaustics(col, xz, vWorldPos.y, nGeo, n);

  // Analysis is a lightweight branch in the existing terrain pass. It reads
  // the final height function, so paint, erosion and spline edits agree.
  if (uAnalysisEnabled > 0.5) {
    vec3 analysis = vec3(0.0);
    float rangeT = clamp((hC - uAnalysisMin) / max(uAnalysisMax - uAnalysisMin, 0.001), 0.0, 1.0);
    if (uAnalysisMode < 1.5) {
      analysis = mix(vec3(0.05, 0.17, 0.42), vec3(0.92, 0.72, 0.24), rangeT);
      float contour = abs(fract(hC / max(uAnalysisContourSpacing, 1.0)) - .5);
      analysis = mix(analysis, vec3(0.04), (1.0 - smoothstep(.0, .055, contour)) * uAnalysisContourStrength);
    } else if (uAnalysisMode < 2.5) {
      float deg = acos(clamp(nGeo.y, -1.0, 1.0)) * 57.2958;
      analysis = deg < uAnalysisThresholdA ? mix(vec3(.07,.35,.16), vec3(.75,.78,.16), deg / max(uAnalysisThresholdA, 1.0)) : mix(vec3(.92,.58,.10), vec3(.70,.08,.08), clamp((deg-uAnalysisThresholdA)/max(uAnalysisThresholdB-uAnalysisThresholdA,1.0),0.,1.));
    } else if (uAnalysisMode < 3.5) analysis = nGeo * .5 + .5;
    else if (uAnalysisMode < 4.5) { float curv = clamp(((hX + hZ) * .5 - hC) / max(eps * 4.0, .001), -.5, .5); analysis = curv > 0. ? mix(vec3(.35), vec3(.95,.65,.18), curv*2.) : mix(vec3(.35), vec3(.12,.45,.95), -curv*2.); }
    else if (uAnalysisMode < 5.5) { float depth = max(uSeaLevel - hC, 0.0); analysis = mix(vec3(.08,.35,.55), vec3(.01,.02,.18), clamp(depth / max(uAnalysisMax, 1.0), 0., 1.)); }
    else if (uAnalysisMode < 6.5) analysis = terrainBiomeDebugColor(bw, h01);
    else { float p = abs(paintHeightOffsetAt(xz)); float sp = abs(splineHeightOffsetAt(xz)); analysis = vec3(clamp(p/20.,0.,1.), clamp(sp/20.,0.,1.), splineMaskAt(xz).r); }
    col = mix(col, analysis, uAnalysisOpacity);
  }

  if (uGrid > 0.001) {
    vec2 gw = fwidth(xz) + 1e-5;
    vec2 gp = abs(fract(xz / uChunkSize - 0.5) - 0.5) * uChunkSize / gw;
    float line = 1.0 - min(min(gp.x, gp.y), 1.0);
    float gridFade = smoothstep(420.0, 60.0, length(cameraPosition - vWorldPos) / 8.0);
    float gridMul = 1.0;
    if (uInfiniteMode < 0.5 && uUseTiles > 0.5) gridMul = 1.0 - tileInteriorSeam(xz);
    // Grid lines recolour over folded terrain so the chunk grid also shows
    // which chunks have merged, ramped by fold level (green = small fold →
    // magenta = whole board); default blue over live detailed chunks.
    vec3 gridCol = vLod > 3.5 ? mergeTierColor(vLod) : vec3(0.45, 0.80, 0.95);
    col = mix(col, gridCol, line * uGrid * 0.22 * (0.35 + 0.65 * gridFade) * gridMul);
  }

  if (uLodDebug > 0.5) {
    int li = int(clamp(vLod, 0.0, 3.0) + 0.5);
    col = mix(col, LOD_COLORS[li], 0.55);
  }

  // Merge debug: tint folded terrain by fold level (green = small 2x2 fold →
  // magenta = whole board). Detailed chunks stay untouched so folds stand out.
  if (uMergeDebug > 0.5 && vLod > 3.5) {
    col = mix(col, mergeTierColor(vLod), 0.55);
  }

  // Crack-cover skirts retain terrain colour in every production mode.
  // Dark flaps turn ordinary LOD covers into the long grid lines users saw.
  float skirtDarken = 0.0;
  col *= 1.0 - skirtDarken;

  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));

  col = pow(col, vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, 1.0);
}
`},Z=(...e)=>he(Ve(...e)),Y=(e=m)=>`
precision highp float;

${S}
${b}
${z}
${F}
${E}
${e}

uniform float uColorMode;
uniform float uEps;
uniform float uNormalStrength;
uniform vec3  uPlinthColor;
${H}

varying vec3  vWorldPos;
varying float vSkirt;
varying float vWall;
varying float vWallMesh;
varying float vCutRimH;
varying vec3  vTerrainPreviewNormal;

// The preview has no live per-pixel field: wherever the camera-centred near
// level covers a pixel finer than the board bake, prefer it (it holds the
// same exact values at twice the density).
vec4 previewBakedTexel(vec2 xz) {
  vec4 texel = textureLod(uTerrainHeightTex, bakedUvAt(xz), 0.0);
  if (uUseNearBake > 0.5) {
    vec2 nearUv = nearBakedUvAt(xz);
    vec2 border = min(nearUv, 1.0 - nearUv) * uNearBakeSpan;
    float inside = clamp(min(border.x, border.y) / max(uNearBakeTexelWorld * 16.0, 1e-4), 0.0, 1.0);
    // a pixel wider than one board texel is better served by the board bake
    float footprint = length(cameraPosition - vWorldPos) * uPixelWorldPerDist / max(uNearBakeTexelWorld, 1e-4);
    float nearWeight = inside * (1.0 - smoothstep(1.0, 2.0, footprint));
    if (nearWeight > 0.0) texel = mix(texel, textureLod(uNearBakeTex, nearUv, 0.0), nearWeight);
  }
  return texel;
}

void main() {
  vec2 xz = vWorldPos.xz;

  if (uInfiniteMode < 0.5 && uTileShape > 0.5 && vWallMesh < 0.5 && tileOccupiedAt(xz) < 0.5) discard;

  float hC;
  vec3 nGeo;
  if (uInfiniteMode < 0.5 && uUseTerrainHeightTex > 0.5) {
    vec4 packedHeightNormal = previewBakedTexel(xz);
    hC = packedHeightNormal.a * uHeightScale;
    nGeo = bakedNormalFromTexel(packedHeightNormal);
  } else
  {
    hC = vWorldPos.y;
    // Until the bake of the current graph completes (just after a node edit,
    // or during boot) use the smoothly interpolated normal prepared by the
    // preview vertex shader instead of treating every slope as horizontal.
    nGeo = normalize(vTerrainPreviewNormal);
  }

  // keep the height-packing export/sampler modes correct while the boot
  // material is live (prop placement / collision tiles may render early)
  if (uColorMode > 0.5) {
    float hp = clamp(((uColorMode > 2.5) ? vWorldPos.y : hC) / max(uHeightScale, 1e-3), 0.0, 1.0);
    if (uColorMode > 1.5) {
      float hi = floor(hp * 255.0) / 255.0;
      float lo = fract(hp * 255.0);
      gl_FragColor = vec4(hi, lo, 0.0, 1.0);
    } else {
      gl_FragColor = vec4(vec3(hp), 1.0);
    }
    return;
  }

  float dist = length(cameraPosition - vWorldPos);

  if (vWall > 0.02) {
    if (uMiniCut > 0.5) {
      gl_FragColor = vec4(miniCutShade(vWorldPos, vCutRimH, uSeaLevel, uSunDir), 1.0);
      return;
    }
    float wfog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    gl_FragColor = vec4(mix(uPlinthColor, uFogColor, clamp(wfog, 0.0, 1.0)), 1.0);
    return;
  }

  float slope = 1.0 - nGeo.y;
  float h01 = clamp(hC / max(uHeightScale, 1e-3), 0.0, 1.0);
  float hRel = vWorldPos.y - uSeaLevel;

  // banded albedo from the REAL palette uniforms so the interim look already
  // matches the user's style — the boot→full swap reads as added detail, not
  // a colour change
  vec3 albedo = mix(uColGrass, uColDryGrass, smoothstep(0.18, 0.45, h01));
  albedo = mix(albedo, uColRock, smoothstep(0.40, 0.75, h01));
  albedo = mix(albedo, uColRock, clamp(slope * 1.8, 0.0, 1.0) * 0.6);
  albedo = mix(albedo, uColRockHi, smoothstep(0.60, 0.85, h01) * (1.0 - slope));
  albedo = mix(albedo, uColSnow, smoothstep(uSnowLine - 0.08, uSnowLine + 0.06, h01 - slope * 0.25));
  albedo = mix(uColSand, albedo, smoothstep(0.0, 6.0, hRel));
  float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
  albedo = max((mix(vec3(luma), albedo, uPaletteSaturation) - 0.5) * uPaletteContrast + 0.5, vec3(0.0)) * uPaletteTint;
  float graphDetail = fract(sin(dot(floor(xz * 0.02), vec2(12.9898, 78.233))) * 43758.5453);
  albedo = applyTerrainGraphColor(albedo, xz, h01, slope, graphDetail, 0.5);

  vec3 n = normalize(vec3(
    nGeo.x * uNormalStrength,
    max(nGeo.y, 0.0001),
    nGeo.z * uNormalStrength
  ));
  float diff = max(dot(n, uSunDir), 0.0);
  vec3 sunCol = uTerrainSunCol * uTerrainSunIntensity;
  vec3 skyAmb = uTerrainSkyAmb * 0.50 * (n.y * 0.5 + 0.5);
  vec3 bounce = uTerrainBounce * 0.25 * (1.0 - n.y * 0.5);
  vec3 col = albedo * (sunCol * diff * (1.0 - terrainCloudShadow(vWorldPos)) + skyAmb + bounce);

  float skirtDarken = 0.0;
  col *= 1.0 - skirtDarken;

  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
}
`;let p=null;function P(){return p||(p=new R(new Uint8Array([128,128,128,255]),1,1,ce),p.needsUpdate=!0),p}function qe({surfaceFallback:e=null}={}){const a=Oe(),t={...Te,palette:De};return Ee(a,t),{uSeedOffset:{value:new i(0,0)},uFrequency:{value:.002},uHeightScale:{value:420},uSeaLevel:{value:42},uTerrainFormationSeaLevel:{value:42},uAmplitude:{value:1},uStackNormalize:{value:0},uStackOutMin:{value:0},uStackOutMax:{value:1.35},uTerrainSmoothing:{value:0},uTerrainDetailCut:{value:0},uPersistence:{value:.5},uLacunarity:{value:2.05},uRidge:{value:.65},uWarp:{value:.9},uFalloff:{value:.5},uEdgeFalloffMode:{value:0},uInfiniteMode:{value:0},uBoardHalf:{value:1024},uChunkSize:{value:128},uMiniShape:{value:0},uMiniFrame:{value:new u(0,1,0,0)},uMiniGeometry:{value:new u(0,0,0,0)},uMiniHeights:{value:new u(0,0,0,0)},uMiniWobble:{value:new u(0,0,0,0)},uMiniDetail:{value:new u(0,0,0,0)},uTileOccupancy:{value:null},uTileGridOrigin:{value:new i(-1024,-1024)},uTileGridDim:{value:new i(1,1)},uTileCellSize:{value:2048},uUseTiles:{value:0},uTileShape:{value:0},uTileDiskRadius:{value:1024},uMoistScale:{value:1},uMoistBias:{value:0},uBiomeScale:{value:1},uTempBias:{value:0},uBiomeDebug:{value:0},uSnowLine:{value:.7},uNormalStrength:{value:1.25},uAO:{value:.75},uAORidge:{value:0},uRockSlopeLo:{value:.42},uRockSlopeHi:{value:.72},uSnowSlopeMin:{value:.3},uSnowSlopeMax:{value:.62},uGrid:{value:1},uLodDebug:{value:0},uMergeDebug:{value:0},uColorMode:{value:0},uEps:{value:.6},uTerrainNormalSampleCount:{value:3},uSkirtDepth:{value:40},uPlinthBaseY:{value:-40},uPlinthColor:{value:new L(1315085)},uMiniCut:{value:0},uMiniTerrainBevel:{value:0},uMiniHexagon:{value:0},uMiniBevelRounded:{value:0},uMiniCutTopsoil:{value:new n(.05,.03,.02)},uMiniCutBandA:{value:new n(.31,.23,.15)},uMiniCutBandB:{value:new n(.2,.14,.09)},uMiniCutDeep:{value:new n(.07,.06,.05)},uMiniCutSediment:{value:new n(.51,.4,.21)},uMiniCutParams:{value:new u(8,-70,12,330)},uAnalysisEnabled:{value:0},uAnalysisMode:{value:1},uAnalysisOpacity:{value:.72},uAnalysisMin:{value:0},uAnalysisMax:{value:600},uAnalysisThresholdA:{value:35},uAnalysisThresholdB:{value:55},uAnalysisContourSpacing:{value:50},uAnalysisContourStrength:{value:.35},uWallThickness:{value:12},uTerrainCloudShadowTex:{value:null},uTerrainCloudShadowPlanet:{value:0},uTerrainCloudShadowEnabled:{value:0},uTerrainCloudShadowStrength:{value:.45},uTerrainCloudShadowCenter:{value:new i},uTerrainCloudShadowExtent:{value:1},uTerrainCloudShadowAltitude:{value:1e3},uCausticStrength:{value:0},uCausticBlend:{value:0},uCausticScale:{value:1},uCausticSpeed:{value:1},uCausticColor:{value:new n(.85,.95,1)},uCausticDepthFade:{value:70},uCausticMinDepth:{value:1},uCausticMinDepthFalloff:{value:1},uCausticWaterAnim:{value:1},uCausticAnimSpeed:{value:1},uCausticWaveSpeed:{value:1},uCausticWaveScale:{value:1},uCausticWaveStrength:{value:1.6},uCausticLargeWaveStr:{value:1},uCausticSmallWaveStr:{value:.65},uCausticRippleLegacy:{value:1},uCausticWaveDir:{value:new i(1,0)},uPlanetRadius:{value:8e3},uPlanetEps:{value:.0015},uSunDir:{value:new n(.5,.7,.3).normalize()},uFogColor:{value:new L(724500)},uFogDensity:{value:45e-6},uTime:{value:0},uPaintEnabled:{value:0},uPaintOpacity:{value:1},uPaintBoardSize:{value:1024},uPaintResolution:{value:512},uPaintBaseMult:{value:1},uPaintHeightTexture:{value:null},uPaintBiomeTexture:{value:null},uPaintPropsTexture:{value:null},uManualSurfaceMode:{value:0},uManualBaseGenerated:{value:0},uManualSurfaceOrigin:{value:new i(-512,-512)},uManualSurfaceSpan:{value:new i(1024,1024)},uManualSurfaceTextureA:{value:null},uManualSurfaceTextureB:{value:null},uManualEnabled:{value:0},uManualOrigin:{value:new i(-512,-512)},uManualSpan:{value:new i(1024,1024)},uManualHeightTexture:{value:null},uSplineEnabled:{value:0},uSplineResolution:{value:512},uSplineOrigin:{value:new i(-1024,-1024)},uSplineSpan:{value:new i(2048,2048)},uSplineHeightTexture:{value:null},uSplineMaskTexture:{value:null},uSplineAuxTexture:{value:null},uPlanetHeightTex:{value:null},uUsePlanetHeightTex:{value:0},uPlanetClimateTex:{value:null},uUsePlanetClimateTex:{value:0},uTerrainHeightTex:{value:null},uUseTerrainHeightTex:{value:0},uTerrainBiomeTex:{value:null},uUseTerrainBiomeTex:{value:0},uWaterTerrainHeightTex:{value:null},uWaterDepthPull:{value:0},uWaterTerrainBiomeTex:{value:null},uUseWaterTerrainBiomeTex:{value:0},uInfiniteFieldTex0:{value:null},uInfiniteFieldTex1:{value:null},uInfiniteFieldTex2:{value:null},uInfiniteFieldOrigin0:{value:new i},uInfiniteFieldOrigin1:{value:new i},uInfiniteFieldOrigin2:{value:new i},uInfiniteFieldSpan0:{value:new i(1,1)},uInfiniteFieldSpan1:{value:new i(1,1)},uInfiniteFieldSpan2:{value:new i(1,1)},uInfiniteFieldReady:{value:new n},uUseInfiniteFieldCache:{value:0},uLodMorphStart:{value:new n(1e9,1e9,1e9)},uLodMorphEnd:{value:new n(1e9,1e9,1e9)},uLodGridSegments:{value:new u(64,32,16,8)},uBakeOrigin:{value:new i(-1024,-1024)},uBakeSpan:{value:new i(2048,2048)},uBakeTexelWorld:{value:1},uPixelWorldPerDist:{value:0},uBakeBlend:{value:new i(.3,.5)},uNearBakeTex:{value:null},uNearBakeOrigin:{value:new i},uNearBakeSpan:{value:new i(1,1)},uNearBakeTexelWorld:{value:.5},uUseNearBake:{value:0},uErosionOffsetTex:{value:null},uErosionEnabled:{value:0},uDestructionTexture:{value:null},uDestructionEnabled:{value:0},uDestructionOrigin:{value:new i},uDestructionSpan:{value:new i(1,1)},uLayerStrength:{value:new Array(f).fill(0)},uLayerScale:{value:new Array(f).fill(1)},uLayerSeed:{value:new Array(f).fill(0)},uLayerParamsA:{value:Array.from({length:f},()=>new u)},uLayerParamsB:{value:Array.from({length:f},()=>new u)},uLayerMaskA:{value:Array.from({length:f},()=>new u)},uLayerMaskB:{value:Array.from({length:f},()=>new u)},uLayerMaskC:{value:Array.from({length:f},()=>new u)},uGraphColorA:{value:Array.from({length:8},()=>new u)},uGraphColorB:{value:Array.from({length:8},()=>new u)},uGraphColorC:{value:Array.from({length:8},()=>new u)},uGraphColorD:{value:Array.from({length:8},()=>new u)},uGraphColorParams:{value:Array.from({length:8},()=>new u)},uNoiseDebug:{value:0},uTileDebugView:{value:0},uTerrainDetailQuality:{value:3},uDetailPageArray:{value:null},uDetailPageCoords:{value:Array.from({length:16},()=>new n(1e9,1e9,0))},uDetailPageBasis:{value:0},uDetailGlobalBlend:{value:0},uTerrainDetailScale:{value:.16},uTerrainDetailStrength:{value:.72},uTerrainDetailNormalStrength:{value:.42},uTerrainDetailNear:{value:80},uTerrainDetailFar:{value:190},uTerrainRockSlope:{value:.28},uTerrainRockSharpness:{value:.14},uTerrainTriplanar:{value:1},uTerrainShoreRange:{value:18},uTerrainShoreWetness:{value:.35},uTerrainDetailOpacity:{value:1},uTerrainMicroDetail:{value:.6},uTerrainMacroVariation:{value:.5},uTerrainDetailDebug:{value:0},uVisualTerrainColorVariation:{value:.36},uVisualTerrainHeightDetail:{value:.42},uVisualWetShoreStrength:{value:.55},uVisualRockDetail:{value:.45},uVisualSoilDetail:{value:.35},uVisualSandDetail:{value:.38},uVisualFoamBreakup:{value:.45},uVisualWetSandRange:{value:18},uVisualShallowWaterSoftness:{value:.38},uImportNoiseTex:{value:null},uImportHeightTex:{value:null},uImportBiomeTex:{value:null},uImportImageryTex:{value:null},uImportNoiseMode:{value:0},uImportHeightMode:{value:0},uImportBiomeMode:{value:0},uImportImageryMode:{value:0},uImportNoiseBlend:{value:1},uImportHeightBlend:{value:1},uImportHeightStrength:{value:1},uImportHeightOffset:{value:0},uImportBiomeBlend:{value:1},uImportImageryBlend:{value:1},uImportHeightRegion:{value:new u(-1024,-1024,2048,2048)},uSurfaceArrayMode:{value:0},uSurfaceGraphCode:{value:""},uSurfacePaintArray:{value:new se(new Uint8Array(4),1,1,1)},uSurfacePaintEnabled:{value:0},uSurfaceContributions:{value:4},uSurfacePaintRegion:{value:new u(0,0,1,1)},uSurfacePaintOpacity:{value:new Array(32).fill(0)},uSurfacePaintMap:{value:Array.from({length:32},()=>new u(-1,-1,0,1))},uSurfacePaintTint:{value:Array.from({length:32},()=>new n(1,1,1))},uSurfaceGraphParams:{value:Array.from({length:128},()=>new u)},uSurfaceRoleMap:{value:Array.from({length:13},()=>new u(0,-1,0,1))},uSurfaceRoleTint:{value:Array.from({length:13},()=>new n(1,1,1))},uSurfaceAssetSize:{value:new Array(64).fill(2)},uSurfDiffuse:{value:e??P()},uSurfProps:{value:e??P()},uSurfMode:{value:0},uSurfAmount:{value:1},uSurfReveal:{value:0},uSurfTint:{value:0},uSurfPaletteInfluence:{value:.6},uSurfScale:{value:1},uSurfBreakup:{value:0},uSurfBlend:{value:0},uSurfTransition:{value:.5},uSurfNormalAmt:{value:1},uSurfRoughAmt:{value:1},uSurfAOAmt:{value:1},uSurfTriplanar:{value:1},uSurfNear:{value:200},uSurfFar:{value:12e3},uSurfTile:{value:new Array(k).fill(12)},uSurfRolePresent:{value:new Array(k).fill(0)},uSurfPresent:{value:new Array(ye).fill(0)},...a}}const T=xe(be());function K(e,a=7,t=T,r={}){const l=h(r.variant).name,o=g(r.worldMode),c=h(l).manual?$:v(t.body2d),s=new C({uniforms:e,defines:{OCTAVES:a,...y(l)==="surface"?{STANDARD_PBR_DETAIL:1}:{}},vertexShader:x(c,l,o),fragmentShader:Z(c,t.colorBody||m,l,o),side:_,extensions:{derivatives:!0}});return s.userData.terrainVariant=l,s.userData.terrainWorldMode=o,s.userData.heightProgramSig=t.sig,de(s)}function $e(e,a=7,t=T,r={}){return K(e,a,t,{...r,worldMode:r.worldMode??"infinite"})}function je(e,a=7,t=T,r={}){const l=v(t.body2d),o=new C({uniforms:e,defines:{OCTAVES:a},vertexShader:x(l,"preview"),fragmentShader:Y(t.colorBody||m),side:_});return o.userData.minimalFragment=!0,o.userData.heightProgramSig=t.sig,o}function Xe(e,a,t={}){const r=h(t.variant).name,l=g(t.worldMode??e?.userData?.terrainWorldMode),o=h(r).manual?$:v(a.body2d);e.vertexShader=x(o,r,l),e.fragmentShader=Z(o,a.colorBody||m,r,l),e.userData.minimalFragment=!1,e.userData.terrainVariant=r,e.userData.terrainWorldMode=l,e.userData.heightProgramSig=a.sig,e.defines||={},y(r)==="surface"?e.defines.STANDARD_PBR_DETAIL=1:delete e.defines.STANDARD_PBR_DETAIL,e.extensions||={},e.extensions.derivatives=!0,e.needsUpdate=!0}function Ze(e,a){const t=v(a.body2d);e.vertexShader=x(t,"preview"),e.fragmentShader=Y(a.colorBody||m),e.userData.minimalFragment=!0,e.userData.heightProgramSig=a.sig,e.needsUpdate=!0}const ca=Object.freeze(Object.defineProperty({__proto__:null,TERRAIN_DETAIL_STUB_GLSL:j,createBootTerrainMaterial:je,createInfiniteTerrainMaterial:$e,createTerrainMaterial:K,createTerrainUniforms:qe,rebuildTerrainPreviewShaderSource:Ze,rebuildTerrainShaderSource:Xe,terrainShaderFamily:y},Symbol.toStringTag,{value:"Module"}));export{Le as C,oa as N,ua as R,b as T,la as W,Ae as a,Me as b,$e as c,ke as d,ra as e,ia as f,M as g,Ee as h,qe as i,K as j,je as k,Ze as l,sa as m,Xe as n,Be as o,ze as p,ca as q,na as r,y as t};
