import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioHomeBrowser } from './StudioHomeBrowser';
import { createStudioHomeBrowserBridge } from './studioHomeBrowserBridge';
import { readStudioHomeBrowserAddress, saveStudioHomeBrowserAddress } from './studioHomeBrowserState';
import { createWorkspaceBrowserSession } from '../workspaceBrowser/workspaceBrowserSession';

afterEach(() => vi.unstubAllGlobals());
const bounds = { x: 700, y: 100, width: 480, height: 600 };

describe('homepage native browser ownership and URL flow', () => {
    it('uses the Electron guest bridge even when a Tauri compatibility shim exists', async () => {
        const command = vi.fn(async (_action: string, _args: Record<string, unknown>) => {});
        let state: (event: any) => void = () => {}, open: (event: any) => void = () => {};
        vi.stubGlobal('window', { __LINGO_ELECTRON_NATIVE_SHELL__: true, __TAURI_INTERNALS__: { invoke: vi.fn() }, __LINGO_STUDIO_HOME_BROWSER__: {
            command, onState: (callback: typeof state) => { state = callback; return () => {}; }, onOpen: (callback: typeof open) => { open = callback; return () => {}; },
        } });
        const bridge = createStudioHomeBrowserBridge('thread-a')!;
        const observed = vi.fn(), opened = vi.fn();
        await bridge.onStateChanged(observed);
        await bridge.onOpenTab(opened);
        state({ id: 'wsb-home-a', scope: 'home-browser:thread-b', url: 'https://other.invalid' });
        open({ scope: 'home-browser:thread-b', url: 'https://other.invalid' });
        expect(observed).not.toHaveBeenCalled();
        expect(opened).not.toHaveBeenCalled();
        state({ id: 'wsb-home-a', scope: 'home-browser:thread-a', url: 'https://github.com/deepseek-ai', title: 'DeepSeek', status: 'complete' });
        open({ scope: 'home-browser:thread-a', url: 'https://github.com/deepseek-ai/deepseek-harness' });
        expect(observed).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://github.com/deepseek-ai' }));
        expect(opened).toHaveBeenCalledWith('https://github.com/deepseek-ai/deepseek-harness');
        const session = createWorkspaceBrowserSession(bridge);
        await session.navigate('wsb-home-a', 'https://github.com/deepseek-ai/deepseek-harness', bounds);
        await session.present({ id: 'wsb-home-a', bounds, occluded: false });
        await bridge.back('wsb-home-a');
        await session.dispose();
        expect(command.mock.calls.map(call => call[0])).not.toContain('reset');
        expect(command).toHaveBeenCalledWith('create', { id: 'wsb-home-a', url: 'https://github.com/deepseek-ai/deepseek-harness', bounds, scope: 'home-browser:thread-a' });
        expect(command).toHaveBeenCalledWith('back', { id: 'wsb-home-a', scope: 'home-browser:thread-a' });
        expect(command).toHaveBeenCalledWith('destroy', { id: 'wsb-home-a', scope: 'home-browser:thread-a' });
        expect(command.mock.calls.every(call => (call[1] as { scope: string }).scope === 'home-browser:thread-a')).toBe(true);
    });

    it('does not mistake an old Electron shell for an available Tauri webview host', () => {
        vi.stubGlobal('window', { __LINGO_ELECTRON_NATIVE_SHELL__: true, __TAURI_INTERNALS__: { invoke: vi.fn() } });
        expect(createStudioHomeBrowserBridge('thread-a')).toBeNull();
        vi.stubGlobal('window', { __LINGO_SIDECAR__: {}, __TAURI_INTERNALS__: { invoke: vi.fn() } });
        expect(createStudioHomeBrowserBridge('thread-a')).toBeNull();
    });

    it('cleans only the native tabs returned for this conversation', async () => {
        const invoke = vi.fn(async () => ['wsb-existing']);
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        const bridge = createStudioHomeBrowserBridge('thread-a')!;
        await bridge.ready?.();
        await bridge.reset();
        expect(invoke).toHaveBeenCalledWith('workspace_browser_owned_tabs', { scope: 'home-browser:thread-a' }, undefined);
        expect(invoke).toHaveBeenCalledWith('workspace_browser_destroy', { id: 'wsb-existing', scope: 'home-browser:thread-a' }, undefined);
        expect(invoke.mock.calls.some(call => call[0] === 'workspace_browser_reset')).toBe(false);
    });

    it('uses existing canvas native commands when an older desktop host lacks owned-tabs discovery', async () => {
        const invoke = vi.fn(async (name: string) => { if (name === 'workspace_browser_owned_tabs') throw new Error('Command workspace_browser_owned_tabs not found'); });
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        const bridge = createStudioHomeBrowserBridge('legacy')!;
        await bridge.reset();
        await bridge.create('wsb-legacy', 'https://github.com', bounds);
        await bridge.show('wsb-legacy');
        expect(invoke).toHaveBeenCalledWith('workspace_browser_create', expect.objectContaining({ id: 'wsb-legacy', scope: 'home-browser:legacy' }), undefined);
        await bridge.setOcclusion(true);
        expect(invoke).toHaveBeenCalledWith('workspace_browser_set_occlusion', { scope: 'home-browser:legacy', occluded: true }, undefined);
        await bridge.destroy('wsb-legacy');
    });

    it('retains validated observed URLs separately for each conversation and restores the selected URL', () => {
        const values = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
        saveStudioHomeBrowserAddress('thread-a', 'https://github.com/deepseek-ai');
        saveStudioHomeBrowserAddress('thread-b', 'https://example.com/other');
        saveStudioHomeBrowserAddress('thread-a', 'javascript:alert(1)');
        expect(readStudioHomeBrowserAddress('thread-a')).toBe('https://github.com/deepseek-ai');
        expect(readStudioHomeBrowserAddress('thread-b')).toBe('https://example.com/other');
        const html = renderToStaticMarkup(createElement(StudioHomeBrowser, { scope: 'thread-a', initialUrl: '' }));
        expect(html).toContain('aria-label="会话浏览器"');
        expect(html).toContain('workspace-browser is-embedded');
        expect(html).not.toContain('<iframe');
        expect(html).not.toContain('完整浏览器');
        const link = renderToStaticMarkup(createElement(StudioHomeBrowser, { scope: 'thread-a', initialUrl: 'https://github.com/deepseek-ai/deepseek-harness' }));
        expect(link).toContain('aria-label="会话浏览器"');
    });
});
