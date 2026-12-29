export const TERRAIN_RESOLUTIONS = [129, 257, 513] as const;
export const NOISE_TYPES = { value: '柔和起伏', simplex: '自然山丘', ridged: '山脊', billow: '圆丘', voronoi: '岩台', terrace: '阶地', warp: '扭曲山体' } as const;
export const BLENDS = { add: '叠加', multiply: '相乘', max: '取高', min: '取低', screen: '滤色', replace: '替换' } as const;
export type NoiseLayer = { id: string; type: keyof typeof NOISE_TYPES; blend: keyof typeof BLENDS; enabled: boolean; frequency: number; octaves: number; amplitude: number };
export type TerrainSettings = { seed: number; resolution: number; worldSize: number; heightScale: number; water: number; snow: number; island: boolean; erosion: number; thermal: number; layers: NoiseLayer[] };
export type TerrainDocument = { settings: TerrainSettings; heights: Float32Array };
export type TerrainProject = { schema: 'atelier-terrain'; version: 1; settings: TerrainSettings; heights: string };
export type TerrainRecipe = { version: 1; kind: 'preview' | 'model' | 'concept'; project: { url: string; assetId?: string; name: string; bytes: number }; prompt: string };
export type TerrainView = 'color' | 'height' | 'normal' | 'splat';
export type TerrainBrush = 'raise' | 'lower' | 'smooth' | 'flatten';
export const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const finite = (v: unknown, fallback: number, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;

export function terrainPreset(name = 'mountain'): TerrainSettings {
    const layer = (type: NoiseLayer['type'], frequency: number, amplitude: number, octaves = 4): NoiseLayer => ({ id: `layer-${frequency}`, type, frequency, amplitude, octaves, blend: 'add', enabled: true });
    return { seed: 42, resolution: 129, worldSize: 512, heightScale: 140, water: .22, snow: .78, island: name === 'island', erosion: 0, thermal: 0,
        layers: name === 'desert' ? [layer('billow', 3, .7), layer('warp', 7, .2)] : name === 'terrace' ? [layer('terrace', 3, .8), layer('value', 12, .1)] : [layer('simplex', 1.7, .7), layer('ridged', 3, .22, 3), layer('value', 9, .045, 2)] };
}

export function readTerrainSettings(value: unknown): TerrainSettings {
    const d = terrainPreset(), v = (value && typeof value === 'object' ? value : {}) as Partial<TerrainSettings>;
    return { seed: Math.round(finite(v.seed, d.seed, -2147483648, 2147483647)), resolution: TERRAIN_RESOLUTIONS.includes(v.resolution as 129) ? v.resolution! : d.resolution,
        worldSize: finite(v.worldSize, d.worldSize, 16, 8192), heightScale: finite(v.heightScale, d.heightScale, 1, 4096), water: finite(v.water, d.water, 0, 1), snow: finite(v.snow, d.snow, .05, 1), island: v.island === true,
        erosion: Math.round(finite(v.erosion, 0, 0, 20000)), thermal: Math.round(finite(v.thermal, 0, 0, 30)),
        layers: Array.isArray(v.layers) && v.layers.length ? v.layers.slice(0, 8).map((l, i) => ({ id: `layer-${i}`, type: l && Object.hasOwn(NOISE_TYPES, l.type) ? l.type : 'simplex', blend: l && Object.hasOwn(BLENDS, l.blend) ? l.blend : 'add', enabled: l?.enabled !== false, frequency: finite(l?.frequency, 3, .1, 64), octaves: Math.round(finite(l?.octaves, 4, 1, 7)), amplitude: finite(l?.amplitude, .5, 0, 1) })) : d.layers };
}

function hash(x: number, y: number, seed: number) {
    let n = Math.imul(x ^ seed, 374761393) ^ Math.imul(y, 668265263);
    n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296;
}
function valueNoise(x: number, y: number, seed: number) {
    const ix = Math.floor(x), iy = Math.floor(y), a = fade(x - ix), b = fade(y - iy);
    return mix(mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), a), mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), a), b);
}
function simplex(x: number, y: number, seed: number) {
    const skew = (x + y) * .366025403784, i = Math.floor(x + skew), j = Math.floor(y + skew), unskew = (i + j) * .211324865405;
    const dx = x - i + unskew, dy = y - j + unskew, a = dx > dy ? 1 : 0, b = 1 - a;
    const corner = (px: number, py: number, gx: number, gy: number) => { const t = Math.max(0, .5 - px * px - py * py), angle = Math.floor(hash(gx, gy, seed) * 8) * Math.PI / 4; return t ** 4 * (Math.cos(angle) * px + Math.sin(angle) * py); };
    return clamp(.5 + 35 * (corner(dx, dy, i, j) + corner(dx - a + .211324865405, dy - b + .211324865405, i + a, j + b) + corner(dx - .57735026919, dy - .57735026919, i + 1, j + 1)));
}
function noise(type: NoiseLayer['type'], x: number, y: number, seed: number) {
    if (type === 'voronoi') {
        const ix = Math.floor(x), iy = Math.floor(y); let distance = 2;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) distance = Math.min(distance, Math.hypot(ix + i + hash(ix + i, iy + j, seed) - x, iy + j + hash(ix + i, iy + j, seed + 9) - y));
        return clamp(distance);
    }
    if (type === 'warp') return simplex(x + 1.8 * (valueNoise(x, y, seed + 13) - .5), y + 1.8 * (valueNoise(x, y, seed + 29) - .5), seed);
    const n = type === 'value' ? valueNoise(x, y, seed) : simplex(x, y, seed);
    if (type === 'ridged') return (1 - Math.abs(2 * n - 1)) ** 2;
    if (type === 'billow') return Math.abs(2 * n - 1);
    if (type === 'terrace') return Math.floor(n * 6) / 6;
    return n;
}

export function generateTerrain(input: TerrainSettings): TerrainDocument {
    const settings = readTerrainSettings(input), n = settings.resolution, heights = new Float32Array(n * n);
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
        let h = 0;
        settings.layers.forEach((l, index) => {
            if (!l.enabled) return;
            let sum = 0, weight = 0, amplitude = 1, frequency = l.frequency;
            for (let octave = 0; octave < l.octaves; octave++) { sum += noise(l.type, x / (n - 1) * frequency, z / (n - 1) * frequency, settings.seed + index * 101 + octave * 19) * amplitude; weight += amplitude; amplitude *= .5; frequency *= 2; }
            const v = sum / weight, a = l.amplitude;
            switch (l.blend) {
                case 'multiply': h *= mix(1, v, a); break;
                case 'max': h = Math.max(h, v * a); break;
                case 'min': h = mix(h, Math.min(h, v), a); break;
                case 'screen': h = 1 - (1 - h) * (1 - v * a); break;
                case 'replace': h = mix(h, v, a); break;
                default: h += (v - .25) * a;
            }
        });
        const edge = Math.max(Math.abs(x / (n - 1) * 2 - 1), Math.abs(z / (n - 1) * 2 - 1));
        heights[z * n + x] = clamp(h * 1.7 - (settings.island ? .8 * edge ** 4 : 0));
    }
    const doc = { settings, heights };
    erodeTerrain(doc, settings.erosion, settings.thermal); return doc;
}
const at = (data: Float32Array, n: number, x: number, z: number) => data[clamp(Math.round(z), 0, n - 1) * n + clamp(Math.round(x), 0, n - 1)];

export function erodeTerrain(doc: TerrainDocument, rain: number, thermal: number) {
    const { heights: h, settings: s } = doc, n = s.resolution;
    let state = s.seed >>> 0;
    const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    for (let drop = 0; drop < rain; drop++) {
        let x = 1 + random() * (n - 3), z = 1 + random() * (n - 3), sediment = 0;
        for (let step = 0; step < 40; step++) {
            const gx = at(h, n, x + 1, z) - at(h, n, x - 1, z), gz = at(h, n, x, z + 1) - at(h, n, x, z - 1), len = Math.hypot(gx, gz);
            const i = Math.round(z) * n + Math.round(x);
            if (len < 1e-6) { h[i] = clamp(h[i] + sediment); break; }
            const nx = x - gx / len, nz = z - gz / len;
            if (nx < 1 || nz < 1 || nx > n - 2 || nz > n - 2) break;
            const delta = h[i] - at(h, n, nx, nz), capacity = Math.max(0, delta) * .8;
            if (sediment > capacity) { const deposit = Math.min(1 - h[i], (sediment - capacity) * .35); h[i] += deposit; sediment -= deposit; }
            else { const amount = Math.min(h[i], Math.max(0, delta), (capacity - sediment) * .25); h[i] -= amount; sediment += amount; }
            x = nx; z = nz;
            if (step === 39) { const last = Math.round(z) * n + Math.round(x); h[last] = clamp(h[last] + sediment); }
        }
    }
    for (let pass = 0; pass < thermal; pass++) {
        const next = h.slice();
        for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
            const i = z * n + x; let low = i;
            for (const j of [x > 0 ? i - 1 : i, x < n - 1 ? i + 1 : i, z > 0 ? i - n : i, z < n - 1 ? i + n : i]) if (h[j] < h[low]) low = j;
            const transfer = Math.max(0, h[i] - h[low] - 1.5 / (n - 1)) * .12;
            next[i] -= transfer; next[low] += transfer;
        }
        h.set(next);
    }
}

export function paintTerrain(doc: TerrainDocument, u: number, v: number, brush: TerrainBrush, radius: number, strength: number, target: number) {
    const n = doc.settings.resolution, h = doc.heights, cx = clamp(u) * (n - 1), cz = clamp(v) * (n - 1), r = Math.max(1, radius * (n - 1)), old = brush === 'smooth' ? h.slice() : h;
    for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(n - 1, Math.ceil(cz + r)); z++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(n - 1, Math.ceil(cx + r)); x++) {
        const t = Math.max(0, 1 - Math.hypot(x - cx, z - cz) / r), weight = t * t * (3 - 2 * t) * strength, i = z * n + x;
        if (brush === 'smooth') { let total = 0; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) total += at(old, n, x + dx, z + dz); h[i] = mix(old[i], total / 9, clamp(weight * 4)); }
        else if (brush === 'flatten') h[i] = mix(h[i], clamp(target), clamp(weight * 4));
        else h[i] = clamp(h[i] + weight * (brush === 'lower' ? -1 : 1));
    }
}

export function terrainSurface(doc: TerrainDocument) {
    const { settings: s, heights: h } = doc, n = s.resolution, normals = new Float32Array(n * n * 3), weights = new Float32Array(n * n * 3), color = new Uint8ClampedArray(n * n * 4);
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
        const i = z * n + x, dx = (at(h, n, x + 1, z) - at(h, n, x - 1, z)) * s.heightScale / (Math.min(n - 1, x + 1) - Math.max(0, x - 1)) * (n - 1) / s.worldSize,
            dz = (at(h, n, x, z + 1) - at(h, n, x, z - 1)) * s.heightScale / (Math.min(n - 1, z + 1) - Math.max(0, z - 1)) * (n - 1) / s.worldSize, length = Math.hypot(dx, 1, dz), nx = -dx / length, ny = 1 / length, nz = -dz / length;
        normals.set([nx, ny, nz], i * 3);
        const snow = clamp((h[i] - s.snow) / .15), rock = clamp((1 - ny) * 3) * (1 - snow), grass = 1 - snow - rock;
        weights.set([grass, rock, snow], i * 3);
        const light = .6 + .4 * Math.max(0, nx * -.45 + ny * .8 + nz * .4);
        const wet = h[i] < s.water, shore = clamp((h[i] - s.water) / .04);
        for (let c = 0; c < 3; c++) color[i * 4 + c] = wet ? [38, 99, 119][c] * (.65 + .35 * clamp(h[i] / Math.max(.001, s.water))) : mix([181, 163, 119][c], [91, 132, 83][c] * grass + [128, 121, 114][c] * rock + [239, 244, 246][c] * snow, shore) * light;
        color[i * 4 + 3] = 255;
    }
    return { normals, weights, color };
}
export function terrainPixels(doc: TerrainDocument, view: TerrainView) {
    const out = new Uint8ClampedArray(doc.heights.length * 4);
    if (view === 'height') { doc.heights.forEach((h, i) => { out.fill(Math.round(h * 255), i * 4, i * 4 + 3); out[i * 4 + 3] = 255; }); return out; }
    const surface = terrainSurface(doc);
    if (view === 'color') return surface.color;
    for (let i = 0; i < doc.heights.length; i++) {
        if (view === 'splat') for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(surface.weights[i * 3 + c] * 255);
        else out.set([(surface.normals[i * 3] * .5 + .5) * 255, (-surface.normals[i * 3 + 2] * .5 + .5) * 255, (surface.normals[i * 3 + 1] * .5 + .5) * 255], i * 4);
        out[i * 4 + 3] = 255;
    }
    return out;
}

export function terrainPreview(doc: TerrainDocument): TerrainDocument {
    const n = doc.settings.resolution; if (n <= 257) return doc;
    const heights = new Float32Array(257 * 257), step = (n - 1) / 256;
    for (let z = 0; z < 257; z++) for (let x = 0; x < 257; x++) heights[z * 257 + x] = doc.heights[Math.round(z * step) * n + Math.round(x * step)];
    return { settings: { ...doc.settings, resolution: 257 }, heights };
}

export function packTerrain(doc: TerrainDocument): TerrainProject {
    const bytes = new Uint8Array(doc.heights.length * 4), data = new DataView(bytes.buffer);
    doc.heights.forEach((h, i) => data.setFloat32(i * 4, h, true));
    let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { schema: 'atelier-terrain', version: 1, settings: doc.settings, heights: btoa(binary) };
}
export function unpackTerrain(text: string): TerrainDocument {
    if (text.length > 2 * 1024 * 1024) throw new Error('地形工程超过 2 MB。');
    const p = JSON.parse(text) as TerrainProject;
    if (p?.schema !== 'atelier-terrain' || p.version !== 1 || typeof p.heights !== 'string' || !TERRAIN_RESOLUTIONS.includes(p.settings?.resolution as 129)) throw new Error('请选择本工具导出的地形工程 JSON。');
    const settings = readTerrainSettings(p.settings), count = settings.resolution ** 2;
    if (p.heights.length !== 4 * Math.ceil(count * 4 / 3)) throw new Error('地形高度数据长度不符。');
    const binary = atob(p.heights); if (binary.length !== count * 4) throw new Error('地形数据不完整。');
    const data = new DataView(Uint8Array.from(binary, c => c.charCodeAt(0)).buffer), heights = new Float32Array(count);
    for (let i = 0; i < count; i++) { const h = data.getFloat32(i * 4, true); if (!Number.isFinite(h) || h < 0 || h > 1) throw new Error('地形包含无效高度。'); heights[i] = h; }
    return { settings, heights };
}
export function terrainPrompt(settings: TerrainSettings, style: string, note: string) {
    return `根据输入的俯视地形布局图，绘制一张${style}游戏场景概念图。保留山脊、谷地、海岸、水陆分界的位置和走向，不要把山峰移位或增加无关岛屿。\n` +
        `地形范围 ${settings.worldSize} 米，最大高度 ${settings.heightScale} 米，水位 ${Math.round(settings.water * 100)}%，雪线 ${Math.round(settings.snow * 100)}%。${settings.island ? '四周是海水，主体是完整岛屿。' : '延续现有大陆地貌。'}\n` +
        `严格正俯视、正交投影，完整展现地图，统一光照与材质比例，地形起伏清楚，为道路和建筑留出合理平地。${note.trim()}\n无文字、标注、网格、边框、水印、UI、角色或拼贴。输出是场景图片，不是高度数据或可导入引擎的三维模型。`;
}
