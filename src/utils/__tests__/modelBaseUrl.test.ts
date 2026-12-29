import { describe, expect, it, vi } from 'vitest';
import { OPENROUTER_BASE_URL } from '../../config/openRouterModels';
import {
    DEFAULT_GLOBAL_BASE_URL_OPTIONS,
    listGlobalBaseUrlOptions,
    maskBaseUrl,
    releaseCustomKeyConnection,
    rememberModelConnectionBeforeCustomKey,
    takeModelConnectionBeforeCustomKey,
} from '../modelBaseUrl';

describe('maskBaseUrl', () => {
    it.each([
        ['https://ai.comfly.org', '••••••//ai••••••••'],
        ['https://soonstudio.ai/v1?token=private#secret', '••••••//so••••••••'],
        ['http://username:password@localhost:8080/v1', '••••••//lo••••••••'],
        [' //example.com/v1 ', '••••••//ex••••••••'],
        ['example.com/v1', '••••••//ex••••••••'],
        ['http://127.0.0.1:8000', '••••••//12••••••••'],
        ['not a url', '••••••••'],
        ['', ''],
    ])('masks %s for display', (url, masked) => {
        expect(maskBaseUrl(url)).toBe(masked);
    });
});

describe('listGlobalBaseUrlOptions', () => {
    it('adds the OpenRouter default to an existing list without restoring other defaults or history', () => {
        const store = new Map<string, string>([
            ['qiaodoumayi_global_base_url_options', JSON.stringify([
                'https://soonstudio.ai',
                'https://ai.comfly.chat/',
            ])],
            ['qiaodoumayi_model_field_history_v1', JSON.stringify({
                baseUrls: { 'gpt-image-2.5-flare': ['https://ai.t8star.org/'] },
                hiddenBaseUrls: { 'gpt-image-2.5-flare': ['https://ai.comfly.chat/'] },
            })],
        ]);
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: () => undefined,
            removeItem: () => undefined,
        });
        try {
            expect(listGlobalBaseUrlOptions()).toEqual([
                'https://soonstudio.ai',
                'https://ai.comfly.chat/',
                OPENROUTER_BASE_URL,
            ]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('saves the new default once and respects later removal or an empty list', () => {
        const key = 'qiaodoumayi_global_base_url_options';
        const store = new Map([[key, JSON.stringify(['https://ai.comfly.org', 'https://soonstudio.ai', 'https://ai.t8star.org'])]]);
        vi.stubGlobal('localStorage', { getItem: (name: string) => store.get(name) ?? null, setItem: (name: string, value: string) => store.set(name, value) });
        try {
            const initial = listGlobalBaseUrlOptions();
            expect(initial.at(-1)).toBe(OPENROUTER_BASE_URL);
            expect(JSON.parse(store.get(key)!)).toEqual(initial);
            expect(listGlobalBaseUrlOptions()).toEqual(initial);
            store.set(key, JSON.stringify(['https://ai.comfly.org']));
            expect(listGlobalBaseUrlOptions()).toEqual(['https://ai.comfly.org']);
            store.set(key, '[]');
            expect(listGlobalBaseUrlOptions()).toEqual([]);
        } finally { vi.unstubAllGlobals(); }
    });

    it('does not duplicate a saved OpenRouter v1 address', () => {
        const store = new Map([['qiaodoumayi_global_base_url_options', JSON.stringify(['https://openrouter.ai/api/v1/'])]]);
        vi.stubGlobal('localStorage', { getItem: (name: string) => store.get(name) ?? null, setItem: (name: string, value: string) => store.set(name, value) });
        try { expect(listGlobalBaseUrlOptions()).toEqual(['https://openrouter.ai/api/v1/']); }
        finally { vi.unstubAllGlobals(); }
    });

    it('uses the latest saved list and preserves an intentionally empty list', () => {
        let saved = JSON.stringify(['https://first.example/', 'https://second.example/']);
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'qiaodoumayi_global_base_url_options' ? saved : '1' });
        try {
            expect(listGlobalBaseUrlOptions()).toEqual(['https://first.example/', 'https://second.example/']);
            saved = JSON.stringify(['https://second.example/', 'https://new.example/']);
            expect(listGlobalBaseUrlOptions()).toEqual(['https://second.example/', 'https://new.example/']);
            saved = '[]';
            expect(listGlobalBaseUrlOptions()).toEqual([]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it.each([null, 'invalid', '{}'])('uses initial defaults for missing or invalid storage: %s', (saved) => {
        vi.stubGlobal('localStorage', { getItem: () => saved });
        try {
            expect(listGlobalBaseUrlOptions()).toEqual(DEFAULT_GLOBAL_BASE_URL_OPTIONS);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('custom key url restore', () => {
    const store = new Map<string, string>();
    const comfy = 'https://ai.comfly.chat';
    const other = 'https://azure.example';

    function storage() {
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
            removeItem: (key: string) => { store.delete(key); },
        });
    }

    it('keeps the original comfy url across a second custom key, then gives it back', () => {
        store.clear();
        storage();
        try {
            rememberModelConnectionBeforeCustomKey('gpt', {
                url: comfy, followGlobalBaseUrl: true, key: 'settings-key', savedApiKeyId: 'settings',
            });
            rememberModelConnectionBeforeCustomKey('gpt', {
                url: other, followGlobalBaseUrl: false, key: 'custom', savedApiKeyId: 'custom',
            });
            const patch = releaseCustomKeyConnection(
                takeModelConnectionBeforeCustomKey('gpt'),
                { url: other, followGlobalBaseUrl: false },
                { url: comfy, followGlobalBaseUrl: true },
            );
            expect(patch).toMatchObject({ url: comfy, followGlobalBaseUrl: true, key: 'settings-key', savedApiKeyId: 'settings' });
            expect(takeModelConnectionBeforeCustomKey('gpt')).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('falls back to the comfy url and drops the custom key when a pin has no snapshot', () => {
        expect(releaseCustomKeyConnection(null, { url: other, followGlobalBaseUrl: false }, { url: comfy, followGlobalBaseUrl: true }))
            .toEqual({ url: comfy, followGlobalBaseUrl: true, key: '', savedApiKeyId: undefined });
        expect(releaseCustomKeyConnection(null, { url: other, followGlobalBaseUrl: true }, { url: comfy, followGlobalBaseUrl: true }))
            .toEqual({ key: '', savedApiKeyId: undefined });
        expect(releaseCustomKeyConnection(null, { url: other, followGlobalBaseUrl: false, isCustom: true }, { url: comfy, followGlobalBaseUrl: true }))
            .toBeNull();
        expect(releaseCustomKeyConnection(null, { url: 'https://custom-host.example', followGlobalBaseUrl: false }, { url: 'https://custom-host.example', followGlobalBaseUrl: false }))
            .toEqual({ key: '', savedApiKeyId: undefined });
    });

    it('clears a custom key when the saved address was only a fallback', () => {
        store.clear();
        storage();
        try {
            rememberModelConnectionBeforeCustomKey('gpt', {
                url: comfy, followGlobalBaseUrl: true, key: 'custom', savedApiKeyId: 'custom', restoreKey: false,
            });
            const patch = releaseCustomKeyConnection(takeModelConnectionBeforeCustomKey('gpt'), { url: other, followGlobalBaseUrl: false }, { url: comfy, followGlobalBaseUrl: true });
            expect(patch).toEqual({ url: comfy, followGlobalBaseUrl: true, key: '', savedApiKeyId: undefined });
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
