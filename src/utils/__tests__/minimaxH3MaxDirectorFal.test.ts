import { describe, expect, it } from 'vitest';
import {
    buildMiniMaxH3MaxDirectorConfigure,
    buildMiniMaxH3MaxReferenceDirectorConfigure,
    pickMiniMaxH3MaxReferenceDirectorSources,
    extractWmaErrorMessage,
    friendlyWmaAuthError,
    getWmaPrefixCandidates,
    getWmaSignalingRoutes,
    isFalNativeApiKey,
    isHtmlLikeText,
    resolveMiniMaxH3MaxDirectorAspectRatio,
    resolveMiniMaxH3MaxDirectorResolution,
    stripWmaAuthScheme,
    WMA_GATEWAY_UNAVAILABLE_MSG,
} from '../minimaxH3MaxDirectorFal';

describe('minimax h3 max director helpers', () => {
    it('maps UI resolution and ratio to WMA configure fields', () => {
        expect(resolveMiniMaxH3MaxDirectorResolution('768P')).toBe('768p');
        expect(resolveMiniMaxH3MaxDirectorResolution('480P')).toBe('480p');
        expect(resolveMiniMaxH3MaxDirectorAspectRatio('Auto')).toBe('16:9');
        expect(resolveMiniMaxH3MaxDirectorAspectRatio('21:9')).toBe('16:9');
        expect(resolveMiniMaxH3MaxDirectorAspectRatio('9:16')).toBe('9:16');
        expect(resolveMiniMaxH3MaxDirectorAspectRatio('1:1')).toBe('1:1');
    });

    it('builds a configure message with protocol and prompt versions', () => {
        const payload = buildMiniMaxH3MaxDirectorConfigure({
            prompt: 'A city walk.',
            promptVersion: 1,
            resolution: '768P',
            ratio: '9:16',
            imageUrl: 'https://example.com/start.png',
        });
        expect(payload).toMatchObject({
            type: 'configure',
            protocol_version: 1,
            prompt_version: 1,
            prompt: 'A city walk.',
            resolution: '768p',
            aspect_ratio: '9:16',
            image_url: 'https://example.com/start.png',
            memory: 12,
        });
    });

    it('builds a reference-director configure with named images and capped audio', () => {
        const payload = buildMiniMaxH3MaxReferenceDirectorConfigure({
            prompt: 'Nora walks the harbor.',
            promptVersion: 2,
            resolution: '1440P',
            ratio: '1:1',
            referenceImages: [
                { url: 'https://example.com/nora.png' },
                { url: 'https://example.com/milo.png', name: 'Milo' },
            ],
            referenceAudioUrls: [
                'https://example.com/a.mp3',
                'https://example.com/b.wav',
                'https://example.com/c.m4a',
                'https://example.com/d.mp3',
            ],
        });
        expect(payload).toEqual({
            type: 'configure',
            protocol_version: 1,
            prompt_version: 2,
            prompt: 'Nora walks the harbor.',
            resolution: '1440p',
            aspect_ratio: '1:1',
            reference_images: [
                { name: 'Image 1', url: 'https://example.com/nora.png' },
                { name: 'Milo', url: 'https://example.com/milo.png' },
            ],
            reference_audio_urls: [
                'https://example.com/a.mp3',
                'https://example.com/b.wav',
                'https://example.com/c.m4a',
            ],
            memory: 12,
        });
        expect(pickMiniMaxH3MaxReferenceDirectorSources({
            refImages: [
                'https://cdn.invalid/a.png',
                'https://cdn.invalid/clip.mp4',
                'https://cdn.invalid/voice.mp3',
            ],
            refMetaByRawUrl: new Map([
                ['https://cdn.invalid/clip.mp4', { type: 'video' }],
                ['https://cdn.invalid/voice.mp3', { type: 'audio' }],
            ]),
        })).toEqual({
            imageUrls: ['https://cdn.invalid/a.png'],
            audioUrls: ['https://cdn.invalid/voice.mp3'],
        });
    });

    it('routes Comfly through /fal/wma and never falls back to wma.fal.run', () => {
        expect(getWmaPrefixCandidates('https://ai.comfly.org')).toEqual([
            'https://ai.comfly.org/fal/wma',
            'https://ai.comfly.org/wma',
        ]);
        expect(getWmaPrefixCandidates('https://ai.comfly.org/fal')).toEqual([
            'https://ai.comfly.org/fal/wma',
            'https://ai.comfly.org/wma',
        ]);
    });

    it('strips stored auth schemes and detects Fal-native keys', () => {
        expect(stripWmaAuthScheme('Bearer sk-abc')).toBe('sk-abc');
        expect(stripWmaAuthScheme('Key uuid:secret')).toBe('uuid:secret');
        expect(isFalNativeApiKey('sk-comfly-token')).toBe(false);
        expect(isFalNativeApiKey('Bearer sk-comfly-token')).toBe(false);
        expect(isFalNativeApiKey('11111111-1111-1111-1111-111111111111:22222222-2222-2222-2222-222222222222')).toBe(true);
    });

    it('uses a single Comfly Bearer probe and does not POST a Comfly key to wma.fal.run', () => {
        const routes = getWmaSignalingRoutes('https://ai.comfly.org', 'sk-comfly-token');
        expect(routes).toHaveLength(1);
        expect(routes[0]).toMatchObject({
            sessionUrl: 'https://ai.comfly.org/fal/wma/session',
            sessionHeaders: {
                Authorization: 'Bearer sk-comfly-token',
            },
        });
        expect(routes.some((route) => route.sessionUrl.includes('wma.fal.run'))).toBe(false);
    });

    it('only hits wma.fal.run when the key looks like a Fal Key', () => {
        const falKey = '11111111-1111-1111-1111-111111111111:22222222-2222-2222-2222-222222222222';
        const routes = getWmaSignalingRoutes('https://ai.comfly.org', falKey);
        const official = routes.find((route) => route.sessionUrl === 'https://wma.fal.run/session');
        expect(official?.sessionHeaders.Authorization).toBe(`Key ${falKey}`);
    });

    it('does not surface gateway HTML and maps Comfly WMA gaps to a Chinese message', () => {
        const html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8" />';
        expect(isHtmlLikeText(html)).toBe(true);
        expect(extractWmaErrorMessage({ error: html }, html, 200)).toBe('HTTP 200 HTML');
        expect(
            extractWmaErrorMessage(
                { error: { message: 'Application "session" not found', code: 'model_not_found' } },
                '',
                404,
            ),
        ).toBe('Application "session" not found');
        expect(friendlyWmaAuthError(html)).toBe(WMA_GATEWAY_UNAVAILABLE_MSG);
        expect(friendlyWmaAuthError('Application "session" not found')).toBe(WMA_GATEWAY_UNAVAILABLE_MSG);
        expect(friendlyWmaAuthError('unsupported auth scheme')).toBe(WMA_GATEWAY_UNAVAILABLE_MSG);
    });
});
