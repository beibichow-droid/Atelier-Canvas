import { afterEach, describe, expect, it, vi } from 'vitest';
import { acknowledgeStudioGenerationPrompt, getStudioGenerationPromptRequest, openStudioGenerationPrompt, subscribeStudioGenerationPrompt } from './studioGenerationPromptTransfer';
import { getStudioView } from './studioShellStore';

afterEach(() => { const request = getStudioGenerationPromptRequest(); if (request) acknowledgeStudioGenerationPrompt(request.id); });

describe('lazy generation prompt handoff', () => {
    it('retains a homepage model choice even before a prompt is entered', () => {
        openStudioGenerationPrompt('', 'video', 'flow-web:video');
        expect(getStudioGenerationPromptRequest()).toMatchObject({ prompt: '', kind: 'video', modelId: 'flow-web:video' });
    });
    it('retains a request before the page mounts and consumes it exactly once', () => {
        openStudioGenerationPrompt('  灯塔的第一束光  ');
        const request = getStudioGenerationPromptRequest()!;
        expect(getStudioView()).toBe('generation');
        expect(request.prompt).toBe('灯塔的第一束光');
        expect(request.kind).toBe('image');
        acknowledgeStudioGenerationPrompt('stale-request');
        expect(getStudioGenerationPromptRequest()).toBe(request);
        acknowledgeStudioGenerationPrompt(request.id);
        expect(getStudioGenerationPromptRequest()).toBeNull();
    });
    it('notifies an already mounted page and ignores empty sends', () => {
        const listener = vi.fn();
        const unsubscribe = subscribeStudioGenerationPrompt(listener);
        openStudioGenerationPrompt(' ');
        expect(listener).not.toHaveBeenCalled();
        openStudioGenerationPrompt('新镜头');
        expect(listener).toHaveBeenCalledTimes(1);
        unsubscribe();
        openStudioGenerationPrompt('另一镜头');
        expect(listener).toHaveBeenCalledTimes(1);
    });
    it('carries a video case into video mode without choosing a provider model ID', () => {
        openStudioGenerationPrompt('雨夜长镜头', 'video');
        expect(getStudioGenerationPromptRequest()).toMatchObject({ prompt: '雨夜长镜头', kind: 'video' });
    });
});
