import { describe, expect, it } from 'vitest';
import { isVoiceInputNodeType, shouldFinishVoiceHotkey, shouldStartVoiceHotkey } from '../voiceInputHotkey';
import { joinVoiceTranscript } from '../appendVoiceText';
import { explainMicrophoneError } from '../microphoneAccess';

function key(init: Partial<KeyboardEvent> = {}) {
    return {
        key: 'v',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        repeat: false,
        isComposing: false,
        target: { tagName: 'DIV', isContentEditable: false },
        ...init,
    } as KeyboardEvent;
}

describe('joinVoiceTranscript', () => {
    it('appends with a space and ignores empty speech', () => {
        expect(joinVoiceTranscript('', '一只猫')).toBe('一只猫');
        expect(joinVoiceTranscript('一只猫', '在阳光下')).toBe('一只猫 在阳光下');
        expect(joinVoiceTranscript('一只猫', '   ')).toBe('一只猫');
    });
});

describe('voice input hotkey', () => {
    it('only starts on a bare V outside inputs', () => {
        expect(shouldStartVoiceHotkey(key())).toBe(true);
        expect(shouldStartVoiceHotkey(key({ ctrlKey: true }))).toBe(false);
        expect(shouldStartVoiceHotkey(key({ target: { tagName: 'TEXTAREA', isContentEditable: false } as EventTarget }))).toBe(false);
        expect(shouldFinishVoiceHotkey(key())).toBe(true);
    });

    it('only enables voice on text / image / video nodes', () => {
        expect(isVoiceInputNodeType('text-node')).toBe(true);
        expect(isVoiceInputNodeType('gen-image')).toBe(true);
        expect(isVoiceInputNodeType('gen-video')).toBe(true);
        expect(isVoiceInputNodeType('input-image')).toBe(false);
    });
});

describe('explainMicrophoneError', () => {
    it('does not treat device-not-found as a permission denial', () => {
        expect(explainMicrophoneError({ name: 'NotFoundError', message: 'Requested device not found' }))
            .toContain('找不到可用麦克风');
        expect(explainMicrophoneError({ name: 'NotAllowedError', message: 'Permission denied' }))
            .toContain('权限被拒绝');
    });
});
