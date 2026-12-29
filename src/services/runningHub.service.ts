/**
 * RunningHub (RH) API 服务
 * 基于官方文档：https://www.runninghub.cn/runninghub-api-doc-cn
 */

import { stringifyPayload } from '../utils/jsonStringifyWorker';

// RH API 基础地址（中国大陆）
const RH_BASE_CN = 'https://www.runninghub.cn';
// 海外（Infinite-Canvas 2026.08.04 起默认国际站：国内站大量工作流已不可调用）
const RH_BASE_AI = 'https://www.runninghub.ai';

function rhErrorFromBody(status: number, body: string, fallback: string): Error {
    const text = String(body || '').trim();
    let detail = '';
    try {
        const json = JSON.parse(text) as Record<string, unknown>;
        const nested = json.detail;
        if (typeof nested === 'object' && nested) {
            detail = String((nested as { message?: unknown }).message || '').trim();
        }
        if (!detail) {
            detail = String(json.msg || json.message || json.error || '').trim();
        }
    } catch {
        detail = text.slice(0, 400);
    }
    const suffix = detail ? `：${detail}` : '';
    return new Error(`${fallback}（HTTP ${status}）${suffix}`);
}

/** 节点信息（从 getApiCallDemo 返回） */
export interface RhNodeInfo {
    nodeId: string;
    nodeName?: string;
    fieldName: string;
    fieldValue: string;
    fieldData?: string;
    fieldType?: string;
    description?: string;
    descriptionEn?: string;
}

/** 上传文件响应（支持 download_url 用于缩略图展示） */
export interface RhUploadResponse {
    code: number;
    msg: string;
    data?: { fileName: string; fileType?: string; download_url?: string; type?: string; size?: string };
}

/** 发起 AI 应用任务响应 */
export interface RhRunAiAppResponse {
    code: number;
    msg: string;
    data?: {
        taskId: string;
        taskStatus?: string;
        promptTips?: string;
    };
}

/** 查询任务结果响应 - 文档：https://www.runninghub.cn/runninghub-api-doc-cn/api-276613253.md */
export interface RhOutputsResponse {
    code: number;
    msg: string;
    /** code 0 时为文件数组，code 805 时为 { failedReason } */
    data?: Array<{ fileUrl: string; fileType?: string; taskCostTime?: string; nodeId?: string; [key: string]: unknown }> | { failedReason?: { exception_message?: string; node_name?: string; traceback?: string }; [key: string]: unknown };
    failedReason?: { node_name?: string; exception_message?: string; traceback?: string };
}

/** 封面信息 */
export interface RhCover {
    id?: string;
    objName?: string;
    url?: string;
    thumbnailUri: string;
    imageWidth?: string;
    imageHeight?: string;
}

/** 获取应用信息响应 */
export interface RhApiCallDemoResponse {
    code: number;
    msg: string;
    data?: {
        nodeInfoList: RhNodeInfo[];
        covers?: RhCover[];
        webappName?: string;
        statisticsInfo?: Record<string, string>;
        curl?: string;
    };
}

/** 获取应用信息参数 */
export interface GetApiCallDemoParams {
    apiKey: string;
    webappId: string;
    /** 是否使用海外地址 */
    useOverseas?: boolean;
}

/**
 * 获取 AI 应用 API 调用示例（含 nodeInfoList、covers、webappName）
 * 文档：https://www.runninghub.cn/runninghub-api-doc-cn/api-335439604.md
 */
export async function getApiCallDemo(params: GetApiCallDemoParams): Promise<RhApiCallDemoResponse> {
    const { apiKey, webappId, useOverseas = false } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;

    const url = `${baseUrl}/api/webapp/apiCallDemo?apiKey=${encodeURIComponent(apiKey)}&webappId=${encodeURIComponent(webappId)}`;

    const response = await fetch(url, {
        method: 'GET',
        headers: {
            'Host': useOverseas ? 'www.runninghub.ai' : 'www.runninghub.cn',
            'Accept': 'application/json',
        },
    });

    if (!response.ok) {
        throw new Error(`请求失败: ${response.status} ${response.statusText}`);
    }

    const data: RhApiCallDemoResponse = await response.json();
    return data;
}

/**
 * 资源文件上传 - 按 RunningHub 官方格式
 * 文档：https://www.runninghub.cn/runninghub-api-doc-cn/api-402615348.md
 * 接口：POST /openapi/v2/media/upload/binary
 * 返回的 fileName 用于 LoadImage/LoadAudio/LoadVideo 等节点的 fieldValue
 */
/** 上传结果（fileName 用于 nodeInfoList，previewUrl 用于缩略图展示） */
export interface RhUploadResult {
    fileName: string;
    previewUrl?: string;
}

/** 资源上传响应 - download_url 用于标准 API，fileName 用于 ComfyUI 节点（OpenAPI 多为 message，旧版多为 msg） */
export interface RhResourceUploadResponse {
    code: number;
    msg?: string;
    message?: string;
    data?: {
        type?: string;
        download_url?: string;
        fileName?: string;
        size?: string;
    };
}

/**
 * 资源文件上传（官方推荐格式）
 * POST /openapi/v2/media/upload/binary
 * 支持：图片(JPG/PNG/JPEG/WEBP)、音频(MP3/WAV/FLAC)、视频(MP4/AVI/MOV/MKV)、ZIP
 */
async function uploadFileToResource(params: {
    apiKey: string;
    file: Blob | File;
    useOverseas?: boolean;
}): Promise<RhUploadResult> {
    const { apiKey, file, useOverseas = false } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;

    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(`${baseUrl}/openapi/v2/media/upload/binary`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
        },
        body: formData,
    });

    if (!response.ok) {
        throw new Error(`上传失败: ${response.status} ${response.statusText}`);
    }

    const result: RhResourceUploadResponse = await response.json();
    const rhUploadErrMsg = result.msg || result.message || '上传失败';
    if (result.code !== 0) {
        throw new Error(rhUploadErrMsg);
    }
    if (!result.data?.fileName) {
        throw new Error('上传返回格式异常，缺少 fileName');
    }
    const fileName = result.data.fileName;
    return {
        fileName,
        previewUrl: result.data.download_url,
    };
}

/**
 * 旧版任务上传（备用）
 * POST /task/openapi/upload
 */
async function uploadFileLegacy(params: {
    apiKey: string;
    file: Blob | File;
    useOverseas?: boolean;
}): Promise<RhUploadResult> {
    const { apiKey, file, useOverseas = false } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;
    const host = useOverseas ? 'www.runninghub.ai' : 'www.runninghub.cn';

    const formData = new FormData();
    formData.append('apiKey', apiKey);
    formData.append('fileType', 'input');
    formData.append('file', file);

    const response = await fetch(`${baseUrl}/task/openapi/upload`, {
        method: 'POST',
        headers: { Host: host },
        body: formData,
    });

    if (!response.ok) {
        throw new Error(`上传失败: ${response.status} ${response.statusText}`);
    }

    const result: RhUploadResponse = await response.json();
    if (result.code !== 0) {
        throw new Error(result.msg || '上传失败');
    }
    if (!result.data?.fileName) {
        throw new Error('上传返回格式异常');
    }
    return {
        fileName: result.data.fileName,
        previewUrl: result.data.download_url,
    };
}

/**
 * 上传文件到 RunningHub（优先使用资源上传 API）
 * 资源上传：/openapi/v2/media/upload/binary，返回 fileName 直接用于 LoadImage 等节点
 */
export async function uploadFile(params: {
    apiKey: string;
    file: Blob | File;
    useOverseas?: boolean;
}): Promise<string> {
    try {
        const result = await uploadFileToResource(params);
        return result.fileName;
    } catch (err) {
        try {
            const result = await uploadFileLegacy(params);
            return result.fileName;
        } catch {
            throw err;
        }
    }
}

/** 上传文件并返回 fileName 与 previewUrl（用于缩略图） */
export async function uploadFileWithPreview(params: {
    apiKey: string;
    file: Blob | File;
    useOverseas?: boolean;
}): Promise<RhUploadResult> {
    try {
        return await uploadFileToResource(params);
    } catch (err) {
        try {
            return await uploadFileLegacy(params);
        } catch {
            throw err;
        }
    }
}

/**
 * 发起 AI 应用任务
 * POST /task/openapi/ai-app/run
 */
export async function runAiApp(params: {
    apiKey: string;
    webappId: string;
    nodeInfoList: Array<{ nodeId: string; fieldName: string; fieldValue: string }>;
    useOverseas?: boolean;
    /** 非必须，默认 'default' 调用 24G 显存机器，传 'plus' 调用 48G 显存机器 */
    instanceType?: 'default' | 'plus';
}): Promise<{ taskId: string; promptTips?: string }> {
    const { apiKey, webappId, nodeInfoList, useOverseas = false, instanceType } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;
    const host = useOverseas ? 'www.runninghub.ai' : 'www.runninghub.cn';

    const response = await fetch(`${baseUrl}/task/openapi/ai-app/run`, {
        method: 'POST',
        headers: {
            Host: host,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            apiKey,
            webappId,
            nodeInfoList,
            ...(instanceType ? { instanceType } : {}),
        }),
    });

    if (!response.ok) {
        throw new Error(`提交任务失败: ${response.status} ${response.statusText}`);
    }

    const result: RhRunAiAppResponse = await response.json();
    if (result.code !== 0) {
        throw new Error(result.msg || '提交任务失败');
    }
    if (!result.data?.taskId) {
        throw new Error('返回格式异常，缺少 taskId');
    }
    return {
        taskId: String(result.data.taskId),
        promptTips: result.data.promptTips,
    };
}

/**
 * 查询任务生成结果
 * POST /task/openapi/outputs
 * code: 0 成功, 804 运行中, 813 排队中, 805 失败
 */
export async function queryTaskOutputs(params: {
    apiKey: string;
    taskId: string;
    useOverseas?: boolean;
}): Promise<RhOutputsResponse> {
    const { apiKey, taskId, useOverseas = false } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;
    const host = useOverseas ? 'www.runninghub.ai' : 'www.runninghub.cn';

    const response = await fetch(`${baseUrl}/task/openapi/outputs`, {
        method: 'POST',
        headers: {
            Host: host,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ apiKey, taskId }),
    });

    if (!response.ok) {
        throw new Error(`查询失败: ${response.status} ${response.statusText}`);
    }

    return response.json();
}

// ========== ComfyUI 工作流 API ==========

/** 获取工作流 Json 响应 */
export interface RhGetWorkflowJsonResponse {
    code: number;
    msg: string;
    /** RH 可能返回字符串或已解析的 JSON 对象 */
    data?: { prompt: string | Record<string, unknown> };
}

/**
 * 获取工作流 Json
 * POST /api/openapi/getJsonApiFormat
 * 文档：https://www.runninghub.cn/runninghub-api-doc-cn/api-276613251.md
 */
export async function getWorkflowJson(params: {
    apiKey: string;
    workflowId: string;
    useOverseas?: boolean;
}): Promise<RhGetWorkflowJsonResponse> {
    const { apiKey, workflowId, useOverseas = false } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;
    const host = useOverseas ? 'www.runninghub.ai' : 'www.runninghub.cn';

    const response = await fetch(`${baseUrl}/api/openapi/getJsonApiFormat`, {
        method: 'POST',
        headers: {
            Host: host,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ apiKey, workflowId }),
    });

    const text = await response.text();
    if (!response.ok) {
        throw rhErrorFromBody(response.status, text, '获取工作流失败');
    }
    try {
        return JSON.parse(text) as RhGetWorkflowJsonResponse;
    } catch {
        throw new Error(`获取工作流失败：返回不是 JSON（${text.slice(0, 200)}）`);
    }
}

/** 发起 ComfyUI 任务响应 */
export interface RhCreateComfyTaskResponse {
    code: number;
    msg: string;
    data?: {
        taskId: string;
        taskStatus?: string;
        clientId?: string;
        netWssUrl?: string | null;
        promptTips?: string;
    };
}

/**
 * 发起 ComfyUI 任务（简易/高级）
 * POST /task/openapi/create
 * 文档：https://www.runninghub.cn/runninghub-api-doc-cn/api-276613248.md
 *      https://www.runninghub.cn/runninghub-api-doc-cn/api-276613249.md
 *
 * **instanceType**：未传时默认 **`plus`**（48G 显存机，与 RH 文档「发起 plus 任务」一致）。
 * 若需平台默认机型（约 24G），请显式传入 `'default'` 或 `'standard'`，此时请求体不携带 `instanceType`。
 */
export async function createComfyTask(params: {
    apiKey: string;
    workflowId: string;
    nodeInfoList?: Array<{ nodeId: string; fieldName: string; fieldValue: unknown }>;
    workflow?: string;
    addMetadata?: boolean;
    webhookUrl?: string;
    /**
     * 未传时默认 `plus`。传 `default` / `standard` 表示使用 RH 默认队列（不发送 instanceType 字段）。
     */
    instanceType?: string;
    usePersonalQueue?: boolean;
    useOverseas?: boolean;
}): Promise<{ taskId: string; promptTips?: string }> {
    const {
        apiKey,
        workflowId,
        nodeInfoList,
        workflow,
        addMetadata = true,
        webhookUrl,
        instanceType: instanceTypeParam,
        usePersonalQueue = false,
        useOverseas = false,
    } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;
    const host = useOverseas ? 'www.runninghub.ai' : 'www.runninghub.cn';

    const resolvedInstanceType = instanceTypeParam ?? 'plus';
    const usePlatformDefaultMachine =
        resolvedInstanceType === 'default' || resolvedInstanceType === 'standard';

    const body: Record<string, unknown> = {
        apiKey,
        workflowId,
        addMetadata,
    };
    if (nodeInfoList && nodeInfoList.length > 0) {
        body.nodeInfoList = nodeInfoList;
    }
    if (workflow) {
        body.workflow = workflow;
    }
    if (webhookUrl) {
        body.webhookUrl = webhookUrl;
    }
    if (!usePlatformDefaultMachine && resolvedInstanceType) {
        body.instanceType = resolvedInstanceType;
    }
    if (usePersonalQueue) {
        body.usePersonalQueue = usePersonalQueue;
    }

    const response = await fetch(`${baseUrl}/task/openapi/create`, {
        method: 'POST',
        headers: {
            Host: host,
            'Content-Type': 'application/json',
        },
        body: await stringifyPayload(body),
    });

    const text = await response.text();
    if (!response.ok) {
        throw rhErrorFromBody(response.status, text, '提交任务失败');
    }
    let result: RhCreateComfyTaskResponse;
    try {
        result = JSON.parse(text) as RhCreateComfyTaskResponse;
    } catch {
        throw new Error(`提交任务失败：返回不是 JSON（${text.slice(0, 200)}）`);
    }
    if (result.code !== 0) {
        throw new Error(result.msg || `提交任务失败（code ${result.code}）`);
    }
    if (!result.data?.taskId) {
        throw new Error(result.msg || 'RunningHub 未返回 taskId');
    }
    return {
        taskId: String(result.data.taskId),
        promptTips: result.data.promptTips,
    };
}

/**
 * 取消 ComfyUI 任务
 * POST /task/openapi/cancel
 * 文档：https://www.runninghub.cn/runninghub-api-doc-cn/api-276613254.md
 */
export async function cancelComfyTask(params: {
    apiKey: string;
    taskId: string;
    useOverseas?: boolean;
}): Promise<{ code: number; msg: string }> {
    const { apiKey, taskId, useOverseas = false } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;
    const host = useOverseas ? 'www.runninghub.ai' : 'www.runninghub.cn';

    const response = await fetch(`${baseUrl}/task/openapi/cancel`, {
        method: 'POST',
        headers: {
            Host: host,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ apiKey, taskId }),
    });

    if (!response.ok) {
        throw new Error(`取消任务失败: ${response.status} ${response.statusText}`);
    }

    return response.json();
}

/**
 * 查询任务状态
 * POST /task/openapi/status
 * 文档：https://www.runninghub.cn/runninghub-api-doc-cn/api-276613252.md
 * 返回：QUEUED | RUNNING | FAILED | SUCCESS
 */
export async function queryTaskStatus(params: {
    apiKey: string;
    taskId: string;
    useOverseas?: boolean;
}): Promise<{ code: number; msg: string; data?: string }> {
    const { apiKey, taskId, useOverseas = false } = params;
    const baseUrl = useOverseas ? RH_BASE_AI : RH_BASE_CN;
    const host = useOverseas ? 'www.runninghub.ai' : 'www.runninghub.cn';

    const response = await fetch(`${baseUrl}/task/openapi/status`, {
        method: 'POST',
        headers: {
            Host: host,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ apiKey, taskId }),
    });

    if (!response.ok) {
        throw new Error(`查询状态失败: ${response.status} ${response.statusText}`);
    }

    return response.json();
}

/** 单个输出项（含 fileUrl、fileType，用于区分媒体/文本） */
export interface RhOutputItem {
    fileUrl: string;
    fileType?: string;
}

/** RH 控制台显示成功但 results 为空时的说明（与 /outputs 返回 code=0 且无 fileUrl 一致） */
export const RH_COMFY_EMPTY_OUTPUT_MESSAGE =
    'RunningHub 标记任务成功，但未返回任何图片/视频链接（results 为空）。请检查：① 工作流是否有 Save Image（或视频保存）且输出会被 API 采集；② 提示词节点是否为空（如 CLIP Text Encode 的 text）；③ 参考图是否已上传/连线并成功写入 nodeInfo；④ 到 RH 网页该任务详情查看「生成结果」与 node_errors。';

/**
 * 从 /task/openapi/outputs 的 data 中解析输出项（兼容 data 为数组，或带 results 的对象形态）
 */
export function extractRhOutputItemsFromData(data: RhOutputsResponse['data']): RhOutputItem[] {
    if (!data) return [];
    if (Array.isArray(data)) {
        const out: RhOutputItem[] = [];
        for (const d of data) {
            if (!d || typeof d !== 'object') continue;
            const o = d as Record<string, unknown>;
            const url = (o.fileUrl || o.file_url || o.url) as string | undefined;
            if (url && typeof url === 'string') {
                out.push({
                    fileUrl: url,
                    fileType: typeof o.fileType === 'string' ? o.fileType : undefined,
                });
            }
        }
        return out;
    }
    if (typeof data === 'object' && data !== null && 'results' in data) {
        const r = (data as { results?: unknown }).results;
        if (!Array.isArray(r)) return [];
        const out: RhOutputItem[] = [];
        for (const item of r) {
            if (typeof item === 'string' && /^https?:\/\//i.test(item)) {
                out.push({ fileUrl: item });
            } else if (item && typeof item === 'object') {
                const o = item as Record<string, unknown>;
                const url = (o.fileUrl || o.file_url || o.url) as string | undefined;
                if (url && typeof url === 'string') {
                    out.push({
                        fileUrl: url,
                        fileType: typeof o.fileType === 'string' ? o.fileType : undefined,
                    });
                }
            }
        }
        return out;
    }
    return [];
}

function parseRhTaskStatusUpper(data: unknown): string {
    if (data == null) return '';
    if (typeof data === 'string') return data.trim().toUpperCase();
    if (typeof data === 'object' && 'status' in (data as object)) {
        return String((data as { status?: unknown }).status ?? '')
            .trim()
            .toUpperCase();
    }
    return '';
}

/**
 * 轮询任务直到完成或失败
 */
export async function pollTaskUntilComplete(params: {
    apiKey: string;
    taskId: string;
    useOverseas?: boolean;
    pollInterval?: number;
    timeout?: number;
    onProgress?: (status: 'queued' | 'running') => void;
    /** 用于取消轮询（如用户点击取消按钮） */
    signal?: AbortSignal;
}): Promise<{ success: boolean; fileUrls?: string[]; outputItems?: RhOutputItem[]; error?: string }> {
    const {
        apiKey,
        taskId,
        useOverseas = false,
        pollInterval = 5000,
        timeout = 2700000, // 45 分钟（ComfyUI 生成可长达半小时以上）
        onProgress,
        signal,
    } = params;

    const startTime = Date.now();

    while (true) {
        if (signal?.aborted) {
            return { success: false, error: '已取消' };
        }

        const result = await queryTaskOutputs({ apiKey, taskId, useOverseas });

        if (result.code === 805) {
            const reason = result.failedReason;
            const msg = reason?.exception_message || result.msg || '任务失败';
            return { success: false, error: msg };
        }

        const outputItems = extractRhOutputItemsFromData(result.data);
        if (result.code === 0 && outputItems.length > 0) {
            const fileUrls = outputItems.map((d) => d.fileUrl).filter(Boolean);
            return { success: true, fileUrls, outputItems };
        }

        // code=0 但无任何 fileUrl：部分任务在 RH 控制台显示「成功」而 results 仍为空
        if (result.code === 0 && outputItems.length === 0) {
            try {
                const st = await queryTaskStatus({ apiKey, taskId, useOverseas });
                if (st.code === 0) {
                    const u = parseRhTaskStatusUpper(st.data);
                    if (
                        u === 'SUCCESS' ||
                        u === 'SUCCEEDED' ||
                        u === 'COMPLETED' ||
                        u === 'DONE' ||
                        u === 'FINISHED'
                    ) {
                        return { success: false, error: RH_COMFY_EMPTY_OUTPUT_MESSAGE };
                    }
                }
            } catch {
                // 状态查询失败则继续轮询 outputs
            }
        }

        if (result.code === 804) {
            onProgress?.('running');
        } else if (result.code === 813) {
            onProgress?.('queued');
        }

        if (Date.now() - startTime > timeout) {
            return { success: false, error: '等待超时' };
        }

        await new Promise((r) => setTimeout(r, pollInterval));
    }
}
