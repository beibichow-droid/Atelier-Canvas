import { describe, expect, it, vi } from 'vitest';
import { createWorkspaceBrowserSession } from './workspaceBrowserSession';

const bounds = { x: 60, y: 120, width: 1200, height: 800 };
const target = (id: string | null, occluded = false) => ({ id, bounds, occluded });
function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => { resolve = done; });
    return { promise, resolve };
}
function setup() {
    const bridge = {
        reset: vi.fn(async () => {}),
        create: vi.fn(async (_id: string, _url: string, _bounds: typeof bounds) => {}),
        navigate: vi.fn(async (_id: string, _url: string) => {}),
        destroy: vi.fn(async (_id: string) => {}),
        show: vi.fn(async (_id: string) => {}),
        hide: vi.fn(async (_id: string) => {}),
        setBounds: vi.fn(async (_id: string, _bounds: typeof bounds) => {}),
        setOcclusion: vi.fn(async (_occluded: boolean) => {}),
    };
    return { bridge, session: createWorkspaceBrowserSession(bridge) };
}

describe('workspace browser native lifecycle', () => {
    it('cleans orphan views before creating the first tab', async () => {
        const { bridge, session } = setup();
        await session.navigate('a', 'https://example.com', bounds);
        expect(bridge.reset.mock.invocationCallOrder[0]).toBeLessThan(bridge.create.mock.invocationCallOrder[0]);
        expect(bridge.show).not.toHaveBeenCalled();
    });

    it('does not destroy a tab whose creation was cancelled before it started', async () => {
        const { bridge, session } = setup();
        const navigation = session.navigate('a', 'https://example.com', bounds);
        await session.close('a');
        expect(await navigation).toBe(false);
        expect(bridge.create).not.toHaveBeenCalled();
        expect(bridge.destroy).not.toHaveBeenCalled();
    });

    it('does not keep hiding a lost view and block other tabs', async () => {
        const { bridge, session } = setup();
        await session.navigate('a', 'https://example.com', bounds);
        await session.navigate('b', 'https://example.org', bounds);
        await session.present(target('a'));
        bridge.hide.mockRejectedValueOnce(new Error('browser tab belongs to another session'));
        await expect(session.close('a')).resolves.toBeUndefined();
        await session.present(target('b'));
        expect(bridge.hide).toHaveBeenCalledTimes(1);
        expect(bridge.show).toHaveBeenLastCalledWith('b');
    });

    it('waits for pending cleanup before retrying the same tab', async () => {
        const { bridge, session } = setup();
        await session.navigate('a', 'https://example.com', bounds);
        const destroying = deferred();
        bridge.destroy.mockImplementationOnce(() => destroying.promise);
        const closing = session.close('a');
        const retry = session.navigate('a', 'https://example.org', bounds);
        await vi.waitFor(() => expect(bridge.destroy).toHaveBeenCalledOnce());
        expect(bridge.create).toHaveBeenCalledTimes(1);
        destroying.resolve();
        await closing;
        expect(await retry).toBe(true);
        expect(bridge.create).toHaveBeenLastCalledWith('a', 'https://example.org', bounds);
    });

    it('destroys a tab closed while creation is still pending without showing it', async () => {
        const { bridge, session } = setup();
        const creating = deferred();
        bridge.create.mockImplementation(() => creating.promise);
        const navigation = session.navigate('a', 'https://example.com', bounds);
        await vi.waitFor(() => expect(bridge.create).toHaveBeenCalledOnce());
        await session.present(target('a'));
        const closing = session.close('a');
        creating.resolve();
        expect(await navigation).toBe(false);
        await closing;
        expect(bridge.destroy).toHaveBeenCalledWith('a');
        expect(bridge.show).not.toHaveBeenCalled();
    });

    it('hides before destroying and never revives a closed active tab', async () => {
        const { bridge, session } = setup();
        await session.navigate('a', 'https://example.com', bounds);
        await session.present(target('a'));
        await session.close('a');
        await session.present(target('a'));
        expect(bridge.hide.mock.invocationCallOrder[0]).toBeLessThan(bridge.destroy.mock.invocationCallOrder[0]);
        expect(bridge.show).toHaveBeenCalledTimes(1);
    });

    it('does not send redundant visibility or bounds calls on repeated state updates', async () => {
        const { bridge, session } = setup();
        await session.navigate('a', 'https://example.com', bounds);
        for (let i = 0; i < 20; i++) await session.present(target('a'));
        expect(bridge.show).toHaveBeenCalledTimes(1);
        expect(bridge.setBounds).toHaveBeenCalledTimes(1);
        expect(bridge.setOcclusion).toHaveBeenCalledTimes(1);
    });

    it('clips a hover-expanded sidebar without moving the webpage', async () => {
        const { bridge, session } = setup();
        await session.navigate('a', 'https://example.com', bounds);
        await session.present(target('a'));
        await session.present({ id: 'a', bounds: { ...bounds, clipLeft: 196 }, occluded: false });
        expect(bridge.setBounds).toHaveBeenNthCalledWith(1, 'a', bounds);
        expect(bridge.setBounds).toHaveBeenNthCalledWith(2, 'a', { ...bounds, clipLeft: 196 });
    });

    it('does not show a stale tab when switching during an outstanding bounds update', async () => {
        const { bridge, session } = setup();
        await session.navigate('a', 'https://example.com', bounds);
        await session.navigate('b', 'https://example.org', bounds);
        const resizing = deferred();
        bridge.setBounds.mockImplementationOnce(() => resizing.promise);
        const first = session.present(target('a'));
        await vi.waitFor(() => expect(bridge.setBounds).toHaveBeenCalled());
        const second = session.present(target('b'));
        resizing.resolve();
        await Promise.all([first, second]);
        expect(bridge.show.mock.calls).toEqual([['b']]);
    });

    it('cuts a menu hole into the live page bounds', async () => {
        const { bridge, session } = setup();
        const punch = { x: 900, y: 0, width: 300, height: 420 };
        await session.navigate('a', 'https://example.com', bounds);
        await session.present(target('a'));
        await session.present({ id: 'a', bounds: { ...bounds, punch }, occluded: false });
        expect(bridge.setBounds).toHaveBeenLastCalledWith('a', { ...bounds, punch });
    });

    it('switches to the canvas and back without recreating the webpage', async () => {
        const { bridge, session } = setup();
        await session.navigate('a', 'https://example.com', bounds);
        await session.present(target('a'));
        await session.present(target('a', true));
        await session.present(target('a'));
        expect(bridge.create).toHaveBeenCalledTimes(1);
        expect(bridge.hide).toHaveBeenCalledWith('a');
        expect(bridge.show).toHaveBeenCalledTimes(2);
    });

    it('does not let late cleanup hide a replacement host in the same scope', async () => {
        const { bridge, session } = setup();
        let occluded = true;
        const visible = new Set<string>();
        bridge.setOcclusion.mockImplementation(async value => { occluded = value; });
        bridge.show.mockImplementation(async id => { visible.clear(); visible.add(id); });
        bridge.hide.mockImplementation(async id => { visible.delete(id); });
        await session.navigate('old', 'https://example.com', bounds);
        await session.present(target('old'));
        const replacement = createWorkspaceBrowserSession(bridge);
        await replacement.navigate('new', 'https://example.org', bounds);
        await replacement.present(target('new'));
        await session.dispose();
        expect(occluded).toBe(false);
        expect([...visible]).toEqual(['new']);
        expect(bridge.destroy).toHaveBeenCalledWith('old');
        await replacement.dispose();
    });

    it('serializes navigation within one tab and releases pending tabs on unmount', async () => {
        const { bridge, session } = setup();
        const creating = deferred();
        bridge.create.mockImplementation(() => creating.promise);
        const first = session.navigate('a', 'https://example.com', bounds);
        const second = session.navigate('a', 'https://example.org', bounds);
        await vi.waitFor(() => expect(bridge.create).toHaveBeenCalledOnce());
        const cleanup = session.dispose();
        creating.resolve();
        expect(await first).toBe(false);
        expect(await second).toBe(false);
        await cleanup;
        expect(bridge.navigate).not.toHaveBeenCalled();
        expect(bridge.destroy).toHaveBeenCalledWith('a');
    });
});
