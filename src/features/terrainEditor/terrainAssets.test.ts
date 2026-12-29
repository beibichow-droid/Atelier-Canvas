import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { copyPublicWithoutTerrainResources } from '../../../scripts/terrainExternalResources';
import manifest from '../../../src-tauri/resources/terrain/manifest.json';

const native = vi.hoisted(() => ({ enabled: false, ensure: vi.fn() }));
vi.mock('../../utils/tauriProxy', () => ({ isTauriEnvironment: () => native.enabled, ensureBuiltinHttpProxy: native.ensure }));
import { prepareTerrainAssets } from './terrainAssets';

describe('地形资源外置', () => {
    beforeEach(() => { native.enabled = false; native.ensure.mockReset().mockResolvedValue(undefined); });
    afterEach(() => vi.unstubAllGlobals());
    it('桌面先通过缓存端点准备目录，再加载原有界面；只预取目录清单', async () => {
        native.enabled = true;
        const fetcher = vi.fn().mockResolvedValue(new Response('{}')); vi.stubGlobal('fetch', fetcher);
        expect(await prepareTerrainAssets(new AbortController().signal)).toContain('embed=atelier&resourceCache=1');
        expect(native.ensure).toHaveBeenCalledOnce();
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(fetcher.mock.calls[0][0]).toBe(`http://127.0.0.1:41600/terrain-resources/${manifest.commit}/textures/terrain/pbr/catalog.json`);
    });
    it('未设置目录或网络失败时显示原因，允许重新调用重试', async () => {
        native.enabled = true;
        const fetcher = vi.fn().mockResolvedValueOnce(new Response('请先选择缓存目录', { status: 428 }))
            .mockResolvedValueOnce(new Response('{}')); vi.stubGlobal('fetch', fetcher);
        await expect(prepareTerrainAssets(new AbortController().signal)).rejects.toThrow('选择缓存目录');
        await expect(prepareTerrainAssets(new AbortController().signal)).resolves.toContain('resourceCache=1');
    });
    it('关闭或切换目录后不再加载旧页面；浏览器预览不调用原生服务', async () => {
        const controller = new AbortController(); controller.abort();
        await expect(prepareTerrainAssets(controller.signal)).rejects.toThrow();
        expect(await prepareTerrainAssets(new AbortController().signal)).not.toContain('resourceCache');
        expect(native.ensure).not.toHaveBeenCalled();
    });
    it('生产包排除原始素材，保留适配脚本及其他工具资源', () => {
        const root = mkdtempSync(join(tmpdir(), 'terrain-package-')), source = join(root, 'public'), output = join(root, 'dist');
        const names = ['tools/procedural-terrains/index.html', 'tools/procedural-terrains/assets/editor.js', 'tools/procedural-terrains/textures/2k.pbr', 'tools/procedural-terrains/downloads/plugin.zip', 'tools/procedural-terrains/cursors/pointer.cur', 'models/character.glb'];
        try {
            for (const name of names) { mkdirSync(join(source, name, '..'), { recursive: true }); writeFileSync(join(source, name), 'fixture'); }
            copyPublicWithoutTerrainResources(source, output);
            expect(names.filter(name => existsSync(join(output, name)))).toEqual([names[0], names[1], names[5]]);
            expect(names.every(name => existsSync(join(source, name)))).toBe(true);
        } finally { rmSync(root, { recursive: true, force: true }); }
    });
    it('所有原始素材都绑定不可变版本和校验值，包含原分辨率', () => {
        expect(manifest.source).toContain(`/${manifest.commit}/public/`);
        expect(Object.keys(manifest.files)).toHaveLength(175);
        expect(Object.values(manifest.files).every(file => file.size > 0 && /^[a-f0-9]{64}$/.test(file.sha256))).toBe(true);
        for (const resolution of [512, 1024, 2048]) expect(Object.keys(manifest.files).some(path => path.endsWith(`/${resolution}.pbr`))).toBe(true);
    });
    it('两个材质 Worker 也继承缓存模式，不能绕过用户缓存直连上游', async () => {
        vi.resetModules();
        vi.stubGlobal('location', { search: '?resourceCache=1' });
        const workers = vi.fn(function (this: any) {
            this.terminate = vi.fn();
            this.postMessage = () => queueMicrotask(() => this.onmessage?.({ data: { error: { message: 'fixture completed' } } }));
        });
        vi.stubGlobal('Worker', workers);
        // @ts-expect-error The vendored studio is JavaScript.
        const { SurfacePreparationClient } = await import('../../../third_party/procedural-terrains/src/engine/terrain/surface/SurfacePreparationClient.js');
        // @ts-expect-error The vendored studio is JavaScript.
        const { TerrainSurfaceWorker } = await import('../../../third_party/procedural-terrains/src/runtime/resources/TerrainSurfaceWorker.js');
        const client = new SurfacePreparationClient();
        client._worker(); client.cancel();
        await expect(new TerrainSurfaceWorker().prepare({})).rejects.toThrow('fixture completed');
        expect(workers).toHaveBeenCalledTimes(2);
        expect(workers.mock.calls.every(call => (call[1] as any)?.name === 'atelier-resource-cache')).toBe(true);
    });
});
