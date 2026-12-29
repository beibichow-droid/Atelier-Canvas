import { describe, expect, it } from 'vitest';
import { normalizeGenProviderModelSelection as normalize } from './normalizeGenProviderModelSelection';

describe('provider model selection draft', () => {
    it('repairs invalid Grok video parameters while preserving unrelated settings', () => {
        const settings: Record<string, unknown> = { duration: 'bad', resolution: 'bad', custom: 1 };
        normalize(settings, 'gen-video', 'grok-1.5-video');
        expect(settings).toEqual({ duration: '10s', resolution: '720p', grok15WorkflowMode: 't2v', custom: 1 });
    });
    it('maps legacy Grok 图生视频 into 常规生产', () => {
        const settings: Record<string, unknown> = { duration: '10s', resolution: '720p', grok15WorkflowMode: 'i2v' };
        normalize(settings, 'gen-video', 'grok-1.5-video');
        expect(settings).toEqual({ duration: '10s', resolution: '720p', grok15WorkflowMode: 't2v' });
    });
    it('maps official edit workflow to Fal t2v and drops unsupported voices', () => {
        const settings: Record<string, unknown> = {
            duration: '10s',
            resolution: '720p',
            grok15WorkflowMode: 'edit',
            grok15ReferenceVoices: ['eve'],
        };
        normalize(settings, 'gen-video', 'grok-1.5-video-fal');
        expect(settings).toMatchObject({
            model: 'grok-1.5-video-fal',
            duration: '10s',
            resolution: '720p',
            grok15WorkflowMode: 't2v',
        });
        expect(settings.grok15ReferenceVoices).toBeUndefined();
    });
    it('keeps Imagine Fal edit workflow and drops unsupported voices', () => {
        const settings: Record<string, unknown> = {
            duration: '10s',
            resolution: '1080p',
            grok15WorkflowMode: 'edit',
            grok15ReferenceVoices: ['eve'],
        };
        normalize(settings, 'gen-video', 'grok-imagine-video-fal');
        expect(settings).toMatchObject({
            model: 'grok-imagine-video-fal',
            grok15WorkflowMode: 'edit',
            resolution: 'auto',
        });
        expect(settings.grok15ReferenceVoices).toBeUndefined();
    });
    it('does not touch unknown providers or supplied memory', () => {
        const memory = Object.freeze({ grokImageQuality: 'high' });
        const settings = { ratio: 'custom' };
        normalize(settings, 'gen-image', 'unknown', memory);
        expect(settings).toEqual({ ratio: 'custom' });
    });
});
