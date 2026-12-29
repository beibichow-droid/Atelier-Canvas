import audioModels from '../config/jimengCanvasAudioModels.json';

export const JIMENG_CLI_AUDIO_MODELS = audioModels;

export type JimengCliAudioModel = (typeof JIMENG_CLI_AUDIO_MODELS)[number];
export type JimengCliAudioScenario = 'omni-dubbing' | 'text-reading';

export const JIMENG_CLI_AUDIO_SCENARIOS: Array<{ id: JimengCliAudioScenario; label: string; desc: string }> = [
    { id: 'omni-dubbing', label: '全能配音', desc: '用文字描述人声、音效与配乐，可参考图片或音频' },
    { id: 'text-reading', label: '朗读', desc: '选择音色朗读文本' },
];

/** SeedMusic duration range from the live spec. */
export const JIMENG_CLI_MUSIC_MIN_SEC = 30;
export const JIMENG_CLI_MUSIC_MAX_SEC = 360;

export function getJimengCliAudioModel(id: string | null | undefined): JimengCliAudioModel | undefined {
    return JIMENG_CLI_AUDIO_MODELS.find((model) => model.id === id);
}
export function isJimengCliAudioModel(id: string | null | undefined): boolean {
    return Boolean(getJimengCliAudioModel(id));
}
export function isJimengCliMusicModel(id: string | null | undefined): boolean {
    return getJimengCliAudioModel(id)?.type === 'Music';
}
export function isJimengCliSeedAudioModel(id: string | null | undefined): boolean {
    const model = getJimengCliAudioModel(id)?.model;
    return model === 'seed_audio_v1' || model === 'seed_audio_v1_5';
}
export function jimengCliAudioMaxChars(model: JimengCliAudioModel, scenario: unknown): number {
    return scenario === 'text-reading' ? model.readingMaxChars ?? model.maxChars : model.maxChars;
}
/** Seed TTS and SeedAudio text-reading need a catalog voice; omni-dubbing may use one as a reference. */
export function resolveJimengCliAudioScenario(id: string | null | undefined, raw: unknown): JimengCliAudioScenario | undefined {
    if (!isJimengCliSeedAudioModel(id)) return undefined;
    return raw === 'text-reading' ? 'text-reading' : 'omni-dubbing';
}
export function jimengCliAudioNeedsVoice(id: string | null | undefined, scenario: unknown): boolean {
    const model = getJimengCliAudioModel(id);
    if (!model || model.type === 'Music') return false;
    return resolveJimengCliAudioScenario(id, scenario) !== 'omni-dubbing';
}
