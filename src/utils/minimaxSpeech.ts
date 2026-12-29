import { fetchWithTauriProxy } from './tauriProxy';
import { sharedEndpointId } from '../config/endpointConnections';

/** Minimax 系统音色（UI 展示名 + API voice_id） */
export const MINIMAX_VOICE_PRESETS = [
    { id: 'male-qn-qingse', name: '青涩青年', gradient: 'from-sky-600 to-blue-800' },
    { id: 'male-qn-jingying', name: '精英青年', gradient: 'from-blue-500 to-indigo-700' },
    { id: 'male-qn-badao', name: '霸道青年', gradient: 'from-slate-600 to-zinc-800' },
    { id: 'female-shaonv', name: '少女', gradient: 'from-pink-400 to-rose-600' },
    { id: 'female-chengshu', name: '成熟女声', gradient: 'from-violet-400 to-purple-700' },
    { id: 'female-tianmei', name: '甜美女性', gradient: 'from-rose-400 to-pink-600' },
    { id: 'female-yujie', name: '御姐', gradient: 'from-purple-500 to-fuchsia-700' },
    { id: 'Chinese (Mandarin)_Lyrical_Voice', name: '抒情女声', gradient: 'from-amber-400 to-orange-600' },
    { id: 'Chinese (Mandarin)_News_Anchor', name: '新闻女声', gradient: 'from-cyan-500 to-blue-700' },
    { id: 'Chinese (Mandarin)_Reliable_Executive', name: '稳重男声', gradient: 'from-emerald-600 to-teal-800' },
    { id: 'Chinese (Mandarin)_Warm_Girl', name: '温暖少女', gradient: 'from-orange-300 to-amber-500' },
    { id: 'Chinese (Mandarin)_Sweet_Lady', name: '甜美女声', gradient: 'from-pink-300 to-red-400' },
    { id: 'Chinese (Mandarin)_Male_Announcer', name: '播报男声', gradient: 'from-neutral-600 to-neutral-800' },
    { id: 'presenter_male', name: '男主持', gradient: 'from-blue-600 to-slate-700' },
    { id: 'presenter_female', name: '女主持', gradient: 'from-violet-500 to-purple-600' },
    { id: 'audiobook_male_1', name: '有声书男', gradient: 'from-stone-600 to-amber-900' },
    { id: 'audiobook_female_1', name: '有声书女', gradient: 'from-amber-700 to-orange-900' },
    { id: 'English_Persuasive_Man', name: 'Roger', gradient: 'from-amber-700 to-stone-500' },
    { id: 'English_Graceful_Lady', name: 'Grace', gradient: 'from-teal-400 to-cyan-700' },
    { id: 'English_radiant_girl', name: 'Radiant', gradient: 'from-fuchsia-400 to-pink-600' },
    { id: 'English_expressive_narrator', name: 'Narrator', gradient: 'from-indigo-500 to-blue-700' },
    { id: 'English_Trustworthy_Man', name: 'Marcus', gradient: 'from-gray-600 to-gray-800' },
    { id: 'Japanese_Whisper_Belle', name: 'Belle', gradient: 'from-indigo-400 to-blue-600' },
    { id: 'Japanese_IntellectualSenior', name: 'Intellectual', gradient: 'from-slate-500 to-slate-700' },
] as const;

export const MINIMAX_EMOTIONS = [
    { value: '', label: '自动' },
    { value: 'happy', label: '高兴' },
    { value: 'sad', label: '悲伤' },
    { value: 'angry', label: '愤怒' },
    { value: 'fearful', label: '害怕' },
    { value: 'disgusted', label: '厌恶' },
    { value: 'surprised', label: '惊讶' },
    { value: 'calm', label: '中性' },
    { value: 'fluent', label: '生动' },
    { value: 'whisper', label: '低语' },
] as const;

export const MINIMAX_SPEECH_MAX_CHARS = 10000;
export const MINIMAX_MUSIC_MAX_LYRICS = 3500;
export const MINIMAX_VOICE_PREVIEW_TEXT = '你好，这是音色试听。';
export const MINIMAX_VOICE_PREVIEW_TEXT_EN = 'Hello, this is a voice preview.';

/** 生成符合 Minimax 规则的 voice_id（英文字母开头，8–256 字符） */
export function generateMinimaxCloneVoiceId(prefix = 'vclone'): string {
    const tail = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    return `${prefix}${tail}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
}

export function buildMinimaxCloneSourcePatch(settings: Record<string, unknown>, filename: string): Record<string, unknown> {
    return {
        speechCloneSourceName: filename,
        speechCloneVoiceId: generateMinimaxCloneVoiceId(),
        speechClonedVoiceId: undefined,
        speechClonedSourceRevision: undefined,
        speechCloneFileId: undefined,
        speechCloneSourceUrl: undefined,
        speechCloneSourceData: undefined,
        speechCloneSourceAssetId: undefined,
        speechCloneUploadError: undefined,
        speechCloneUploadBaseUrl: undefined,
        speechCloneSourceRevision: (Number(settings.speechCloneSourceRevision) || 0) + 1,
    };
}

function isValidMinimaxCloneVoiceId(id: string): boolean {
    return Boolean(id && /^[\w-]{8,256}$/.test(id) && /^[A-Za-z]/.test(id));
}

/** 完整复刻 API 使用的 voice_id：禁止复用已在服务端注册过的 id（避免 2039） */
export function resolveMinimaxCloneVoiceIdForApi(settings: Record<string, unknown>): string {
    const registeredId = String(settings.speechClonedVoiceId || '').trim();
    const pendingId = String(settings.speechCloneVoiceId || '').trim();
    const clonedRev = Number(settings.speechClonedSourceRevision ?? 0);
    const currentRev = Number(settings.speechCloneSourceRevision ?? 0);
    const revStale = (currentRev > 0 || clonedRev > 0) && clonedRev !== currentRev;

    if (registeredId && pendingId === registeredId) {
        return generateMinimaxCloneVoiceId();
    }
    if (revStale && (!isValidMinimaxCloneVoiceId(pendingId) || pendingId === registeredId)) {
        return generateMinimaxCloneVoiceId();
    }
    if (isValidMinimaxCloneVoiceId(pendingId)) return pendingId;
    return generateMinimaxCloneVoiceId();
}

export function isMinimaxOssHttpUrl(url: string): boolean {
    return /^https?:\/\//i.test(url) && /aliyuncs\.com/i.test(url);
}

export function isMinimaxCloneSourceUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    if (u.startsWith('data:audio') || u.startsWith('blob:')) return true;
    if (/^https?:\/\//i.test(u)) return true;
    return false;
}

const MINIMAX_VOICE_CLONE_EXTENSIONS = new Set(['mp3', 'm4a', 'wav']);
export const MINIMAX_VOICE_CLONE_MIN_SECONDS = 10;
export const MINIMAX_VOICE_CLONE_MAX_SECONDS = 300;

export function probeBlobAudioDurationSeconds(blob: Blob): Promise<number | undefined> {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(blob);
        const audio = document.createElement('audio');
        audio.preload = 'auto';
        const cleanup = () => {
            URL.revokeObjectURL(url);
            try {
                audio.removeAttribute('src');
                audio.load();
            } catch {
                /* ignore */
            }
        };
        const timer = window.setTimeout(() => {
            cleanup();
            resolve(undefined);
        }, 20000);
        const finish = (value?: number) => {
            window.clearTimeout(timer);
            cleanup();
            resolve(value);
        };
        const readDuration = () => {
            const d = audio.duration;
            if (Number.isFinite(d) && d > 0 && d !== Infinity) return d;
            return undefined;
        };
        audio.addEventListener('loadedmetadata', () => finish(readDuration()), { once: true });
        audio.addEventListener('durationchange', () => {
            const d = readDuration();
            if (d) finish(d);
        });
        audio.addEventListener('error', () => finish(undefined), { once: true });
        audio.src = url;
    });
}

/** 上传前校验复刻源音频大小与时长（MiniMax：10 秒–5 分钟） */
export async function assertMinimaxVoiceCloneAudio(blob: Blob, filename: string): Promise<void> {
    if (!blob.size) {
        throw new Error('复刻音频为空，请重新选择文件');
    }
    if (blob.size < 40_000) {
        throw new Error(
            `复刻音频文件过小（${(blob.size / 1024).toFixed(1)}KB），请上传至少 ${MINIMAX_VOICE_CLONE_MIN_SECONDS} 秒的清晰人声：${filename}`,
        );
    }
    const duration = await probeBlobAudioDurationSeconds(blob);
    if (duration == null) return;
    if (duration < MINIMAX_VOICE_CLONE_MIN_SECONDS) {
        throw new Error(
            `复刻音频时长过短（约 ${duration.toFixed(1)} 秒），MiniMax 要求 ${MINIMAX_VOICE_CLONE_MIN_SECONDS} 秒–5 分钟：${filename}`,
        );
    }
    if (duration > MINIMAX_VOICE_CLONE_MAX_SECONDS) {
        throw new Error(
            `复刻音频时长过长（约 ${Math.round(duration)} 秒），请裁剪到 5 分钟以内：${filename}`,
        );
    }
}

function minimaxVoiceCloneExtFromMime(mime: string): string | null {
    const m = String(mime || '').toLowerCase();
    if (!m.startsWith('audio/')) return null;
    if (m.includes('mpeg') || m === 'audio/mp3') return 'mp3';
    if (m.includes('wav')) return 'wav';
    if (m.includes('mp4') || m.includes('m4a') || m === 'audio/x-m4a') return 'm4a';
    return null;
}

/** 音色复刻上传：统一扩展名与 MIME，避免网关收到 file:null / invalid file ext */
export function normalizeMinimaxVoiceCloneUploadFile(file: Blob, filename: string): File {
    const rawName = String(filename || 'voice').replace(/[/\\]/g, '_').trim() || 'voice';
    const stem = rawName.replace(/\.[^.]+$/, '') || 'voice';
    let ext = rawName.includes('.') ? rawName.split('.').pop()?.toLowerCase() || '' : '';
    if (!MINIMAX_VOICE_CLONE_EXTENSIONS.has(ext)) {
        const fromMime = minimaxVoiceCloneExtFromMime(file.type);
        if (fromMime) {
            ext = fromMime;
        } else if (!ext) {
            ext = 'mp3';
        } else {
            throw new Error(`音色复刻仅支持 mp3 / m4a / wav，当前文件：${rawName}`);
        }
    }
    const finalName = `${stem}.${ext}`;
    const mime =
        ext === 'wav' ? 'audio/wav'
            : ext === 'm4a' ? 'audio/mp4'
                : 'audio/mpeg';
    if (file instanceof File && file.name === finalName && (!file.type || file.type === mime)) {
        return file;
    }
    return new File([file], finalName, { type: mime });
}

function formatComflyUnsupportedSpeechModelError(text: string): string | null {
    if (!/json_path\/input_data\.model/i.test(text) && !/invalid field:.*\bmodel\b/i.test(text)) {
        return null;
    }
    if (!/not in\s*\[/i.test(text)) return null;
    const allowed = text.match(/\[([^\]]+)\]/)?.[1]
        ?.split(',')
        .map((item) => item.trim().replace(/^minimax\//i, ''))
        .filter(Boolean);
    const allowedText = allowed?.length
        ? allowed.join('、')
        : 'speech-2.8-hd、speech-2.8-turbo、speech-2.6-hd、speech-2.6-turbo、speech-02-hd、speech-02-turbo、speech-01-hd、speech-01-turbo';
    return [
        '当前网关不支持该语音模型。',
        `Comfly 仅支持：${allowedText}`,
        '请改选 Speech 2.8 / 2.6 / 02 / 01 后再试。',
    ].join('\n');
}

/** 将 API / 网关返回的嵌套 JSON 错误转为可读文案 */
export function formatMinimaxSpeechError(raw: unknown): string {
    const text = raw instanceof Error ? raw.message : String(raw ?? '语音合成失败');
    const trimmed = text.trim();
    const unsupportedModel = formatComflyUnsupportedSpeechModelError(trimmed);
    if (unsupportedModel) return unsupportedModel;
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return trimmed.slice(0, 400);

    try {
        const outer = JSON.parse(trimmed) as Record<string, unknown>;
        const nestedMsg = outer.message;
        if (typeof nestedMsg === 'string' && nestedMsg.trim().startsWith('{')) {
            try {
                const inner = JSON.parse(nestedMsg) as Record<string, unknown>;
                const base = inner.base_resp as { status_code?: number; status_msg?: string } | undefined;
                if (base?.status_msg) {
                    const code = base.status_code;
                    const msg = String(base.status_msg);
                    if (code === 2037 && /duration too short/i.test(msg)) {
                        return `音色复刻失败：参考音频时长不足 ${MINIMAX_VOICE_CLONE_MIN_SECONDS} 秒，请上传 10 秒–5 分钟的清晰人声`;
                    }
                    if (code === 2037) {
                        return '音色复刻失败：音频不符合要求，请重新上传清晰人声（10秒–5分钟）';
                    }
                    if (code === 2039 && /duplicate/i.test(msg)) {
                        return '该音色已复刻完成，请直接再次发送合成新文本';
                    }
                    return msg.slice(0, 280);
                }
                if (typeof inner.message === 'string') return inner.message.slice(0, 280);
            } catch {
                /* ignore nested parse */
            }
        }
        const baseResp = outer.base_resp as { status_code?: number; status_msg?: string } | undefined;
        if (baseResp?.status_msg) {
            const msg = String(baseResp.status_msg);
            if (baseResp.status_code === 2037 && /duration too short/i.test(msg)) {
                return `音色复刻失败：参考音频时长不足 ${MINIMAX_VOICE_CLONE_MIN_SECONDS} 秒，请上传 10 秒–5 分钟的清晰人声`;
            }
            if (baseResp.status_code === 2039 && /duplicate/i.test(msg)) {
                return '该音色已复刻完成，请直接再次发送合成新文本';
            }
            return msg.slice(0, 280);
        }
        if (typeof outer.message === 'string') return outer.message.slice(0, 280);
        if (typeof outer.error === 'string') return outer.error.slice(0, 280);
    } catch {
        /* not json */
    }
    return trimmed.slice(0, 280);
}

export function voicePreviewTextForId(voiceId: string): string {
    if (/^[A-Za-z]/.test(voiceId) && !/[\u4e00-\u9fff]/.test(voiceId)) {
        return MINIMAX_VOICE_PREVIEW_TEXT_EN;
    }
    return MINIMAX_VOICE_PREVIEW_TEXT;
}

/** 官方 Voice Clone API 支持的 TTS 预览模型（含 speech-2.8） */
export const MINIMAX_VOICE_CLONE_MODELS = [
    'speech-2.8-hd',
    'speech-2.8-turbo',
    'speech-2.6-hd',
    'speech-2.6-turbo',
    'speech-02-hd',
    'speech-02-turbo',
    'speech-01-hd',
    'speech-01-turbo',
] as const;

export const MINIMAX_MUSIC_MODELS = [
    { id: 'music-2.6', label: 'music-2.6', desc: '文生音乐（推荐）' },
    { id: 'music-2.6-free', label: 'music-2.6-free', desc: '免费版文生音乐' },
] as const;

export function isMinimaxMusicModel(modelId: string): boolean {
    return String(modelId || '').startsWith('music-');
}

export function isVoiceCloneSupportedModel(modelId: string): boolean {
    const id = normalizeMinimaxSpeechModelId(modelId);
    return (MINIMAX_VOICE_CLONE_MODELS as readonly string[]).includes(id);
}

export type MinimaxSpeechTaskMode = 'tts' | 'voice-clone' | 'voice-design';

export const COMFLY_VOICE_CREATION_NOTICE = 'Comfly 已停止创建 MiniMax 自定义音色。请改用系统音色或切换渠道。';
export const COMFLY_VOICE_REUSE_NOTICE = 'Comfly 不保证历史音色长期可用。若音色已失效，请改用系统音色或在其他渠道重新创建。';

/** 复用历史音色只发起语音合成。更换素材或设计描述需要重新创建。 */
export function reusableMinimaxVoiceId(
    settings: Record<string, unknown> | undefined, mode: MinimaxSpeechTaskMode, text: string,
): string {
    const id = String(settings?.speechClonedVoiceId || '').trim();
    if (!id || mode === 'tts') return '';
    if (mode === 'voice-design') {
        const prompt = String(settings?.speechDesignedPrompt || '').trim();
        return prompt && prompt === text ? id : '';
    }
    if (id !== String(settings?.speechCloneVoiceId || '').trim()) return '';
    const cloned = Number(settings?.speechClonedSourceRevision ?? 0);
    const current = Number(settings?.speechCloneSourceRevision ?? 0);
    if ((current > 0 || cloned > 0) && cloned !== current) return '';
    return id;
}

/** 旧节点可能存 music/sfx，统一回落到 tts */
export function normalizeGenSpeechTaskMode(mode: unknown): MinimaxSpeechTaskMode {
    if (mode === 'voice-clone') return 'voice-clone';
    if (mode === 'voice-design') return 'voice-design';
    return 'tts';
}

export type MinimaxSpeechVoiceSettings = {
    voice_id: string;
    speed?: number;
    vol?: number;
    pitch?: number;
    emotion?: string;
};

export type MinimaxSpeechAudioSettings = {
    sample_rate?: number;
    bitrate?: number;
    format?: 'mp3' | 'wav' | 'flac';
    channel?: number;
};

export function isMinimaxOfficialT2aGateway(baseUrl: string): boolean {
    const lower = String(baseUrl || '').toLowerCase();
    return (
        lower.includes('api.minimax.io') ||
        lower.includes('api-uw.minimax.io') ||
        lower.includes('api.minimaxi.chat')
    );
}

/** 旧配置 minimax/speech-* → speech-* */
export function normalizeMinimaxSpeechModelId(modelId: string): string {
    const raw = String(modelId || '').trim();
    return raw.startsWith('minimax/') ? raw.slice('minimax/'.length) : raw;
}

const MINIMAX_SPEECH_MODEL_DISPLAY_NAMES: Record<string, string> = {
    'speech-2.8-hd': 'MiniMax Speech 2.8 HD',
    'speech-2.8-turbo': 'MiniMax Speech 2.8 Turbo',
    'speech-2.6-hd': 'MiniMax Speech 2.6 HD',
    'speech-2.6-turbo': 'MiniMax Speech 2.6 Turbo',
    'speech-02-hd': 'MiniMax Speech 02 HD',
    'speech-02-turbo': 'MiniMax Speech 02 Turbo',
    'speech-01-hd': 'MiniMax Speech 01 HD',
    'speech-01-turbo': 'MiniMax Speech 01 Turbo',
};

/** UI 展示名；API 仍使用 speech-* model id */
export function formatMinimaxSpeechModelDisplayName(modelId: string): string {
    const id = normalizeMinimaxSpeechModelId(modelId);
    return MINIMAX_SPEECH_MODEL_DISPLAY_NAMES[id] || id;
}

const MINIMAX_SPEECH_MODEL_DISPLAY_SHORT: Record<string, string> = {
    'speech-2.8-hd': '2.8 HD',
    'speech-2.8-turbo': '2.8 Turbo',
    'speech-2.6-hd': '2.6 HD',
    'speech-2.6-turbo': '2.6 Turbo',
    'speech-02-hd': '02 HD',
    'speech-02-turbo': '02 Turbo',
    'speech-01-hd': '01 HD',
    'speech-01-turbo': '01 Turbo',
};

/** 底栏紧凑展示（下拉内仍用完整名） */
export function formatMinimaxSpeechModelDisplayNameShort(modelId: string): string {
    const id = normalizeMinimaxSpeechModelId(modelId);
    return MINIMAX_SPEECH_MODEL_DISPLAY_SHORT[id]
        || formatMinimaxSpeechModelDisplayName(id).replace(/^MiniMax\s+Speech\s+/i, '');
}

export function resolveMinimaxSpeechModelName(modelId: string, modelName?: string): string {
    const fromConfig = String(modelName || '').trim();
    if (fromConfig) return normalizeMinimaxSpeechModelId(fromConfig);
    return normalizeMinimaxSpeechModelId(modelId);
}

/**
 * 官方：POST https://api.minimax.io/v1/t2a_v2
 * 第三方 Comfly/T8Star：POST {baseUrl}/minimax/v1/t2a_v2（与海螺视频等同前缀规则）
 */
export function resolveMinimaxGatewayPath(baseUrl: string, officialPath: string): string {
    const base = baseUrl.replace(/\/+$/, '');
    const path = officialPath.startsWith('/') ? officialPath : `/${officialPath}`;
    if (isMinimaxOfficialT2aGateway(base)) return `${base}${path}`;
    return `${base}/minimax${path}`;
}

export function resolveMinimaxSpeechEndpoint(baseUrl: string): string {
    return resolveMinimaxGatewayPath(baseUrl, '/v1/t2a_v2');
}

export function resolveMinimaxMusicEndpoint(baseUrl: string): string {
    return resolveMinimaxGatewayPath(baseUrl, '/v1/music_generation');
}

export function resolveMinimaxVoiceCloneEndpoint(baseUrl: string): string {
    return resolveMinimaxGatewayPath(baseUrl, '/v1/voice_clone');
}

export function resolveMinimaxFileUploadEndpoint(baseUrl: string): string {
    return resolveMinimaxGatewayPath(baseUrl, '/v1/files/upload');
}

export function hexToAudioBlobUrl(hex: string, format: string = 'mp3'): string {
    const clean = hex.replace(/\s/g, '');
    if (!clean || clean.length % 2 !== 0) {
        throw new Error('无效的音频 hex 数据');
    }
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < clean.length; i += 2) {
        bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
    }
    const mime =
        format === 'wav' ? 'audio/wav'
            : format === 'flac' ? 'audio/flac'
                : 'audio/mpeg';
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

function parseT2aV2Json(data: Record<string, unknown>, audioFormat: string): string {
    const baseResp = data.base_resp as { status_code?: number; status_msg?: string } | undefined;
    if (baseResp && typeof baseResp.status_code === 'number' && baseResp.status_code !== 0) {
        throw new Error(baseResp.status_msg || `语音合成失败 (${baseResp.status_code})`);
    }
    const inner = data.data as { audio?: string; status?: number } | undefined;
    const audioHex = inner?.audio;
    if (!audioHex || typeof audioHex !== 'string') {
        throw new Error('API 未返回音频数据');
    }
    if (/^https?:\/\//i.test(audioHex)) return audioHex;
    return hexToAudioBlobUrl(audioHex, audioFormat);
}

function extractApiError(rawText: string, json?: Record<string, unknown>): string {
    const baseMsg = (json?.base_resp as { status_msg?: string } | undefined)?.status_msg;
    if (baseMsg) return baseMsg;
    const errMsg = (json as { error?: { message?: string } } | undefined)?.error?.message;
    if (errMsg) return errMsg;
    const upstream = (json as { message?: string } | undefined)?.message;
    if (upstream) return formatMinimaxSpeechError(upstream);
    return formatMinimaxSpeechError(rawText.slice(0, 240));
}

/** 解析复刻源：OSS/HTTP 直链、data/blob、或已上传 file_id */
export async function resolveMinimaxCloneSource(params: {
    sourceData?: string;
    sourceUrl?: string;
    sourceAssetId?: string;
    sourceFileId?: number;
    sourceFilename?: string;
}): Promise<{ fileId?: number; blob?: Blob; filename: string; directUrl?: string }> {
    const filename = params.sourceFilename || 'voice.mp3';
    if (typeof params.sourceFileId === 'number' && params.sourceFileId > 0) {
        return { fileId: params.sourceFileId, filename };
    }
    const assetId = String(params.sourceAssetId || '').trim();
    if (assetId) {
        const { assetStore } = await import('./assetStore');
        const blob = await assetStore.getAssetBlob(assetId);
        if (!blob?.size) throw new Error('无法读取本地缓存的复刻音频，请重新上传');
        const uploadFile = normalizeMinimaxVoiceCloneUploadFile(blob, filename);
        return { blob: uploadFile, filename: uploadFile.name };
    }
    const directUrl = (params.sourceUrl || '').trim();
    if (directUrl && isMinimaxOssHttpUrl(directUrl)) {
        return { directUrl, filename };
    }
    const data = (params.sourceData || '').trim();
    if (data && isMinimaxCloneSourceUrl(data)) {
        let resolvedFilename = filename;
        if (data.startsWith('data:audio')) {
            const mime = data.slice(5, data.indexOf(';')).trim();
            const ext = minimaxVoiceCloneExtFromMime(mime);
            if (ext && !MINIMAX_VOICE_CLONE_EXTENSIONS.has(filename.split('.').pop()?.toLowerCase() || '')) {
                resolvedFilename = `${filename.replace(/\.[^.]+$/, '') || 'voice'}.${ext}`;
            }
        }
        const res = await fetch(data);
        if (!res.ok) throw new Error('无法读取复刻音频，请重新上传');
        const blob = await res.blob();
        const uploadFile = normalizeMinimaxVoiceCloneUploadFile(blob, resolvedFilename);
        return { blob: uploadFile, filename: uploadFile.name };
    }
    if (directUrl) {
        const res = await fetch(directUrl);
        if (!res.ok) throw new Error('无法读取复刻音频 URL');
        const blob = await res.blob();
        const uploadFile = normalizeMinimaxVoiceCloneUploadFile(blob, filename);
        return { blob: uploadFile, filename: uploadFile.name };
    }
    throw new Error('请先上传要复刻的音频');
}

/** 短句试听：官方无独立 preview 接口，用 T2A 合成短句 */
export async function previewMinimaxVoice(params: {
    baseUrl: string;
    apiKey: string;
    modelId: string;
    modelName?: string;
    voiceId: string;
}): Promise<string> {
    const previewText = voicePreviewTextForId(params.voiceId);
    const result = await synthesizeMinimaxSpeech({
        baseUrl: params.baseUrl,
        apiKey: params.apiKey,
        modelId: params.modelId,
        modelName: params.modelName,
        text: previewText,
        voiceSetting: { voice_id: params.voiceId, speed: 1, vol: 1, pitch: 0 },
        audioSetting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 },
    });
    return result.audioUrl;
}

/** Minimax T2A V2：官方 /v1/t2a_v2；第三方网关 /minimax/v1/t2a_v2 */
export async function synthesizeMinimaxSpeech(params: {
    baseUrl: string;
    apiKey: string;
    modelId: string;
    modelName?: string;
    text: string;
    voiceSetting: MinimaxSpeechVoiceSettings;
    audioSetting?: MinimaxSpeechAudioSettings;
    languageBoost?: string | null;
}): Promise<{ audioUrl: string; usageCharacters?: number }> {
    const baseUrl = params.baseUrl.replace(/\/+$/, '');
    const text = params.text.trim();
    if (!text) throw new Error('请输入要合成的文本');
    if (text.length > MINIMAX_SPEECH_MAX_CHARS) {
        throw new Error(`文本长度不能超过 ${MINIMAX_SPEECH_MAX_CHARS} 字符`);
    }

    const model = resolveMinimaxSpeechModelName(params.modelId, params.modelName);
    const endpoint = resolveMinimaxSpeechEndpoint(baseUrl);
    const audioSetting: MinimaxSpeechAudioSettings = {
        sample_rate: 32000,
        bitrate: 128000,
        format: 'mp3',
        channel: 1,
        ...params.audioSetting,
    };

    const body: Record<string, unknown> = {
        model,
        text,
        stream: false,
        output_format: 'url',
        voice_setting: {
            voice_id: params.voiceSetting.voice_id,
            speed: params.voiceSetting.speed ?? 1,
            vol: params.voiceSetting.vol ?? 1,
            pitch: params.voiceSetting.pitch ?? 0,
        },
        audio_setting: {
            sample_rate: audioSetting.sample_rate,
            bitrate: audioSetting.bitrate,
            format: audioSetting.format,
            channel: audioSetting.channel,
        },
    };
    if (params.voiceSetting.emotion) {
        (body.voice_setting as Record<string, unknown>).emotion = params.voiceSetting.emotion;
    }
    if (params.languageBoost) body.language_boost = params.languageBoost;

    const resp = await fetchWithTauriProxy(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(body),
    });

    const rawText = await resp.text();
    let json: Record<string, unknown> | undefined;
    try {
        json = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
        if (!resp.ok) throw new Error(rawText.slice(0, 240) || `HTTP ${resp.status}`);
        throw new Error('API 返回非 JSON 响应');
    }

    if (!resp.ok) {
        throw new Error(extractApiError(rawText, json));
    }

    const extra = json.extra_info as { usage_characters?: number } | undefined;
    return {
        audioUrl: parseT2aV2Json(json, audioSetting.format || 'mp3'),
        usageCharacters: extra?.usage_characters,
    };
}

function parseMusicAudioJson(data: Record<string, unknown>, format: string = 'mp3'): string {
    const baseResp = data.base_resp as { status_code?: number; status_msg?: string } | undefined;
    if (baseResp && typeof baseResp.status_code === 'number' && baseResp.status_code !== 0) {
        throw new Error(baseResp.status_msg || `音乐生成失败 (${baseResp.status_code})`);
    }
    const inner = data.data as { audio?: string; status?: number } | undefined;
    const audio = inner?.audio;
    if (!audio || typeof audio !== 'string') {
        throw new Error('API 未返回音乐数据');
    }
    if (/^https?:\/\//i.test(audio)) return audio;
    return hexToAudioBlobUrl(audio, format);
}

/** Minimax Music Generation：官方 /v1/music_generation；第三方 /minimax/v1/music_generation */
export async function generateMinimaxMusic(params: {
    baseUrl: string;
    apiKey: string;
    modelId: string;
    prompt: string;
    lyrics?: string;
    isInstrumental?: boolean;
    lyricsOptimizer?: boolean;
    audioSetting?: MinimaxSpeechAudioSettings;
}): Promise<{ audioUrl: string }> {
    const baseUrl = params.baseUrl.replace(/\/+$/, '');
    const model = normalizeMinimaxSpeechModelId(params.modelId);
    const prompt = params.prompt.trim();
    const lyrics = (params.lyrics || '').trim();
    const isInstrumental = Boolean(params.isInstrumental);

    if (!prompt && !lyrics && !params.lyricsOptimizer) {
        throw new Error('请输入音乐风格描述或歌词');
    }

    const audioSetting: MinimaxSpeechAudioSettings = {
        sample_rate: 44100,
        bitrate: 256000,
        format: 'mp3',
        channel: 2,
        ...params.audioSetting,
    };

    const body: Record<string, unknown> = {
        model,
        prompt,
        stream: false,
        output_format: 'url',
        is_instrumental: isInstrumental,
        lyrics_optimizer: Boolean(params.lyricsOptimizer),
        audio_setting: {
            sample_rate: audioSetting.sample_rate,
            bitrate: audioSetting.bitrate,
            format: audioSetting.format,
        },
    };
    if (lyrics) body.lyrics = lyrics.slice(0, MINIMAX_MUSIC_MAX_LYRICS);

    const resp = await fetchWithTauriProxy(resolveMinimaxMusicEndpoint(baseUrl), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(body),
    });

    const rawText = await resp.text();
    let json: Record<string, unknown> | undefined;
    try {
        json = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
        if (!resp.ok) throw new Error(rawText.slice(0, 240) || `HTTP ${resp.status}`);
        throw new Error('API 返回非 JSON 响应');
    }
    if (!resp.ok) throw new Error(extractApiError(rawText, json));

    return { audioUrl: parseMusicAudioJson(json, audioSetting.format || 'mp3') };
}

export class MinimaxVoiceUploadError extends Error {}

export async function uploadMinimaxVoiceFile(params: {
    baseUrl: string;
    apiKey: string;
    file: Blob;
    filename: string;
    purpose: 'voice_clone' | 'prompt_audio';
}): Promise<number> {
    if (params.purpose === 'voice_clone' && sharedEndpointId(params.baseUrl) === 'comfly') {
        throw new MinimaxVoiceUploadError(COMFLY_VOICE_CREATION_NOTICE);
    }
    try {
        const uploadFile = normalizeMinimaxVoiceCloneUploadFile(params.file, params.filename);
        if (params.purpose === 'voice_clone') {
            await assertMinimaxVoiceCloneAudio(uploadFile, uploadFile.name);
        }
        const form = new FormData();
        form.append('purpose', params.purpose);
        form.append('file', uploadFile, uploadFile.name);

        const resp = await fetchWithTauriProxy(resolveMinimaxFileUploadEndpoint(params.baseUrl), {
            method: 'POST',
            headers: { Authorization: `Bearer ${params.apiKey}` },
            body: form,
        });

        const rawText = await resp.text();
        let json: Record<string, unknown> | undefined;
        try {
            json = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
            throw new Error(/<!doctype|<html/i.test(rawText)
                ? '当前渠道返回了上游网页，未完成文件上传。请联系渠道提供方修复文件接口。'
                : `文件接口返回非 JSON 响应（HTTP ${resp.status}）`);
        }
        const baseResp = json.base_resp as { status_code?: number | string } | undefined;
        if (!resp.ok || json.error || (baseResp?.status_code != null && Number(baseResp.status_code) !== 0)) {
            if (/<!doctype|<html/i.test(rawText)) {
                throw new Error('当前渠道返回了上游网页，未完成文件上传。请联系渠道提供方修复文件接口。');
            }
            throw new Error(extractApiError(rawText, json));
        }

        const file = json.file as { file_id?: number | string } | undefined;
        const rawId = file?.file_id ?? json.file_id;
        const fileId = typeof rawId === 'string' && /^\d+$/.test(rawId) ? Number(rawId) : rawId;
        if (typeof fileId !== 'number' || !Number.isSafeInteger(fileId) || fileId <= 0) {
            throw new Error('文件接口未返回有效的 file_id，音频尚未上传完成');
        }
        return fileId;
    } catch (error) {
        throw new MinimaxVoiceUploadError(`音频上传失败：${formatMinimaxSpeechError(error)}`);
    }
}

/** 音色复刻：上传源音频 + 可选示例音频，返回预览音频 URL 与 voice_id */
export async function cloneMinimaxVoice(params: {
    baseUrl: string;
    apiKey: string;
    modelId: string;
    sourceFile?: Blob;
    sourceFilename?: string;
    sourceFileId?: number;
    sourceUrl?: string;
    voiceId: string;
    previewText?: string;
    promptFile?: Blob;
    promptFilename?: string;
    promptText?: string;
    needNoiseReduction?: boolean;
    needVolumeNormalization?: boolean;
}): Promise<{ audioUrl?: string; voiceId: string; fileId?: number }> {
    if (sharedEndpointId(params.baseUrl) === 'comfly') throw new Error(COMFLY_VOICE_CREATION_NOTICE);
    let fileId: number | undefined;
    const filename = params.sourceFilename || 'voice.mp3';

    if (params.sourceFileId) {
        fileId = params.sourceFileId;
    } else if (params.sourceFile) {
        fileId = await uploadMinimaxVoiceFile({
            baseUrl: params.baseUrl,
            apiKey: params.apiKey,
            file: params.sourceFile,
            filename,
            purpose: 'voice_clone',
        });
    } else if (params.sourceUrl && isMinimaxOssHttpUrl(params.sourceUrl)) {
            // MiniMax 标准克隆只接收 file_id；先上传，再提交一次克隆。
            const res = await fetch(params.sourceUrl);
            if (!res.ok) throw new Error('无法读取 OSS 复刻音频');
            const ossBlob = await res.blob();
            fileId = await uploadMinimaxVoiceFile({
                baseUrl: params.baseUrl,
                apiKey: params.apiKey,
                file: ossBlob,
                filename,
                purpose: 'voice_clone',
            });
    } else {
        throw new Error('缺少复刻音频文件');
    }

    if (typeof fileId !== 'number') {
        throw new Error('缺少复刻音频 file_id');
    }

    const body: Record<string, unknown> = {
        file_id: fileId,
        voice_id: params.voiceId,
        need_noise_reduction: Boolean(params.needNoiseReduction),
        need_volume_normalization: Boolean(params.needVolumeNormalization),
    };

    const previewText = (params.previewText || '').trim();
    const model = normalizeMinimaxSpeechModelId(params.modelId);
    if (previewText) {
        body.text = previewText.slice(0, 1000);
        body.model = model;
    }

    if (params.promptFile && params.promptFilename) {
        const promptFileId = await uploadMinimaxVoiceFile({
            baseUrl: params.baseUrl,
            apiKey: params.apiKey,
            file: params.promptFile,
            filename: params.promptFilename,
            purpose: 'prompt_audio',
        });
        body.clone_prompt = {
            prompt_audio: promptFileId,
            prompt_text: (params.promptText || '').trim() || 'Sample voice prompt.',
        };
    }

    const resp = await fetchWithTauriProxy(resolveMinimaxVoiceCloneEndpoint(params.baseUrl), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(body),
    });

    const rawText = await resp.text();
    let json: Record<string, unknown> | undefined;
    try {
        json = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
        if (!resp.ok) throw new Error(rawText.slice(0, 240) || `HTTP ${resp.status}`);
        throw new Error('API 返回非 JSON 响应');
    }
    if (!resp.ok) throw new Error(extractApiError(rawText, json));

    const baseResp = json.base_resp as { status_code?: number; status_msg?: string } | undefined;
    if (baseResp && typeof baseResp.status_code === 'number' && baseResp.status_code !== 0) {
        throw new Error(formatMinimaxSpeechError(JSON.stringify({ base_resp: baseResp })));
    }

    const demoAudio = typeof json.demo_audio === 'string' ? json.demo_audio.trim() : '';
    let audioUrl: string | undefined;
    if (demoAudio) {
        audioUrl = /^https?:\/\//i.test(demoAudio) ? demoAudio : hexToAudioBlobUrl(demoAudio, 'mp3');
    }
    return {
        audioUrl,
        voiceId: params.voiceId,
        fileId,
    };
}
