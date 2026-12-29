import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createStudioHomeBrowserManager, safeBrowserUrl, browserPartition } = require('../../../electron/studio-home-browser.cjs');
const scopeA = 'home-browser:workspace-a/thread-a', scopeB = 'home-browser:workspace-a/thread-b';
const bounds = { x: 600, y: 120, width: 420, height: 600 };

function setup() {
    const pages: any[] = [];
    class View {
        webContents = Object.assign(new EventEmitter(), {
            url: '', destroyed: false,
            session: { setPermissionRequestHandler: vi.fn(), clearStorageData: vi.fn(), clearCache: vi.fn() },
            setZoomFactor: vi.fn(), executeJavaScript: vi.fn(), capturePage: vi.fn(async () => ({ toDataURL: () => 'data:image/png;base64,fixture' })),
            navigationHistory: { canGoBack: () => true, canGoForward: () => false, goBack: vi.fn(), goForward: vi.fn() },
            loadURL: vi.fn(async (url: string) => { this.webContents.url = url; }),
            getURL: () => this.webContents.url, getTitle: () => 'Observed page', isLoading: () => false,
            isDestroyed: () => this.webContents.destroyed,
            close: vi.fn(() => { this.webContents.destroyed = true; }), reload: vi.fn(), setWindowOpenHandler: vi.fn(),
        });
        setBounds = vi.fn();
        setBackgroundColor = vi.fn();
        constructor(public options: unknown) { pages.push(this); }
    }
    const main = { send: vi.fn(), getZoomFactor: () => 1 };
    const window = Object.assign(new EventEmitter(), { webContents: main, isDestroyed: () => false, contentView: { addChildView: vi.fn(), removeChildView: vi.fn() } });
    const manager = createStudioHomeBrowserManager(() => window, View);
    const command = (action: string, id = 'wsb-home-a', scope = scopeA, extra = {}) => manager.command(main, action, { scope, id, ...extra });
    return { pages, main, window, manager, command };
}

describe('Electron homepage browser guests', () => {
    it('supports the shared canvas browser zoom, screenshot and data controls with shared tab IDs', async () => {
        const { command, pages } = setup();
        command('create', 'wsb-abc123', scopeA, { url: 'https://example.com', bounds });
        command('zoom', 'wsb-abc123', scopeA, { factor: 1.5 });
        expect(pages[0].webContents.setZoomFactor).toHaveBeenCalledWith(1.5);
        expect(await command('screenshot', 'wsb-abc123')).toBe('data:image/png;base64,fixture');
        await command('clear-cache', 'wsb-abc123');
        expect(pages[0].webContents.session.clearCache).toHaveBeenCalledOnce();
        expect(pages[0].webContents.session.clearStorageData).not.toHaveBeenCalled();
        await command('clear-data', 'wsb-abc123');
        expect(pages[0].webContents.session.clearStorageData).toHaveBeenCalledOnce();
    });
    it('shares one persistent website profile while keeping tab commands bound to their conversation', () => {
        expect(safeBrowserUrl('https://github.com/deepseek-ai')).toBe('https://github.com/deepseek-ai');
        for (const url of ['javascript:alert(1)', 'file:///C:/secret', 'ftp://example.com', 'https://user:secret@example.com']) expect(() => safeBrowserUrl(url)).toThrow();
        const { pages, command } = setup();
        command('create', 'wsb-aaa', scopeA, { url: 'https://example.com', bounds });
        command('create', 'wsb-bbb', scopeB, { url: 'https://example.com', bounds });
        expect(pages.map(page => page.options.webPreferences.partition)).toEqual([browserPartition(), browserPartition()]);
        expect(browserPartition()).toMatch(/^persist:/);
        expect(() => command('clear-cache', 'wsb-aaa', scopeB)).toThrow('another conversation');
    });

    it('loads the requested URL in a sandboxed child view and observes redirect and actual native history', () => {
        const { command, pages, main } = setup();
        command('create', 'wsb-home-a', scopeA, { url: 'https://github.com/deepseek-ai/deepseek-harness', bounds });
        expect(pages[0].options.webPreferences).toMatchObject({ nodeIntegration: false, sandbox: true, contextIsolation: true, partition: browserPartition() });
        expect(pages[0].options.webPreferences).not.toHaveProperty('preload');
        expect(pages[0].webContents.loadURL).toHaveBeenCalledWith('https://github.com/deepseek-ai/deepseek-harness');
        pages[0].webContents.url = 'https://previous.invalid';
        pages[0].webContents.emit('did-start-loading');
        expect(main.send).toHaveBeenLastCalledWith('atelier-home-browser-state', expect.objectContaining({ url: 'https://github.com/deepseek-ai/deepseek-harness', status: 'loading' }));
        pages[0].webContents.url = 'https://github.com/deepseek-ai';
        pages[0].webContents.emit('did-navigate');
        expect(main.send).toHaveBeenCalledWith('atelier-home-browser-state', expect.objectContaining({ scope: scopeA, url: 'https://github.com/deepseek-ai', canGoBack: true, canGoForward: false }));
        command('back');
        expect(pages[0].webContents.navigationHistory.goBack).toHaveBeenCalledOnce();
        const popup = pages[0].webContents.setWindowOpenHandler.mock.calls[0][0];
        expect(popup({ url: 'https://github.com/deepseek-ai/deepseek-harness/issues' })).toEqual({ action: 'deny' });
        expect(main.send).toHaveBeenCalledWith('atelier-home-browser-open', { scope: scopeA, url: 'https://github.com/deepseek-ai/deepseek-harness/issues' });
    });

    it('rejects foreign renderer/scope operations and destroys only its owned view', () => {
        const { command, pages, main, manager, window } = setup();
        expect(() => command('create', 'wsb-home-a', scopeA, { url: 'https://example.com', bounds: { ...bounds, width: NaN } })).toThrow('invalid browser bounds');
        expect(pages).toHaveLength(0);
        command('create', 'wsb-home-a', scopeA, { url: 'https://example.com/a', bounds });
        command('create', 'wsb-home-b', scopeB, { url: 'https://example.com/b', bounds });
        expect(() => manager.command({}, 'destroy', { scope: scopeA, id: 'wsb-home-a' })).toThrow('main application');
        expect(() => manager.command(main, 'navigate', { scope: scopeB, id: 'wsb-home-a', url: 'https://example.com/foreign' })).toThrow('another conversation');
        command('show');
        command('show', 'wsb-home-b', scopeB);
        expect(window.contentView.removeChildView).toHaveBeenCalledWith(pages[0]);
        expect(window.contentView.addChildView).toHaveBeenLastCalledWith(pages[1]);
        command('occlusion', 'wsb-home-a', scopeA, { occluded: true });
        expect(window.contentView.removeChildView).toHaveBeenCalledTimes(1);
        command('destroy');
        expect(pages[0].webContents.close).toHaveBeenCalledOnce();
        expect(pages[1].webContents.close).not.toHaveBeenCalled();
        const count = main.send.mock.calls.length;
        pages[0].webContents.emit('did-stop-loading');
        expect(main.send).toHaveBeenCalledTimes(count);
        expect(() => command('reset', 'wsb-home-b', scopeB)).toThrow('unsupported browser operation');
        window.emit('closed');
        expect(pages[1].webContents.close).toHaveBeenCalledOnce();
    });
});
