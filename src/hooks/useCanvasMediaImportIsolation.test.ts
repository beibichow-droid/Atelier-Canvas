import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFileDrop } from './useFileDrop';
import { usePasteHandler } from './usePasteHandler';

const state = vi.hoisted(() => ({ view: 'canvas', shell: true, cleanups: [] as Array<() => void> }));
vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useEffect: (effect: () => (() => void) | void) => { const cleanup = effect(); if (cleanup) state.cleanups.push(cleanup); } }));
vi.mock('../app/studioShell/studioShellStore', () => ({ getStudioView: () => state.view, isStudioShellActive: () => state.shell }));
vi.mock('../utils/assetStore', () => ({ assetStore: {} }));

class Surface extends EventTarget { tagName = 'DIV'; isContentEditable = false; closest() { return null; } }
function setup() {
    const surface = new Surface();
    vi.stubGlobal('document', surface); vi.stubGlobal('window', surface); vi.stubGlobal('HTMLElement', Surface);
    const drop = vi.fn(), paste = vi.fn();
    useFileDrop({ onFileDrop: drop });
    usePasteHandler({ selectedNodeIdRef: { current: null }, nodesRef: { current: [] }, setNodes: vi.fn(), onFilesPasted: paste });
    const files = [new File(['test'], 'character.png', { type: 'image/png' })];
    const send = (type: 'drop' | 'paste', consumed = false) => {
        const event = new Event(type, { cancelable: true });
        const transfer = { files, items: [], getData: () => '', types: ['Files'] };
        Object.defineProperty(event, type === 'drop' ? 'dataTransfer' : 'clipboardData', { value: transfer });
        if (consumed) event.preventDefault();
        surface.dispatchEvent(event);
    };
    return { drop, paste, send };
}
afterEach(() => { state.cleanups.splice(0).forEach(cleanup => cleanup()); state.view = 'canvas'; state.shell = true; vi.unstubAllGlobals(); });

describe('canvas media import ownership', () => {
    it.each(['toolbox', 'generation', 'materials', 'home', 'projects'])('does not import drop or paste while %s owns the screen', view => {
        const { drop, paste, send } = setup();
        state.view = view; // The hidden canvas listeners are already mounted.
        send('drop'); send('paste');
        expect(drop).not.toHaveBeenCalled(); expect(paste).not.toHaveBeenCalled();
        state.view = 'canvas';
        send('drop'); send('paste');
        expect(drop).toHaveBeenCalledOnce(); expect(paste).toHaveBeenCalledOnce();
    });
    it('does not consume a drop or paste already handled by the importing control', () => {
        const { drop, paste, send } = setup();
        send('drop', true); send('paste', true);
        expect(drop).not.toHaveBeenCalled(); expect(paste).not.toHaveBeenCalled();
    });
    it('keeps standalone canvas imports working without the studio shell', () => {
        const { drop, paste, send } = setup();
        state.shell = false; state.view = 'toolbox';
        send('drop'); send('paste');
        expect(drop).toHaveBeenCalledOnce(); expect(paste).toHaveBeenCalledOnce();
    });
});
