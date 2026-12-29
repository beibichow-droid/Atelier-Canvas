export const PROCEDURAL_TERRAIN_REPOSITORY = 'ZyFou/ProceduralTerrains';
export const PROCEDURAL_TERRAIN_CHANNEL = 'atelier-procedural-terrain-v1';
export type ProceduralTerrainMedia = { url: string; assetId?: string; name: string; bytes: number };
export type ProceduralTerrainRecipe = { version: 1; upstreamVersion: '2.0.1'; project: ProceduralTerrainMedia; seed: number; worldMode: string; kind: 'image' | 'model' };
export type ProceduralTerrainCapture = { project: Blob; preview: Blob; model?: Blob | null; seed: number; worldMode: string };
export type ProceduralTerrainDraft = { project: ProceduralTerrainMedia; seed: number; worldMode: string; updatedAt: number };
