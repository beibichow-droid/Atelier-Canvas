export type ModelMedia = { assetId?: string; url: string; name: string; bytes: number; thumbnailUrl?: string };
export type ModelStats = { bytes: number; triangles: number; vertices: number; meshes: number; textures: number; textureBytes: number; animations: number; skins: number };
export type Hd2dOptions = {
    simplify: boolean; keepRatio: number; lockBorder: boolean;
    walls: boolean; wallRatio: number; quantize: boolean;
    compressTextures: boolean; textureSize: number; textureQuality: number; textureFormat: 'auto' | 'png' | 'webp';
    removeReflections: boolean;
};
export type Hd2dSource = { model: ModelMedia; originals: ModelMedia[]; stats: ModelStats };
export type Hd2dDraft = { source?: Hd2dSource; working?: ModelMedia; options: Hd2dOptions; resultId?: string };
export type Hd2dRecipe = { version: 1; draft: Hd2dDraft; before: ModelStats; after: ModelStats; warnings: string[] };
export const HD2D_BYTE_LIMIT = 128 * 1024 * 1024;
export const HD2D_BALANCED: Hd2dOptions = { simplify: true, keepRatio: .5, lockBorder: true, walls: false, wallRatio: .1, quantize: true, compressTextures: true, textureSize: 2048, textureQuality: .8, textureFormat: 'auto', removeReflections: false };
export const HD2D_SLIM: Hd2dOptions = { ...HD2D_BALANCED, keepRatio: .12, walls: true, wallRatio: .03, textureSize: 1024, textureQuality: .65, removeReflections: true };

const number = (value: unknown, fallback: number, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;
export function parseHd2dOptions(value: Partial<Hd2dOptions> = {}): Hd2dOptions {
    const bool = (key: keyof Hd2dOptions) => typeof value[key] === 'boolean' ? value[key] as boolean : HD2D_BALANCED[key] as boolean;
    return { simplify: bool('simplify'), keepRatio: number(value.keepRatio, .5, .02, 1), lockBorder: bool('lockBorder'), walls: bool('walls'), wallRatio: number(value.wallRatio, .1, .01, .5), quantize: bool('quantize'), compressTextures: bool('compressTextures'), textureSize: [256, 512, 1024, 2048, 4096].includes(value.textureSize!) ? value.textureSize! : 2048, textureQuality: number(value.textureQuality, .8, .4, 1), textureFormat: value.textureFormat === 'png' || value.textureFormat === 'webp' ? value.textureFormat : 'auto', removeReflections: bool('removeReflections') };
}
export function parseModelMedia(value: unknown): ModelMedia | undefined {
    if (!value || typeof value !== 'object') return;
    const raw = value as ModelMedia, url = typeof raw.url === 'string' && /^(https?:|asset:)/i.test(raw.url) && raw.url.length < 6000 ? raw.url : '', assetId = typeof raw.assetId === 'string' && raw.assetId.length < 240 ? raw.assetId : undefined;
    if (!url && !assetId || typeof raw.name !== 'string' || !raw.name) return;
    const thumbnailUrl = typeof raw.thumbnailUrl === 'string' && raw.thumbnailUrl.length < 200000 && /^(https?:|asset:|data:image\/)/i.test(raw.thumbnailUrl) ? raw.thumbnailUrl : undefined;
    return { url, assetId, name: raw.name.slice(0, 1024), bytes: number(raw.bytes, 0, 0, HD2D_BYTE_LIMIT), thumbnailUrl };
}
export function parseModelStats(value: unknown): ModelStats | undefined {
    if (!value || typeof value !== 'object') return;
    const raw = value as ModelStats, keys = ['bytes', 'triangles', 'vertices', 'meshes', 'textures', 'textureBytes', 'animations', 'skins'] as const;
    if (keys.some(key => !Number.isSafeInteger(raw[key]) || raw[key] < 0)) return;
    return Object.fromEntries(keys.map(key => [key, raw[key]])) as ModelStats;
}
export function parseHd2dDraft(raw: string | null): Hd2dDraft {
    let value: Partial<Hd2dDraft> = {};
    try { const parsed = JSON.parse(raw || '{}'); if (parsed && typeof parsed === 'object') value = parsed; } catch { /* Empty draft. */ }
    const model = parseModelMedia(value.source?.model), stats = parseModelStats(value.source?.stats), originals = Array.isArray(value.source?.originals) ? value.source.originals.slice(0, 200).map(parseModelMedia).filter((v): v is ModelMedia => !!v) : [];
    return { source: model && stats && originals.length && originals.length === value.source?.originals.length ? { model, stats, originals } : undefined, ...(parseModelMedia(value.working) ? { working: parseModelMedia(value.working) } : {}), options: parseHd2dOptions(value.options || {}), resultId: typeof value.resultId === 'string' ? value.resultId : undefined };
}
export function parseHd2dRecipe(value: unknown): Hd2dRecipe | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Hd2dRecipe, draft = parseHd2dDraft(JSON.stringify(raw.draft)), before = parseModelStats(raw.before), after = parseModelStats(raw.after);
    return raw.version === 1 && draft.source && before && after ? { version: 1, draft, before, after, warnings: Array.isArray(raw.warnings) ? raw.warnings.filter((v): v is string => typeof v === 'string').slice(0, 50).map(v => v.slice(0, 300)) : [] } : null;
}
export const hd2dSignature = (draft: Hd2dDraft) => JSON.stringify({ source: draft.source?.model.assetId || draft.source?.model.url || '', working: draft.working?.assetId || draft.working?.url || '', options: draft.options });
export function hd2dProblem(draft: Hd2dDraft) {
    if (!draft.source) return '请导入 GLB 或 GLTF 模型。';
    if (!['simplify', 'walls', 'quantize', 'compressTextures', 'removeReflections'].some(key => draft.options[key as keyof Hd2dOptions] === true)) return '请至少选择一项优化。';
    return '';
}
export const modelBytes = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;

/** Partition in world space, including rotated and non-uniformly scaled nodes. */
export function partitionWallIndices(indices: Uint32Array, positions: Float32Array, matrix: ArrayLike<number>) {
    const classification = new Uint8Array(indices.length / 3); let wallCount = 0;
    const point = (index: number) => { const i = index * 3, x = positions[i], y = positions[i + 1], z = positions[i + 2]; return [matrix[0] * x + matrix[4] * y + matrix[8] * z, matrix[1] * x + matrix[5] * y + matrix[9] * z, matrix[2] * x + matrix[6] * y + matrix[10] * z]; };
    for (let i = 0; i < indices.length; i += 3) {
        const a = point(indices[i]), b = point(indices[i + 1]), c = point(indices[i + 2]), u = b.map((v, j) => v - a[j]), v = c.map((n, j) => n - a[j]);
        const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0], length = Math.hypot(x, y, z);
        if (length > 1e-12 && Math.abs(y) / length < .35) { classification[i / 3] = 1; wallCount += 3; }
    }
    const walls = new Uint32Array(wallCount), detail = new Uint32Array(indices.length - wallCount); let w = 0, d = 0;
    for (let i = 0; i < indices.length; i += 3) { if (classification[i / 3]) { walls.set(indices.subarray(i, i + 3), w); w += 3; } else { detail.set(indices.subarray(i, i + 3), d); d += 3; } }
    return { walls, detail };
}
