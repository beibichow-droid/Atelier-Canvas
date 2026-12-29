import { isEditingShortcutTarget } from '../../app/keyboard/keyboardEventPolicy';

export const VOICE_INPUT_LONG_PRESS_MS = 400;

export const VOICE_INPUT_NODE_TYPES = ['text-node', 'gen-image', 'gen-video'] as const;

export function isVoiceInputNodeType(type: string | undefined | null): boolean {
    return type === 'text-node' || type === 'gen-image' || type === 'gen-video';
}

export function isBareVoiceHotkey(event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    if (event.repeat || event.isComposing) return false;
    return event.key.toLowerCase() === 'v';
}

/** 开始录音：空白画布上长按 V。输入框里不抢键。 */
export function shouldStartVoiceHotkey(event: KeyboardEvent): boolean {
    if (!isBareVoiceHotkey(event)) return false;
    if (isEditingShortcutTarget(event.target)) return false;
    return true;
}

/** 录音中再按 V：完成。Esc 由按钮自己拦。 */
export function shouldFinishVoiceHotkey(event: KeyboardEvent): boolean {
    return isBareVoiceHotkey(event);
}
