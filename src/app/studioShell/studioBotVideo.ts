import { assetStore } from '../../utils/assetStore';
import { fetchMediaUrlAsBlobForChat, pickTrustedChatPublicUrl } from '../../utils/chatLocalMedia';
import { getVideoMetadata } from '../../utils/image';
import { extractFrameFromVideo } from '../../utils/videoFrameExtract';
import { readLocalSkillVideoFile, resolveInsideLocalSkillRoot, probeLocalSkillPathKind } from '../../utils/localSkillWorkspace';
import { saveHarnessWorkspaceFile } from '../../utils/harnessWorkspaceArtifacts';
import { ensureHarnessDirectory } from '../../utils/harnessSkillImport';
import { buildShotBreakdownSystemPrompt, parseShotBreakdownResult, shotBreakdownResultToMarkdown } from '../../utils/shotBreakdown';
import { exportVideoTimeline, validateTimelineExport } from '../../components/nodes/videoTimeline/exportVideoTimeline';
import type { VideoTimelineSource } from '../../components/nodes/videoTimeline/types';
import type { StudioHomeChatAttachment } from './studioHomeChatMessages';

export type BotVideoFile = { index: number; name: string; path?: string; error?: string };
export type BotVideoContext = { files: BotVideoFile[]; outputDir: string; onArtifacts: (paths: string[]) => Promise<void> };
const dims = { storyboard: true, cameraMoves: true, musicRef: false };
const hash = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))).map(byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 24);
const encoded = (value: unknown) => new TextEncoder().encode(JSON.stringify(value, null, 2));

/** Keep the actual original in the shared workspace, including after a restart. */
export async function prepareBotVideoFiles(root: string, files: StudioHomeChatAttachment[], signal: AbortSignal): Promise<BotVideoFile[]> {
    const videos: BotVideoFile[] = [];
    for (const file of files.filter(file => file.isVideo)) {
        signal.throwIfAborted();
        const entry: BotVideoFile = { index: videos.length + 1, name: file.name };
        try {
            const url = pickTrustedChatPublicUrl(file) || file._ossRemoteUrl || file.url || '';
            const blob = (file._assetId ? await assetStore.getAssetBlob(file._assetId) : null) || (url ? await fetchMediaUrlAsBlobForChat(url) : null);
            if (!blob?.size || blob.size > 80 * 1024 * 1024) throw new Error('原视频不可读取或超过 80 MB，请使用更短的原片');
            signal.throwIfAborted();
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const header = new TextDecoder().decode(bytes.slice(0, 16));
            const ext = header.slice(4, 8) === 'ftyp' ? 'mp4' : bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3 ? 'webm' : '';
            if (!ext) throw new Error('请提供可解码的 MP4/MOV 或 WebM 原视频');
            entry.path = await saveHarnessWorkspaceFile(root, `inputs/bot-videos/${await hash(bytes)}.${ext}`, bytes);
        } catch (error) {
            signal.throwIfAborted();
            entry.error = error instanceof Error ? error.message : String(error);
        }
        videos.push(entry);
    }
    return videos;
}

async function withVideo<T>(root: string, path: string, signal: AbortSignal, work: (url: string, meta: { duration: number; w: number; h: number }, file: File) => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    const file = await readLocalSkillVideoFile(root, path);
    const url = URL.createObjectURL(file);
    try {
        const meta = await getVideoMetadata(url);
        signal.throwIfAborted();
        if (!Number.isFinite(meta.duration) || meta.duration <= 0 || !meta.w || !meta.h) throw new Error('无法读取视频时长或尺寸');
        return await work(url, meta, file);
    } finally { URL.revokeObjectURL(url); }
}

export function botVideoSampleTimes(duration: number, start = 0, times?: number[]) {
    if (!Number.isFinite(start) || start < 0 || start >= duration) throw new Error('起点超出视频范围');
    const end = Math.min(duration, start + 16);
    const selected = times ?? Array.from({ length: 8 }, (_, i) => start + (end - start) * (i + .5) / 8);
    if (!Array.isArray(selected) || !selected.length || selected.length > 8 || selected.some(time => !Number.isFinite(time) || time < 0 || time >= duration)) throw new Error('每次指定 1–8 个有效时间点，单位为秒');
    return { times: selected, nextStart: !times && end < duration ? end : undefined };
}

export async function readBotVideo(root: string, path: string, args: { start?: number; times?: number[] }, signal: AbortSignal) {
    return withVideo(root, path, signal, async (url, meta) => {
        const sample = botVideoSampleTimes(meta.duration, args.start, args.times);
        const frames: Array<{ time: number; path: string; url: string }> = [];
        for (const time of sample.times) {
            signal.throwIfAborted();
            const data = await extractFrameFromVideo(url, time, { preserveOriginal: false, maxSide: 1024, quality: .85 });
            const bytes = new Uint8Array(await (await fetch(data)).arrayBuffer());
            const framePath = await saveHarnessWorkspaceFile(root, `inputs/bot-video-frames/${await hash(bytes)}.jpg`, bytes);
            frames.push({ time, path: framePath, url: data });
        }
        signal.throwIfAborted();
        return { details: { source: path, duration: meta.duration, width: meta.w, height: meta.h, nextStart: sample.nextStart,
            frames: frames.map(({ time, path }) => ({ time, path })),
            note: '这些是真实采样帧，不包含音频。按 nextStart 续读；切镜/动作不确定时用 times 精读边界。不要声称逐帧完整看过或听过声音。',
            storyboardFormat: buildShotBreakdownSystemPrompt(dims) }, frames, artifacts: [] as string[] };
    });
}

export async function readBotVideoAudio(root: string, outputDir: string, path: string, signal: AbortSignal) {
    return withVideo(root, path, signal, async (_url, meta) => {
        const { convertExtractAudio } = await import('../../features/videoExtractAudio/convertExtractAudio');
        const audio = await convertExtractAudio({ videoUrl: resolveInsideLocalSkillRoot(root, path), start: 0, end: meta.duration, signal });
        signal.throwIfAborted();
        const saved = await saveHarnessWorkspaceFile(root, `${outputDir}/reference-audio.${audio.spec.ext}`, new Uint8Array(await audio.blob.arrayBuffer()));
        const { transcribeVoiceRecording } = await import('../../features/voiceInput/voiceAsr');
        const deadline = new AbortController();
        const cancel = () => deadline.abort(); signal.addEventListener('abort', cancel, {once:true});
        const timer = setTimeout(cancel, 120000);
        let text = '', error = '';
        try { text = await transcribeVoiceRecording(new File([audio.blob], audio.fileName, {type:audio.blob.type}), '', deadline.signal); }
        catch (failure) { signal.throwIfAborted(); error = failure instanceof Error ? failure.message : String(failure); }
        finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); }
        const transcript = text ? await saveHarnessWorkspaceFile(root, `${outputDir}/reference-transcript.txt`, new TextEncoder().encode(text)) : '';
        return {details:{path:saved,transcript:text,transcriptPath:transcript,transcriptionError:error || undefined,
            note:text ? '实际音轨转写，仅文字，不代表音色/背景音乐分离或精确时间轴。结合可见字幕和镜头人工核对。' : '音轨已提取，但转写不可用。可以读取画面可见字幕作为文案依据，不能声称已听懂原音；严格复刻口播仍缺信息时提问。'},artifacts:[saved,...(transcript?[transcript]:[])]};
    });
}

export function validateBotStoryboard(raw: string, sourceDuration: number, duration = sourceDuration) {
    if (!Number.isFinite(duration) || duration <= 0 || duration > sourceDuration) throw new Error('分镜终点须在原片有效时长内');
    const result = parseShotBreakdownResult(raw, { videoName: '参考视频', durationSec: duration, dims, model: 'bot' });
    if (!result.storyboard.length || result.storyboard.length > 100) throw new Error('分镜必须包含 1–100 个镜头');
    let end = 0;
    for (const shot of result.storyboard) {
        const { startSec, endSec } = shot.shotTime;
        if (![startSec, endSec].every(Number.isFinite) || startSec < 0 || endSec <= startSec || endSec > duration + .1 || Math.abs(startSec - end) > .1) throw new Error('分镜时间必须从 0 开始连续覆盖原片，不能重叠或遗漏');
        if (!shot.promptZh.trim()) throw new Error(`镜头 ${shot.shotNo} 缺少提示词`);
        end = endSec;
    }
    if (Math.abs(end - duration) > .15) throw new Error('分镜没有覆盖到原片结束');
    return result;
}

export async function saveBotStoryboard(root: string, outputDir: string, path: string, raw: string, signal: AbortSignal, end?: number) {
    return withVideo(root, path, signal, async (url, meta) => {
        const duration = end ?? meta.duration;
        const result = validateBotStoryboard(raw, meta.duration, duration);
        result.meta.videoName = path;
        const shots = [];
        for (const [index, shot] of result.storyboard.entries()) {
            signal.throwIfAborted();
            const time = Math.min(duration - .001, shot.keyframeAtSec ?? (shot.shotTime.startSec + shot.shotTime.endSec) / 2);
            const data = await extractFrameFromVideo(url, time, { preserveOriginal: true });
            const bytes = new Uint8Array(await (await fetch(data)).arrayBuffer());
            const referenceImage = await saveHarnessWorkspaceFile(root, `inputs/bot-video-frames/${await hash(bytes)}.jpg`, bytes);
            shots.push({ ...shot, shotNo: index + 1, shotId: `shot-${index + 1}`, referenceImage });
        }
        const record = { ...result, source: path, sourceDuration: meta.duration, sourceEnd: duration, width: meta.w, height: meta.h, storyboard: shots };
        const json = await saveHarnessWorkspaceFile(root, `${outputDir}/storyboard.json`, encoded(record));
        const markdown = shotBreakdownResultToMarkdown(record) + '\n\n## 原片参考帧\n\n' + shots.map(shot => `- ${shot.shotId}：${shot.referenceImage}`).join('\n');
        const md = await saveHarnessWorkspaceFile(root, `${outputDir}/storyboard.md`, new TextEncoder().encode(markdown));
        signal.throwIfAborted();
        return { details: { storyboard: json, document: md, shots, note: '按 shotId 分工；referenceImage 是原片抽帧，可作为 reference_paths 使用。' }, artifacts: [json, md] };
    });
}

export async function composeBotVideo(root: string, outputDir: string, input: { clips: Array<{ path: string; start: number; end: number }>; muted?: boolean }, signal: AbortSignal, onProgress?: (message: string) => void) {
    if (!Array.isArray(input.clips) || !input.clips.length || input.clips.length > 100) throw new Error('请按顺序提供 1–100 个真实视频片段');
    const sources: VideoTimelineSource[] = [];
    const fingerprints: string[] = [];
    for (const path of [...new Set(input.clips.map(clip => clip.path))]) {
        await withVideo(root, path, signal, async (_url, meta, file) => {
            fingerprints.push(await hash(new Uint8Array(await file.arrayBuffer())));
            sources.push({ id: path, url: '', localFilePath: resolveInsideLocalSkillRoot(root, path), fileName: file.name, duration: meta.duration, width: meta.w, height: meta.h });
        });
    }
    const clips = input.clips.map((clip, index) => ({ id: String(index), sourceId: clip.path, sourceStart: clip.start, sourceEnd: clip.end }));
    const duration = validateTimelineExport(clips, sources);
    const id = await hash(encoded({ clips, fingerprints, muted: !!input.muted }));
    const relative = `${outputDir}/film-${id}.mp4`;
    await ensureHarnessDirectory(root, outputDir);
    const verify = () => withVideo(root, relative, signal, async (_url, meta) => {
        if (Math.abs(meta.duration - duration) > .25) throw new Error('合成时长与分镜不符，未标记完成');
        return meta;
    });
    if (await probeLocalSkillPathKind(root, relative, 'workspace') !== 'file') {
        await exportVideoTimeline({ clips, sources, suggestedName: '复刻成片', outputPath: resolveInsideLocalSkillRoot(root, relative), muted: !!input.muted, signal,
            onProgress: progress => onProgress?.(progress.message) });
    }
    const meta = await verify();
    const manifest = await saveHarnessWorkspaceFile(root, `${outputDir}/film-${id}.json`, encoded({ output: relative, clips: input.clips, ...meta, fingerprints }));
    return { details: { path: relative, duration: meta.duration, width: meta.w, height: meta.h, manifest, note: '已读取实际成片元数据；请 read_video 检查片头、切点和片尾后总结。' }, artifacts: [relative, manifest] };
}

export const botVideoTools = [
    { name: 'read_video_audio', description: '提取当前原视频音轨，复用画布语音识别配置转写，保存音频和实际转写文字。转写不可用时如实返回；不生成配音、不克隆声音。', properties: { path: {type:'string'} }, required:['path'] },
    { name: 'read_video', description: '读取当前附件或工作区真实视频，抽取最多8张带时间点的帧注入视觉上下文。长视频按 nextStart 分页；不确定的切镜边界传 times 精读。仅分析，不会生成。', properties: { path: { type: 'string', description: '@视频1 或工作区视频相对路径' }, start: { type: 'number' }, times: { type: 'array', items: { type: 'number' }, maxItems: 8 } }, required: ['path'] },
    { name: 'save_video_storyboard', description: '先 read_video 看真实内容，再保存画布分镜JSON、提示词Markdown和原片参考帧。时间从0连续覆盖原片；仅复刻开头时传end，将分镜覆盖到该真实终点，不必包含后面的其他角色。不会调用生成服务。', properties: { path: { type: 'string' }, end: {type:'number',description:'可选，用户只要开头时的原片终点秒数；省略则覆盖全片'}, storyboard: { type: 'string', description: 'read_video 返回的 storyboardFormat 所要求的完整 JSON' } }, required: ['path', 'storyboard'] },
    { name: 'compose_video', description: '使用画布时间线将已保存视频按给定顺序裁剪合成 MP4，保存到本轮成果目录并在对话展示。同样素材和裁剪不会重复导出，不会调用生成服务。所有片段须先生成并落盘；禁止用原片冒充复刻。', properties: { clips: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' } }, required: ['path', 'start', 'end'] } }, muted: { type: 'boolean' } }, required: ['clips'] },
].map(tool => ({ type: 'function' as const, function: { name: tool.name, description: tool.description, parameters: { type: 'object', properties: tool.properties, required: tool.required, additionalProperties: false } } }));
