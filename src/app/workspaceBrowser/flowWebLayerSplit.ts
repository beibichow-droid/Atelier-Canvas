import page from './flowToolPage.js?raw';
import { flowProjectPath, selectedFlowProject } from './flowWebGeneration';
import { waitBrowser } from './workspaceBrowserAgent';
import { workspaceBrowserBridge } from './workspaceBrowserBridge';

/** The tool keeps its uploads and layers in this hidden project collection. */
/** Flow tool card opened for each workspace; later names are fallbacks. */
export const FLOW_LAYER_TOOLS = {
    'image-extract': ['Image Extract'],
    'svg-editor': ['SVG Editor', 'Image Extract'],
    'parallax-poster': ['Parallax Poster', 'Image Extract'],
} as const;
export type FlowLayerTool = keyof typeof FLOW_LAYER_TOOLS;
const UPLOAD_CHUNK = 64 * 1024;
const READ_CHUNK = 512 * 1024;

type Options = {
    scope: string;
    image: Blob;
    prompt?: string;
    /** Which Flow tool to open; defaults to Image Extract. */
    tool?: FlowLayerTool;
    signal?: AbortSignal;
    onProgress?: (progress: number, message: string) => void;
};

async function blobToBase64(blob: Blob): Promise<string> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
}

function base64ToBlob(base64: string, mime: string): Blob {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
}

/**
 * Runs Flow's Image Extract layer decomposition (Nano Banana 3) in a hidden tab of the
 * signed-in Flow project. Returns transparent PNG layers, background first.
 */
export async function splitLayersInFlow({ scope, image, prompt, tool = 'image-extract', signal, onProgress }: Options): Promise<Blob[]> {
    if (!workspaceBrowserBridge.native) throw new Error('Flow 拆图需要 Windows 桌面版的内置浏览器。');
    if (!image.size) throw new Error('拆图原图为空。');
    const project = flowProjectPath(selectedFlowProject(scope))!;
    const url = `https://flow.google.com${project}/tools`;
    const tools = [...FLOW_LAYER_TOOLS[tool]];
    const toolName = tools[0];
    const job = crypto.randomUUID();
    const tabId = 'wsb-flow-job-' + job;
    const bridge = workspaceBrowserBridge.scoped(scope);
    const check = () => signal?.throwIfAborted();
    const progress = (value: number, message: string) => onProgress?.(value, message);
    let created = false;
    let begun = false;
    try {
        check();
        progress(5, '正在连接 Flow 项目');
        created = true;
        await bridge.create(tabId, url, { x: 64000, y: 64000, width: 1280, height: 800 });
        const call = async (action: string, args: Record<string, unknown> = {}) => {
            const reply = await bridge.evaluate(tabId, `(${page})(${JSON.stringify({ job, project, action, tools, ...args })})`);
            if (reply.error) throw new Error(String(reply.error));
            return reply;
        };
        const isTransient = (error: unknown) =>
            /页面操作失败|页面没有返回可读取的结果|page evaluation timeout|Runtime\.evaluate failed|Execution context|Cannot find context/i
                .test(error instanceof Error ? error.message : String(error ?? ''));
        // Like generateInFlow: tolerate page reloads while Flow finishes signing in.
        const poll = async (action: string, args: Record<string, unknown>, timeoutMs: number, timeoutMessage: string) => {
            const deadline = Date.now() + timeoutMs;
            for (;;) {
                check();
                if (Date.now() >= deadline) throw new Error(timeoutMessage);
                let reply: Record<string, unknown>;
                try { reply = await call(action, args); } catch (error) {
                    if (!isTransient(error)) throw error;
                    await waitBrowser(300);
                    continue;
                }
                if (reply.waiting !== true) return reply;
                if (action === 'begin' && (reply.stage === 'auth-interactive' || reply.stage === 'flow-signin'))
                    throw new Error('Flow 登录已失效，请在内置浏览器重新登录 Google 账号后重试。');
                await waitBrowser(action === 'call' ? 800 : 300);
            }
        };

        await poll('begin', {}, 60_000, 'Flow 项目加载超时，请在内置浏览器检查登录状态。');
        begun = true;
        progress(10, `正在打开 Flow ${toolName} 工具`);
        await poll('open', {}, 60_000, `Flow ${toolName} 工具加载超时。`);
        const request = async (key: string, type: string, payload: Record<string, unknown>, timeoutMs: number, useUpload = false) =>
            poll('call', { key, type, payload, useUpload }, timeoutMs, 'Flow 拆图超时，请稍后重试。');

        const collection = (await request('collection', 'FLOW_COLLECTION_GET_OR_CREATE', { title: toolName }, 60_000))
            .payload as { collectionId?: string } | undefined;
        const collectionId = collection?.collectionId?.trim() || undefined;

        progress(18, '正在上传原图到 Flow');
        const base64 = await blobToBase64(image);
        for (let start = 0; start < base64.length; start += UPLOAD_CHUNK) {
            check();
            await call('chunk', { data: base64.slice(start, start + UPLOAD_CHUNK) });
        }
        const mime = /^image\/(png|jpeg|webp)$/.test(image.type) ? image.type : 'image/png';
        const uploaded = (await request('upload', 'FLOW_UPLOAD', {
            mimeType: mime, name: `Atelier-${job.slice(0, 8)}.${mime.split('/')[1].replace('jpeg', 'jpg')}`,
            collectionId, isHidden: true,
        }, 3 * 60_000, true)).payload as { id?: string; mediaId?: string } | undefined;
        const mediaId = uploaded?.mediaId || uploaded?.id;
        if (!mediaId) throw new Error('Flow 未返回上传后的图片。');

        progress(30, 'Flow 正在拆分图层（约 40 秒）');
        const decomposed = (await request('decompose', 'FLOW_DECOMPOSE_IMAGE_LAYERS', {
            mediaId, collectionId, ...(prompt?.trim() ? { prompt: prompt.trim() } : {}),
        }, 10 * 60_000)).payload as { layers?: { mediaId?: string }[] } | undefined;
        const layerIds = (decomposed?.layers || []).map(layer => layer.mediaId).filter((id): id is string => !!id);
        if (!layerIds.length) throw new Error('Flow 未拆出图层，请换一张图重试。');

        const blobs: Blob[] = [];
        for (const [index, id] of layerIds.entries()) {
            progress(80 + Math.round((index / layerIds.length) * 18), `正在取回第 ${index + 1}/${layerIds.length} 层`);
            const key = 'layer-' + index;
            const meta = await request(key, 'FLOW_MEDIA_GET_BASE64', { mediaId: id }, 3 * 60_000);
            const size = Number(meta.size);
            if (!Number.isFinite(size) || size <= 0) throw new Error('Flow 图层数据为空。');
            const parts: string[] = [];
            for (let offset = 0; offset < size; offset += READ_CHUNK) {
                check();
                const { data } = await call('read', { key, offset });
                if (typeof data !== 'string' || data.length !== Math.min(READ_CHUNK, size - offset))
                    throw new Error('Flow 图层传输不完整，请重试。');
                parts.push(data);
            }
            blobs.push(base64ToBlob(parts.join(''), typeof meta.mime === 'string' ? meta.mime : 'image/png'));
        }
        progress(100, '图层拆分完成');
        return blobs;
    } finally {
        if (begun) { try { await bridge.evaluate(tabId, `(${page})(${JSON.stringify({ job, project, action: 'end' })})`); } catch { /* Tab gone. */ } }
        if (created) { try { await bridge.destroy(tabId); } catch (error) { console.warn('Flow 拆图标签关闭失败', error); } }
    }
}
