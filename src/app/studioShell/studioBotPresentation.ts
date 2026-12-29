import type { BotRun, BotRunEvent, BotTask } from './studioBots';
import type { StudioHomeChatAttachment } from './studioHomeChatMessages';

export type BotResource = { kind: 'start' | 'files' | 'browser' | 'images' | 'terminal' | 'attachment'; rootPath?: string; runId?: string; path?: string; url?: string; file?: StudioHomeChatAttachment };
export const BOT_IMAGE_FILE = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp)$/i;

export const BOT_VIDEO_FILE = /\.(?:mp4|webm|mov|m4v)$/i;
export const BOT_AUDIO_FILE = /\.(?:mp3|wav|m4a|aac|ogg|flac)$/i;
export const BOT_MEDIA_FILE = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp|mp4|webm|mov|m4v)$/i;
const INTERNAL_BOT_SIDECAR = /(?:^|[\\/])himg-[0-9a-f]{16,}(?:-\d+)*\.(?:prompt\.md|json)$/i;
const GENERATED_MEDIA_NAME = /^himg-[0-9a-f]{16,}(?:-\d+)*(\.[a-z0-9]+)$/i;

/** Internal prompt/metadata sidecars emitted by the image pipeline should not clutter chat or deliverables. */
export function isInternalBotArtifact(path: string): boolean {
    return INTERNAL_BOT_SIDECAR.test(path.trim());
}

/** Replace long auto-generated himg-<hash> filenames with a plain-language label while keeping the original path in title. */
export function formatBotArtifactName(path: string): string {
    const base = path.split(/[\\/]/).pop() || path;
    const match = GENERATED_MEDIA_NAME.exec(base);
    if (!match) return base;
    const ext = match[1].toLowerCase();
    return BOT_VIDEO_FILE.test(ext) ? `生成视频${ext}` : BOT_IMAGE_FILE.test(ext) ? `生成图片${ext}` : base;
}

export function botRunNotice(run: BotRun): string {
    const detail = run.detail?.trim() || '';
    const compact = (text: string) => text.replace(/[\s*`#]/g, '');
    const body = compact([run.content, ...(run.events || []).filter(event => event.kind === 'message').map(event => event.text)].join('\n'));
    if (detail.length > 30 && body.includes(compact(detail))) return '本轮还有待完成的内容，已有结果已保留，可以继续。';
    return detail;
}

export function botRunResources(task: BotTask, run: BotRun): BotResource[] {
    const urls = [...new Set((run.content.match(/https?:\/\/[^\s<>"'`）)\]，。；]+/gi) || []).map(url => url.replace(/[.,;:]+$/, '')))];
    const root = (run.rootPath || task.rootPath).replace(/\\/g, '/').replace(/\/$/, '');
    // A command can finish files before a later model/context error prevents task_result.
    const verified = run.steps.filter(step => step.ok && ['view_image', 'read_file'].includes(step.tool)).map(step => {
        const path = (step.meta || '').replace(/\\/g, '/');
        const relative = path.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? path.slice(root.length + 1) : path;
        return relative.startsWith('outputs/') && !relative.split('/').includes('..') ? relative : '';
    }).filter(Boolean);
    const files = [...new Set([...run.artifacts, ...run.edits.filter(edit => !edit.undone).map(edit => edit.relPath || edit.path), ...verified])];
    return [...urls.map(url => ({ kind: 'browser' as const, url })), ...files.filter(path => !isInternalBotArtifact(path) && (/\.(?:html?|pdf|docx?|docm|dotx|dotm|txt|md|markdown|prompt|zip|csv|srt|vtt)$/i.test(path) && !(urls.length && /\.html?$/i.test(path)) || BOT_MEDIA_FILE.test(path) || BOT_AUDIO_FILE.test(path))).map(path => ({ kind: 'files' as const, path }))]
        .map(resource => ({ ...resource, rootPath: run.rootPath || task.rootPath, runId: run.id }));
}

/** Keep stored replies intact; only hide generated delivery receipts in the chat view. */
export function botChatText(text: string, task: BotTask): string {
    if (/((?:显示|列出|告诉|提供|给我|查看|输出).{0,12}(?:路径|目录结构|源代码|文件清单)|(?:完整|绝对|相对|文件|保存)路径|source code|file paths?|directory (?:tree|structure))/i.test(task.prompt)) return text;
    const paths = task.runs.flatMap(run => [...run.artifacts, ...run.edits.map(edit => edit.relPath || edit.path)]).filter(Boolean);
    const isReceipt = (line: string) => /(?:outputs[\\/](?:bots|images)[\\/]|file:\/\/)/i.test(line) || !!task.rootPath && line.includes(task.rootPath) || paths.some(path => line.includes(path));
    const isHeading = (line: string) => /^(?:#{1,6}\s|\*\*[^*]+\*\*\s*$|[^\s*-].{0,30}[：:]\s*$)/.test(line.trim());
    let skipping = false, fenced = false;
    return text.split('\n').filter(line => {
        if (/^\s*```/.test(line)) { fenced = !fenced; return true; }
        if (fenced) return true;
        const title = line.replace(/[#*`：:]/g, '').trim();
        if (/^(?:技术依据与交付文件|已落盘|已保存文件|交付文件|文件清单|保存位置|成果路径|工作区文件|产出文件)$/.test(title)) { skipping = true; return false; }
        if (skipping && (!line.trim() || isHeading(line) || /^(?:两点说明|说明|注意|如果|后续|需要|接下来|本轮)/.test(title))) skipping = false;
        if (skipping) return false;
        return !isReceipt(line);
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

type BotThinkingEvent = { id: string; kind: 'thinking'; at: number; text: string; duration: number; live: boolean };
export type BotTranscriptEntry = { run: BotRun; event: BotRunEvent | BotThinkingEvent | { id: string; kind: 'delivery'; at: number } };
export function botTranscriptEntries(task: BotTask): BotTranscriptEntry[] {
    return task.runs.flatMap<BotTranscriptEntry>(run => {
        const events = run.events?.length ? run.events : run.content ? [{ id: 'legacy-message', kind: 'message' as const, text: run.content, at: run.startedAt }] : [];
        const entries: BotTranscriptEntry[] = events.filter(event => event.kind === 'message' && event.text?.trim()).map(event => ({ run, event: { ...event, text: botChatText(event.text!, task) } })).filter(entry => entry.event.text);
        const reasoning = events.filter(event => event.kind === 'reasoning' && event.text?.trim()), last = reasoning.at(-1);
        if (last) {
            const live = run.status === 'running' && !last.endedAt && events.at(-1)?.id === last.id;
            const duration = reasoning.reduce((sum, event) => sum + Math.max(0, (event.endedAt || events.find(next => next.at > event.at)?.at || run.finishedAt || event.at) - event.at), 0);
            entries.push({ run, event: { id: 'thinking', kind: 'thinking', at: last.at, text: reasoning.map(event => event.text).join('\n\n'), duration, live } });
        }
        if (run.status !== 'completed' || run.images.length || botRunResources(task, run).length || run.steps.some(step => step.tool === 'subagent')) entries.push({ run, event: { id: 'delivery', kind: 'delivery', at: run.finishedAt || Math.max(run.startedAt, ...events.map(event => event.at)) + .1 } });
        return entries;
    }).sort((a, b) => a.event.at - b.event.at);
}
