import * as fs from '@tauri-apps/plugin-fs';
import { join } from '@tauri-apps/api/path';
import { harnessWorkspaceFromScope, saveHarnessWorkspaceFile } from '../../utils/harnessWorkspaceArtifacts';
import { harnessImportPath } from '../../utils/harnessSkillImport';
import type { HarnessImageContext } from './studioHarnessImages';
import type { HarnessToolboxReference } from './studioHarnessToolbox';

function rootFor(context: HarnessImageContext) {
    const root = context.workspaceRoot;
    if (!root || root.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase() !== harnessWorkspaceFromScope(context.scope).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()) throw new Error('文稿工作区与当前会话不一致');
    return root;
}
const hash = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))).map(v => v.toString(16).padStart(2, '0')).join('');
type Receipt = { reference: HarnessToolboxReference; digests: string[] };
export async function readToolboxDocument(context: HarnessImageContext, requestId: string): Promise<HarnessToolboxReference | undefined> {
    const root = rootFor(context), prefix = `outputs/tools/${requestId}/`, path = await join(root, `${prefix}receipt.json`);
    if (!await fs.exists(path)) return;
    const info = await fs.lstat(path);
    if (!info.isFile || info.isSymlink || info.size > 128000) throw new Error('文稿凭据无效；不会重新执行');
    const receipt = JSON.parse(new TextDecoder().decode(await fs.readFile(path))) as Receipt;
    if (receipt.reference?.requestId !== requestId || receipt.reference.status !== 'completed' || !Array.isArray(receipt.reference.files) || receipt.reference.files.length !== receipt.digests?.length) throw new Error('文稿凭据不完整；不会重新执行');
    for (const [i, relative] of receipt.reference.files.entries()) {
        if (!harnessImportPath(relative).startsWith(prefix)) throw new Error('文稿凭据文件不属于该任务');
        const file = await join(root, relative), stat = await fs.lstat(file);
        if (!stat.isFile || stat.isSymlink || stat.size > 1024 * 1024 || await hash(await fs.readFile(file)) !== receipt.digests[i]) throw new Error('文稿文件已丢失或被修改；保留凭据，不自动重新执行');
    }
    return receipt.reference;
}
export async function saveToolboxDocument(context: HarnessImageContext, requestId: string, output: { files: { name: string; blob: Blob }[]; details: unknown }): Promise<HarnessToolboxReference> {
    const root = rootFor(context), files: string[] = [], digests: string[] = [];
    for (const file of output.files) {
        const bytes = new Uint8Array(await file.blob.arrayBuffer());
        files.push(await saveHarnessWorkspaceFile(root, `outputs/tools/${requestId}/${file.name}`, bytes)); digests.push(await hash(bytes));
    }
    const reference: HarnessToolboxReference = { requestId, historyIds: [], status: 'completed', files, result: output.details };
    await saveHarnessWorkspaceFile(root, `outputs/tools/${requestId}/receipt.json`, new TextEncoder().encode(JSON.stringify({ reference, digests } satisfies Receipt)));
    return reference;
}
