import { CUSTOM_MEDIA_ROLE_VALUES, type CustomMediaProtocol } from './customMediaProtocol';

export type CustomVideoMode = 'first' | 'frames' | 'reference';
const modeOptions = [
    { value: 'first', label: '首帧' }, { value: 'frames', label: '首尾帧' }, { value: 'reference', label: '全能参考' },
];
const audioFields = new Set(['audio', 'generate_audio', 'generateaudio', 'sound']);
const extendFields = new Set(['prompt_extend', 'promptextend', 'enable_prompt_expansion']);
const isRole = (item: any) => item && typeof item === 'object' &&
    Object.hasOwn(CUSTOM_MEDIA_ROLE_VALUES, item.type) && typeof item.url === 'string';

/** Read capabilities from the request schema, never from a gateway hostname. */
export function resolveCustomVideoControls(protocol?: CustomMediaProtocol, settings: Record<string, unknown> = {}) {
    let typedMedia = false, first = false, last = false, references = false;
    let audioDefault: boolean | undefined, promptExtendDefault: boolean | undefined;
    const walk = (value: unknown, key = ''): void => {
        if (typeof value === 'boolean') {
            if (audioFields.has(key.toLowerCase())) audioDefault ??= value;
            if (extendFields.has(key.toLowerCase())) promptExtendDefault ??= value;
        }
        if (value === '$firstImage') first = true;
        if (value === '$lastImage') last = true;
        if (value === '$images' || value === '$videos' || value === '$audios') references = true;
        if (Array.isArray(value)) {
            if (value.some(isRole)) typedMedia = true;
            value.forEach(item => walk(item));
        } else if (value && typeof value === 'object') Object.entries(value).forEach(([name, item]) => walk(item, name));
    };
    walk(protocol?.body);
    const options = typedMedia ? modeOptions : modeOptions.filter(option =>
        option.value === 'first' ? first : option.value === 'frames' ? first && last : references);
    const defaultMode: CustomVideoMode = references ? 'reference' : last ? 'frames' : 'first';
    const mode = (options.some(option => option.value === settings.customVideoMode) ? settings.customVideoMode : defaultMode) as CustomVideoMode;
    return { options, mode, audioDefault, promptExtendDefault,
        audioEnabled: typeof settings.customVideoAudio === 'boolean' ? settings.customVideoAudio : audioDefault,
        promptExtendEnabled: typeof settings.promptExtend === 'boolean' ? settings.promptExtend : promptExtendDefault };
}

/** Keep paths, fixed parameters and async mappings; only apply controls backed by this body. */
export function applyCustomVideoControls(protocol: CustomMediaProtocol, settings: Record<string, unknown> = {}): CustomMediaProtocol {
    const controls = resolveCustomVideoControls(protocol, settings);
    const selectedMode = controls.options.some(option => option.value === settings.customVideoMode) ? controls.mode : undefined;
    const map = (value: unknown, key = ''): unknown => {
        if (typeof value === 'boolean') {
            if (audioFields.has(key.toLowerCase()) && typeof settings.customVideoAudio === 'boolean') return settings.customVideoAudio;
            if (extendFields.has(key.toLowerCase()) && typeof settings.promptExtend === 'boolean') return settings.promptExtend;
        }
        if (Array.isArray(value)) {
            if (selectedMode && value.some(isRole)) {
                const roles = selectedMode === 'first' ? ['first_frame'] : selectedMode === 'frames' ? ['first_frame', 'last_frame']
                    : ['reference_image', 'reference_video', ...(value.some(item => isRole(item) && item.type === 'reference_audio') ? ['reference_audio'] : [])];
                const entries = roles.map(type => ({ ...(value.find(item => isRole(item) && item.type === type) || {}), type, url: CUSTOM_MEDIA_ROLE_VALUES[type] }));
                return [...value.filter(item => !isRole(item)).map(item => map(item)), ...entries];
            }
            return value.map(item => map(item));
        }
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).flatMap(([name, item]) =>
            selectedMode === 'first' && item === '$lastImage' ? [] : [[name, map(item, name)]]));
        return value;
    };
    return { ...protocol, body: map(protocol.body) as Record<string, unknown> };
}
