import { afterEach, expect, it, vi } from 'vitest';
import { normalizeStudioHarnessSettings } from '../studioHarnessSettings';
afterEach(() => vi.unstubAllGlobals());

it('clamps font size and filters unsupported preferences and context capacities', () => {
    expect(normalizeStudioHarnessSettings({ fontSize: 100, transcriptView: 'unknown', busySend: 'interrupt', contextWindows: { good: 128000, negative: -1, huge: 10000001, fraction: 1.5 } })).toMatchObject({ fontSize: 24, transcriptView: 'standard', busySend: 'interrupt', contextWindows: { good: 128000 } });
    expect(normalizeStudioHarnessSettings({ fontSize: 16.4 }).fontSize).toBe(16.4);
    expect(normalizeStudioHarnessSettings({ inputCapabilities: { known: { images: false, videos: true }, bad: { images: 'yes', tools: true }, empty: null } }).inputCapabilities).toEqual({ known: { images: false, videos: true }, bad: {} });
});
it('persists actual preferences and leaves the snapshot unchanged if saving fails', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    vi.resetModules();
    const store = await import('../studioHarnessSettings');
    store.saveStudioHarnessSettings({ fontSize: 18, showCode: false, sendKey: 'ctrl-enter', inputCapabilities: { 'codex-chat:test': { images: false, videos: false } } });
    vi.resetModules();
    const restored = await import('../studioHarnessSettings');
    expect(restored.getStudioHarnessSettings()).toMatchObject({ fontSize: 18, showCode: false, sendKey: 'ctrl-enter', inputCapabilities: { 'codex-chat:test': { images: false, videos: false } } });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('disk full'); } });
    expect(() => restored.saveStudioHarnessSettings({ fontSize: 22 })).toThrow();
    expect(restored.getStudioHarnessSettings().fontSize).toBe(18);
});
