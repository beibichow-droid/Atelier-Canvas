import { antigravityVariant } from '../config/antigravityModels';
import { blobToVideoDataUrl, CHAT_API_IMAGE_COMPRESS_DEFAULTS, resolveAgentImageUrlForApi, urlToVideoBlob } from '../utils/agentAliyunOssMedia';
import { extractCodexVideoFrames } from '../utils/codexVideoFrames';
import { isOssListCoverObjectUrl, isOssPublicHttpUrl, recoverPlayableVideoUrlFromOssProcess, resolveGlobalOssThumbnailToOriginalUrl } from '../utils/globalOssMaterial';
import { invokeCodexChat } from '../utils/codexChat';
import { isTauriEnvironment } from '../utils/tauriProxy';
import type { AgentToolStreamDelta, AgentToolStreamToolCall } from '../utils/chatCompletionStream';

function requireDesktop() {
    if (!isTauriEnvironment()) throw new Error('请在画布桌面端连接本机 Antigravity CLI。');
}

function isModelList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(model => typeof model === 'string');
}

export async function detectAntigravityModels(signal?: AbortSignal): Promise<string[]> {
    requireDesktop();
    const result = await invokeCodexChat<{ models: string[] }>({ provider: 'antigravity', action: 'models' }, undefined, signal);
    if (!isModelList(result.models)) {
        throw new Error('请更新画布桌面连接器后再检测 Antigravity 账号。');
    }
    return result.models;
}

const catalogKey = 'qiaodoumayi_antigravity_model_catalog';
type Catalog = { models: string[] | null; status: 'idle' | 'checking' | 'ready' | 'error'; error?: string };
let catalog: Catalog;
const catalogListeners = new Set<() => void>();

export function getAntigravityCatalog(): Catalog {
    if (!catalog) {
        let saved: unknown;
        try { if (isTauriEnvironment()) saved = JSON.parse(localStorage.getItem(catalogKey) || 'null'); } catch { /* cache is optional */ }
        catalog = { models: isModelList(saved) ? saved : null, status: 'idle' };
    }
    return catalog;
}

export function subscribeAntigravityCatalog(listener: () => void) {
    catalogListeners.add(listener);
    return () => { catalogListeners.delete(listener); };
}

function updateCatalog(next: Catalog) {
    catalog = next;
    catalogListeners.forEach(listener => listener());
}

export async function refreshAntigravityCatalog(force = false) {
    const previous = getAntigravityCatalog();
    if (previous.status === 'checking' || (!force && previous.status !== 'idle')) return;
    updateCatalog({ models: previous.models, status: 'checking' });
    try {
        const models = await detectAntigravityModels();
        try { localStorage.setItem(catalogKey, JSON.stringify(models)); } catch { /* keep the in-memory list */ }
        updateCatalog({ models, status: 'ready' });
    } catch (reason) {
        updateCatalog({ models: previous.models, status: 'error', error: reason instanceof Error ? reason.message : String(reason) });
    }
}

type Reference = { type: 'image' | 'video' | 'audio'; url: string; assetId?: string };
type ReferenceMode = 'visual' | 'link-only' | 'original';
type Content = { type: 'text'; text: string } | { type: 'image' | 'video'; mimeType: string; data: string };

export function antigravityReferenceModeFromSettings(value: unknown): ReferenceMode {
    if (value === 'url' || value === 'original') return 'original';
    return value === 'link-only' ? 'link-only' : 'visual';
}

function externalMediaUrl(source: string) {
    if (!/^https?:\/\//i.test(source)) return '';
    let url: URL;
    try { url = new URL(source); } catch { return ''; }
    const host = url.hostname.replace(/\.$/, '');
    if (url.username || url.password ||
        /(?:^|\.)(?:localhost|local|internal)$/.test(host) ||
        /^(?:0\.|10\.|127\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(host) ||
        (host.startsWith('[') ? !/^\[[23]/.test(host) : !host.includes('.'))) return '';
    return source;
}

function originalMediaLink(source: string, type: Reference['type']) {
    let url = externalMediaUrl(source.trim());
    if (url && isOssPublicHttpUrl(url) && isOssListCoverObjectUrl(url)) {
        url = externalMediaUrl(resolveGlobalOssThumbnailToOriginalUrl(url) || '');
    }
    if (!url || type !== 'video') return url;
    if (/\.(?:jpe?g|png|webp|avif|gif)$/i.test(new URL(url).pathname)) return '';
    return recoverPlayableVideoUrlFromOssProcess(url);
}

async function originalReferenceUrl(item: Reference) {
    const url = originalMediaLink(item.url, item.type);
    if (url || !item.assetId) return url;
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.ensureManifestLoaded();
    return originalMediaLink(localCacheManager.getManifest()?.assets[item.assetId]?.remoteUrl || '', item.type);
}

function imageBlock(url: string): Content {
    const comma = url.indexOf(',');
    const mime = /^data:(image\/[\w.+-]+);base64$/i.exec(url.slice(0, comma));
    if (comma < 0 || !mime || comma === url.length - 1) throw new Error('无法读取 Antigravity 参考图，请重新连接原图。');
    return { type: 'image', mimeType: mime[1], data: url.slice(comma + 1) };
}

async function antigravityMedia(modelName: string, references: readonly Reference[], signal: AbortSignal, mode: ReferenceMode = 'visual') {
    if (references.length && modelName.startsWith('gpt-oss-120b-')) {
        throw new Error('GPT-OSS 120B 仅支持文字，请选择支持图片和视频画面的模型，例如 Gemini 3.8 Flash。');
    }
    const media: Content[] = [];
    for (const [index, item] of references.entries()) {
        signal.throwIfAborted();
        if (!item.url && !item.assetId) throw new Error(`参考素材 ${index + 1} 尚未就绪，请重新加载。`);
        if (item.type === 'audio') throw new Error('Antigravity 支持图片和视频画面，暂不支持音频输入。');
        const originalUrl = mode !== 'visual' ? await originalReferenceUrl(item) : '';
        if (originalUrl) media.push({ type: 'text', text: `参考 ${index + 1}（${item.type === 'video' ? '视频' : '图片'}原链接）：${originalUrl}` });
        if (mode === 'link-only') {
            if (!originalUrl) throw new Error(`参考 ${index + 1} 没有可发送的公网原链接。请选择「发送附件」或「发送画面」。`);
            continue;
        }
        const source = originalUrl || item.url || 'local-asset://' + item.assetId;
        if (item.type === 'image') {
            const url = await resolveAgentImageUrlForApi(source, {
                ...CHAT_API_IMAGE_COMPRESS_DEFAULTS, assetId: item.assetId, purpose: 'chat', useOss: false, imageAsBase64: true,
            });
            media.push({ type: 'text', text: `参考 ${index + 1}（图片）` }, imageBlock(url));
        } else {
            const blob = await urlToVideoBlob(source, item.assetId);
            signal.throwIfAborted();
            if (mode === 'original') {
                if (!blob.size || !blob.type.startsWith('video/')) throw new Error(`参考 ${index + 1} 未能读取为视频，请检查素材或链接。`);
                const encoded = await blobToVideoDataUrl(blob);
                media.push({ type: 'text', text: `参考 ${index + 1}（完整视频附件）` },
                    { type: 'video', mimeType: blob.type.split(';')[0], data: encoded.slice(encoded.indexOf(',') + 1) });
                continue;
            }
            const frames = await extractCodexVideoFrames(blob, signal);
            media.push({ type: 'text', text: `参考 ${index + 1}（视频）：以下是按时间抽取的 ${frames.length} 帧画面，不含音轨。` });
            for (const frame of frames) media.push({ type: 'text', text: `${frame.time.toFixed(2)} 秒` }, imageBlock(frame.url));
        }
    }
    signal.throwIfAborted();
    return media;
}

export async function generateAntigravityText(id: string, prompt: string, signal: AbortSignal, onText: (text: string) => void, references: readonly Reference[] = [], mode: ReferenceMode = 'visual') {
    requireDesktop();
    const model = antigravityVariant(id)?.config;
    if (!model) throw new Error('请选择 Antigravity 渠道中的模型。');
    const media = await antigravityMedia(model.modelName, references, signal, mode);
    if (mode === 'link-only' && media.length) {
        prompt = '以下参考仅提供链接。请只描述实际读取到的画面或声音；无法访问时明确说明，勿根据文件名推测。\n\n' + prompt;
    } else if (media.some(block => block.type === 'video')) {
        prompt = '请阅读随请求提供的完整视频附件。可用 read_file 打开当前工作目录中的对应视频文件。请依据实际读取的内容回答，无法读取的部分请明确说明。\n\n' + prompt;
    }
    let text = '';
    const result = await invokeCodexChat<{ text: string }>({
        provider: 'antigravity', action: 'chat', model: model.modelName, media,
        prompt: '你是画布中的文本助手，不要调用任何工具、脚本或文件操作，直接根据提供的图片与要求输出最终纯文本结果。默认使用中文。\n\n' + prompt,
    }, event => {
        if (event.type === 'text' && event.delta) { text += event.delta; onText(text); }
    }, signal);
    if (result.text && result.text !== text) onText(result.text);
    return result.text;
}

export async function completeAntigravityHarnessTurn(args: {
    modelName: string;
    messages: { role: string; content: string | null | { type: string; text?: string; image_url?: { url: string }; video_url?: { url: string } }[] }[];
    signal?: AbortSignal; toolChoice?: unknown;
    tools: { function: { name: string; description: string; parameters: Record<string, unknown> } }[];
    onStreamDelta?: (delta: AgentToolStreamDelta) => void;
}) {
    requireDesktop();
    const model = antigravityVariant(args.modelName)?.config;
    if (!model) throw new Error('请选择 Antigravity 渠道中的模型。');
    const references: Reference[] = [];
    const history = args.messages.map(message => {
        if (!Array.isArray(message.content)) return message;
        const content = message.content.map(part => {
            if (part.type === 'text') return part;
            const url = part.type === 'video_url' ? part.video_url?.url : part.image_url?.url;
            if (!url) throw new Error('Antigravity 支持文字、图片和视频画面，请检查附件。');
            const video = part.type === 'video_url' || /^(?:data:video\/)|\.(?:mp4|webm|mov|m4v)(?:[?#]|$)/i.test(url);
            references.push({ type: video ? 'video' : 'image', url });
            return { type: 'text', text: `【参考素材 ${references.length}】` };
        });
        return { ...message, content };
    });
    const signal = args.signal ?? new AbortController().signal;
    const media = await antigravityMedia(model.modelName, references, signal);
    const tools = args.toolChoice === 'none' ? [] : args.tools.map(({ function: tool }) => ({ name: tool.name, description: tool.description, inputSchema: tool.parameters }));
    const prompt = [
        tools.length ? '你是 Atelier Harness。下方是按角色排列的对话历史，请继续最后一轮。需要操作工作区时，调用本轮 Atelier MCP 提供的工具，画布执行并在下一轮传回真实结果。'
            : '请根据下方按角色排列的对话历史和系统要求，回复最后一轮用户消息。',
        args.toolChoice === 'required' ? '本轮必须调用所提供的工具。' : '',
        JSON.stringify(history),
    ].filter(Boolean).join('\n\n');
    let text = '';
    const result = await invokeCodexChat<{ text: string; toolCalls?: AgentToolStreamToolCall[] }>({
        provider: 'antigravity', action: 'agent', model: model.modelName, prompt, media, tools,
    }, event => {
        if (!event.delta) return;
        if (event.type === 'text') {
            text += event.delta;
            args.onStreamDelta?.({ content: text, reasoning: '', toolCallCount: 0 });
        } else if (event.type === 'reasoning') {
            args.onStreamDelta?.({ content: text, reasoning: event.delta, reasoningMode: 'delta', toolCallCount: 0 });
        }
    }, signal);
    const toolCalls = result.toolCalls ?? [];
    args.onStreamDelta?.({ content: result.text, reasoning: '', toolCallCount: toolCalls.length, toolCalls });
    return { message: { role: 'assistant', content: result.text, tool_calls: toolCalls } };
}
