import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { getRunwareModel } from '../../config/runwareModels';
import { buildRunwareAudioTask, runRunwareAudioTask } from '../../utils/runwareAudio';
import { createHistoryTimeFields } from '../../utils/historySort';
import { buildGenMusicAudioStripSuccessUpdate, buildGenSpeechAudioStripSuccessUpdate, isInputImageAudioNode } from '../../utils/inputImageAudioStrip';
import { buildGenNodeRegenerateClearPatch, genNodeHasDisplayContent } from '../../utils/compactGenVersions';
import { setGenerationNodeVisual } from '../../app/generation/generationCanvasEffects';
import { downloadUrlToLocal } from '../../utils/helpers';
import { SPEECH_AUDIO_CACHE_SUBDIR } from '../../utils/speechAudioStorage';
import { tUi } from '../../i18n/uiLanguage';

/** Runware 语音 / 音乐：与 RunningHub 音频相同的节点、历史与本地缓存写法。 */
export async function generateRunwareAudio(input: {
    node: CanvasNode; text: string; apiKey: string; baseUrl: string;
    nodes: CanvasNode[]; connections: Connection[];
    getLiveNode: () => CanvasNode | undefined;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    generateId: () => string;
    send: (url: string, init: RequestInit) => Promise<Response>;
    toRemoteAudioUrl: (url: string) => Promise<string>;
}): Promise<void> {
    const { node, text, updateNode, setHistory } = input;
    const modelId = String(node.settings?.model || '').trim();
    const model = getRunwareModel(modelId);
    const isMusic = model?.type === 'Music';
    const fail = (message: string) => {
        setGenerationNodeVisual(updateNode, node.id, false);
        updateNode(node.id, { isGenerating: false, settings: { isGenerating: false } });
        alert(tUi(message));
    };
    if (!model || (model.type !== 'Music' && model.type !== 'Speech')) return fail('未知的 Runware 音频模型');
    if (!input.apiKey) return fail('请先配置 Runware API Key，或在发送平台选择 Soon 并配置 runware 分组');

    const audioRefs: string[] = [];
    for (const conn of input.connections) {
        if (conn.to !== node.id || (conn.inputType && conn.inputType !== 'default')) continue;
        const source = input.nodes.find((n) => n.id === conn.from);
        if (!source || !(source.type === 'gen-music' || source.type === 'gen-speech' || (source.type === 'input-image' && isInputImageAudioNode(source)))) continue;
        const audio = String(source.settings?.audioUrl || '').trim() || (typeof source.content === 'string' ? source.content.trim() : '');
        if (audio) audioRefs.push(audio);
    }

    const settings = node.settings || {};
    const instrumental = isMusic && Boolean(settings.isInstrumental);
    const lyrics = isMusic && !instrumental && String(settings.mode || '') === 'custom' ? String(settings.lyrics || '') : '';
    let task: Record<string, unknown>;
    try {
        task = buildRunwareAudioTask({ modelName: model.air, text, voice: settings.voiceId as string | undefined,
            style: settings.runwareSpeechStyle as string | undefined, lyrics, instrumental,
            // 先用占位地址校验参数，避免为一个注定失败的请求上传素材。
            refAudios: audioRefs.map(() => 'https://example.invalid/reference.mp3') });
    } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
    }

    const clearPatch = genNodeHasDisplayContent(node) ? buildGenNodeRegenerateClearPatch(node) : null;
    updateNode(node.id, {
        ...(clearPatch ? { content: clearPatch.content, errorMsg: clearPatch.errorMsg } : {}),
        isGenerating: true, errorMsg: undefined,
        settings: { ...((clearPatch?.settings ?? node.settings) as Record<string, unknown>), isGenerating: true, progress: 0, error: null,
            progressMessage: '正在提交 Runware 任务' },
    });
    const historyItem: HistoryItem = {
        id: (node.settings?.harnessImageHistoryId as string | undefined) || input.generateId(), type: 'audio', url: '', prompt: text,
        ...createHistoryTimeFields(), status: 'generating', progress: 5, modelName: `${model.label} · Runware`, sourceNodeId: node.id,
    };
    setHistory((prev) => [historyItem, ...prev]);
    const liveSettings = () => input.getLiveNode()?.settings || node.settings;
    try {
        if (audioRefs.length) {
            const urls = await Promise.all(audioRefs.map(input.toRemoteAudioUrl));
            const inputs = task.inputs as Record<string, unknown>;
            const field = Object.keys(inputs)[0];
            inputs[field] = Array.isArray(inputs[field]) ? urls : urls[0];
        }
        const result = await runRunwareAudioTask({ baseUrl: input.baseUrl, apiKey: input.apiKey, task, send: input.send,
            onQueued: (taskId) => {
                updateNode(node.id, { settings: { ...liveSettings(), runwareTaskId: taskId, progressMessage: '已提交 Runware，正在查询任务' } });
                setHistory((prev) => prev.map((h) => h.id === historyItem.id ? { ...h, remoteTaskId: taskId } : h));
            },
            onProgress: (progress) => updateNode(node.id, { settings: { ...liveSettings(), progress } }),
        });
        const audioUrl = result.audioUrl;
        const audioAssetId = `${isMusic ? 'music' : 'speech'}_${historyItem.id}`;
        const latestNode = input.getLiveNode() ?? node;
        const success = { isGenerating: false as const, errorMsg: undefined, content: audioUrl, prompt: text,
            settings: { ...(latestNode.settings ?? {}), audioUrl, isGenerating: false, progress: 100, progressMessage: undefined } };
        updateNode(latestNode.id, isMusic ? buildGenMusicAudioStripSuccessUpdate(latestNode, success) : buildGenSpeechAudioStripSuccessUpdate(latestNode, success));
        setHistory((prev) => prev.map((h) => h.id === historyItem.id
            ? { ...h, status: 'completed', url: audioUrl, audioUrl, progress: 100, _audioAssetId: audioAssetId, _assetId: audioAssetId } : h));
        if (/^https?:\/\//i.test(audioUrl)) {
            const extension = audioUrl.match(/\.(mp3|wav|m4a|ogg|flac|aac)(?:[?#]|$)/i)?.[1] || 'mp3';
            downloadUrlToLocal(audioUrl, audioAssetId, `${audioAssetId}.${extension}`, SPEECH_AUDIO_CACHE_SUBDIR).catch(() => {});
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Runware 音频生成失败';
        console.error('[Runware Audio] Error:', error);
        setGenerationNodeVisual(updateNode, node.id, false);
        updateNode(node.id, { isGenerating: false, errorMsg: message, settings: { ...liveSettings(), isGenerating: false, progressMessage: undefined } });
        setHistory((prev) => prev.map((h) => h.id === historyItem.id ? { ...h, status: 'failed', progress: 0, errorMsg: message } : h));
    }
}
