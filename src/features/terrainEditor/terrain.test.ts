import { describe, expect, it } from 'vitest';
import { inflateSync, deflateSync } from 'node:zlib';
import { BLENDS, NOISE_TYPES, erodeTerrain, generateTerrain, packTerrain, paintTerrain, readTerrainSettings, terrainPixels, terrainPreset, terrainPreview, terrainPrompt, terrainSurface, unpackTerrain, type TerrainDocument } from './terrain';
import { heightPng16, heightRaw16, terrainGlb, terrainMesh } from './terrainExport';
import { decodeHeightPng } from './terrainImport';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';

const flat = (h = .5): TerrainDocument => { const settings = terrainPreset(); return { settings, heights: new Float32Array(settings.resolution ** 2).fill(h) }; };
describe('地形编辑的真实数据与导出', () => {
    it('相同种子可复现；种子变化产生不同地形', () => {
        const settings = terrainPreset(), first = generateTerrain(settings), again = generateTerrain(settings), other = generateTerrain({ ...settings, seed: 123 });
        expect(first.heights).toEqual(again.heights); expect(first.heights).not.toEqual(other.heights);
        expect(first.heights.every(h => h >= 0 && h <= 1 && Number.isFinite(h))).toBe(true);
    });
    it('不同采样密度保留相同世界坐标的高度', () => {
        const a = generateTerrain(terrainPreset()), b = generateTerrain({ ...terrainPreset(), resolution: 257 });
        for (let z = 0; z < 129; z += 16) for (let x = 0; x < 129; x += 16) expect(a.heights[z * 129 + x]).toBe(b.heights[z * 2 * 257 + x * 2]);
    });
    it.each(Object.keys(NOISE_TYPES))('噪声 %s 与六种混合的输出有限且有变化', type => {
        for (const blend of Object.keys(BLENDS)) {
            const s = terrainPreset(); s.layers.push({ ...s.layers[0], type: type as keyof typeof NOISE_TYPES, blend: blend as keyof typeof BLENDS });
            const doc = generateTerrain(s); expect(doc.heights.every(h => Number.isFinite(h) && h >= 0 && h <= 1)).toBe(true);
            expect(Math.max(...doc.heights) - Math.min(...doc.heights)).toBeGreaterThan(.01);
        }
    });
    it('海岛预设四周沉入水位', () => {
        const doc = generateTerrain(terrainPreset('island')), n = doc.settings.resolution;
        expect([0, n - 1, n * (n - 1), n * n - 1].every(i => doc.heights[i] < doc.settings.water)).toBe(true);
    });
    it('四种笔刷局部生效，平滑使用快照，压平趋近目标', () => {
        const doc = flat(), center = 64 * 129 + 64;
        paintTerrain(doc, .5, .5, 'raise', .1, .2, .4); expect(doc.heights[center]).toBeCloseTo(.7); expect(doc.heights[0]).toBe(.5);
        paintTerrain(doc, .5, .5, 'lower', .1, .1, .4); expect(doc.heights[center]).toBeCloseTo(.6);
        doc.heights[center] = 1; paintTerrain(doc, .5, .5, 'smooth', .1, .2, .4); expect(doc.heights[center]).toBeLessThan(1);
        paintTerrain(doc, .5, .5, 'flatten', .1, .25, .3); expect(doc.heights[center]).toBeCloseTo(.3);
        expect(doc.heights.every(h => h >= 0 && h <= 1)).toBe(true);
    });
    it('水蚀确定且保持有效高度；热蚀搬运守恒', () => {
        const a = generateTerrain(terrainPreset()), b = { ...a, heights: a.heights.slice() }, original = a.heights.slice();
        erodeTerrain(a, 1000, 5); erodeTerrain(b, 1000, 5); expect(a.heights).toEqual(b.heights); expect(a.heights).not.toEqual(original); expect(a.heights.every(h => h >= 0 && h <= 1)).toBe(true);
        const doc = flat(); doc.heights[64 * 129 + 64] = 1; const sum = doc.heights.reduce((a, b) => a + b, 0); erodeTerrain(doc, 0, 10);
        expect(doc.heights.reduce((a, b) => a + b, 0)).toBeCloseTo(sum, 3);
    });
    it('平地法线向上，切线图蓝色，材质权重归一', () => {
        const doc = flat(), surface = terrainSurface(doc), pixels = terrainPixels(doc, 'normal');
        expect(Array.from(surface.normals.slice(0, 3))).toEqual([-0, 1, -0]); expect(Array.from(pixels.slice(0, 4))).toEqual([128, 128, 255, 255]);
        for (let i = 0; i < surface.weights.length; i += 3) expect(surface.weights[i] + surface.weights[i + 1] + surface.weights[i + 2]).toBeCloseTo(1);
    });
    it('工程保留 Float32 高度与手绘，不重新生成', () => {
        const doc = generateTerrain(terrainPreset()); paintTerrain(doc, .5, .5, 'flatten', .1, .2, .89123);
        const reopened = unpackTerrain(JSON.stringify(packTerrain(doc))); expect(reopened.heights).toEqual(doc.heights); expect(reopened.settings).toEqual(doc.settings);
    });
    it('拒绝不完整、越界与不支持版本的工程', () => {
        const p = packTerrain(flat()); expect(() => unpackTerrain('{}')).toThrow(); expect(() => unpackTerrain(JSON.stringify({ ...p, heights: 'AAAA' }))).toThrow(); expect(() => unpackTerrain(JSON.stringify({ ...p, version: 9 }))).toThrow();
        const bad = flat(); bad.heights[0] = NaN; expect(() => unpackTerrain(JSON.stringify(packTerrain(bad)))).toThrow('无效高度');
        expect(readTerrainSettings({ resolution: 1000000, layers: [null], heightScale: Infinity }).resolution).toBe(129);
    });
    it('16 位 PNG 的位深、数值、行方向正确；RAW 小端且不重归一化', async () => {
        const doc = flat(.25); doc.heights[0] = 0; doc.heights[1] = .123456; doc.heights[128] = 1;
        const png = heightPng16(doc), data = new DataView(png.buffer), parts: Uint8Array[] = [];
        expect(png[24]).toBe(16); expect(png[25]).toBe(0);
        for (let off = 8; off < png.length;) { const len = data.getUint32(off), type = String.fromCharCode(...png.subarray(off + 4, off + 8)); if (type === 'IDAT') parts.push(png.subarray(off + 8, off + 8 + len)); off += len + 12; }
        const inflated = inflateSync(Buffer.concat(parts)); expect(inflated[0]).toBe(0); expect(inflated.readUInt16BE(3)).toBe(Math.round(doc.heights[1] * 65535)); expect(inflated.readUInt16BE(1 + 129 * 2 + 1)).toBe(16384);
        const raw = heightRaw16(doc); expect(new DataView(raw.buffer).getUint16(2, true)).toBe(Math.round(doc.heights[1] * 65535));
        const decoded = await decodeHeightPng(png); expect(decoded?.values[1]).toBeCloseTo(doc.heights[1], 4); expect(decoded?.values[128]).toBe(1);
    });
    it('PNG16 所有行滤镜都能恢复两个字节的高度', async () => {
        const doc = flat(.378123), original = heightPng16(doc), stride = 129 * 2, scan = new Uint8Array(129 * (stride + 1));
        const value = Math.round(doc.heights[0] * 65535), row = new Uint8Array(stride); for (let i = 0; i < stride; i += 2) { row[i] = value >>> 8; row[i + 1] = value & 255; }
        for (let y = 0; y < 129; y++) { const filter = y % 5; scan[y * (stride + 1)] = filter; for (let x = 0; x < stride; x++) { const a = x >= 2 ? row[x - 2] : 0, b = y ? row[x] : 0, c = y && x >= 2 ? row[x - 2] : 0, p = a + b - c, prediction = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c; scan[y * (stride + 1) + x + 1] = row[x] - (filter === 1 ? a : filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : filter === 4 ? prediction : 0); } }
        const zipped = deflateSync(scan), chunk = new Uint8Array(zipped.length + 12); new DataView(chunk.buffer).setUint32(0, zipped.length); chunk.set(new TextEncoder().encode('IDAT'), 4); chunk.set(zipped, 8);
        const png = new Uint8Array(33 + chunk.length + 12); png.set(original.subarray(0, 33)); png.set(chunk, 33); png.set(original.subarray(original.length - 12), 33 + chunk.length);
        const decoded = await decodeHeightPng(png); expect(decoded?.values.every(v => Math.abs(v - value / 65535) < 1e-7)).toBe(true);
    });
    it('网格面朝上且 GLB 的结构、边界和法线合法', () => {
        const doc = flat(), mesh = terrainMesh(doc), glb = terrainGlb(doc), data = new DataView(glb.buffer);
        expect(data.getUint32(0, true)).toBe(0x46546c67); expect(data.getUint32(8, true)).toBe(glb.length);
        const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + data.getUint32(12, true))));
        expect(json.accessors[0].count).toBe(doc.heights.length); expect(json.accessors[0].min[1]).toBe(70); expect(json.accessors[0].max[1]).toBe(70);
        expect(mesh.indices.length).toBe(128 * 128 * 6); expect(Math.max(...mesh.indices)).toBeLessThan(doc.heights.length);
        const [a, b, c] = mesh.indices, p = mesh.positions; expect((p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2])).toBeGreaterThan(0);
        expect(json.buffers[0].byteLength % 4).toBe(0);
    });
    it('概念提示词绑定实际布局、地形和用户内容', () => {
        const text = terrainPrompt(terrainPreset('island'), '像素', '松树林与木桥'); expect(text).toContain('像素'); expect(text).toContain('512 米'); expect(text).toContain('松树林与木桥'); expect(text).toContain('四周是海水'); expect(text).toContain('保留山脊');
    });
    it('冷历史、SQL 与缓存目录切换保留工程引用', () => {
        const item: HistoryItem = { id: 'terrain-record', type: 'image', url: '', time: '', status: 'completed', progress: 100, modelName: '地形', _assetId: 'preview-id', studioTool: 'terrain-editor', terrainEditor: { version: 1, kind: 'preview', project: { url: '', assetId: 'project-id', name: 'terrain.json', bytes: 80000 }, prompt: '保留山脊' } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'preview-id', payload: { studioTool: 'terrain-editor', terrainEditor: item.terrainEditor } });
        expect(planHistoryPersistence([item], [{ ...item, terrainEditor: { ...item.terrainEditor!, prompt: '新的工程' } }]).changed).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_terrain_editor_v1')).toBe(true);
    });
    it('高密度预览降低采样量，原始高度与导出分辨率保持完整', () => {
        const doc = { settings: { ...terrainPreset(), resolution: 513 }, heights: new Float32Array(513 ** 2) }; doc.heights[256 * 513 + 256] = .75;
        const preview = terrainPreview(doc); expect(preview.settings.resolution).toBe(257); expect(preview.heights[128 * 257 + 128]).toBe(.75); expect(doc.settings.resolution).toBe(513); expect(doc.heights.length).toBe(513 ** 2);
        const png = heightPng16(doc); expect(new DataView(png.buffer).getUint32(16)).toBe(513);
    });
});
