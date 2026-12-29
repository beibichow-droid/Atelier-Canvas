import {
    applyLocalSkillEdit,
    globLocalSkillFiles,
    grepLocalSkillPage,
    listLocalSkillDir,
    readLocalSkillText,
    writeLocalSkillText,
} from './localSkillWorkspace';
import type { LocalSkillPathAccess } from './localSkillPermission';

type AuthorizedFileToolInput = {
    name: string;
    args: Record<string, unknown>;
    rootPath: string;
    access: LocalSkillPathAccess;
};

export async function runAuthorizedFileTool(input: AuthorizedFileToolInput): Promise<{ ok: boolean; summary: string; content: Record<string, unknown> }> {
    try {
        return await executeAuthorizedFileTool(input);
    } catch (error) {
        // 用户取消仍向上传播；文件不存在或权限错误作为工具结果交回 Agent，不中断整轮。
        if (error instanceof Error && error.name === 'AbortError') throw error;
        const message = error instanceof Error ? error.message : String(error);
        return {
            ok: false,
            summary: '文件操作失败',
            content: {
                ok: false,
                error: 'file_operation_failed',
                path: String(input.args.path || ''),
                message,
                hint: '核对文件路径和权限后再操作。上下文中的项目记忆已直接提供，不需要从磁盘读取；不要因可选文件不存在中断画布任务。',
            },
        };
    }
}

async function executeAuthorizedFileTool(input: AuthorizedFileToolInput): Promise<{ ok: boolean; summary: string; content: Record<string, unknown> }> {
    const rootPath = String(input.rootPath || '').trim();
    if (!rootPath) {
        return { ok: false, summary: '未绑定文件工作区', content: { ok: false, error: 'no_workspace' } };
    }
    const name = input.name;
    const args = input.args;
    const access = input.access;
    if (name === 'list_dir') {
        const path = String(args.path || '.').trim() || '.';
        const entries = await listLocalSkillDir(rootPath, path, access);
        return {
            ok: true,
            summary: `列出 ${entries.length} 项`,
            content: { ok: true, path, entries: entries.map((item) => ({ name: item.name, relPath: item.relPath, kind: item.kind })) },
        };
    }
    if (name === 'glob') {
        const pattern = String(args.pattern || '').trim();
        const files = await globLocalSkillFiles(rootPath, pattern);
        return { ok: true, summary: `${files.length} 个文件`, content: { ok: true, pattern, files } };
    }
    if (name === 'grep') {
        const pattern = String(args.pattern || '').trim();
        const glob = String(args.glob || '').trim() || undefined;
        const page = await grepLocalSkillPage(rootPath, pattern, glob, { cursor: String(args.cursor || '') });
        return { ok: true, summary: `${page.hits.length} 处匹配${page.complete ? '' : '，可继续搜索'}`, content: { ok: true, pattern, ...page } };
    }
    if (name === 'read_file') {
        const path = String(args.path || '').trim();
        const read = await readLocalSkillText(rootPath, path, {
            offset: typeof args.offset === 'number' ? args.offset : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
            access,
        });
        return {
            ok: true,
            summary: `读取 ${read.relPath}`,
            content: { ok: true, path: read.relPath, truncated: read.truncated, nextOffset: read.nextOffset, lineCount: read.lineCount, content: read.content },
        };
    }
    if (name === 'write_file') {
        const path = String(args.path || '').trim();
        const written = await writeLocalSkillText(rootPath, path, String(args.content ?? ''), access);
        return { ok: true, summary: `已写入 ${written.relPath}`, content: { ok: true, path: written.relPath, created: written.created } };
    }
    if (name === 'edit_file') {
        const path = String(args.path || '').trim();
        const edited = await applyLocalSkillEdit(
            rootPath,
            path,
            String(args.old_string ?? ''),
            String(args.new_string ?? ''),
            access,
        );
        return { ok: true, summary: `已编辑 ${edited.relPath}`, content: { ok: true, path: edited.relPath } };
    }
    return { ok: false, summary: `未知文件工具 ${name}`, content: { ok: false, error: 'unknown_file_tool' } };
}
