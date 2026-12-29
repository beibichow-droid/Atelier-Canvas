import { describe, expect, it } from 'vitest';
import {
    applyGrok15OpenAiCompatPayload,
    grok15IsOpenAiCompatUrl,
    grok15UsesOpenAiCompatPath,
    grok15VideoPollPath,
    grok15VideoSubmitPath,
    resolveGrok15SubmitWorkflowMode,
    resolveGrok15VideoMode,
    resolveGrok15WorkflowMode,
} from '../grokImagineVideo15';

describe('resolveGrok15SubmitWorkflowMode', () => {
    it('sends t2v / i2v / r2v for 常规生产 by image count', () => {
        expect(resolveGrok15SubmitWorkflowMode('t2v', 0)).toBe('t2v');
        expect(resolveGrok15SubmitWorkflowMode('t2v', 1)).toBe('i2v');
        expect(resolveGrok15SubmitWorkflowMode('t2v', 2)).toBe('r2v');
        expect(resolveGrok15SubmitWorkflowMode('i2v', 0)).toBe('t2v');
        expect(resolveGrok15SubmitWorkflowMode('i2v', 1)).toBe('i2v');
        expect(resolveGrok15SubmitWorkflowMode('i2v', 7)).toBe('r2v');
    });

    it('does not change explicit reference / edit / extend', () => {
        expect(resolveGrok15SubmitWorkflowMode('r2v', 0)).toBe('r2v');
        expect(resolveGrok15SubmitWorkflowMode('r2v', 2)).toBe('r2v');
        expect(resolveGrok15SubmitWorkflowMode('edit', 2)).toBe('edit');
        expect(resolveGrok15SubmitWorkflowMode('extend', 2)).toBe('extend');
    });
});

describe('resolveGrok15VideoMode', () => {
    it('infers r2v for multiple images when workflow is not explicit', () => {
        expect(resolveGrok15VideoMode(0)).toBe('t2v');
        expect(resolveGrok15VideoMode(1)).toBe('i2v');
        expect(resolveGrok15VideoMode(2)).toBe('r2v');
    });
});

describe('resolveGrok15WorkflowMode', () => {
    it('maps legacy 图生视频 i2v into 常规生产 and promotes at submit', () => {
        expect(
            resolveGrok15WorkflowMode({ grok15WorkflowMode: 'i2v' }, 2),
        ).toBe('t2v');
        expect(
            resolveGrok15SubmitWorkflowMode(
                resolveGrok15WorkflowMode({ grok15WorkflowMode: 'i2v' }, 2),
                2,
            ),
        ).toBe('r2v');
        expect(resolveGrok15WorkflowMode({ grok15WorkflowMode: 'r2v' }, 0)).toBe('r2v');
        expect(resolveGrok15WorkflowMode({ grok15WorkflowMode: 'edit' }, 0)).toBe('edit');
    });
});

describe('Grok 1.5 default-group OpenAI /v1/videos path', () => {
    it('uses OpenAI path only for the default group', () => {
        expect(grok15UsesOpenAiCompatPath('default')).toBe(true);
        expect(grok15UsesOpenAiCompatPath('Default')).toBe(true);
        expect(grok15UsesOpenAiCompatPath('origin')).toBe(false);
        expect(grok15UsesOpenAiCompatPath('__model_key__')).toBe(false);
        expect(grok15UsesOpenAiCompatPath('')).toBe(false);
    });

    it('posts generations to /v1/videos when OpenAI compat is on', () => {
        expect(grok15VideoSubmitPath('https://ai.example.com', 't2v', { openAiCompat: true }))
            .toBe('https://ai.example.com/v1/videos');
        expect(grok15VideoSubmitPath('https://ai.example.com/', 'edit', { openAiCompat: true }))
            .toBe('https://ai.example.com/v1/videos');
        expect(grok15VideoSubmitPath('https://ai.example.com', 't2v'))
            .toBe('https://ai.example.com/xai/v1/videos/generations');
        expect(grok15VideoSubmitPath('https://ai.example.com', 'edit'))
            .toBe('https://ai.example.com/xai/v1/videos/edits');
    });

    it('polls /v1/videos/{id} for OpenAI compat submits', () => {
        expect(grok15VideoPollPath('https://ai.example.com', 'abc', { openAiCompat: true }))
            .toBe('https://ai.example.com/v1/videos/abc');
        expect(grok15VideoPollPath('https://ai.example.com', 'abc'))
            .toBe('https://ai.example.com/xai/v1/videos/abc');
        expect(grok15IsOpenAiCompatUrl('https://ai.example.com/v1/videos')).toBe(true);
        expect(grok15IsOpenAiCompatUrl('https://ai.example.com/xai/v1/videos/generations')).toBe(false);
    });

    it('maps duration→seconds and unwraps image; keeps aspect_ratio, drops size', () => {
        expect(
            applyGrok15OpenAiCompatPayload({
                model: 'grok-imagine-video-1.5',
                prompt: 'x',
                duration: 5,
                aspect_ratio: '9:16',
                resolution: '480p',
                image: { url: 'https://img.example/a.png' },
            }),
        ).toEqual({
            model: 'grok-imagine-video-1.5',
            prompt: 'x',
            seconds: '5',
            aspect_ratio: '9:16',
            resolution: '480p',
            image: 'https://img.example/a.png',
        });
        expect(
            applyGrok15OpenAiCompatPayload({
                model: 'grok-imagine-video-1.5',
                prompt: 'x',
                duration: 10,
                aspect_ratio: '16:9',
                resolution: '720p',
                reference_images: [{ url: 'https://img.example/b.png' }, 'https://img.example/c.png'],
            }),
        ).toEqual({
            model: 'grok-imagine-video-1.5',
            prompt: 'x',
            seconds: '10',
            aspect_ratio: '16:9',
            resolution: '720p',
            reference_images: ['https://img.example/b.png', 'https://img.example/c.png'],
        });
    });
});
