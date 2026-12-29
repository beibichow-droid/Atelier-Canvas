import { describe, expect, it } from 'vitest';
import { getPlayingAudioId, notifyAudioPause, requestAudioPlay } from '../audioPlaybackMutex';

describe('audioPlaybackMutex', () => {
    it('pauses the previous player when another starts', () => {
        const paused: string[] = [];
        requestAudioPlay('a', () => paused.push('a'));
        expect(getPlayingAudioId()).toBe('a');
        requestAudioPlay('b', () => paused.push('b'));
        expect(paused).toEqual(['a']);
        expect(getPlayingAudioId()).toBe('b');
        notifyAudioPause('b');
        expect(getPlayingAudioId()).toBe(null);
        notifyAudioPause('a');
        expect(getPlayingAudioId()).toBe(null);
    });
});
