import type { CanvasAgentAction } from './canvasAgentActionRuntime';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { canvasActionToCliArgs, formatQdmCliCommand, type QdmCliRunResult } from '../../utils/qdmCli';

export interface CanvasBridgeCliRuntime {
    run: (args: string[], options: { timeoutMs: number }) => Promise<QdmCliRunResult>;
    delay: (ms: number) => Promise<void>;
    flush: () => void;
}
export class CanvasBridgeCliUncertainError extends Error {}
export async function executeCanvasBridgeCli(message: CanvasAgentAction, runtime: CanvasBridgeCliRuntime): Promise<CanvasAgentExecuteResult> {
    const action = String(message.action || '').trim();
    const payload = message.payload ?? {};
    const args = canvasActionToCliArgs(action, payload);
    if (!args.length) throw new Error(`无法映射到 CLI 命令：${action}`);
    const result = await runtime.run(args, { timeoutMs: 180000 });
    if (result.timedOut) throw new CanvasBridgeCliUncertainError('CLI 超时，执行结果不确定；请核对画布后再重试。');
    if (!result.ok || result.code !== 0) throw new Error(result.stderr || 'qiaodoumay CLI 执行失败');
    let parsed: { ok?: boolean; error?: string; data?: Record<string, unknown> } | null;
    try { parsed = JSON.parse(result.stdout); }
    catch { throw new CanvasBridgeCliUncertainError('CLI 回执无法解析，执行结果不确定；请核对画布后再重试。'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new CanvasBridgeCliUncertainError('CLI 回执不是合法对象，执行结果不确定。');
    if (parsed.ok === false) throw new Error(parsed.error || 'qiaodoumay CLI 返回失败');
    if (parsed.ok !== true) throw new CanvasBridgeCliUncertainError('CLI 回执缺少成功确认，执行结果不确定。');
    await runtime.delay(150);
    runtime.flush();
    await runtime.delay(24);
    const d = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    return {
        ok: true, nodeId: typeof d.nodeId === 'string' ? d.nodeId : undefined,
        count: typeof d.count === 'number' ? d.count : undefined,
        nodeIds: Array.isArray(d.nodeIds) ? d.nodeIds as string[] : undefined,
        results: Array.isArray(d.results) ? d.results as Array<Record<string, unknown>> : undefined,
        deleted: d.deleted === true, deletedNodeIds: Array.isArray(d.deletedNodeIds) ? d.deletedNodeIds as string[] : undefined,
        noChange: d.noChange === true, hint: typeof d.hint === 'string' ? d.hint : undefined,
        cliCommand: formatQdmCliCommand(action, payload),
    };
}
