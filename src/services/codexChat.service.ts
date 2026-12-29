import type { ChatFile, ChatMessage } from '../types';
import { codexHistoryHash, invokeCodexChat, loadCodexChatCatalog, resolveCodexCheckpoint, CODEX_CHAT_PREFIX, type CodexChatUsage } from '../utils/codexChat';
import { cacheChatMediaBlobPreviewLocally, cacheChatMediaFileLocally, fetchMediaUrlAsBlobForChat, resolveChatFileMediaSource, pickTrustedChatPublicUrl, toChatFileStoredWithResolvedUrl } from '../utils/chatLocalMedia';
import { readFileAsDataUrl } from '../utils/tauriBinaryIpc';
import { composeChatApiMessageContent } from '../utils/chatMessageQuote';
import { extractCodexVideoFrames } from '../utils/codexVideoFrames';
import type { ReasoningEffort } from '../utils/reasoningEffort';

type Input = { type: 'text'; text: string } | { type: 'image'; url: string } | { type: 'localImage'; path: string };

export async function videoInputs(file: ChatFile, index: number, signal?: AbortSignal): Promise<Input[]> {
    const assetId = await cacheChatMediaFileLocally(file, index) || await cacheChatMediaBlobPreviewLocally(file, index);
    if (assetId) file._assetId = assetId;
    const source = await resolveChatFileMediaSource(file) || file.url || file._ossRemoteUrl || '';
    if (!source) throw new Error(`无法读取视频原片：${file.name}`);
    const blob = await fetchMediaUrlAsBlobForChat(source);
    signal?.throwIfAborted();
    if (blob.size > 50 * 1024 * 1024) throw new Error(`视频 ${file.name} 超过 50MB，请先压缩或裁剪`);
    if (blob.type.startsWith('image/')) throw new Error(`视频 ${file.name} 只剩封面图，请重新添加原片`);
    const video = blob.type.startsWith('video/') ? blob : new Blob([blob], { type: /\.webm$/i.test(file.name) ? 'video/webm' : 'video/mp4' });
    const frames = await extractCodexVideoFrames(video, signal);
    return [
        { type: 'text', text: `【视频 ${file.name}：以下是 ${frames.length} 张按时间抽取的画面帧；不含声音，未抽到的画面不能确定】` },
        ...frames.flatMap(({ time, url }): Input[] => [
            { type: 'text', text: `【${time.toFixed(1)} 秒】` },
            { type: 'image', url },
        ]),
    ];
}

export async function fileInput(file: ChatFile, index: number): Promise<Input> {
    const image = file.isImage || file.type.startsWith('image/');
    if (!image && (file.isVideo || file.isAudio || file.isPDF || file.type.startsWith('video/') || file.type.startsWith('audio/'))) {
        throw new Error(`Codex 对话暂不支持此附件：${file.name}，请使用图片或文字文件`);
    }
    const assetId = await cacheChatMediaFileLocally(file, index) || await cacheChatMediaBlobPreviewLocally(file, index);
    if (assetId) file._assetId = assetId;
    const source = (image ? pickTrustedChatPublicUrl(file) : '') || await resolveChatFileMediaSource(file) || file.preview || '';
    if (!source) throw new Error(`无法读取附件：${file.name}`);
    if (!image) return { type: 'text', text: `附件 ${file.name}：\n${source}` };
    if (/^[a-z]:[\\/]/i.test(source)) return { type: 'localImage', path: source };
    if (source.startsWith('file://')) return { type: 'image', url: await readFileAsDataUrl(decodeURIComponent(new URL(source).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) };
    if (/^(https?:|data:)/.test(source) && !source.includes('asset.localhost')) return { type: 'image', url: source };
    const blob = await (await fetch(source)).blob();
    const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob);
    });
    return { type: 'image', url };
}

export async function runCodexConversation(options: {
    messages: ChatMessage[]; modelId: string; effort: ReasoningEffort; instructions: string; webSearch: boolean;
    placeholder: ChatMessage; signal: AbortSignal; onUpdate: (message: ChatMessage) => void;
    onFiles: (messageId: string, files: ChatFile[]) => void;
}): Promise<ChatMessage> {
    const { messages, signal } = options;
    const modelName = options.modelId.slice(CODEX_CHAT_PREFIX.length);
    const catalog = await loadCodexChatCatalog();
    const model = catalog.models.find((m) => m.model === modelName);
    if (!model) throw new Error('当前 Codex 不提供所选模型，请更新 Codex 并重新打开 Chat');
    const checkpoint = await resolveCodexCheckpoint(messages.slice(0, -1));
    const input: Input[] = [];
    const toSend = checkpoint ? messages.slice(-1) : messages;
    for (const message of toSend) {
        signal.throwIfAborted();
        if (message.role === 'assistant') {
            input.push({ type: 'text', text: `【历史助手回复】\n${message.content}` });
            continue;
        }
        input.push({ type: 'text', text: `${checkpoint ? '' : '【用户消息】\n'}${composeChatApiMessageContent(message.content, message.quotedFrom)}` });
        const files = (message.files || []).map((f) => ({ ...f }));
        for (let i = 0; i < files.length; i++) {
            const visual = files[i].isImage || files[i].type.startsWith('image/') || files[i].isVideo || files[i].type.startsWith('video/');
            if (visual && model.inputModalities && !model.inputModalities.includes('image')) {
                throw new Error('所选 Codex 模型只支持文字，请切换支持图片的模型');
            }
            if (files[i].isVideo || files[i].type.startsWith('video/')) input.push(...await videoInputs(files[i], i, signal));
            else input.push(await fileInput(files[i], i));
            if (files[i]._assetId && visual) {
                files[i] = toChatFileStoredWithResolvedUrl(files[i], '', files[i]._assetId);
            }
        }
        if (files.length) { message.files = files; options.onFiles(message.id, files); }
    }
    signal.throwIfAborted();
    let live = { ...options.placeholder };
    const parts = new Map<string, string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => { timer = undefined; options.onUpdate(live); };
    try {
        const result = await invokeCodexChat<{ threadId: string; turnId: string; text: string; reasoning: string; usage?: CodexChatUsage }>({
            action: 'chat', model: modelName, effort: options.effort, instructions: options.instructions,
            webSearch: options.webSearch, threadId: checkpoint?.threadId, turnId: checkpoint?.turnId, input,
        }, (event) => {
            if (event.type === 'text') parts.set(event.itemId!, (parts.get(event.itemId!) || '') + (event.delta || ''));
            if (event.type === 'message') parts.set(event.itemId!, event.text || '');
            live = { ...live, content: [...parts.values()].join('\n\n'),
                agentReasoning: event.type === 'reasoning' ? (live.agentReasoning || '') + event.delta : live.agentReasoning,
                codexUsage: event.usage || live.codexUsage };
            if (!timer) timer = setTimeout(flush, 80);
        }, signal);
        live = { ...live, content: result.text, agentReasoning: result.reasoning || undefined, codexUsage: result.usage,
            agentStatus: 'done', agentEndedAt: Date.now(), agentMindCollapsed: true };
        if (!live.content.trim()) throw new Error('Codex 未返回有效内容');
        live.codexChat = { threadId: result.threadId, turnId: result.turnId, historyHash: await codexHistoryHash([...messages, live]) };
        return live;
    } finally { clearTimeout(timer); if (signal.aborted) options.onUpdate(live); }
}
