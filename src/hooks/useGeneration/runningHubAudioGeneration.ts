import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { getRunningHubModel } from '../../config/runningHubModels';
import { runRunningHubTask } from '../../utils/runningHubTask';
import { createHistoryTimeFields } from '../../utils/historySort';
import { buildGenMusicAudioStripSuccessUpdate, buildGenSpeechAudioStripSuccessUpdate, isInputImageAudioNode } from '../../utils/inputImageAudioStrip';
import { buildGenNodeRegenerateClearPatch, genNodeHasDisplayContent } from '../../utils/compactGenVersions';
import { setGenerationNodeVisual } from '../../app/generation/generationCanvasEffects';
import { downloadUrlToLocal } from '../../utils/helpers';
import { SPEECH_AUDIO_CACHE_SUBDIR } from '../../utils/speechAudioStorage';
import { tUi } from '../../i18n/uiLanguage';

/** RunningHub 语音 / 音乐：与即梦 CLI 音频相同的节点、历史与本地缓存写法。 */
export async function generateRunningHubAudio(input: {
    node: CanvasNode; prompt: string; apiKey: string;
    nodes: CanvasNode[]; connections: Connection[];
    getLiveNode: () => CanvasNode | undefined;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    generateId: () => string;
}): Promise<void> {
    const { node, prompt, updateNode, setHistory } = input;
    const modelId = String(node.settings?.model || '').trim();
    const model = getRunningHubModel(modelId);
    const isMusic = model?.type === 'Music';
    const fail = (message: string) => {
        setGenerationNodeVisual(updateNode, node.id, false);
        updateNode(node.id, { isGenerating: false, settings: { isGenerating: false } });
        alert(tUi(message));
    };
    if (!model || (model.type !== 'Music' && model.type !== 'Speech')) return fail('未知的 RunningHub 音频模型');
    if (!prompt) return fail(isMusic ? '请输入音乐描述或歌词' : '请输入要转换为语音的文本，或连接文字节点');
    if (!input.apiKey) return fail('请先配置 RunningHub API Key（企业级-共享）');

    // 翻唱等需要参考音频：取连线的音频节点
    const audioUrls: string[] = [];
    for (const conn of input.connections) {
        if (conn.to !== node.id || (conn.inputType && conn.inputType !== 'default')) continue;
        const source = input.nodes.find((n) => n.id === conn.from);
        if (!source || !(source.type === 'gen-music' || source.type === 'gen-speech' || (source.type === 'input-image' && isInputImageAudioNode(source)))) continue;
        const audio = String(source.settings?.audioUrl || '').trim() || (typeof source.content === 'string' ? source.content.trim() : '');
        if (audio) audioUrls.push(audio);
    }

    const clearPatch = genNodeHasDisplayContent(node) ? buildGenNodeRegenerateClearPatch(node) : null;
    updateNode(node.id, {
        ...(clearPatch ? { content: clearPatch.content, errorMsg: clearPatch.errorMsg } : {}),
        isGenerating: true, errorMsg: undefined,
        settings: { ...((clearPatch?.settings ?? node.settings) as Record<string, unknown>), isGenerating: true, progress: 0, error: null,
            progressMessage: '正在提交 RunningHub 任务' },
    });
    const historyItem: HistoryItem = {
        id: (node.settings?.harnessImageHistoryId as string | undefined) || input.generateId(), type: 'audio', url: '', prompt,
        ...createHistoryTimeFields(), status: 'generating', progress: 5, modelName: `${model.label} · RH`, sourceNodeId: node.id,
    };
    setHistory((prev) => [historyItem, ...prev]);
    const liveSettings = () => input.getLiveNode()?.settings || node.settings;
    try {
        const results = await runRunningHubTask({ modelId, apiKey: input.apiKey, prompt, audios: audioUrls,
            onQueued: (taskId) => {
                updateNode(node.id, { settings: { ...liveSettings(), rhTaskId: taskId, progressMessage: '已提交 RunningHub，正在查询任务' } });
                setHistory((prev) => prev.map((h) => h.id === historyItem.id ? { ...h, remoteTaskId: taskId } : h));
            },
            onProgress: (progress) => updateNode(node.id, { settings: { ...liveSettings(), progress } }),
        });
        const audioUrl = results.find((item) => /^(mp3|wav|m4a|ogg|flac|aac)$/i.test(item.outputType || '') || /\.(mp3|wav|m4a|ogg|flac|aac)(?:[?#]|$)/i.test(item.url))?.url || results[0].url;
        const audioAssetId = `${isMusic ? 'music' : 'speech'}_${historyItem.id}`;
        const latestNode = input.getLiveNode() ?? node;
        const success = { isGenerating: false as const, errorMsg: undefined, content: audioUrl, prompt,
            settings: { ...(latestNode.settings ?? {}), audioUrl, isGenerating: false, progress: 100, progressMessage: undefined } };
        updateNode(latestNode.id, isMusic ? buildGenMusicAudioStripSuccessUpdate(latestNode, success) : buildGenSpeechAudioStripSuccessUpdate(latestNode, success));
        setHistory((prev) => prev.map((h) => h.id === historyItem.id
            ? { ...h, status: 'completed', url: audioUrl, audioUrl, progress: 100, _audioAssetId: audioAssetId, _assetId: audioAssetId } : h));
        const extension = audioUrl.match(/\.(mp3|wav|m4a|ogg|flac|aac)(?:[?#]|$)/i)?.[1] || 'mp3';
        downloadUrlToLocal(audioUrl, audioAssetId, `${audioAssetId}.${extension}`, SPEECH_AUDIO_CACHE_SUBDIR).catch(() => {});
    } catch (error) {
        const message = error instanceof Error ? error.message : 'RunningHub 音频生成失败';
        console.error('[RunningHub Audio] Error:', error);
        setGenerationNodeVisual(updateNode, node.id, false);
        updateNode(node.id, { isGenerating: false, errorMsg: message, settings: { ...liveSettings(), isGenerating: false, progressMessage: undefined } });
        setHistory((prev) => prev.map((h) => h.id === historyItem.id ? { ...h, status: 'failed', progress: 0, errorMsg: message } : h));
    }
}
