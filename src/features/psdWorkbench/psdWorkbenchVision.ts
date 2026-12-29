import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { readFileAsDataUrl } from '../../utils/tauriBinaryIpc';
import { requestCanvasAccountVision } from '../../utils/toolVisionModels';
import { loadChatApiProtocol } from '../../utils/webSearchChat';
import { psdCall, type PsdDocument, type WorkLayer } from './psdWorkbench';

export interface PsdRefImage {
    id: string;
    name: string;
    dataUrl: string;
}

export interface PsdChatMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    suggestedPrompt?: string;
    timestamp: number;
}

/** 读取并压缩用户上传的参考图（最大边 1024px），用于 AI 看图写词与生图参考。 */
export async function readPsdReferenceFile(file: File): Promise<PsdRefImage> {
    const bitmap = await createImageBitmap(file);
    try {
        const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法读取参考图。');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/png');
        canvas.width = canvas.height = 1;
        return { id: crypto.randomUUID(), name: file.name || '参考图', dataUrl };
    } finally {
        bitmap.close();
    }
}

/** 从 AI 回复中提取可直接填入「修改描述」的提示词。 */
export function extractSuggestedPrompt(raw: string): string {
    const text = raw.trim();
    if (!text) return '';

    const tagMatch = /<prompt>([\s\S]*?)<\/prompt>/i.exec(text);
    if (tagMatch?.[1]?.trim()) return tagMatch[1].trim();

    const fenceMatch = /```(?:prompt|text)?\s*\n([\s\S]*?)```/i.exec(text);
    if (fenceMatch?.[1]?.trim()) return fenceMatch[1].trim();

    const jsonMatch = /```json\s*\n([\s\S]*?)```/i.exec(text);
    if (jsonMatch?.[1]) {
        try {
            const parsed = JSON.parse(jsonMatch[1]) as { prompt?: string };
            if (typeof parsed.prompt === 'string' && parsed.prompt.trim()) return parsed.prompt.trim();
        } catch {
            // Fall through to plain-text heuristics
        }
    }

    const cnLabelMatch = /(?:修改提示词|生图提示词|推荐提示词|提示词)[：:]\s*([^\n]+(?:\n(?!\n)[^\n]+)*)/.exec(text);
    if (cnLabelMatch?.[1]?.trim()) return cnLabelMatch[1].trim();

    return '';
}

function buildPsdVisionPrompt(options: {
    mode: 'rewrite' | 'chat';
    layer?: WorkLayer;
    currentPrompt: string;
    userMessage: string;
    hasLayerImage: boolean;
    hasFullImage: boolean;
    refCount: number;
    history: PsdChatMessage[];
}): string {
    const { mode, layer, currentPrompt, userMessage, hasLayerImage, hasFullImage, refCount, history } = options;
    const imageOrder: string[] = [];
    if (hasLayerImage) imageOrder.push(`图${imageOrder.length + 1}：当前选中的目标图层「${layer?.name || '图层'}」单独切片`);
    if (hasFullImage) imageOrder.push(`图${imageOrder.length + 1}：整张 PSD 原稿画面（用于统一画风、配色、光源和质感）`);
    for (let i = 0; i < refCount; i++) {
        imageOrder.push(`图${imageOrder.length + 1}：用户上传的参考图 @${i + 1}`);
    }

    const layerDesc = layer
        ? `当前选中图层：「${layer.name}」（类型：${layer.type === 'text' ? '文字' : '图片'}${layer.bbox ? `，尺寸 ${Math.round(layer.bbox[2] - layer.bbox[0])}×${Math.round(layer.bbox[3] - layer.bbox[1])}px` : ''}）。`
        : '当前尚未选中具体图层。';

    const historyBlock =
        mode === 'chat' && history.length > 0
            ? '\n历史对话：\n' +
              history
                  .slice(-6)
                  .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content}`)
                  .join('\n')
            : '';

    if (mode === 'rewrite') {
        return [
            '你是资深游戏 UI / 美术提示词专家。请根据附带图片和用户想法，为「单图层内容替换生图」撰写一段精准、可直接用于改图模型的中文描述词。',
            layerDesc,
            imageOrder.length ? `附带图片说明：\n${imageOrder.join('\n')}` : '',
            currentPrompt.trim() ? `用户当前草稿：${currentPrompt.trim()}` : '',
            userMessage ? `具体要求：${userMessage}` : '',
            '输出要求：',
            '1. 重点描述新素材的主体造型、核心元素、材质细节、配色与光影，与原稿整体画风和谐统一；',
            refCount > 0 ? `2. 如果参考了用户上传的参考图，可在描述中自然引用 @1${refCount > 1 ? `～@${refCount}` : ''} 的造型/材质/配色特征；` : '2. 保持原图层的构图占比、朝向与干净透明背景，不画多余边框和其他界面控件；',
            '3. 只输出最终中文提示词本身（1～3 句话，80～220 字），不要解释、不要前缀标题、不要 Markdown 代码块。',
        ]
            .filter(Boolean)
            .join('\n');
    }

    return [
        '你是 PSD 图层工坊的 AI 美术助手，帮助用户分析原稿画风、结合参考图构思单图层修改方案并写出高质量生图提示词。',
        layerDesc,
        imageOrder.length ? `附带图片说明：\n${imageOrder.join('\n')}` : '',
        currentPrompt.trim() ? `当前输入框中的修改描述：${currentPrompt.trim()}` : '',
        historyBlock,
        `\n用户消息：${userMessage}`,
        '\n回复要求：回答简明清晰；当你给出可以直接用于生成该图层的提示词时，请务必用 <prompt>提示词内容</prompt> 标签包裹，方便用户一键填入输入框。',
    ]
        .filter(Boolean)
        .join('\n');
}

/** 调用看图 LLM 为 PSD 单图层分析风格、结合参考图撰写或微调生图提示词。 */
export async function runPsdLayerVisionChat(options: {
    owner: string;
    doc: PsdDocument;
    layer?: WorkLayer;
    config: ApiConfig;
    chatGroup: string;
    mode: 'rewrite' | 'chat';
    userMessage: string;
    currentPrompt: string;
    attachPsdContext: boolean;
    userRefs: PsdRefImage[];
    history: PsdChatMessage[];
    signal: AbortSignal;
    onDelta?: (text: string) => void;
}): Promise<{ text: string; suggestedPrompt: string }> {
    const {
        owner,
        doc,
        layer,
        config,
        chatGroup,
        mode,
        userMessage,
        currentPrompt,
        attachPsdContext,
        userRefs,
        history,
        signal,
        onDelta,
    } = options;

    let layerDataUrl = '';
    let fullDataUrl = '';
    if (attachPsdContext) {
        const tasks: Promise<void>[] = [];
        if (layer && layer.type !== 'text' && layer.editable) {
            tasks.push(
                psdCall<string>(owner, 'reference', { id: doc.id, layerId: layer.src })
                    .then((path) => readFileAsDataUrl(path))
                    .then((url) => {
                        layerDataUrl = url;
                    })
                    .catch(() => {
                        // Fallback gracefully if isolated layer snapshot is unavailable
                    }),
            );
        }
        tasks.push(
            readFileAsDataUrl(doc.dir + '/original.png')
                .then((url) => {
                    fullDataUrl = url;
                })
                .catch(() => {}),
        );
        await Promise.all(tasks);
    }

    signal.throwIfAborted();

    const images = [
        ...(layerDataUrl ? [layerDataUrl] : []),
        ...(fullDataUrl ? [fullDataUrl] : []),
        ...userRefs.map((ref) => ref.dataUrl),
    ];

    const fullPrompt = buildPsdVisionPrompt({
        mode,
        layer,
        currentPrompt,
        userMessage,
        hasLayerImage: !!layerDataUrl,
        hasFullImage: !!fullDataUrl,
        refCount: userRefs.length,
        history,
    });

    // 1. 优先尝试桌面内置看图账号通道（Antigravity / Gemini Web）
    const accountReply = await requestCanvasAccountVision(config, fullPrompt, images, signal, onDelta);
    if (accountReply !== null) {
        signal.throwIfAborted();
        const cleaned = accountReply.trim();
        return {
            text: cleaned,
            suggestedPrompt: mode === 'rewrite' ? extractSuggestedPrompt(cleaned) || cleaned : extractSuggestedPrompt(cleaned),
        };
    }

    // 2. 回退到用户配置的 OpenAI / Responses 对话看图接口
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(config.id);
    const apiKey = resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), config.savedApiKeyId, {
        platformGroup: chatGroup,
        modelId: config.id,
        modelName: config.modelName,
        baseUrl,
        modelSavedApiKeyId: config.savedApiKeyId,
    });
    if (!baseUrl || (!apiKey && !config.localNoAuth)) {
        throw new Error('请先在设置中配置可用的对话 / 看图模型 API Key。');
    }

    const apiProtocol = config.chatProtocol || loadChatApiProtocol();
    const content =
        images.length > 0
            ? [
                  { type: 'text' as const, text: fullPrompt },
                  ...images.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
              ]
            : fullPrompt;

    const response = await postAgentChatRequest({
        format: 'openai',
        apiProtocol,
        baseUrl,
        apiKey,
        modelId: config.id,
        modelName: config.modelName || config.id,
        stream: true,
        maxTokens: 2048,
        temperature: mode === 'rewrite' ? 0.35 : 0.45,
        signal,
        messages: [{ role: 'user', content }],
    });
    if (!response.ok) {
        throw new Error(`AI 帮写请求失败（HTTP ${response.status}），请检查所选看图对话模型配置。`);
    }

    let accumulated = '';
    const text = await readAgentChatStream({
        response,
        format: apiProtocol === 'responses' && !config.nativeChat ? 'openai-responses' : 'openai',
        onDelta: (delta) => {
            accumulated += delta;
            onDelta?.(accumulated);
        },
    });
    signal.throwIfAborted();
    const finalText = (text || accumulated).trim();
    return {
        text: finalText,
        suggestedPrompt: mode === 'rewrite' ? extractSuggestedPrompt(finalText) || finalText : extractSuggestedPrompt(finalText),
    };
}
