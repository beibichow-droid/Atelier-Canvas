import { ensureJimengCliProxy, JIMENG_CLI_BUILTIN_PROXY_URL } from '../../utils/jimengCliUrl';

export type WorkbenchRequest = { action: string; projectId?: string; nodeId?: string; submitId?: string; [key: string]: unknown };
export type WorkbenchReply = {
    ok: boolean;
    data?: any;
    error?: {
        code?: string | number;
        message?: string;
        reason?: string;
        class?: string;
        retryable?: boolean;
        operationRef?: string;
        diagnostics?: Array<{ detail?: string; suggestion?: string }>;
    };
    meta?: { invocationId?: string; requestId?: string };
    creditConfirmation?: { minimumCreditCeiling?: number };
    [key: string]: any;
};
export type MediaJob = { request: WorkbenchRequest; label: string; kind: 'image' | 'video'; phase: 'submitted' | 'confirmation' | 'failed' | 'succeeded'; ceiling?: number; urls?: string[]; error?: string };
export const SAMPLE_NOTICE = '样片最长存储 14 天，过期后不可再生成正片，具体截止时间以服务端为准。请在有效期内完成转正。';

const REJECTED_BEFORE_RUN_CODES = new Set([
    2, 3, 10000, 10001,
    20004, 20046, 20052, 20053, 20054, 20055, 20056, 20057, 20058, 20059, 20060, 20061, 20062, 20063,
    20100, 20101, 20102, 20103, 20104, 20105, 20106, 20107, 20108, 20109, 20110, 20111, 20112, 20113,
    20114, 20115, 20116, 20117, 20118, 20119, 20120, 20121,
    40013, 40017,
]);
const AMBIGUOUS_OUTCOME_CODES = new Set([40008, 40010, 40011, 40012, 20089]);

function formatDiagnostics(reply: WorkbenchReply): string {
    return (reply.error?.diagnostics || [])
        .map(item => item?.detail ? (item.suggestion ? `${item.detail}（建议：${item.suggestion}）` : item.detail) : '')
        .filter(Boolean)
        .join('；');
}

function formatErrorLines(reply: WorkbenchReply, base: string): string {
    const error = reply.error;
    const diagnostics = formatDiagnostics(reply);
    return [
        base,
        diagnostics ? `详情：${diagnostics}` : '',
        error?.reason ? `原因：${error.reason}` : '',
        error?.code !== undefined && error?.code !== '' ? `错误码：${error.code}` : '',
        reply.meta?.invocationId ? `排查编号：${reply.meta.invocationId}` : '',
        reply.meta?.requestId ? `官方查询编号：${reply.meta.requestId}` : '',
    ].filter(Boolean).join('\n');
}

export function isJimengRejectedBeforeRun(reply: WorkbenchReply): boolean {
    const code = reply.error?.code;
    if (typeof code === 'number') {
        if (AMBIGUOUS_OUTCOME_CODES.has(code)) return false;
        return REJECTED_BEFORE_RUN_CODES.has(code);
    }
    return ['validation', 'invalid_argument', 'invalid_input', 'auth_required', 'permission_denied', 'region_unsupported'].includes(reply.error?.class || '');
}

export function isJimengConfirmationRequired(reply: WorkbenchReply): boolean {
    const code = reply.error?.code;
    return code === 40018
        || reply.error?.class === 'confirmation_required'
        || (typeof code === 'string' && code.endsWith('confirmation_required'));
}
/** Official CLI canonical node IDs have ten lowercase alphanumeric characters after node_. */
export function createJimengNodeId(): string {
    return `node_${Array.from(crypto.getRandomValues(new Uint8Array(10)), n => (n % 36).toString(36)).join('')}`;
}
export async function workbenchRequest(request: WorkbenchRequest): Promise<WorkbenchReply> {
    await ensureJimengCliProxy();
    const response = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/workbench`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal: AbortSignal.timeout(650000),
    });
    if (response.status === 413) return { ok: false, error: { class: 'invalid_input', message: '原图超过即梦本地服务的上传限制，请更新并重新启动应用后重试' } };
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || result.error || '即梦请求失败');
    return result;
}
export function requireReply(reply: WorkbenchReply): any {
    if (!reply.ok) {
        const error = reply.error;
        const reason = error?.reason;
        const message = reason === 'director.main_camera_required' ? '即梦内置主机位必须保留。原任务已保留，请更新后点击“恢复原任务”继续。'
            : error?.code === 'cli.director_engine_failed' ? '即梦导演台未能执行本次场景修改。'
            : error?.message || '即梦请求失败';
        throw new Error(formatErrorLines(reply, message));
    }
    return reply.data;
}
export function applyMediaReply(job: MediaJob, reply: WorkbenchReply): MediaJob {
    if (isJimengConfirmationRequired(reply)) {
        const ceiling = reply.creditConfirmation?.minimumCreditCeiling;
        if (!Number.isSafeInteger(ceiling) || ceiling! < 0) throw new Error('官方未返回有效积分报价');
        return { ...job, phase: 'confirmation', ceiling };
    }
    if (!reply.ok) {
        // Transport ambiguity and partial acceptance are only recoverable by querying the saved identity.
        const rejectedBeforeRun = isJimengRejectedBeforeRun(reply);
        if (reply.partialData || !rejectedBeforeRun) return { ...job, phase: 'submitted', error: formatErrorLines(reply, reply.error?.message || '结果待确认，请查询原任务') };
        return { ...job, phase: 'failed', error: formatErrorLines(reply, reply.error?.message || '任务被拒绝') };
    }
    const result = reply.data;
    if (result?.status === 'succeeded' && Array.isArray(result.urls) && result.urls.length) return { ...job, phase: 'succeeded', urls: result.urls };
    if (result?.status === 'failed' || ['failed', 'rejected', 'canceled', 'cancelled'].includes(String(result?.state).toLowerCase())) {
        return { ...job, phase: 'failed', error: result.error?.message || result.error || '任务被拒绝' };
    }
    const rejected = result?.items?.find((item: any) => ['failed', 'rejected', 'canceled'].includes(String(item.state).toLowerCase()));
    if (rejected) return { ...job, phase: 'failed', error: rejected.error?.message || '任务被拒绝' };
    return { ...job, phase: 'submitted' };
}
export function mediaUrl(url: string): string {
    return url.startsWith('/output/') ? `${JIMENG_CLI_BUILTIN_PROXY_URL}${url}` : url;
}
export function sceneWorkspace(document: any, workspace: string) {
    return workspace === 'staging' ? document?.staging : document?.performance;
}
export function directorCommands(workspace: string, commands: object[]): object[] {
    return [{ type: 'workspace.select', workspace }, ...commands];
}

export function promotionResolutions(detail: any, models: any): string[] {
    const node = detail?.nodes?.find((item: any) => item.result === 'FOUND')?.node;
    if (!node || node.status !== 'success') return [];
    const generation = models?.matches?.find((item: any) => item.generation?.model === node.generation?.model && item.generation?.mode === node.generation?.mode)?.generation;
    if (generation?.generationKind !== 'sample') return [];
    const values = generation.draftPromotion?.params?.find((p: any) => p.name === 'resolution')?.rule?.stringValues;
    return Array.isArray(values) ? values.filter((v): v is string => typeof v === 'string') : [];
}
