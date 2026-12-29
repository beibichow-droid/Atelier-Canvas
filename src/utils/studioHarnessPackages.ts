import { hasNativeShell, runQdmCli } from './qdmCli';
import type { SessionToolDef } from './sessionHarness';
import type { ChatAgentToolStep } from '../types';
export type HarnessPackage = { id: string; name: string; version: string; source: string; enabled: boolean; compatible: boolean; reason?: string; updatedAt?: number; previous?: { version: string }; tools: Array<{ name: string; description: string; parameters: Record<string, unknown> }> };
export function harnessPackageToolName(id: string, tool: string): string {
    return `plugin_${id.replace(/-/g, '').slice(0, 12)}_${tool.slice(0, 43)}`;
}
export function harnessPackageStatus(plugin: HarnessPackage, steps: ChatAgentToolStep[] = []) {
    if (!plugin.compatible) return { kind: 'blocked', label: '需要适配', hint: plugin.reason || '此插件尚未提供当前 Harness 的运行适配，安装完成后仍不能调用。' };
    if (!plugin.enabled) return { kind: 'inactive', label: '未启用', hint: '打开“在当前对话中启用”，下一次发送消息时生效。' };
    if (!plugin.tools.length) return { kind: 'blocked', label: '无可调用工具', hint: '插件未提供工具定义，请检查插件版本或联系作者补充适配。' };
    const names = new Set(plugin.tools.map(tool => harnessPackageToolName(plugin.id, tool.name)));
    const last = [...steps].reverse().find(step => names.has(step.tool) && step.status !== 'running');
    if (last?.ok === false) return { kind: 'error', label: '最近调用失败', hint: last.preview || last.summary || '请返回对话查看执行记录，处理原因后再重试。' };
    return { kind: 'ready', label: '可供对话调用', hint: last ? '最近一次调用成功；下一次任务仍按当前模型和权限执行。' : '已启用，下一次发送消息时向模型提供工具；尚无调用记录。' };
}
export async function harnessPackageCommand<T>(scope: string, action: string, payload: Record<string, unknown> = {}): Promise<T> {
    if (!hasNativeShell()) throw new Error('插件安装和执行需要桌面应用');
    const result = await runQdmCli(['harness-plugin', '--request', JSON.stringify({ ...payload, scope, action }), '--json'], { timeoutMs: ['install', 'update'].includes(action) ? 270000 : 75000 });
    if (!result.ok) throw new Error(result.stderr || result.stdout || '插件操作失败');
    let data: { ok: boolean; data: T; error?: string };
    try { data = JSON.parse(result.stdout); } catch { throw new Error('桌面插件接口返回无效结果'); }
    if (!data.ok) throw new Error(data.error || '插件操作失败');
    if (action === 'list') localStorage.setItem(`harness-packages:${scope}`, JSON.stringify((data.data as HarnessPackage[]).map(plugin => plugin.id)));
    return data.data;
}
export async function harnessPackageTools(scope: string): Promise<Array<{ id: string; name: string; definition: SessionToolDef }>> {
    if (!hasNativeShell() || !JSON.parse(localStorage.getItem(`harness-packages:${scope}`) || '[]').length) return [];
    const packages = await harnessPackageCommand<HarnessPackage[]>(scope, 'list');
    return packages.filter(plugin => plugin.enabled && plugin.compatible).flatMap(plugin => plugin.tools.map(tool => ({ id: plugin.id, name: tool.name, definition: {
        type: 'function' as const, function: { ...tool, name: harnessPackageToolName(plugin.id, tool.name), description: `[${plugin.name}] ${tool.description}` },
    } })));
}
export async function runHarnessPackageTool(scope: string, id: string, tool: string, args: Record<string, unknown>, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const jobId = crypto.randomUUID();
    const cancel = () => { void harnessPackageCommand(scope, 'cancel', { id: jobId }).catch(console.error); };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
        const result = await harnessPackageCommand(scope, 'run', { id, jobId, tool, args });
        signal?.throwIfAborted(); return result;
    } finally { signal?.removeEventListener('abort', cancel); }
}
