import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem } from '../../../types';
import type { GenerationNodeWrites } from '../generationNodeWriteTypes';
import { createHistoryTimeFields } from '../../../utils/historySort';
import { ensureHistoryItemAssetsDownloaded } from '../../../utils/assetDownloader';
import { buildGenMusicAudioStripSuccessUpdate, getSunoSongAudioUrl, getSunoSongPersistAudioUrl,
    isSunoStreamingAudioUrl, pickPrimarySunoSong, probeAudioDurationSeconds, resolveSunoSongDuration } from '../../../utils/inputImageAudioStrip';
import { persistSunoAudioToLocal, resolveSunoMusicPlaybackUrl, SUNO_STREAM_REDOWNLOAD_MS } from '../../../services/generation/audioResultStorage';

export type SunoMusicPublicationServices = {
    isOssEnabled: () => Promise<boolean>;
    persistAudio: typeof persistSunoAudioToLocal;
    resolvePlaybackUrl: typeof resolveSunoMusicPlaybackUrl;
    probeDuration: typeof probeAudioDurationSeconds;
    cacheHistory: typeof ensureHistoryItemAssetsDownloaded;
};
// IO 能力复用已有服务，发布层只解释结果归属，不创建客户端或另一份画布状态。
const defaultServices: SunoMusicPublicationServices = {
    isOssEnabled: () => import('../../../utils/mediaHostingOss').then(module => module.isGlobalOssUploadEnabled()),
    persistAudio: persistSunoAudioToLocal, resolvePlaybackUrl: resolveSunoMusicPlaybackUrl,
    probeDuration: probeAudioDurationSeconds, cacheHistory: ensureHistoryItemAssetsDownloaded,
};

function pickAlternateSunoSongs(songs: any[], primary: any | null): any[] {
    if (!Array.isArray(songs) || !primary) return [];
    const primaryId = String(primary.id || primary.clip_id || primary.clipId || '');
    return songs.filter((s) => {
        const id = String(s?.id || s?.clip_id || s?.clipId || '');
        if (primaryId && id && id === primaryId) return false;
        return s !== primary;
    });
}

/** 灵感模式回填：从结果里抽出真正歌词（排除用户原始描述） */
function extractSunoGeneratedLyrics(song: any, userPrompt: string): string {
    const user = String(userPrompt || '').trim();
    const candidates = [
        song?.lyrics,
        song?.metadata?.prompt,
        song?.prompt,
        song?.metadata?.gpt_description_prompt,
    ];
    for (const raw of candidates) {
        const text = String(raw || '').trim();
        if (!text) continue;
        if (user && text === user) continue;
        if (/\[(verse|chorus|bridge|outro|intro|pre-chorus|hook)/i.test(text)) return text;
        if (text.includes('\n') && text.length >= 40) return text;
        if (user && text.length > Math.max(80, user.length * 1.8)) return text;
    }
    return '';
}

function buildSunoHistoryRemoteTaskId(
    historyItem: HistoryItem,
    songs: any[],
    taskId?: string,
): string | undefined {
    const existing = String(historyItem.remoteTaskId || '').trim();
    if (existing) return existing;
    const fromTask = String(taskId || '').trim();
    if (fromTask) return fromTask;
    const clipIds = songs
        .map((song) => (song as any).id || (song as any).clip_id || (song as any).clipId)
        .filter(Boolean)
        .map(String);
    if (clipIds.length > 0) return clipIds.join(',');
    return undefined;
}

/** Suno 音乐完成：先立刻结束「生成中」并写入 Suno URL，OSS 上传在后台异步补写 */
export function finalizeSunoMusicSuccess(params: {
    songs: any[];
    historyItem: HistoryItem;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    writes: GenerationNodeWrites;
    getNode: (id: string) => CanvasNode | undefined;
    node: CanvasNode;
    historyPrompt: string;
    title: string;
    model: string;
    taskId?: string;
    makeInstrumental: boolean;
    lyrics: string;
    services?: SunoMusicPublicationServices;
}): void {
    const services = params.services ?? defaultServices;
    // 官方每次 2 首：画布与历史只落主曲（batch_index 0），避免历史双条
    const primarySong = pickPrimarySunoSong(params.songs);
    if (!primarySong) return;
    const alternateSongs = pickAlternateSunoSongs(params.songs, primarySong);
    const primarySongs = [primarySong];

    const firstSong = primarySong as any;
    const clipId = firstSong.id || firstSong.clip_id || firstSong.clipId;
    const audioUrl = getSunoSongAudioUrl(firstSong);
    if (!audioUrl) return;
    const songTitle = firstSong.title || params.title;
    const songDuration = resolveSunoSongDuration(firstSong);
    const autoLyrics = extractSunoGeneratedLyrics(firstSong, params.historyPrompt);
    const songLyrics = autoLyrics || firstSong.metadata?.prompt || firstSong.lyrics || params.lyrics;
    const remoteTaskId = buildSunoHistoryRemoteTaskId(params.historyItem, primarySongs, params.taskId);
    const latestNode = params.getNode(params.node.id) ?? params.node;
    // 同时接受尚在终态队列中的原素材及本次发布的 URL，不接受用户替换后的音频。
    const publishedUrls = new Set([audioUrl]);
    const acceptsResult = (current: CanvasNode) => (
        current.content === latestNode.content && current.settings?.audioUrl === latestNode.settings?.audioUrl &&
        current.settings?.clipId === latestNode.settings?.clipId
    ) || (
        publishedUrls.has(String(current.content || '')) && current.settings?.audioUrl === current.content &&
        current.settings?.clipId === clipId
    );
    const alternateClipIds = alternateSongs
        .map((s) => s?.id || s?.clip_id || s?.clipId)
        .filter(Boolean)
        .map(String);
    const shouldPromoteCustomForLyrics =
        Boolean(autoLyrics) &&
        !params.makeInstrumental &&
        String((latestNode.settings as any)?.mode || 'inspiration') === 'inspiration';

    const patchDuration = (duration?: number) => {
        if (!duration || duration <= 0) return;
        params.writes.updateNode(params.node.id, {
            isGenerating: false, settings: { duration: String(duration) },
        }, acceptsResult);
        params.setHistory((prev) =>
            prev.map((h) => (h.id === params.historyItem.id ? { ...h, duration } : h)),
        );
    };

    params.writes.updateNode(
        latestNode.id,
        buildGenMusicAudioStripSuccessUpdate(latestNode, {
            isGenerating: false,
            content: audioUrl,
            settings: {
                clipId,
                audioUrl,
                generatedLyrics: songLyrics,
                // 灵感模式自动回填歌词：切到自定义歌词视图便于查看
                ...(shouldPromoteCustomForLyrics
                    ? {
                          mode: 'custom',
                          lyrics: autoLyrics,
                          musicCustomInputKind: 'lyrics',
                      }
                    : autoLyrics
                      ? { lyrics: autoLyrics }
                      : {}),
                musicTitle: songTitle,
                duration: songDuration,
                _audioAssetId: clipId,
                ...(alternateClipIds.length > 0 ? { alternateClipIds } : {}),
            },
        }), acceptsResult,
    );

    void (async () => {
        // 配置模块加载失败也不应让已生成歌曲停留在“生成中”。
        const ossOn = await services.isOssEnabled()
            .catch(error => { console.warn('[Music] OSS 配置读取失败，使用本地缓存:', error); return false; });

        applySunoMusicHistoryAndCache({
            services,
            songs: primarySongs,
            historyItem: params.historyItem,
            setHistory: params.setHistory,
            historyPrompt: params.historyPrompt,
            title: params.title,
            model: params.model,
            nodeId: params.node.id,
            taskId: params.taskId,
            makeInstrumental: params.makeInstrumental,
            remoteTaskId,
            skipLocalDownload: ossOn,
            onPrimaryDurationResolved: (duration) => patchDuration(duration),
        });

        if (!ossOn) return;

        console.log('[Music] 全局 OSS 已开启，开始上传主曲音频…');

        const song = firstSong;
        const songClipId = song.id || song.clip_id || song.clipId;
        const songAudioUrl = getSunoSongPersistAudioUrl(song) || getSunoSongAudioUrl(song);
        if (!songAudioUrl) return;

        if (isSunoStreamingAudioUrl(songAudioUrl)) {
            await new Promise((resolve) => setTimeout(resolve, SUNO_STREAM_REDOWNLOAD_MS));
        }

        const { playbackUrl, ossSettings, usedOss } = await services.resolvePlaybackUrl(
            songAudioUrl,
            songClipId || params.taskId || params.historyItem.id,
        );

        if (!usedOss || !playbackUrl) {
            console.warn(
                '[Music] 全局 OSS 上传失败，继续使用 Suno 直链:',
                songAudioUrl.slice(0, 80),
            );
            return;
        }

        console.log('[Music] 全局 OSS 上传成功 → Music/', playbackUrl.slice(0, 120));

        publishedUrls.add(playbackUrl);
        params.writes.updateNode(
            params.node.id,
            { isGenerating: false, content: playbackUrl, settings: { audioUrl: playbackUrl, ...ossSettings } },
            acceptsResult,
        );

        params.setHistory((prev) =>
            prev.map((h) => {
                if (h.id !== params.historyItem.id) return h;
                return {
                    ...h,
                    url: playbackUrl,
                    audioUrl: playbackUrl,
                    originalUrl: songAudioUrl,
                    ossUploaded: true,
                    _globalOssUrlOnly: true,
                    _ossRemoteUrl: playbackUrl,
                    _assetId: undefined,
                    _audioAssetId: undefined,
                };
            }),
        );

        const probed = await services.probeDuration(playbackUrl || songAudioUrl);
        if (probed && probed > 0) patchDuration(probed);
    })().catch(error => console.warn('[Music] 资源补写失败，保留已生成音频:', error));
}

/** 生成完成后异步探测 Suno 历史时长（与手动刷新逻辑一致） */
function scheduleSunoHistoryDurationProbe(params: {
    services: SunoMusicPublicationServices;
    builtItems: HistoryItem[];
    songs: any[];
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    onPrimaryDurationResolved?: (duration: number) => void;
}): void {
    const { builtItems, songs, setHistory, onPrimaryDurationResolved } = params;
    void (async () => {
        for (let index = 0; index < builtItems.length; index++) {
            const item = builtItems[index];
            const song = songs[index] as any;
            if (!item || !song) continue;

            let duration = resolveSunoSongDuration(song) ?? item.duration;
            const probeUrl = String(
                getSunoSongPersistAudioUrl(song) ||
                    getSunoSongAudioUrl(song) ||
                    item.audioUrl ||
                    item.url ||
                    '',
            ).trim();

            if (/^https?:\/\//i.test(probeUrl)) {
                const probed = await params.services.probeDuration(probeUrl);
                if (probed && probed > 0) {
                    if (
                        !duration ||
                        duration <= 0 ||
                        (!isSunoStreamingAudioUrl(probeUrl) && Math.abs(probed - duration) > 0.8)
                    ) {
                        duration = probed;
                    }
                }
            }

            if (!duration || duration <= 0) continue;

            const itemId = item.id;
            setHistory((prev) =>
                prev.map((h) => {
                    if (h.id !== itemId) return h;
                    return { ...h, duration };
                }),
            );

            if (index === 0) {
                onPrimaryDurationResolved?.(duration);
            }
        }
    })().catch(error => console.warn('[Music] 时长探测失败，保留原时长:', error));
}

/** Suno 历史写入：只落主曲一条（官方每次 2 首变体，第二首不单独进历史） */
function applySunoMusicHistoryAndCache(params: {
    services: SunoMusicPublicationServices;
    songs: any[];
    historyItem: HistoryItem;
    setHistory: Dispatch<SetStateAction<HistoryItem[]>>;
    historyPrompt: string;
    title: string;
    model: string;
    nodeId: string;
    taskId?: string;
    makeInstrumental: boolean;
    ossRemoteUrl?: string;
    skipLocalDownload?: boolean;
    remoteTaskId?: string;
    onPrimaryDurationResolved?: (duration: number) => void;
}): void {
    const {
        songs,
        historyItem,
        setHistory,
        historyPrompt,
        title,
        model,
        nodeId,
        taskId,
        makeInstrumental,
        ossRemoteUrl,
        skipLocalDownload,
        remoteTaskId: remoteTaskIdParam,
        onPrimaryDurationResolved,
    } = params;

    const primary = pickPrimarySunoSong(songs);
    if (!primary) return;
    const historySongs = [primary];

    const resolvedRemoteTaskId = buildSunoHistoryRemoteTaskId(
        { ...historyItem, remoteTaskId: remoteTaskIdParam || historyItem.remoteTaskId },
        historySongs,
        taskId,
    );

    const builtItems: HistoryItem[] = historySongs.map((song) => {
        const songClipId = (song as any).id || (song as any).clip_id || (song as any).clipId;
        const songAudioUrl = getSunoSongAudioUrl(song);
        const displayUrl = ossRemoteUrl || songAudioUrl;
        const songTitle = (song as any).title || title;
        const songDuration = resolveSunoSongDuration(song);
        const songLyrics = (song as any).metadata?.prompt || (song as any).lyrics;
        const audioAssetId = songClipId || (taskId ? `${taskId}_0` : historyItem.id);
        return {
            id: historyItem.id,
            type: 'audio' as const,
            url: displayUrl,
            prompt: historyPrompt,
            ...createHistoryTimeFields(),
            status: 'completed' as const,
            progress: 100,
            modelName: model,
            sourceNodeId: nodeId,
            audioUrl: displayUrl,
            duration: songDuration,
            lyrics: songLyrics,
            musicTitle: songTitle,
            clipId: songClipId,
            remoteTaskId: resolvedRemoteTaskId,
            isInstrumental: makeInstrumental,
            ...(ossRemoteUrl
                ? {
                      originalUrl: songAudioUrl,
                      ossUploaded: true,
                      _globalOssUrlOnly: true,
                      _ossRemoteUrl: ossRemoteUrl,
                      _assetId: undefined,
                      _audioAssetId: undefined,
                  }
                : {
                      _assetId: audioAssetId,
                      _audioAssetId: audioAssetId,
                  }),
        };
    });

    setHistory((prev) => {
        const item = builtItems[0];
        if (!item) return prev;
        const primaryIdx = prev.findIndex((h) => h.id === historyItem.id);
        if (primaryIdx < 0) return prev;
        const next = [...prev];
        if (primaryIdx >= 0) {
            next[primaryIdx] = {
                ...next[primaryIdx],
                ...item,
                remoteTaskId: item.remoteTaskId || next[primaryIdx].remoteTaskId,
                startTime: next[primaryIdx].startTime,
            };
        }
        return next;
    });

    scheduleSunoHistoryDurationProbe({
        services: params.services,
        builtItems,
        songs: historySongs,
        setHistory,
        onPrimaryDurationResolved,
    });

    if (skipLocalDownload) return;

    historySongs.forEach((song, index) => {
        const songClipId = (song as any).id || (song as any).clip_id || (song as any).clipId;
        const songAudioUrl = getSunoSongPersistAudioUrl(song) || getSunoSongAudioUrl(song);
        const songTitle = (song as any).title || title;
        if (!songAudioUrl) return;
        const audioAssetId = songClipId || (taskId ? `${taskId}_${index}` : historyItem.id);
        const filename = `${songTitle || 'music'}_${audioAssetId}.mp3`;
        void params.services.persistAudio(songAudioUrl, audioAssetId, filename).then(async () => {
            if (index !== 0) return;
            const probed = await params.services.probeDuration(songAudioUrl);
            if (probed && probed > 0) onPrimaryDurationResolved?.(probed);
        }).catch(error => console.warn('[Music] 本地缓存或时长补写失败，保留原音频:', error));
    });

    builtItems.forEach((item) => {
        const songAudioUrl = item.audioUrl || item.url;
        if (!songAudioUrl) return;
        const audioAssetId = String(item._audioAssetId || item._assetId || item.id);
        void params.services.cacheHistory(
            {
                url: songAudioUrl,
                audioUrl: songAudioUrl,
                type: 'audio',
                _assetId: audioAssetId,
                _audioAssetId: audioAssetId,
            },
            item.id,
        ).catch((err) => {
            console.warn(`[Music] 历史缓存/OSS 调度失败 (${item.id}):`, err);
        });
    });
}

