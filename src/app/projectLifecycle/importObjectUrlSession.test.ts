import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createImportObjectUrlSession } from './importObjectUrlSession';

afterEach(() => { vi.restoreAllMocks(); });

describe('导入暂存 Blob 所有权', () => {
    it('取消时回收本会话创建的 URL，不 revoke 外部已有地址', () => {
        const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => `blob:${(blob as Blob).type || 'x'}:${create.mock.calls.length}`);
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const session = createImportObjectUrlSession();
        const keep = 'blob:asset-store';
        const first = session.create(new Blob(['a'], { type: 'image/png' }));
        const second = session.create(new Blob(['b'], { type: 'image/jpeg' }));
        expect(session.size).toBe(2);
        session.dispose();
        expect(revoke).toHaveBeenCalledTimes(2);
        expect(revoke).toHaveBeenCalledWith(first);
        expect(revoke).toHaveBeenCalledWith(second);
        expect(revoke).not.toHaveBeenCalledWith(keep);
        expect(create).toHaveBeenCalledTimes(2);
    });
    it('提交 adopt 后 dispose 不再回收，避免抽掉画布预览', () => {
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:imported');
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const session = createImportObjectUrlSession();
        session.create(new Blob(['ok']));
        session.adopt();
        session.dispose();
        session.dispose();
        expect(revoke).not.toHaveBeenCalled();
        expect(session.adopted).toBe(true);
    });
    it('取消后迟到的 create 立即回收，避免泄漏', () => {
        let n = 0;
        vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:late-${++n}`);
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const session = createImportObjectUrlSession();
        session.dispose();
        const late = session.create(new Blob(['late']));
        expect(revoke).toHaveBeenCalledWith(late);
        expect(session.size).toBe(0);
    });
});

describe('导入会话隔离', () => {
    it('不替换文档、不写画布、不引用 App 或全局显示映射', () => {
        const source = readFileSync(resolve(__dirname, 'importObjectUrlSession.ts'), 'utf8');
        expect(source).not.toContain('document.replace');
        expect(source).not.toContain('commitProjectImport');
        expect(source).not.toContain('commitWorkflowAppend');
        expect(source).not.toContain('setNodes');
        expect(source).not.toContain('releaseAllDisplayUrlBlobMappings');
        expect(source).not.toContain("from '../../App'");
        expect(source).not.toContain('generate()');
    });
    it('文件夹导入装配层接管三处裸 createObjectURL，提交后 adopt', () => {
        const hook = readFileSync(resolve(__dirname, '../../hooks/useTauriCategorizedImport.ts'), 'utf8');
        expect(hook).toContain('createImportObjectUrlSession');
        expect(hook).toContain('objectUrls.adopt()');
        expect(hook).toContain('objectUrls.dispose()');
        expect(hook).toContain('hydrateProjectData(value, 10, objectUrls.create)');
        expect(hook).not.toContain('URL.createObjectURL');
    });
});
