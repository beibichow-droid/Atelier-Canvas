import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workspaceBrowserBridge } from './workspaceBrowserBridge';

const bounds = { x: 60, y: 100, width: 1000, height: 700 };
afterEach(() => vi.unstubAllGlobals());

describe('workspace browser scoped cleanup', () => {
    it.each(['Command workspace_browser_owned_tabs not found', 'workspace_browser_owned_tabs not allowed. Command not found'])('still unhides native pages when discovery fails: %s', async error => {
        let occluded = true;
        let visible = false;
        const invoke = vi.fn(async (command: string, args: { occluded?: boolean }) => {
            if (command === 'workspace_browser_owned_tabs') throw Error(error);
            if (command === 'workspace_browser_set_occlusion') occluded = Boolean(args.occluded);
            if (command === 'workspace_browser_show') visible = !occluded;
        });
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        const bridge = workspaceBrowserBridge.scoped('canvas:partial-capabilities');
        await bridge.reset();
        await bridge.create('wsb-partial', 'https://example.com', bounds);
        await bridge.setOcclusion(false);
        await bridge.show('wsb-partial');
        expect(visible).toBe(true);
        expect(invoke).toHaveBeenCalledWith('workspace_browser_set_occlusion', { scope: 'canvas:partial-capabilities', occluded: false }, undefined);
        await bridge.destroy('wsb-partial');
    });

    it('falls back to scoped hiding only when visibility control itself is unavailable', async () => {
        const invoke = vi.fn(async (command: string) => {
            if (command === 'workspace_browser_set_occlusion') throw Error('Command workspace_browser_set_occlusion not found');
        });
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        const owner = workspaceBrowserBridge.scoped('canvas:legacy-owner');
        const other = workspaceBrowserBridge.scoped('canvas:legacy-other');
        await owner.create('wsb-legacy-owner', 'https://example.com', bounds);
        await other.create('wsb-legacy-other', 'https://example.com', bounds);
        await owner.setOcclusion(true);
        await owner.setOcclusion(false);
        await owner.show('wsb-legacy-owner');
        expect(invoke.mock.calls.filter(([command]) => command === 'workspace_browser_hide')).toEqual([
            ['workspace_browser_hide', { id: 'wsb-legacy-owner', scope: 'canvas:legacy-owner' }, undefined],
        ]);
        await owner.destroy('wsb-legacy-owner');
        await other.destroy('wsb-legacy-other');
    });

    it('propagates actual visibility errors so the host can show recovery controls', async () => {
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke: vi.fn(async () => { throw Error('webview controller failed'); }) } });
        await expect(workspaceBrowserBridge.scoped('canvas:visibility-error').setOcclusion(false)).rejects.toThrow('webview controller failed');
    });

    it('clears only the HTTP cache from a tab owned by the requesting scope', async () => {
        const invoke = vi.fn(async () => {});
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        const owner = workspaceBrowserBridge.scoped('canvas:cache-owner');
        const other = workspaceBrowserBridge.scoped('canvas:cache-other');
        const id = 'wsb-cache-test';
        await owner.create(id, 'https://example.com', bounds);
        invoke.mockClear();
        expect(() => other.clearCache(id)).toThrow('另一会话');
        await owner.clearCache(id);
        expect(invoke.mock.calls).toEqual([['workspace_browser_clear_cache', { id, scope: 'canvas:cache-owner' }, undefined]]);
        await owner.destroy(id);
    });

    it('allows owned-tab discovery and visibility control in the main window capability', () => {
        const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
        const main = config.app.security.capabilities.find((capability: { windows: string[] }) => capability.windows.includes('main'));
        expect(main.permissions).toContain('allow-eagle-and-proxy');
        const permission = readFileSync('src-tauri/permissions/app-commands.toml', 'utf8').split('[[permission]]').find(block => block.includes('identifier = "allow-eagle-and-proxy"'));
        for (const command of ['workspace_browser_owned_tabs', 'workspace_browser_set_occlusion']) expect(permission).toContain(`"${command}"`);
    });

    it('does not reset live tabs when another host mounts in the same scope', async () => {
        const owners = new Map<string, string>();
        const invoke = vi.fn(async (command: string, args: { id: string; scope: string }) => {
            if (command === 'workspace_browser_owned_tabs') return [...owners].filter(([, scope]) => scope === args.scope).map(([id]) => id);
            if (command === 'workspace_browser_create') owners.set(args.id, args.scope);
            if (command === 'workspace_browser_destroy') owners.delete(args.id);
        });
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        const first = workspaceBrowserBridge.scoped('canvas:reset-test');
        const second = workspaceBrowserBridge.scoped('canvas:reset-test');
        await first.create('wsb-live', 'https://example.com', bounds);
        owners.set('wsb-orphan', 'canvas:reset-test');
        await second.reset();
        expect(owners.has('wsb-live')).toBe(true);
        expect(owners.has('wsb-orphan')).toBe(false);
        await first.show('wsb-live');
        await first.destroy('wsb-live');
    });

    it('allows repeated cleanup but keeps commands isolated between scopes', async () => {
        const invoke = vi.fn(async () => {});
        vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
        const owner = workspaceBrowserBridge.scoped('canvas:owner');
        const other = workspaceBrowserBridge.scoped('canvas:other');
        await owner.create('wsb-owned', 'https://example.com', bounds);
        expect(() => other.destroy('wsb-owned')).toThrow('另一会话');
        expect(() => other.press('wsb-owned', 'Enter')).toThrow('另一会话');
        await owner.press('wsb-owned', 'Enter');
        expect(invoke).toHaveBeenCalledWith('workspace_browser_press', { id: 'wsb-owned', scope: 'canvas:owner', key: 'Enter' }, undefined);
        await owner.destroy('wsb-owned');
        await owner.hide('wsb-owned');
        await owner.destroy('wsb-owned');
        expect(invoke.mock.calls.filter(([command]) => command === 'workspace_browser_destroy')).toHaveLength(1);
    });
});
