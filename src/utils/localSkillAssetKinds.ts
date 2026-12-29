/** 画布资产类型：图 → input-image，视频 → video-input，文案 → text-node，其余不进画布。 */

export type LocalSkillCanvasKind = 'image' | 'video' | 'text' | 'other';
export type LocalSkillCanvasSource = 'workspace' | 'local';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v']);
const AUDIO_MIME: Readonly<Record<string, string>> = {
    mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac',
};
export const LOCAL_SKILL_AUDIO_EXTS = Object.keys(AUDIO_MIME);
export const LOCAL_SKILL_AUDIO_MAX_BYTES = 80 * 1024 * 1024;
const AUDIO_EXTS = new Set(LOCAL_SKILL_AUDIO_EXTS);
const CANVAS_TEXT_EXTS = new Set(['md', 'markdown', 'txt', 'prompt', 'yaml', 'yml']);

export const LOCAL_SKILL_CANVAS_LIST_GLOB =
    '**/*.{md,markdown,txt,prompt,yaml,yml,png,jpg,jpeg,webp,gif,bmp,svg,mp4,webm,mov,m4v,mp3,wav,m4a,aac,ogg,flac}';

export function extOfLocalSkillName(name: string): string {
    const base = String(name || '')
        .replace(/\\/g, '/')
        .split('/')
        .pop() || '';
    const i = base.lastIndexOf('.');
    return i < 0 ? '' : base.slice(i + 1).toLowerCase();
}

export function isLocalSkillImageFile(name: string): boolean {
    return IMAGE_EXTS.has(extOfLocalSkillName(name));
}

export function isLocalSkillVideoFile(name: string): boolean {
    return VIDEO_EXTS.has(extOfLocalSkillName(name));
}

export function isLocalSkillAudioFile(name: string): boolean {
    return AUDIO_EXTS.has(extOfLocalSkillName(name));
}

export function isLocalSkillCanvasTextFile(name: string): boolean {
    const base = String(name || '')
        .replace(/\\/g, '/')
        .split('/')
        .pop() || '';
    if (/^skill(\.md)?$/i.test(base)) return true;
    return CANVAS_TEXT_EXTS.has(extOfLocalSkillName(base));
}

export function localSkillCanvasKind(name: string): LocalSkillCanvasKind {
    if (isLocalSkillImageFile(name)) return 'image';
    if (isLocalSkillVideoFile(name)) return 'video';
    if (isLocalSkillCanvasTextFile(name)) return 'text';
    return 'other';
}

export function localSkillCanvasSource(relPath: string): LocalSkillCanvasSource {
    const raw = String(relPath || '').trim();
    return /^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('/') ? 'local' : 'workspace';
}

export function mimeForLocalSkillMedia(name: string): string {
    const ext = extOfLocalSkillName(name);
    if (AUDIO_EXTS.has(ext)) return AUDIO_MIME[ext];
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'png') return 'image/png';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'bmp') return 'image/bmp';
    if (ext === 'svg') return 'image/svg+xml';
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'mp4' || ext === 'm4v') return 'video/mp4';
    return 'application/octet-stream';
}
