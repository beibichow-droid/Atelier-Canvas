/**
 * 分镜图完成后的视频提示词。
 * SD 2.5 / SD 2.0 按 Seedance Clip 规则写，H3 按官方多模态格式写，配乐按音乐提示词规则写。
 */

import type { Episode, ExtractionResult } from '../../hooks/useScriptWriter';
import { episodeSource } from './scriptWriterWorkflow';
import { storyboardImagePrompt } from './scriptWriterTransfer';

export type VideoPromptModel = 'sd2.5' | 'sd2.0' | 'h3';

export interface VideoPromptRequest {
    model: VideoPromptModel;
    durationSeconds: number;
    ratio: string;
}

export interface VideoFrame {
    sceneNumber: number;
    location: string;
    content: string;
    lock: string;
    imagePrompt: string;
    imageTag: string;
    h3Tag: string;
}

export interface VideoClipPlan {
    index: number;
    heading: string;
    durationSeconds: number;
    sceneNumbers: number[];
    shotDurations: number[];
    format: 'seedance' | 'first-frame' | 'reference';
    frames: VideoFrame[];
}

export interface EpisodeVideoClip {
    title: string;
    prompt: string;
    durationSeconds: number;
    sceneNumbers: number[];
}

export interface SceneBeat {
    sceneNumber: number;
    speechSeconds: number;
    actionSeconds: number;
    seconds: number;
    linkNext: boolean;
    note: string;
}

export interface StoryboardPicture {
    sceneNumber: number;
    url: string;
    thumbUrl: string;
    assetId?: string;
}

export interface EpisodeVideoPrompt extends VideoPromptRequest {
    review: string;
    clips: EpisodeVideoClip[];
    musicPrompt: string;
    createdAt: number;
    beats?: SceneBeat[];
    rhythm?: string;
}

export const VIDEO_RATIOS = ['16:9', '9:16', '21:9', '4:3', '1:1', '3:4'] as const;

export const VIDEO_PROMPT_MODELS: Record<VideoPromptModel, { label: string; min: number; max: number; crossScene: boolean }> = {
    'sd2.5': { label: 'SD 2.5', min: 4, max: 30, crossScene: true },
    'sd2.0': { label: 'SD 2.0', min: 4, max: 15, crossScene: false },
    h3: { label: 'H3', min: 4, max: 30, crossScene: true },
};

export function clampVideoDuration(model: VideoPromptModel, seconds: number): number {
    const spec = VIDEO_PROMPT_MODELS[model];
    const fallback = model === 'sd2.5' ? 15 : 10;
    const value = Number.isFinite(seconds) ? Math.round(seconds) : fallback;
    return Math.min(spec.max, Math.max(spec.min, value));
}

export function normalizeVideoRatio(ratio: string): string {
    return (VIDEO_RATIOS as readonly string[]).includes(ratio) ? ratio : '16:9';
}

function splitDuration(total: number, count: number): number[] {
    const base = Math.floor(total / count);
    const rem = total - base * count;
    return Array.from({ length: count }, (_, index) => base + (index >= count - rem ? 1 : 0));
}

function sceneLabel(numbers: number[]): string {
    if (numbers.length <= 1) return `场${numbers[0]}`;
    if (numbers.length === 2) return `场${numbers[0]}+${numbers[1]}`;
    const consecutive = numbers.every((number, index) => index === 0 || number === numbers[index - 1] + 1);
    return consecutive ? `场${numbers[0]}-${numbers[numbers.length - 1]}` : `场${numbers.join('+')}`;
}

function rawFrames(episode: Episode, extraction?: ExtractionResult) {
    const scenes = episode.scenes || [];
    return scenes.map((scene, index) => {
        const image = storyboardImagePrompt(scene, extraction, scenes[index - 1]);
        const names = [
            image.bound.place?.name,
            ...image.bound.characters.map(item => item.name),
            ...image.bound.props.map(item => item.name),
        ].filter(Boolean);
        return {
            sceneNumber: scene.sceneNumber,
            location: scene.location || image.bound.place?.name || '未命名场次',
            content: scene.content,
            lock: names.join('、'),
            imagePrompt: image.prompt || scene.conceptPrompt || scene.conceptPrompt9 || scene.conceptPrompt6 || scene.conceptPrompt4 || '',
        };
    });
}

export function planVideoClips(episode: Episode, model: VideoPromptModel, durationSeconds: number, extraction?: ExtractionResult): VideoClipPlan[] {
    const frames = rawFrames(episode, extraction);
    if (!frames.length) return [];
    const spec = VIDEO_PROMPT_MODELS[model];
    const budget = clampVideoDuration(model, durationSeconds);
    const capacity = spec.crossScene ? Math.max(1, Math.floor(budget / spec.min)) : 1;
    const clips: VideoClipPlan[] = [];
    for (let start = 0; start < frames.length; start += capacity) {
        const slice = frames.slice(start, start + capacity);
        const shotDurations = splitDuration(budget, slice.length);
        const tagged = slice.map((frame, index) => ({
            ...frame,
            imageTag: `@图片${index + 1}`,
            h3Tag: `<Picture ${index + 1}>`,
        }));
        const sceneNumbers = tagged.map(frame => frame.sceneNumber);
        clips.push({
            index: clips.length + 1,
            heading: `Clip ${clips.length + 1} ${sceneLabel(sceneNumbers)} 总时长 ${budget}s`,
            durationSeconds: budget,
            sceneNumbers,
            shotDurations,
            format: model === 'h3' ? (tagged.length > 1 ? 'reference' : 'first-frame') : 'seedance',
            frames: tagged,
        });
    }
    return clips;
}

function mediaUrl(value: unknown): string {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || text.length > 4000) return '';
    if (/^https?:\/\//i.test(text) || /^data:image\//i.test(text) || /^blob:/i.test(text) || /^asset:/i.test(text) || text.startsWith('tauri://')) return text;
    return '';
}

export function storyboardImageUrl(node: { content?: unknown; settings?: object | null }): { url: string; thumbUrl: string; assetId?: string } | null {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const images = Array.isArray(settings.generatedImages) ? settings.generatedImages as Array<{ fullUrl?: string; url?: string; thumbUrl?: string; assetId?: string; type?: string }> : [];
    const image = [...images].reverse().find(item => item && item.type !== 'video' && (item.fullUrl || item.url || item.thumbUrl));
    const fromList = image ? mediaUrl(image.fullUrl) || mediaUrl(image.url) || mediaUrl(image.thumbUrl) : '';
    const thumb = mediaUrl(settings._ossThumbnailUrl) || (image ? mediaUrl(image.thumbUrl) : '');
    const url = fromList || mediaUrl(node.content) || mediaUrl(settings._canvasDisplayPreviewUrl) || mediaUrl(settings._ossRemoteUrl) || thumb;
    if (!url) return null;
    return { url, thumbUrl: thumb || url, assetId: image?.assetId };
}

export function storyboardPictures(nodes: Array<{ type?: string; nodeName?: string; content?: unknown; settings?: Record<string, unknown> }>, episodeId: string): StoryboardPicture[] {
    const found = new Map<number, StoryboardPicture>();
    for (const node of nodes) {
        if (node.type !== 'gen-image') continue;
        const settings = node.settings || {};
        const parts = String(settings.scriptRef || '').split(':');
        const named = String(node.nodeName || '').match(/^S(\d+)\b/);
        const sceneNumber = parts[0] === 'board' && parts[1] === episodeId ? Number(parts[2]) : settings.scriptKind === '分镜图' && named ? Number(named[1]) : 0;
        if (!sceneNumber) continue;
        const image = storyboardImageUrl(node);
        if (!image) continue;
        found.set(sceneNumber, { sceneNumber, ...image });
    }
    return [...found.values()].sort((left, right) => left.sceneNumber - right.sceneNumber);
}

function spokenChars(text: string): number {
    const quoted = [...text.matchAll(/[「“"]([^」”"]+)[」”"]/g)].reduce((sum, item) => sum + item[1].length, 0);
    if (quoted) return quoted;
    return [...text.matchAll(/(?:^|\n)\s*[^：:\n]{1,12}[：:]\s*([^\n]+)/g)].reduce((sum, item) => sum + item[1].replace(/\s/g, '').length, 0);
}

function actionFloor(text: string): number {
    if (/特写|物件|道具/.test(text)) return 4;
    if (/近景/.test(text)) return 5;
    if (/全景|远景|环境/.test(text)) return 7;
    if (/中景/.test(text)) return 6;
    return 6;
}

export function guessSceneBeats(episode: Episode, ceilingSeconds: number): SceneBeat[] {
    const scenes = episode.scenes || [];
    const ceiling = Math.max(4, Math.round(ceilingSeconds) || 15);
    const seconds = scenes.map(scene => Math.min(ceiling, Math.max(4, Math.ceil(spokenChars(scene.content || '') / 5), actionFloor(scene.content || ''))));
    return scenes.map((scene, index) => {
        const next = scenes[index + 1];
        const linkNext = Boolean(next) && scene.location && scene.location === next.location && seconds[index] + seconds[index + 1] <= ceiling;
        return { sceneNumber: scene.sceneNumber, speechSeconds: Math.ceil(spokenChars(scene.content || '') / 5), actionSeconds: actionFloor(scene.content || ''), seconds: seconds[index], linkNext: Boolean(linkNext), note: '' };
    });
}

export function parseSceneBeats(text: string, sceneNumbers: number[], ceilingSeconds: number): SceneBeat[] | null {
    const ceiling = Math.max(4, Math.round(ceilingSeconds) || 15);
    const found = new Map<number, SceneBeat>();
    for (const line of text.split('\n')) {
        const match = line.trim().match(/^S(\d+)\s+说话\s*(\d+)\s+动作\s*(\d+)\s+建议\s*(\d+)\s+(接|切)(?:\s+(.*))?$/);
        if (!match) continue;
        const sceneNumber = Number(match[1]);
        found.set(sceneNumber, {
            sceneNumber,
            speechSeconds: Math.min(ceiling, Number(match[2])),
            actionSeconds: Math.min(ceiling, Number(match[3])),
            seconds: Math.min(ceiling, Math.max(1, Number(match[4]))),
            linkNext: match[5] === '接',
            note: (match[6] || '').trim(),
        });
    }
    if (sceneNumbers.some(scene => !found.has(scene))) return null;
    return sceneNumbers.map(scene => found.get(scene)!);
}

export function packSceneBeats(episode: Episode, model: VideoPromptModel, ceilingSeconds: number, beats: SceneBeat[], extraction?: ExtractionResult): VideoClipPlan[] {
    const frames = rawFrames(episode, extraction);
    if (!frames.length) return [];
    const spec = VIDEO_PROMPT_MODELS[model];
    const ceiling = clampVideoDuration(model, ceilingSeconds);
    const byScene = new Map(beats.map(beat => [beat.sceneNumber, beat]));
    const natural = (sceneNumber: number) => {
        const value = Math.round(byScene.get(sceneNumber)?.seconds || 0);
        return Math.min(ceiling, Math.max(1, value || 6));
    };
    const groups: Array<Array<{ sceneNumber: number; seconds: number }>> = [];
    let current: Array<{ sceneNumber: number; seconds: number }> = [];
    let sum = 0;
    const close = () => {
        if (!current.length) return;
        const durations = current.map(item => item.seconds);
        const total = durations.reduce((item, value) => item + value, 0);
        if (total < spec.min) durations[durations.length - 1] += spec.min - total;
        groups.push(durations.map((seconds, index) => ({ sceneNumber: current[index].sceneNumber, seconds })));
        current = [];
        sum = 0;
    };
    frames.forEach((frame, index) => {
        const seconds = spec.crossScene ? natural(frame.sceneNumber) : Math.min(ceiling, Math.max(spec.min, natural(frame.sceneNumber)));
        const next = frames[index + 1];
        const nextSeconds = next ? natural(next.sceneNumber) : 0;
        if (current.length && sum + seconds > ceiling) close();
        current.push({ sceneNumber: frame.sceneNumber, seconds });
        sum += seconds;
        const beat = byScene.get(frame.sceneNumber);
        const canJoin = spec.crossScene && Boolean(next) && sum + nextSeconds <= ceiling;
        const link = canJoin && Boolean(beat?.linkNext);
        const short = canJoin && sum < spec.min;
        if (!link && !short) close();
    });
    close();
    return groups.map((group): VideoClipPlan => {
        const tagged = group.map((item, index) => {
            const frame = frames.find(entry => entry.sceneNumber === item.sceneNumber)!;
            return { ...frame, imageTag: `@图片${index + 1}`, h3Tag: `<Picture ${index + 1}>` };
        });
        const shotDurations = group.map(item => item.seconds);
        const durationSeconds = shotDurations.reduce((item, value) => item + value, 0);
        const sceneNumbers = tagged.map(frame => frame.sceneNumber);
        return {
            index: 0,
            heading: `Clip 0 ${sceneLabel(sceneNumbers)} 总时长 ${durationSeconds}s`,
            durationSeconds,
            sceneNumbers,
            shotDurations,
            format: model === 'h3' ? (tagged.length > 1 ? 'reference' : 'first-frame') : 'seedance' as const,
            frames: tagged,
        };
    }).map((clip, index) => ({ ...clip, index: index + 1, heading: clip.heading.replace('Clip 0', `Clip ${index + 1}`) }));
}

const RHYTHM_RULES = `你在对照三样东西给每一场估时长：剧本、分镜剧本、分镜成图。不写视频提示词。信息已经够用，不要提问。
不要沿用任何旧秒数，也不要按景别套一个固定秒数。每一场的秒数只从这一次看见的画面和读到的文字里算。
先看附上的成图：景别、人物正在做什么、衣服、道具、场景远近、画面里要让观众看清的信息。图里没有的不要写成看见了。没有成图的场次，只按剧本和分镜剧本估，并在原因里写明没看见画面。
再读这一场的分镜剧本：
- 说话时长 = 对白和旁白的字数 ÷ 5，向上取整。没有台词就是 0。
- 动作时长 = 图里这个动作真正做完要多少秒。一边说话一边动作，取较长的那个。
- 沉默、凝视、开门、走路、推镜扫环境，按画面需要的呼吸给够，不要压到最短。
- 单场不超过给出的上限。短于 4 秒、又和下一场是同一个动作的前后，写成「接」。
上下场怎么接：图和剧情都接得上的连续动作写「接」。地点、时间或情绪断开写「切」。不要为了凑满上限把断开的场接在一起。SD 2.0 不能跨场，每场都写「切」。
输出只能是：
## 节奏
每场单独一行：S场号 说话N 动作N 建议N 接或切 一句原因
场号和顺序不得改，不得缺场。原因要写出是从画面还是从对白看出来的。`;

export function buildRhythmRequest(input: { model: VideoPromptModel; ceilingSeconds: number; episode: Episode; extraction?: ExtractionResult; seen: number[] }): { system: string; user: string } {
    const episode = input.episode;
    const ceiling = clampVideoDuration(input.model, input.ceilingSeconds);
    const scenes = (episode.scenes || []).map(scene => [`S${scene.sceneNumber} ${scene.location || '未命名场次'} ${input.seen.includes(scene.sceneNumber) ? '已附上成图，秒数以这张图里的动作为准' : '没有成图，只按文字估'}`, scene.shotSize ? `景别：${scene.shotSize}` : '', scene.content].filter(Boolean).join('\n')).join('\n\n');
    const shots = (episode.shots || []).map(shot => `镜头${shot.shot_no} ${shot.shot_type} ${shot.scene} ${shot.camera}\n${shot.description}\n${shot.dialogue}`).join('\n\n');
    const roster = [
        ...(input.extraction?.characters || []).map(item => `角色 ${item.name}：${item.description}`),
        ...(input.extraction?.scenes || []).map(item => `场景 ${item.name}：${item.description}`),
        ...(input.extraction?.props || []).map(item => `道具 ${item.name}：${item.description}`),
    ].join('\n');
    const screenplay = episodeSource(episode) || episode.content || '（剧本是空的）';
    const boardScript = episode.expandedScript?.trim() && episode.expandedScript.trim() !== screenplay.trim() ? episode.expandedScript.trim() : '';
    const user = [
        `【模型】${VIDEO_PROMPT_MODELS[input.model].label}，单条上限 ${ceiling} 秒。${input.model === 'sd2.0' ? '一场一条，每场都写切。' : '连续场可以接在同一条里，但每条加起来不得超过上限。'}`,
        '时长不要照抄任何旧数字。先看每张分镜图，再读这一场的剧本和分镜剧本，然后给出建议秒数。',
        roster ? `【角色、场景、道具】\n${roster}` : '',
        `【剧本】\n${screenplay}`,
        boardScript ? `【分镜剧本】\n${boardScript}` : '',
        shots ? `【分镜表】\n${shots}` : '',
        `【分镜场次】\n${scenes}`,
        '请逐张看图，逐场读完上面的文字，再给出每一场的时长。',
    ].filter(Boolean).join('\n\n');
    return { system: RHYTHM_RULES, user };
}

const SHARED_RULES = `先读完剧本和每一张分镜图，再写提示词。信息已经够用，不要向用户提问。
时间段按计划里的秒数写。对白没说完就不要把这一段写短。计划留出的空镜和停顿要保留，不要为了填满上限加戏。
输出只能有三节，标题单独成行：
## 审阅
## 视频提示词
## 背景音乐
审阅用短句核对：剧情顺序有没有被分镜盖住、每个人物和场景由哪张分镜图锁定、缺了哪张图、时长和画幅是不是用户选的。不要复述全文。
视频提示词按给出的 Clip 计划逐条写。条数、表头、场号、秒数、图片编号都不得改。每条用单独一行「### 」加上计划表头做分隔，分隔行下面不要再写表头。H3 正文不要写表头，直接写官方格式。
不得新增剧本没有的人物、地点、对白和情节。对白逐字使用剧本原文。不要写血腥和色情画面。`;

const MUSIC_RULES = `「## 背景音乐」是交给音乐模型的中文提示词，不是视频正文。
默认写成纯音乐、无人声的视频配乐。对白、旁白、环境声、动作声留在视频提示词里。
只有剧本明确要求唱一首歌时才写人声，并写明语种；否则必须出现「纯音乐、无人声」。
顺序：本片配乐用途 → 从剧本情绪得出的一个主曲风 → 情绪如何推进 → 速度 → 主奏和氛围各一层 → 开头建立、中段推进、结尾收束 → 时长。
时长等于全部 Clip 秒数之和。超过 360 秒就写成 360 秒，并在审阅里说明。
不要写工具名，不要要求复刻某位歌手或现成旋律。剧情里的收音机、舞台声写在视频提示词里，不要塞进这条配乐。`;

const DETAIL_RULES = `每条都写详细，不要缩成梗概。一个时间段里写全这五样，缺一不可：
1. 主体：谁，用对应的图片编号锁住图里已经看见的脸、衣服、体态。
2. 场景和道具：只写这张分镜图里看得到的空间、光和物件。
3. 动作：从这一秒的起始姿态写到做完，写明手脚和视线。
4. 镜头：这一段只有一个运镜。
5. 声音：对白逐字用分镜剧本原文，并写环境声和动作声。
时间段从 0 接上，不重叠，加起来等于这条的实际秒数。图里没有的人、字和道具不要写进画面。`;

function modelRules(model: VideoPromptModel): string {
    if (model === 'sd2.5') return `你在写 Seedance 2.5 视频提示词。单条 4–30 秒，不得超过 30 秒。
表头格式固定为「Clip X 场Y 总时长 Ns」。两场写场a+b，三场及以上连续场写场a-c。
计划里的一场可以独占一条；计划把连续场合在一条里时，场面调度按场写清场景、起始位置、行动过程、落幕状态，场与场用分号隔开，并写「→ 切场至@图片N」。
正文用时间段盖住全部秒数，段与段不重叠、不改计划里的秒数。每段只写一个动作：谁在什么场景里做什么，镜头怎么动，光和材质是什么。用 @图片N 锁定该场分镜图里的人物外形、服装、场景和构图。
同一条里写下剧情里听得见的声音：引号里的对白、环境声、动作声。画幅另起一行写「画幅 比例」。
${DETAIL_RULES}`;
    if (model === 'sd2.0') return `你在写 Seedance 2.0 视频提示词。单条 4–15 秒，不得超过 15 秒，一条只许一场。
表头格式固定为「Clip X 场Y 总时长 Ns」，Y 只能是一个场号。
正文用时间段盖住全部秒数，段与段不重叠。每段只写一个动作：谁在什么场景里做什么，镜头怎么动，光和材质是什么。用 @图片1 锁定这一张分镜图的人物外形、服装、场景和构图。
同一条里写下剧情里听得见的声音：引号里的对白、环境声、动作声。画幅另起一行写「画幅 比例」。不要把下一场写进来。
${DETAIL_RULES}`;
    return `你在写 MiniMax H3 官方提示词，中文，24fps，单条 4–30 秒，不得超过 30 秒。不要用旧式中文分节模板。不要缩成梗概，每个字段都写成能直接开拍的完整句子。
计划标明「首帧」时，这条只有一张分镜图。视频提示词第一行必须是：
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.
空一行后只写这三行：
integrated_multimodal_description: [Shot 1] 先写这张图里已经看见的人物、服装、构图和场景，再写动作怎么开始、镜头怎么移动、最后停在哪一帧。把时长和画幅写进这一句。
overall_soundscape: 对白、环境声、动作声。对白逐字。
non_diegetic_music: 与背景音乐同一方向的配乐短句，不写对白。
计划标明「多参考」时，不要把每张图都当成首帧。按这个结构写：
subject_definitions:
<Picture N>: 这张分镜图锁定的人物、服装、场景和构图。
summary: 时长、画幅、这一条要完成的事件，以及每张图负责什么。
retention_analysis: 每张图要保留的外形和空间。图里没有要求出现的字幕、标志和乱码不要保留。
detailed_description: [Shot 1] 按计划秒数写动作。用到哪张图，就在那一镜写出 <Picture N>。
overall_soundscape: 对白、环境声、动作声。
non_diegetic_music: 与背景音乐同一方向，不写对白。
${DETAIL_RULES}`;
}

export function videoPromptSystem(model: VideoPromptModel): string {
    return [modelRules(model), SHARED_RULES, MUSIC_RULES].join('\n\n');
}

function ranges(durations: number[]): string {
    let cursor = 0;
    return durations.map(duration => {
        const start = cursor;
        cursor += duration;
        return `${start}-${cursor}秒（${duration}秒）`;
    }).join('，');
}

export function buildVideoPromptRequest(input: VideoPromptRequest & {
    outline: string;
    episode: Episode;
    extraction?: ExtractionResult;
    style?: string;
    beats?: SceneBeat[];
}): { system: string; user: string; plan: VideoClipPlan[] } {
    const ratio = normalizeVideoRatio(input.ratio);
    const ceiling = clampVideoDuration(input.model, input.durationSeconds);
    const plan = input.beats?.length ? packSceneBeats(input.episode, input.model, ceiling, input.beats, input.extraction) : planVideoClips(input.episode, input.model, input.durationSeconds, input.extraction);
    if (!plan.length) throw new Error('先完成分镜图，再写视频提示词');
    const episode = input.episode;
    const script = [
        episodeSource(episode),
        episode.expandedScript && episode.expandedScript.trim() !== episode.content.trim() ? episode.expandedScript.trim() : '',
        episode.emotionKeywords?.length ? `情绪：${episode.emotionKeywords.join('、')}` : '',
    ].filter(Boolean).join('\n\n');
    const shots = (episode.shots || []).map(shot => `镜头${shot.shot_no} ${shot.shot_type} ${shot.scene} ${shot.duration}秒 ${shot.camera}\n${shot.description}\n${shot.dialogue}`).join('\n\n');
    const clips = plan.map(clip => {
        const format = clip.format === 'first-frame' ? '首帧' : clip.format === 'reference' ? '多参考' : 'Seedance';
        let cursor = 0;
        const boards = clip.frames.map((frame, index) => {
            const duration = clip.shotDurations[index];
            const window = `${cursor}-${cursor + duration}秒（${duration}秒）`;
            cursor += duration;
            return [
                `${frame.imageTag} 对应 ${frame.h3Tag} · S${frame.sceneNumber} ${frame.location} · 本段 ${window}`,
                frame.lock ? `锁定：${frame.lock}` : '',
                `文案：${frame.content}`,
                frame.imagePrompt ? `分镜图：${frame.imagePrompt}` : '分镜图：还没有单独的生图提示词，按文案和剧本写，不要假装已经有画面。',
            ].filter(Boolean).join('\n');
        }).join('\n');
        return `${clip.heading}\n写法：${format}\n画幅：${ratio}\n时间分配：${ranges(clip.shotDurations)}\n${boards}`;
    }).join('\n\n');
    const total = plan.reduce((sum, clip) => sum + clip.durationSeconds, 0);
    const user = [
        `【模型】${VIDEO_PROMPT_MODELS[input.model].label}`,
        input.beats?.length
            ? `【节奏】单条上限 ${ceiling} 秒，画幅 ${ratio}。各条实际时长已经按对白、动作和分镜成图估过，合计 ${total} 秒。不要把每条改回上限，也不要把对白说不完。背景音乐按合计时长写。\n${input.beats.map(beat => `S${beat.sceneNumber} 建议${beat.seconds}秒 ${beat.linkNext ? '接下一场' : '这里切开'}${beat.note ? `：${beat.note}` : ''}`).join('\n')}`
            : `【用户选择】每条视频 ${plan[0].durationSeconds} 秒，画幅 ${ratio}。全部 Clip 合计 ${total} 秒，背景音乐按这个时长写。`,
        input.style?.trim() ? `【视觉基调】${input.style.trim()}` : '',
        input.outline.trim() ? `【全剧大纲】\n${input.outline.trim()}` : '',
        `【本集】Ep${episode.index} ${episode.title}\n${script || '（本集正文是空的，只根据分镜文案写，不要补剧情）'}`,
        shots ? `【分镜表】\n${shots}` : '',
        `【必须遵守的 Clip 计划】\n${clips}`,
        '请先审阅剧本和这些分镜图，再按计划写出视频提示词和背景音乐。',
    ].filter(Boolean).join('\n\n');
    return { system: videoPromptSystem(input.model), user, plan };
}

function section(text: string, title: string): string {
    const match = new RegExp(`^##\\s*${title}\\s*$`, 'm').exec(text);
    if (!match) return '';
    const rest = text.slice(match.index + match[0].length);
    const next = rest.search(/^##\s+/m);
    return (next === -1 ? rest : rest.slice(0, next)).trim();
}

export function takeVideoPrompt(text: string, plan: VideoClipPlan[]): Pick<EpisodeVideoPrompt, 'review' | 'clips' | 'musicPrompt'> {
    const review = section(text, '审阅');
    const video = section(text, '视频提示词');
    const musicPrompt = section(text, '背景音乐');
    if (!review || !video || !musicPrompt) throw new Error('提示词缺少审阅、视频提示词或背景音乐');
    const prompts = video.split(/^###\s+/m).map(item => item.trim()).filter(Boolean);
    if (prompts.length !== plan.length) throw new Error(`需要 ${plan.length} 条视频提示词，实际 ${prompts.length} 条`);
    const clips = plan.map((clip, index) => {
        const lines = prompts[index].split('\n');
        while (lines[0] && (lines[0].trim() === clip.heading || /^Clip\s+\d+\s+场/.test(lines[0].trim()))) lines.shift();
        const body = lines.join('\n').trim();
        const prompt = clip.format === 'seedance' ? `${clip.heading}\n${body}`.trim() : body;
        return { title: clip.heading, prompt, durationSeconds: clip.durationSeconds, sceneNumbers: clip.sceneNumbers };
    });
    if (clips.some(clip => clip.prompt.length < 20)) throw new Error('有一条视频提示词过短');
    return { review, musicPrompt, clips };
}
