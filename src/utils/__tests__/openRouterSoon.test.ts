import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ENDPOINT_CONNECTIONS_STORAGE_KEY } from '../../config/endpointConnections';
import { OPENROUTER_BASE_URL } from '../../config/openRouterModels';
import { buildOpenRouterImagePayload, openRouterImageEndpoint } from '../../config/openRouterImageModels';
import { buildOpenRouterVideoPayload, openRouterVideoEndpoint } from '../../config/openRouterVideoModels';
import { applyReasoningEffortToChatCompletionsBody } from '../reasoningEffort';
import { shouldShowGatewayKeyPicker } from '../platformGroupTokens';
import {
    OPENROUTER_SEND_PLATFORM_STORAGE_KEY,
    getOpenRouterSendPlatform,
    resolveOpenRouterRequestBaseUrl,
    resolveOpenRouterRequestModelName,
    resolveOpenRouterSoonApiKey,
    openRouterSoonChatHeaders,
    prepareOpenRouterChatFetch,
    resolveOpenRouterSoonChatCompletionsUrl,
    resolveOpenRouterSoonRequestGroup,
    resolveSoonStudioGroupApiKey,
    withOpenRouterSoonGroupUrl,
    setOpenRouterSendPlatform,
    shouldShowOpenRouterSoonKeyPicker,
    soonStudioOpenRouterOrigin,
} from '../openRouterSoon';

let store: Map<string, string>;

beforeEach(() => {
    store = new Map();
    const storage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
        removeItem: (key: string) => { store.delete(key); },
    };
    const events = new EventTarget();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', {
        localStorage: storage,
        dispatchEvent: events.dispatchEvent.bind(events),
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('defaults OpenRouter send to the official catalog', () => {
    expect(getOpenRouterSendPlatform()).toBe('official');
    expect(resolveOpenRouterRequestBaseUrl(OPENROUTER_BASE_URL)).toBe(OPENROUTER_BASE_URL);
    expect(resolveOpenRouterRequestModelName('google/gemini-nano-banana-2.1')).toBe('google/gemini-nano-banana-2.1');
    expect(resolveOpenRouterSoonApiKey()).toBe('');
});

it('sends the current OpenRouter canvas models through SoonStudio', () => {
    store.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({
        soonstudio: { baseUrl: 'https://api.soonstudio.ai/v1', globalApiKey: 'sk-soon_canvas', modelKeys: {} },
    }));
    setOpenRouterSendPlatform('soon');
    expect(store.get(OPENROUTER_SEND_PLATFORM_STORAGE_KEY)).toBe('soon');
    expect(soonStudioOpenRouterOrigin()).toBe('https://api.soonstudio.ai');
    expect(resolveOpenRouterRequestBaseUrl(OPENROUTER_BASE_URL)).toBe('https://api.soonstudio.ai');
    expect(resolveOpenRouterSoonApiKey()).toBe('sk-soon_canvas');
    expect(openRouterImageEndpoint(resolveOpenRouterRequestBaseUrl())).toBe('https://api.soonstudio.ai/openrouter/v1/images');
    expect(openRouterVideoEndpoint(resolveOpenRouterRequestBaseUrl())).toBe('https://api.soonstudio.ai/openrouter/v1/videos');
    const soonImage = buildOpenRouterImagePayload({
        modelId: 'openrouter:google/gemini-nano-banana-2.1',
        prompt: 'a storefront',
        ratio: '16:9',
        resolution: '1K',
    });
    expect(soonImage).toMatchObject({
        model: 'google/gemini-nano-banana-2.1',
        prompt: 'a storefront',
        aspect_ratio: '16:9',
        resolution: '1K',
    });
    expect(soonImage.group).toBeUndefined();
    const soonVideo = buildOpenRouterVideoPayload({
        modelId: 'openrouter:google/veo-3.1',
        prompt: 'a harbor',
        ratio: '16:9',
        duration: '8s',
    });
    expect(soonVideo).toMatchObject({
        model: 'google/veo-3.1',
        prompt: 'a harbor',
        aspect_ratio: '16:9',
        duration: 8,
    });
    expect(soonVideo.group).toBeUndefined();
    const soonChat = applyReasoningEffortToChatCompletionsBody(
        { model: 'anthropic/claude-opus-5.5', temperature: 0.7 },
        'high',
        { modelId: 'openrouter:anthropic/claude-opus-5.5', baseUrl: resolveOpenRouterRequestBaseUrl(), webSearchEnabled: true },
    );
    expect(soonChat).toMatchObject({
        model: 'anthropic/claude-opus-5.5',
        temperature: 0.7,
        stream: true,
    });
    expect(soonChat.group).toBeUndefined();
    expect(resolveOpenRouterSoonChatCompletionsUrl()).toBe('https://api.soonstudio.ai/openrouter/v1/chat/completions');
    expect(openRouterSoonChatHeaders('anthropic/claude-opus-5.5')).toEqual({
        'x-studio-channel-group': 'openrouter',
        'x-studio-request-model': 'anthropic/claude-opus-5.5',
    });
    expect(soonChat.cache_control).toBeUndefined();
    expect(soonChat.plugins).toBeUndefined();
    expect(soonChat.reasoning).toBeUndefined();
});

it('shows a Key picker only when OpenRouter send is Soon', () => {
    const openRouter = {
        id: 'openrouter:anthropic/claude-opus-5.5',
        url: OPENROUTER_BASE_URL,
        modelName: 'anthropic/claude-opus-5.5',
    };
    expect(shouldShowOpenRouterSoonKeyPicker(openRouter.id)).toBe(false);
    expect(shouldShowGatewayKeyPicker(openRouter, 'https://ai.comfly.org')).toBe(false);
    setOpenRouterSendPlatform('soon');
    expect(shouldShowOpenRouterSoonKeyPicker(openRouter.id)).toBe(true);
    expect(shouldShowGatewayKeyPicker(openRouter, 'https://ai.comfly.org')).toBe(true);
    expect(shouldShowGatewayKeyPicker({ id: 'gpt-image-2', url: OPENROUTER_BASE_URL }, 'https://ai.comfly.org')).toBe(false);
});

it('uses the selected Soon group token instead of only the global Soon key', () => {
    store.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({
        soonstudio: {
            baseUrl: 'https://api.soonstudio.ai/v1',
            globalApiKey: 'sk-soon_global',
            modelKeys: {},
            platform: {
                systemToken: 'sys',
                userId: '1',
                groupTokens: [
                    { group: 'origin', key: 'sk-soon_origin', name: 'qdm-origin', updatedAt: 1 },
                    { group: 'default', key: 'sk-soon_default', name: 'qdm-default', updatedAt: 1 },
                ],
                pricing: null,
                userSelf: null,
                savedKeys: [],
                deletedGroupKeyIds: [],
            },
        },
    }));
    setOpenRouterSendPlatform('soon');
    expect(resolveSoonStudioGroupApiKey('origin')).toBe('sk-soon_origin');
    expect(resolveSoonStudioGroupApiKey('default')).toBe('sk-soon_default');
    expect(resolveSoonStudioGroupApiKey('__auto__')).toBe('sk-soon_global');
    expect(resolveSoonStudioGroupApiKey('__model_key__')).toBe('sk-soon_global');
    expect(resolveOpenRouterSoonRequestGroup('__auto__')).toBe('origin');
    expect(resolveOpenRouterSoonRequestGroup('__saved_key__:saved-key-17923966020490')).toBe('origin');
    expect(resolveOpenRouterSoonRequestGroup('saved:user-soon')).toBe('origin');
    expect(resolveOpenRouterSoonRequestGroup('default')).toBe('default');
    expect(withOpenRouterSoonGroupUrl('https://soonstudio.ai/v1/chat/completions', '__saved_key__:saved-key-1'))
        .toBe('https://soonstudio.ai/v1/chat/completions?group=origin');
});

it('matches the Soon openrouter/* page: bare model IDs and only the openrouter channel header', () => {
    setOpenRouterSendPlatform('soon');
    expect(resolveOpenRouterRequestModelName('openrouter:openrouter/openai/gpt-image-2')).toBe('openai/gpt-image-2');
    const prepared = prepareOpenRouterChatFetch('https://soonstudio.ai/v1/chat/completions', 'openrouter:openai/gpt-6.1-terra', 'openai/gpt-6.1-terra', {
        method: 'POST',
        headers: { Authorization: 'Bearer sk', 'X-Group': 'origin' },
    });
    expect(prepared.url).toBe('https://api.soonstudio.ai/openrouter/v1/chat/completions');
    const headers = new Headers(prepared.init.headers);
    expect(headers.get('X-Group')).toBeNull();
    expect(headers.get('x-studio-channel-group')).toBe('openrouter');
});
