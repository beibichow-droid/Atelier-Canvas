import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runAuthorizedFileTool } from '../agentFileToolRunner';
import { grepLocalSkillPage, readLocalSkillText } from '../localSkillWorkspace';

vi.mock('../localSkillWorkspace', () => ({
    readLocalSkillText: vi.fn(), listLocalSkillDir: vi.fn(), globLocalSkillFiles: vi.fn(),
    grepLocalSkillPage: vi.fn(), writeLocalSkillText: vi.fn(), applyLocalSkillEdit: vi.fn(),
}));

describe('文件工具错误恢复', () => {
    const input = { name: 'read_file', args: { path: 'project.md' }, rootPath: 'C:/workspace', access: 'workspace' as const };
    beforeEach(() => vi.resetAllMocks());
    it('文件不存在返回失败回执，不中断 Agent', async () => {
        vi.mocked(readLocalSkillText).mockRejectedValue(new Error('系统找不到指定的文件 (os error 2)'));
        expect(await runAuthorizedFileTool(input)).toMatchObject({ ok: false, content: { error: 'file_operation_failed', path: 'project.md' } });
    });
    it('取消操作仍向上传播', async () => {
        const error = new Error('取消');
        error.name = 'AbortError';
        vi.mocked(readLocalSkillText).mockRejectedValue(error);
        await expect(runAuthorizedFileTool(input)).rejects.toBe(error);
    });
    it('正常文件读取保持原结果与权限参数', async () => {
        vi.mocked(readLocalSkillText).mockResolvedValue({ relPath: 'project.md', absPath: 'C:/workspace/project.md', content: '真实文件', truncated: true, nextOffset: 1, lineCount: 2, byteLength: 8 });
        expect(await runAuthorizedFileTool(input)).toMatchObject({ ok: true, content: { content: '真实文件', nextOffset: 1 } });
        expect(readLocalSkillText).toHaveBeenCalledWith('C:/workspace', 'project.md', expect.objectContaining({ access: 'workspace' }));
    });
    it('将搜索游标和搜索是否结束传回侧栏', async () => {
        const page = { complete: false, nextCursor: '160:0', scannedFiles: 80, hits: [], unreadableFiles: [] };
        vi.mocked(grepLocalSkillPage).mockResolvedValue(page);
        const result = await runAuthorizedFileTool({ ...input, name: 'grep', args: { pattern: 'palette', glob: '**/*.ts', cursor: '80:0' } });
        expect(grepLocalSkillPage).toHaveBeenCalledWith(input.rootPath, 'palette', '**/*.ts', { cursor: '80:0' });
        expect(result.content).toMatchObject(page);
    });
});
