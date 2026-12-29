import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { base64ToBlobUrl, clearBlobSerializationCache, hydrateProjectData, hydrateProjectDataStreaming } from '../../utils/blobSerialization';
import { createImportObjectUrlSession } from './importObjectUrlSession';

const TINY = 'data:image/png;base64,AAAA';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearBlobSerializationCache();
});

function stubFetchBlob() {
    vi.stubGlobal('fetch', vi.fn(async () => ({
        blob: async () => new Blob(['x'], { type: 'image/png' }),
    })));
}

describe('导入水合 Blob 所有权', () => {
    it('导入工厂创建的 URL 不进全局缓存，取消可以回收', async () => {
        stubFetchBlob();
        let n = 0;
        const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:owned-${++n}`);
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const session = createImportObjectUrlSession();
        const first = await base64ToBlobUrl(TINY, session.create);
        const second = await base64ToBlobUrl(TINY, session.create);
        expect(first).toBe('blob:owned-1');
        expect(second).toBe('blob:owned-2');
        expect(create).toHaveBeenCalledTimes(2);
        session.dispose();
        expect(revoke).toHaveBeenCalledTimes(2);
    });
    it('项目打开路径无工厂时仍复用缓存，导入取消不会毒化', async () => {
        stubFetchBlob();
        let n = 0;
        vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:cache-${++n}`);
        const cached = await base64ToBlobUrl(TINY);
        expect(await base64ToBlobUrl(TINY)).toBe(cached);
        const session = createImportObjectUrlSession();
        const imported = await base64ToBlobUrl(TINY, session.create);
        expect(imported).not.toBe(cached);
        session.dispose();
        expect(await base64ToBlobUrl(TINY)).toBe(cached);
    });
    it('hydrate 取消后回收本会话 URL，已 adopt 的不回收', async () => {
        stubFetchBlob();
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:hydrated');
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const session = createImportObjectUrlSession();
        const data = { nodes: [{ id: 'n', content: TINY }] };
        await hydrateProjectData(data, 10, session.create);
        expect(data.nodes[0].content).toBe('blob:hydrated');
        session.adopt();
        session.dispose();
        expect(revoke).not.toHaveBeenCalled();
        const cancelled = createImportObjectUrlSession();
        await hydrateProjectDataStreaming({ nodes: [{ id: 's', content: TINY }] }, undefined, 10, cancelled.create);
        cancelled.dispose();
        expect(revoke).toHaveBeenCalledWith('blob:hydrated');
    });
});

describe('水合入口接线', () => {
    it('三个替换导入入口把会话工厂交给水合，提交后 adopt', () => {
        const folder = readFileSync(resolve(__dirname, '../../hooks/useTauriCategorizedImport.ts'), 'utf8');
        const json = readFileSync(resolve(__dirname, '../../hooks/useTauriJsonImport.ts'), 'utf8');
        const load = readFileSync(resolve(__dirname, '../../hooks/useProjectIO.ts'), 'utf8');
        const hydrate = readFileSync(resolve(__dirname, 'projectImportHydration.ts'), 'utf8');
        expect(folder).toContain('hydrateProjectData(value, 10, objectUrls.create)');
        expect(json).toContain('hydrateProjectData(value, 10, objectUrls.create)');
        expect(json).toContain('objectUrls.adopt()');
        expect(load).toContain('hydrateImportedProject(data, isTauri, report, objectUrls.create)');
        expect(load).toContain('objectUrls.adopt()');
        expect(hydrate).toContain('createObjectURL');
        expect(hydrate).toContain('hydrateProjectData(projectData, 10, createObjectURL)');
    });
    it('打开已绑定项目仍走无会话水合，避免导入回收抽掉打开缓存', () => {
        const open = readFileSync(resolve(__dirname, '../projectPersistence/prepareProjectOpen.ts'), 'utf8');
        const insert = readFileSync(resolve(__dirname, '../projectPersistence/prepareProjectInsert.ts'), 'utf8');
        const manager = readFileSync(resolve(__dirname, '../../hooks/useProjectManager.ts'), 'utf8');
        expect(open).toContain('hydrateProjectData(payload)');
        expect(insert).toContain('hydrateProjectData(payload)');
        expect(open).not.toContain('createImportObjectUrlSession');
        expect(insert).not.toContain('createImportObjectUrlSession');
        expect(manager).not.toContain('createImportObjectUrlSession');
    });
});
