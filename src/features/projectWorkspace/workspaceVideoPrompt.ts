export type WorkspaceVideoClip = {
    number: number;
    title: string;
    prompt: string;
    model?: string;
    ratio?: string;
    resolution?: string;
    duration?: string;
    references: string[];
    shot?: true;
};

type WorkspaceVideoDraft = WorkspaceVideoClip & { imagePaths: string[]; documentPath: string; scene?: true };

export type WorkspaceVideoImport = {
    clips: WorkspaceVideoDraft[];
    skipped?: string[];
};

const MAX_VIDEO_SECONDS = 30;
const MAX_VIDEO_IMAGES = 9;
const clipHeading = /^#{1,6}[ \t]+((Clip|Shot|S|镜头)[ \t]*(\d+|[A-Z])\b[^\n]*)$/gim;
const promptFence = /^ {0,3}(\x60{3,}|~{3,})[^\n]*\n([\s\S]*?)^ {0,3}\1[ \t]*$/gm;
const imageAssignment = /`?@图片\s*(\d+)`?\s*[=＝]/g;
const imageMention = /@图片\s*(\d+)/g;
const secondsPattern = /(\d+(?:\.\d+)?)\s*(?:s\b|秒)/i;

function markdownBlock(text: string, title: RegExp): string {
    const headings = [...text.matchAll(/^(#{1,6})[ \t]+(.+)$/gm)];
    const index = headings.findIndex(heading => title.test(heading[2].trim()));
    if (index < 0) return '';
    const heading = headings[index];
    const next = headings.slice(index + 1).find(item => item[1].length <= heading[1].length);
    return text.slice(heading.index + heading[0].length, next?.index).trim().replace(/\n[ \t]*---[ \t]*$/, '').trim();
}

function plainPrompt(section: string) {
    const slate = markdownBlock(section, /^(?:A\s*[·.、:：]\s*)?表头/);
    const staging = markdownBlock(section, /^(?:B\s*[·.、:：]\s*)?场面调度/);
    const shots = markdownBlock(section, /^(?:C\s*[·.、:：]\s*)?(?:镜头块|逐镜提示词)/);
    const body = markdownBlock(section, /^(?:(?:视频)?(?:生成)?提示词(?:正文)?|(?:Video )?Prompt)\s*[:：]?\s*$/i)
        || section.match(/^【(?:场面调度|生成目标)】[\s\S]*?(?=^#{1,6}[ \t]+|(?![\s\S]))/m)?.[0].trim();
    return { slate, staging, shots, prompt: shots ? [slate, staging, shots].filter(Boolean).join('\n\n') : body };
}

function plainReferences(prompt: string, refs: string[], descriptions: ReadonlyMap<string, string>, usedOnly: boolean) {
    const slots = new Map<number, string>();
    const references: string[] = [];
    const used = new Set([...prompt.matchAll(imageMention)].map(match => Number(match[1])));
    refs.forEach((ref, index) => {
        const number = index + 1;
        const description = /非素材库/.test(ref) ? descriptions.get(ref.split(/[（(]/, 1)[0].trim()) : undefined;
        if (description) slots.set(number, `（${description}）`);
        else if (!usedOnly || used.has(number)) slots.set(number, `@图片${references.push(ref)}`);
    });
    return { prompt: prompt.replace(imageMention, (_, slot: string) => slots.get(Number(slot))!), references };
}

/** 使用稿件标明的镜号区间和时长，原样保留各镜正文。 */
function splitPlainPrompt(section: string, body: ReturnType<typeof plainPrompt>, seconds: number, references: string[]) {
    const rows = [...markdownBlock(section, /^(?:降级方案|拆分方案)/).matchAll(
        /^\s*\|\s*([\w-]+)\s*\|\s*(\d+-\d+)\s*[~～—–至]\s*(\d+-\d+)\s*\|\s*(\d+)\s*(?:s|秒)\s*\|([^|]*)/gim,
    )];
    if (rows.length < 2 || rows.reduce((sum, row) => sum + Number(row[4]), 0) !== seconds) return [];
    const shots = [...body.shots.matchAll(/^\s*[「“]?镜头\s*(\d+-\d+)\s*[:：]/gm)];
    const commonEnd = body.shots.search(/\n\s*(?:禁止生成|统一约束|【定向约束】)/);
    const common = commonEnd === -1 ? '' : body.shots.slice(commonEnd).trim();
    const [staging, ...ambience] = body.staging.split(/\n\s*\n/);
    const cues = staging.split(/[；;]/);
    const firstCue = cues.findIndex(line => /^\s*镜头\s*\d+-\d+/.test(line));
    const setup = (firstCue === -1 ? cues : cues.slice(0, firstCue)).join('；');
    const parts = [];
    let start = 0;
    for (const [, title, first, last, duration, notes] of rows) {
        const end = shots.findIndex((shot, i) => i >= start && shot[1] === last);
        if (shots[start]?.[1] !== first || end < start || Number(duration) < 1 || Number(duration) > MAX_VIDEO_SECONDS) return [];
        const ids = new Set(shots.slice(start, end + 1).map(shot => shot[1]));
        let include = false;
        const localCues = firstCue < 0 ? [] : cues.slice(firstCue).filter(cue => {
            const id = cue.match(/^\s*镜头\s*(\d+-\d+)/)?.[1];
            if (id) include = ids.has(id);
            return include;
        });
        const shotText = body.shots.slice(shots[start].index, shots[end + 1]?.index ?? (commonEnd < 0 ? undefined : commonEnd)).trim();
        const lead = start === 0 ? setup : notes.match(/承接[^；;]+/)?.[0].trim() || '';
        const scene = start > 0 ? setup.match(/(?:场景|空景|背景)[^@。；]{0,12}(@图片\s*\d+)/)?.[1] : undefined;
        const prompt = [lead, localCues.join('；'), ...ambience, shotText, common].filter(Boolean).join('\n\n');
        const used = new Set([...prompt.matchAll(imageMention)].map(match => Number(match[1])));
        const extraRefs = start === 0 ? [] : references.flatMap((ref, index) => {
            const name = ref.split(/[（(]/, 1)[0].trim();
            const mention = `@图片${index + 1}`;
            return name && prompt.includes(name) && !used.has(index + 1)
                && mention !== scene && !/非素材库/.test(ref) ? [`${name}${mention}`] : [];
        });
        parts.push({ title, duration: duration + 's', prompt: [
            `${title}｜总时长 ${duration}s`, scene && `场景参考：${scene}`, extraRefs.length ? `素材外观参考：${extraRefs.join('、')}` : '',
            prompt,
        ].filter(Boolean).join('\n\n') });
        start = end + 1;
    }
    return start === shots.length ? parts : [];
}

export function parseWorkspaceVideoPrompt(markdown: string): WorkspaceVideoClip[] {
    const text = markdown.replace(/\r\n?/g, '\n');
    // 屏蔽代码块里的 Markdown 标题，避免把提示词正文误拆成 Clip。
    const outline = text.replace(promptFence, block => block.replace(/[^\n]/g, ' '));
    const headings = [...outline.matchAll(clipHeading)].filter(heading => /^\d+$/.test(heading[3]) || /^clip$/i.test(heading[2]));
    if (!headings.length) {
        const single = outline.match(/^#[ \t]+(.*(?:视频.*(?:提示词|prompt)|video.*prompt).*)$/im);
        if (single && plainPrompt(text.slice(single.index! + single[0].length)).prompt) {
            return parseWorkspaceVideoPrompt(text.replace(single[0], `# Clip 1 ｜ ${single[1]}`));
        }
    }
    if (!headings.length) return [];
    const header = outline.slice(0, headings[0].index);
    const settings = new Map<number, string[]>();
    const listed = new Map<number, string[]>();
    for (const line of header.split('\n')) {
        const table = /^\s*\|\s*Clip\s*(\d+)\b[^|]*\|(.+)/i.exec(line);
        if (table) settings.set(Number(table[1]), table[2].split('|').map(value => value.trim()));
        const order = /^\s*[-*]?\s*Clip\s*(\d+)\s*←\s*(.+)$/i.exec(line);
        if (order) listed.set(Number(order[1]), order[2].split(/[、，,]/).map(value => value.trim()).filter(Boolean));
    }
    const numbers = new Set<number>();
    const clipNumber = (value: string) => /^\d+$/.test(value) ? Number(value) : value.toUpperCase().charCodeAt(0) - 64;
    let nextNumber = Math.max(...headings.map(heading => clipNumber(heading[3])));
    let previousModel: string | undefined;
    return headings.flatMap((heading, index) => {
        const number = clipNumber(heading[3]);
        const label = heading[2] + ' ' + heading[3];
        if (numbers.has(number)) throw new Error(label + ' 的标题重复');
        numbers.add(number);
        const start = heading.index + heading[0].length;
        const section = text.slice(start, headings[index + 1]?.index);
        const plain = plainPrompt(section);
        const fenced = [...section.matchAll(promptFence)][0]?.[2].trim();
        const prompt = fenced || plain.prompt;
        if (!prompt) throw new Error(label + ' 未找到视频提示词正文');
        const metadata = section.replace(promptFence, '');
        const refs = new Map<number, string>();
        for (const line of metadata.split('\n')) {
            if (!/引用清单|参考清单|附件顺序|^\s*(?:[-*]\s*)?`?@图片\s*\d+`?\s*[=＝]/.test(line)) continue;
            const markers = [...line.matchAll(imageAssignment)];
            markers.forEach((marker, position) => {
                const slot = Number(marker[1]);
                const value = line.slice(marker.index + marker[0].length, markers[position + 1]?.index)
                    .replace(/[、，,；;→\s]+$/, '').trim();
                if (!slot || !value || refs.has(slot)) throw new Error(label + ' 的 @图片 编号重复或缺少素材名');
                refs.set(slot, value);
            });
        }
        const references = refs.size ? Array.from({ length: refs.size }, (_, i) => refs.get(i + 1) || '') : listed.get(number) || [];
        if (references.some(value => !value) || [...prompt.matchAll(imageMention)].some(match => !references[Number(match[1]) - 1])) {
            throw new Error(label + ' 的 @图片 编号缺少对应素材，请检查引用清单');
        }
        if (/@(?:视频|音频)\s*\d+/.test(prompt)) throw new Error(label + ' 的自动连线目前只支持图片引用');
        const [modelCell, modeCell, ratioCell, resolutionCell, durationCell] = settings.get(number) || [];
        if (modeCell && /首帧|尾帧|编辑|延长/.test(modeCell)) throw new Error(label + ' 请使用全能参考模式的提示词');
        const shot = heading[2].toLowerCase() !== 'clip';
        const shotModel = shot ? heading[1].split(/[|｜]/).at(-1)?.match(/(?:Seedance|Kling|可灵|即梦)\s*\d+(?:\.\d+)?/i)?.[0] : undefined;
        const paramLine = /(?:生成参数|通用参数|参数)[：:][^\n]*/;
        const params = section.split(/^#/m, 1)[0].match(paramLine)?.[0] || header.match(paramLine)?.[0];
        const parameterModel = params?.split(/[|｜]/).find(value => /(?:Seedance|Kling|可灵)\s*\d/i.test(value))?.replace(/^[^:：]+[：:]\s*/, '').trim();
        const modelName = modelCell?.replace(/[\x60*]/g, '').trim() || shotModel || parameterModel;
        const model = modelName === '同上' ? previousModel : modelName;
        previousModel = model;
        const ratio = (ratioCell || params || header.match(/(?:画幅|比例)[：:][^\n]*/)?.[0])?.match(/\d+\s*[:：]\s*\d+/)?.[0].replace(/\s/g, '').replace('：', ':');
        const resolution = (resolutionCell || params)?.match(/\d+p|[24]k/i)?.[0];
        const seconds = durationCell?.match(secondsPattern)?.[1] || heading[1].match(secondsPattern)?.[1] || plain.slate.match(secondsPattern)?.[1]
            || params?.match(/时长\s*[：:]?\s*(\d+(?:\.\d+)?)\s*(?:s\b|秒)/i)?.[1];
        const duration = seconds ? seconds + 's' : undefined;
        const base = { number, title: heading[1].trim(), model, ratio, resolution, duration, shot: shot || undefined } as const;
        const props = markdownBlock(header, /^非素材库道具/) + '\n' + markdownBlock(section, /^非素材库道具/);
        const descriptions = new Map([...props.matchAll(/^\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/gm)].map(row => [row[1], row[2]]));
        const parts = !fenced && !shot && Number(seconds) > MAX_VIDEO_SECONDS && plain.shots ? splitPlainPrompt(section, plain, Number(seconds), references) : [];
        if (Number(seconds) > MAX_VIDEO_SECONDS && !parts.length) throw new Error(label + ' 超过 30 秒，请按镜头拆分');
        return (parts.length ? parts : [{ title: base.title, duration, prompt }]).map((part, i) => {
            const resolved = plainReferences(part.prompt, references, descriptions, !!parts.length);
            if (resolved.references.length > MAX_VIDEO_IMAGES) throw new Error(label + ' 的自动连线支持每段最多 9 张参考图');
            return { ...base, ...part, ...resolved, number: i ? ++nextNumber : number };
        });
    });
}

/** 每份场次文档各自成片。共用图片只连一次，逐镜提示词改用成片的统一编号。 */
export function groupWorkspaceVideoShots(markdown: string, drafts: readonly WorkspaceVideoDraft[]): WorkspaceVideoDraft[] {
    if (!drafts.length) return [];
    const header = markdown.split(clipHeading, 1)[0];
    const title = header.match(/^#[ \t]+(.+)$/m)?.[1].split(/[|｜]/)[0].trim()
        || drafts[0].documentPath.split('/').at(-1)!.replace(/\.(?:md|markdown)$/i, '');
    const declared = header.match(/(?:场次总时长|全场总时长|总时长)\s*[：:]?\s*(\d+(?:\.\d+)?)\s*(?:s\b|秒)/i);
    const timed = drafts.map(draft => {
        const seconds = draft.duration ? Number(draft.duration.slice(0, -1)) : 0;
        if (seconds > MAX_VIDEO_SECONDS) throw new Error(`${draft.title} 超过 30 秒，请按镜头拆分`);
        if ((draft.shot || draft.duration) && (!Number.isInteger(seconds) || seconds <= 0)) throw new Error(`${draft.title} 缺少有效的整秒时长`);
        return { draft, seconds };
    });
    const total = timed.reduce((sum, shot) => sum + shot.seconds, 0);
    if (declared && drafts.every(draft => draft.shot) && Number(declared[1]) !== total) {
        throw new Error(`${title} 标注 ${declared[1]} 秒，但镜头合计 ${total} 秒`);
    }

    const clips: WorkspaceVideoDraft[] = [];
    let shots: typeof timed = [];
    let duration = 0;
    let paths = new Set<string>();
    const flush = () => {
        if (!shots.length) return;
        const imagePaths: string[] = [];
        const references: string[] = [];
        let start = 0;
        const timeline = shots.map(({ draft, seconds }) => {
            const slots = draft.imagePaths.map((path, index) => {
                const previous = path ? imagePaths.indexOf(path) : -1;
                if (previous !== -1) return previous + 1;
                references.push(draft.references[index]);
                return imagePaths.push(path);
            });
            const end = start + seconds;
            const prompt = draft.prompt.replace(imageMention, (_, number: string) => `@图片${slots[Number(number) - 1]}`);
            const section = `【${start}–${end}s｜${draft.title}】\n${prompt}`;
            start = end;
            return section;
        });
        const first = shots[0].draft;
        clips.push({ ...first, scene: true, shot: undefined, title, duration: `${duration}s`, imagePaths, references,
            prompt: [`${title}｜总时长 ${duration}s`, '按下列时间轴依次切换镜头。每个镜头正文中的计时从该镜头开始。', ...timeline].join('\n\n'),
        });
        shots = [];
        duration = 0;
        paths = new Set();
    };
    for (const shot of timed) {
        if (!shot.draft.shot) {
            flush();
            clips.push(shot.draft);
            continue;
        }
        const shotPaths = shot.draft.imagePaths.filter(Boolean);
        if (duration + shot.seconds > MAX_VIDEO_SECONDS || new Set([...paths, ...shotPaths]).size > MAX_VIDEO_IMAGES) flush();
        shotPaths.forEach(path => paths.add(path));
        shots.push(shot);
        duration += shot.seconds;
    }
    flush();
    const sceneCount = clips.filter(clip => clip.scene).length;
    let part = 0;
    return clips.map(clip => clip.scene ? { ...clip, title: `${clip.title}${sceneCount > 1 ? ` · 第 ${++part} 段` : ''} · ${clip.duration}` } : clip);
}

