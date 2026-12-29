import{N as a,I as r,b as i,d as o}from"./terrainGLSL-BXvku66B.js";import{B as n}from"./terrainColor.glsl-CHNaiMTi.js";const l=`
uniform sampler2D uWaterTerrainHeightTex;
uniform sampler2D uWaterTerrainBiomeTex;
uniform float uUseWaterTerrainBiomeTex;

vec2 waterBakedUvAt(vec2 xz) {
  return (xz - uBakeOrigin) / max(uBakeSpan, vec2(1.0));
}

float waterBakedHeightAt(vec2 xz) {
  return textureLod(uWaterTerrainHeightTex, waterBakedUvAt(xz), 0.0).a * uHeightScale;
}
`;function u(e,t){return t?{dependencies:`${a}
${n}
${i(e.body2d)}
${r}`,terrainHeightFunction:`
float waterTerrainHeightAt(vec2 xz) {
  return terrainCachedHeightAt(xz);
}

float waterTerrainKernelHeightAt(vec2 xz) {
  return terrainCachedHeightAt(xz);
}
`}:{dependencies:`${a}
${n}
${i(e.body2d)}
${o}`,terrainHeightFunction:`
float waterTerrainHeightAt(vec2 xz) {
  // Shoreline authority: the exact procedural field near the camera, the
  // generation-matched bake once a pixel spans about one bake texel (same
  // live/baked hybrid as the terrain fragment). Real branches only, and a
  // single procedural call site keeps one inlined copy of the height graph.
  float bakeWeight = 0.0;
  float nearWeight = 0.0;
  if (uUseWaterTerrainBiomeTex > 0.5) {
    float viewDistance = length(cameraPosition - vec3(xz.x, uSeaLevel, xz.y));
    bakeWeight = terrainBakeBlendWeight(viewDistance);
#ifdef TERRAIN_NEAR_BAKE
    if (bakeWeight < 1.0) nearWeight = terrainNearBakeBlendWeight(xz, viewDistance) * (1.0 - bakeWeight);
#endif
  }
  float bakedWeight = bakeWeight + nearWeight;
  float h = 0.0;
  if (bakedWeight < 1.0) h = heightAt(xz);
  if (bakedWeight > 0.0) {
    float hBaked = 0.0;
#ifdef TERRAIN_NEAR_BAKE
    if (nearWeight > 0.0) {
      float hNear = textureLod(uNearBakeTex, nearBakedUvAt(xz), 0.0).a * uHeightScale;
      if (bakeWeight > 0.0) {
        hBaked = (waterBakedHeightAt(xz) * bakeWeight + hNear * nearWeight) / bakedWeight;
      } else {
        hBaked = hNear;
      }
    } else {
      hBaked = waterBakedHeightAt(xz);
    }
#else
    hBaked = waterBakedHeightAt(xz);
#endif
    h = mix(h, hBaked, bakedWeight);
  }
  return h;
}

// Low-pass taps (depth-tint smoothing, shore slope) average over 4-16 world
// units, far wider than a bake texel, so they use the bake whenever it is
// published and fall back to the live field otherwise.
float waterTerrainKernelHeightAt(vec2 xz) {
  float height = 0.0;
  if (uUseWaterTerrainBiomeTex > 0.5) height = waterBakedHeightAt(xz);
  else height = heightAt(xz);
  return height;
}
`}}const c=`
uniform float uWaterAtmosphereInfluence;
uniform float uWaterSunResponse;
uniform float uWaterAmbientResponse;
uniform float uWaterFoamLighting;

vec3 waterResolveLighting(
  vec3 normal,
  vec3 localUp,
  float diffuse,
  vec3 legacyLight
) {
  float upFacing = clamp(
    dot(normalize(normal), normalize(localUp)),
    -1.0,
    1.0
  );
  float skyFacing = upFacing * 0.5 + 0.5;

  vec3 directLight = uTerrainSunCol
    * uTerrainSunIntensity
    * diffuse
    * uWaterSunResponse;
  vec3 ambientLight = uTerrainSkyAmb
    * 0.50
    * skyFacing
    * uWaterAmbientResponse;
  vec3 bounceLight = uTerrainBounce
    * 0.25
    * (1.0 - upFacing * 0.5)
    * uWaterAmbientResponse;
  vec3 environmentLight = max(
    directLight + ambientLight + bounceLight,
    vec3(0.0)
  );

  return mix(
    legacyLight,
    environmentLight,
    clamp(uWaterAtmosphereInfluence, 0.0, 1.0)
  );
}

vec3 waterResolveSunLight(vec3 legacySunLight) {
  vec3 environmentSunLight = uTerrainSunCol
    * uTerrainSunIntensity
    * uWaterSunResponse;
  return mix(
    legacySunLight,
    environmentSunLight,
    clamp(uWaterAtmosphereInfluence, 0.0, 1.0)
  );
}

vec3 waterResolveSkyLight(vec3 legacySkyLight) {
  vec3 environmentSkyLight = uTerrainSkyAmb
    * 0.50
    * uWaterAmbientResponse;
  return mix(
    legacySkyLight,
    environmentSkyLight,
    clamp(uWaterAtmosphereInfluence, 0.0, 1.0)
  );
}

vec3 waterResolveFoamColor(vec3 foamColor, vec3 resolvedLight) {
  vec3 environmentLight = max(resolvedLight, vec3(0.0));
  float environmentPeak = max(
    max(environmentLight.r, environmentLight.g),
    environmentLight.b
  );

  // Preserve the environment's hue when lifting very dark foam. The previous
  // mix from vec3(1.0) left a large neutral-white term (35% at the default
  // setting), which became a bright emissive-looking outline after gamma.
  vec3 environmentTint = environmentPeak > 0.0001
    ? environmentLight / environmentPeak
    : vec3(0.30, 0.38, 0.50);
  float readabilityFloor = mix(
    0.12,
    0.015,
    clamp(uWaterFoamLighting, 0.0, 1.0)
  );
  vec3 foamLight = max(
    environmentLight,
    environmentTint * readabilityFloor
  );
  return foamColor * foamLight;
}
`;function s(){return{uWaterAtmosphereInfluence:{value:1},uWaterSunResponse:{value:1},uWaterAmbientResponse:{value:1},uWaterFoamLighting:{value:.65}}}function m(e,t={}){e&&(e.uWaterAtmosphereInfluence&&(e.uWaterAtmosphereInfluence.value=t.waterAtmosphereInfluence??1),e.uWaterSunResponse&&(e.uWaterSunResponse.value=t.waterSunResponse??1),e.uWaterAmbientResponse&&(e.uWaterAmbientResponse.value=t.waterAmbientResponse??1),e.uWaterFoamLighting&&(e.uWaterFoamLighting.value=t.waterFoamLighting??.65))}export{l as W,m as a,u as b,c,s as d};
