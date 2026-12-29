import { beforeEach, expect, it, vi } from 'vitest';
import { loadPlatformGroupTokens, saveManualPlatformGroupToken } from '../platformGroupTokens';
import { SAVED_API_KEYS_STORAGE_KEY } from '../savedApiKeys';

beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
        clear: () => store.clear(),
    });
});

it('saves a pasted Soon group key that sync cannot return', () => {
    saveManualPlatformGroupToken('openrouter', '  sk-soon_8cabcdefabcdefabcdefffaa ', 'https://api.soonstudio.ai');
    expect(loadPlatformGroupTokens().find(t => t.group === 'openrouter')?.key).toBe('sk-soon_8cabcdefabcdefabcdefffaa');
    expect(localStorage.getItem(SAVED_API_KEYS_STORAGE_KEY)).toContain('platform-group-openrouter');
});

it('rejects masked, integration and query keys', () => {
    expect(() => saveManualPlatformGroupToken('fal', 'sk-soon_75...8ffd', 'https://api.soonstudio.ai')).toThrow();
    expect(() => saveManualPlatformGroupToken('fal', 'sk-soon_75****************8ffd', 'https://api.soonstudio.ai')).toThrow();
    expect(() => saveManualPlatformGroupToken('fal', 'sk-soon-query_abcdefabcdefabcdef', 'https://api.soonstudio.ai')).toThrow();
});
