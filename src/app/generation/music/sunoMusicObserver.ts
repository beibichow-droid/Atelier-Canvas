import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem } from '../../../types';
import type { GenerationNodeWrites } from '../generationNodeWriteTypes';
import type { SunoGenerationObserver, SunoSong } from '../../../hooks/useGeneration/sunoGenerationExecution';

/** 协议结果在此进入应用层；只持有源身份和绑定 writer，不读取整张画布。 */
export function createSunoGenerationObserver(options: {
    source: Pick<CanvasNode, 'id' | 'prompt' | 'nodeName'>;
    historyId: string;
    writes: GenerationNodeWrites;
    readSourceSettings: () => Record<string, unknown> | undefined;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    setHistoryProgress: (historyId: string, progress: number) => void;
    publishSongs: (songs: SunoSong[]) => void;
}): SunoGenerationObserver {
    const { source, historyId, writes, setHistory } = options;
    return {
        scheduleKey: `suno:${historyId}`,
        progress(progress) {
            options.setHistoryProgress(historyId, progress);
            // 运行态 writer 保留替换 settings 的原契约，因此从单节点查询获取最新配置。
            writes.updateNode(source.id, { settings: { ...options.readSourceSettings(), generationProgress: progress } });
        },
        failed(errorMsg) {
            writes.updateNode(source.id, { isGenerating: false, errorMsg });
            setHistory(previous => previous.map(item => item.id === historyId ? { ...item, status: 'failed', errorMsg } : item));
        },
        completed(result) {
            if (result.kind === 'songs') { options.publishSongs(result.songs); return; }
            const { vocals, instrumental } = result;
            writes.updateNode(source.id, {
                isGenerating: false,
                ...(result.source === 'record' ? { nodeName: source.prompt?.trim() || source.nodeName || '音乐' } : {}),
                settings: {
                    stemVocalsUrl: vocals.audio_url || vocals.video_url || '',
                    stemInstrumentalUrl: instrumental.audio_url || instrumental.video_url || '',
                    stemVocalsTitle: vocals.title || '人声', stemInstrumentalTitle: instrumental.title || '伴奏',
                    splitTaskId: undefined,
                },
            });
            // 已付费任务的历史独立于当前项目；已删除的历史条目不会重新创建。
            setHistory(previous => previous.map(item => item.id === historyId
                ? { ...item, status: 'completed', progress: 100, durationMs: item.startTime ? Date.now() - item.startTime : undefined }
                : item));
        },
    };
}
