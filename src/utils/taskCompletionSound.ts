import { useSyncExternalStore } from 'react';
import { taskRuntimeStore } from '../stores/taskRuntimeStore';

/**
 * 任务完成提示音：全部用 Web Audio 现场合成，不打包音频文件。
 * 「清脆」靠三点：起音 ≤ 4ms、高频非整数倍泛音（钟/玻璃质感）、指数衰减不拖尾。
 */
export const TASK_SOUND_PRESETS = ['crystal', 'droplet', 'chime', 'ding', 'custom'] as const;
export type TaskSoundPreset = (typeof TASK_SOUND_PRESETS)[number];

export interface TaskSoundSettings {
    enabled: boolean;
    preset: TaskSoundPreset;
    /** 0–100 */
    volume: number;
    /** 失败时播放一声更低、更短的提示 */
    playOnFailure: boolean;
    /** 窗口在前台且可见时不响，只在切走后提醒 */
    onlyWhenHidden: boolean;
    /** 自定义音频（data URL），只在 preset === 'custom' 时使用 */
    customDataUrl: string;
    customName: string;
}

export const TASK_SOUND_DEFAULTS: Readonly<TaskSoundSettings> = Object.freeze({
    enabled: false,
    preset: 'crystal',
    volume: 60,
    playOnFailure: false,
    onlyWhenHidden: false,
    customDataUrl: '',
    customName: '',
});

/** localStorage 单项通常 5MB 上限，留足余量给其它设置。 */
export const TASK_SOUND_CUSTOM_MAX_BYTES = 1024 * 1024;
/** 同一波批量完成合并成一声，两声之间至少间隔这么久。 */
export const TASK_SOUND_BATCH_MS = 350;
export const TASK_SOUND_MIN_INTERVAL_MS = 1500;

const STORAGE_KEY = 'qiaodoumayi_task_completion_sound';

export function normalizeTaskSoundSettings(raw: unknown): TaskSoundSettings {
    const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof TaskSoundSettings, unknown>>;
    const preset = TASK_SOUND_PRESETS.includes(value.preset as TaskSoundPreset)
        ? value.preset as TaskSoundPreset
        : TASK_SOUND_DEFAULTS.preset;
    const volume = Number(value.volume);
    const customDataUrl = typeof value.customDataUrl === 'string' && value.customDataUrl.startsWith('data:audio/')
        ? value.customDataUrl
        : '';
    return {
        enabled: value.enabled === true,
        // 自定义音频丢了就退回默认音色，避免开着却静音
        preset: preset === 'custom' && !customDataUrl ? TASK_SOUND_DEFAULTS.preset : preset,
        volume: Number.isFinite(volume) ? Math.min(100, Math.max(0, Math.round(volume))) : TASK_SOUND_DEFAULTS.volume,
        playOnFailure: value.playOnFailure === true,
        onlyWhenHidden: value.onlyWhenHidden === true,
        customDataUrl,
        customName: customDataUrl && typeof value.customName === 'string' ? value.customName.slice(0, 120) : '',
    };
}

function readStoredSettings(): TaskSoundSettings {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return normalizeTaskSoundSettings(raw ? JSON.parse(raw) : null);
    } catch {
        return { ...TASK_SOUND_DEFAULTS };
    }
}

// main.tsx 在磁盘 localStorage 灌回之前就会加载本模块，所以首次访问时才读取。
let settings: TaskSoundSettings | null = null;
const listeners = new Set<() => void>();

export function getTaskSoundSettings(): TaskSoundSettings {
    settings ??= readStoredSettings();
    return settings;
}

/** 写入失败（如超出配额）时抛出，由设置面板提示用户；内存里的值不变。 */
export function updateTaskSoundSettings(patch: Partial<TaskSoundSettings>): void {
    const next = normalizeTaskSoundSettings({ ...getTaskSoundSettings(), ...patch });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    settings = next;
    listeners.forEach((listener) => listener());
}

/** 测试与热更新用：重新从存储读取。 */
export function reloadTaskSoundSettings(): void {
    settings = readStoredSettings();
    listeners.forEach((listener) => listener());
}

export function useTaskSoundSettings(): TaskSoundSettings {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getTaskSoundSettings,
        () => TASK_SOUND_DEFAULTS,
    );
}

// ---------------------------------------------------------------- 合成

/** 一个音符 = 基频 + 若干泛音（倍数, 相对音量, 衰减秒）。 */
interface ToneSpec {
    at: number;
    freq: number;
    partials: readonly (readonly [ratio: number, gain: number, decay: number])[];
    /** 基频在起音后滑到 freq * glideTo（水滴的“啵”感），默认不滑 */
    glideTo?: number;
    glideSec?: number;
}

export type TaskSoundKind = 'success' | 'failure';

// 泛音倍数取自理想自由端金属棒/玻璃的非整数比，听感是“叮”而不是电子“哔”。
const BELL = [[1, 1, 0.9], [2.76, 0.42, 0.42], [5.4, 0.2, 0.2], [8.93, 0.08, 0.1]] as const;
const GLASS = [[1, 1, 0.55], [2.32, 0.35, 0.3], [4.25, 0.16, 0.16]] as const;
const PURE = [[1, 1, 0.7], [2, 0.12, 0.25]] as const;

export const TASK_SOUND_SCORES: Record<Exclude<TaskSoundPreset, 'custom'>, readonly ToneSpec[]> = {
    // 水晶：E6 → B6 上行纯五度，第二声略晚，像轻碰两下玻璃杯
    crystal: [
        { at: 0, freq: 1318.5, partials: GLASS },
        { at: 0.085, freq: 1975.5, partials: GLASS },
    ],
    // 水滴：单声，基频起音后 60ms 内上滑一个纯四度
    droplet: [
        { at: 0, freq: 1046.5, partials: PURE, glideTo: 1.335, glideSec: 0.06 },
    ],
    // 风铃：C6 E6 G6 C7 快速琶音，钟形泛音
    chime: [
        { at: 0, freq: 1046.5, partials: BELL },
        { at: 0.07, freq: 1318.5, partials: BELL },
        { at: 0.14, freq: 1568, partials: BELL },
        { at: 0.21, freq: 2093, partials: BELL },
    ],
    // 叮：单个高音钟
    ding: [
        { at: 0, freq: 1760, partials: BELL },
    ],
};

// 失败：A5 → E5 下行，用纯音更短更闷，和成功音明显区分但不刺耳
const FAILURE_SCORE: readonly ToneSpec[] = [
    { at: 0, freq: 880, partials: [[1, 1, 0.22], [2, 0.1, 0.1]] },
    { at: 0.12, freq: 659.3, partials: [[1, 1, 0.3], [2, 0.1, 0.12]] },
];

const ATTACK_SEC = 0.004;

let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
    if (audioContext) return audioContext;
    const Ctor = typeof window !== 'undefined'
        ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!Ctor) return null;
    audioContext = new Ctor();
    return audioContext;
}

function renderScore(ctx: AudioContext, score: readonly ToneSpec[], volume: number) {
    const start = ctx.currentTime + 0.01;
    const master = ctx.createGain();
    // 多个泛音叠加后用压缩器兜底，最大音量也不爆音
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.ratio.value = 12;
    master.gain.value = 0.32 * (volume / 100) ** 2; // 平方曲线：滑块低段更细腻
    master.connect(limiter).connect(ctx.destination);
    let end = start;
    for (const tone of score) {
        for (const [ratio, gain, decay] of tone.partials) {
            const t0 = start + tone.at;
            const osc = ctx.createOscillator();
            const env = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(tone.freq * ratio, t0);
            if (tone.glideTo) {
                osc.frequency.exponentialRampToValueAtTime(tone.freq * ratio * tone.glideTo, t0 + (tone.glideSec ?? 0.05));
            }
            env.gain.setValueAtTime(0.0001, t0);
            env.gain.exponentialRampToValueAtTime(gain, t0 + ATTACK_SEC);
            env.gain.exponentialRampToValueAtTime(0.0001, t0 + ATTACK_SEC + decay);
            osc.connect(env).connect(master);
            const stop = t0 + ATTACK_SEC + decay + 0.02;
            osc.start(t0);
            osc.stop(stop);
            end = Math.max(end, stop);
        }
    }
    // 播完断开，长时间开着不会累积节点
    setTimeout(() => { master.disconnect(); limiter.disconnect(); }, (end - ctx.currentTime) * 1000 + 100);
}

function playCustom(dataUrl: string, volume: number): Promise<void> {
    const audio = new Audio(dataUrl);
    audio.volume = Math.min(1, (volume / 100) ** 2);
    return audio.play();
}

/** 播放一次。预览按钮直接调用；后台完成事件经 startTaskCompletionSound 节流后调用。 */
export async function playTaskSound(
    kind: TaskSoundKind = 'success',
    overrides: Partial<Pick<TaskSoundSettings, 'preset' | 'volume'>> = {},
): Promise<void> {
    const current = getTaskSoundSettings();
    const preset = overrides.preset ?? current.preset;
    const volume = overrides.volume ?? current.volume;
    if (volume <= 0) return;
    if (kind === 'success' && preset === 'custom' && current.customDataUrl) {
        await playCustom(current.customDataUrl, volume);
        return;
    }
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') await ctx.resume();
    const score = kind === 'failure'
        ? FAILURE_SCORE
        : TASK_SOUND_SCORES[preset === 'custom' ? TASK_SOUND_DEFAULTS.preset as 'crystal' : preset];
    renderScore(ctx, score, volume);
}

// ---------------------------------------------------------------- 触发

function isAppInForeground(): boolean {
    if (typeof document === 'undefined') return false;
    return document.visibilityState === 'visible' && document.hasFocus();
}

/**
 * 只监听运行中任务的完成边沿（taskRuntimeStore 只在 generating → 终态时回调），
 * 打开项目、加载历史不会响。350ms 内的批量完成合并成一声，有成功就播成功音。
 */
export function startTaskCompletionSound(
    play: (kind: TaskSoundKind) => Promise<void> | void = playTaskSound,
): () => void {
    let pendingSuccess = false;
    let pendingFailure = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastPlayedAt = -Infinity;

    const flush = () => {
        timer = undefined;
        const kind: TaskSoundKind | null = pendingSuccess ? 'success' : pendingFailure ? 'failure' : null;
        pendingSuccess = pendingFailure = false;
        const current = getTaskSoundSettings();
        if (!kind || !current.enabled) return;
        if (kind === 'failure' && !current.playOnFailure) return;
        if (current.onlyWhenHidden && isAppInForeground()) return;
        const now = Date.now();
        if (now - lastPlayedAt < TASK_SOUND_MIN_INTERVAL_MS) return;
        lastPlayedAt = now;
        void Promise.resolve(play(kind)).catch((error) => {
            console.warn('[TaskSound] 提示音播放失败', error);
        });
    };

    const unsubscribe = taskRuntimeStore.subscribeTerminal((task) => {
        if (!getTaskSoundSettings().enabled) return;
        if (task.status === 'completed') pendingSuccess = true;
        else if (task.status === 'failed') pendingFailure = true;
        else return;
        timer ??= setTimeout(flush, TASK_SOUND_BATCH_MS);
    });

    // WebView 自动播放策略：AudioContext 必须在用户手势里解锁一次，之后后台完成才能出声。
    const unlock = () => {
        const ctx = getAudioContext();
        if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    };
    if (typeof window !== 'undefined') window.addEventListener('pointerdown', unlock, { capture: true, passive: true });

    return () => {
        unsubscribe();
        clearTimeout(timer);
        if (typeof window !== 'undefined') window.removeEventListener('pointerdown', unlock, { capture: true });
    };
}
