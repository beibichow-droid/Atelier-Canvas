import { afterEach, describe, expect, it } from 'vitest';
import {
    applyPendingBlankDeselectChrome,
    CONNECTION_SELECTION_CHROME_EVENT,
    clearImmediateCanvasNodeSelection,
    commitMarqueeLiveSelection,
    hideLiveCanvasNodeSelectionChrome,
    isCanvasConnectionSelectionChromeHidden,
    restoreLiveCanvasNodeSelectionChrome,
    selectionSetEquals,
    shouldHideLiveSelectionForPendingBlankDeselect,
} from '../immediateCanvasNodeSelection';

describe('marquee live selection', () => {
    it('treats equal sets as unchanged regardless of insertion order', () => {
        expect(selectionSetEquals(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true);
        expect(selectionSetEquals(new Set(['a']), new Set(['a', 'b']))).toBe(false);
    });

    it('returns the previous set when the hit set did not change', () => {
        const prev = new Set(['a', 'b']);
        expect(commitMarqueeLiveSelection(prev, new Set(['b', 'a']))).toBe(prev);
    });
});

describe('blank-pan live selection chrome', () => {
    const classes = (names: string[]) => {
        const set = new Set(names);
        return {
            add: (...next: string[]) => next.forEach((name) => set.add(name)),
            remove: (...next: string[]) => next.forEach((name) => set.delete(name)),
            contains: (name: string) => set.has(name),
            toArray: () => [...set],
        };
    };

    const element = (init: {
        className?: string;
        nodeId?: string;
        selected?: boolean;
        attrs?: Record<string, string>;
    }) => {
        const classList = classes(
            (init.className ?? '').split(/\s+/).filter(Boolean),
        );
        const attrs: Record<string, string> = { ...(init.attrs ?? {}) };
        const styles: Record<string, string> = {};
        if (init.nodeId) attrs['data-node-id'] = init.nodeId;
        if (init.selected) attrs['data-node-selected'] = 'true';
        return {
            classList,
            style: {
                setProperty: (name: string, value: string) => { styles[name] = value; },
                removeProperty: (name: string) => { delete styles[name]; },
                getPropertyValue: (name: string) => styles[name] ?? '',
            },
            dataset: { nodeId: init.nodeId },
            getAttribute: (name: string) => attrs[name],
            setAttribute: (name: string, value: string) => {
                attrs[name] = value;
            },
            removeAttribute: (name: string) => {
                delete attrs[name];
            },
            hasAttribute: (name: string) => name in attrs,
        };
    };

    let selected: ReturnType<typeof element>;
    let idle: ReturnType<typeof element>;
    let bounds: ReturnType<typeof element>;
    let canvas: ReturnType<typeof element>;
    let events: EventTarget;

    const installDocument = () => {
        selected = element({
            className: 'node-wrapper node-selected-border',
            nodeId: 'n1',
            selected: true,
        });
        idle = element({ className: 'node-wrapper', nodeId: 'n2' });
        bounds = element({ attrs: { 'data-box-select-bounds': '' } });
        canvas = element({});
        events = new EventTarget();
        Object.defineProperty(globalThis, 'window', { configurable: true, value: events });
        const nodes = [selected, idle];
        Object.defineProperty(globalThis, 'document', {
            configurable: true,
            value: {
                getElementById: (id: string) => id === 'canvas-bg' ? canvas : null,
                querySelectorAll: (sel: string) => {
                    if (sel.includes('data-selection-chrome-hidden')) {
                        return [bounds].filter((el) => el.hasAttribute('data-selection-chrome-hidden'));
                    }
                    if (sel.includes('data-box-select-bounds')) {
                        return [bounds];
                    }
                    if (sel.includes('node-selection-hidden') && !sel.includes('node-selected-border')) {
                        return nodes.filter((node) => node.classList.contains('node-selection-hidden'));
                    }
                    if (sel.includes('node-selected-border') || sel.includes('data-node-selected')) {
                        return nodes.filter((node) =>
                            node.classList.contains('node-selected-border')
                            || node.getAttribute('data-node-selected') === 'true'
                            || node.classList.contains('node-selection-immediate'),
                        );
                    }
                    if (sel.endsWith('.node-selection-immediate') || sel.includes('.node-selection-immediate')) {
                        return nodes.filter((node) => node.classList.contains('node-selection-immediate'));
                    }
                    return [];
                },
                querySelector: () => null,
            },
        });
    };

    afterEach(() => {
        restoreLiveCanvasNodeSelectionChrome();
        Reflect.deleteProperty(globalThis, 'document');
        Reflect.deleteProperty(globalThis, 'window');
    });

    it('hides only when a pending blank deselect will clear nodes or groups', () => {
        expect(shouldHideLiveSelectionForPendingBlankDeselect(null)).toBe(false);
        expect(shouldHideLiveSelectionForPendingBlankDeselect({ clearNodes: false, clearGroups: false })).toBe(false);
        expect(shouldHideLiveSelectionForPendingBlankDeselect({ clearNodes: true, clearGroups: false })).toBe(true);
        expect(shouldHideLiveSelectionForPendingBlankDeselect({ clearNodes: false, clearGroups: true })).toBe(false);
    });

    it('hides selected chrome immediately and can restore it without React', () => {
        installDocument();
        applyPendingBlankDeselectChrome({ clearNodes: true, clearGroups: true });
        expect(selected.classList.contains('node-selection-hidden')).toBe(true);
        expect(idle.classList.contains('node-selection-hidden')).toBe(false);
        expect(bounds.hasAttribute('data-selection-chrome-hidden')).toBe(true);
        restoreLiveCanvasNodeSelectionChrome();
        expect(selected.classList.contains('node-selection-hidden')).toBe(false);
        expect(bounds.hasAttribute('data-selection-chrome-hidden')).toBe(false);
    });

    it('does not hide box-select chrome when only groups will clear', () => {
        installDocument();
        hideLiveCanvasNodeSelectionChrome({ hideBoxSelect: false });
        expect(selected.classList.contains('node-selection-hidden')).toBe(true);
        expect(bounds.hasAttribute('data-selection-chrome-hidden')).toBe(false);
    });

    it('clears connection feedback without waiting for React or mouseup, once per gesture', () => {
        installDocument();
        let repaints = 0;
        events.addEventListener(CONNECTION_SELECTION_CHROME_EVENT, () => repaints++);
        applyPendingBlankDeselectChrome({ clearConnection: true });
        expect(isCanvasConnectionSelectionChromeHidden()).toBe(true);
        expect(canvas.hasAttribute('data-connection-selection-hidden')).toBe(true);
        expect(selected.classList.contains('node-selection-hidden')).toBe(false);
        applyPendingBlankDeselectChrome({ clearConnection: true });
        expect(repaints).toBe(1);
        restoreLiveCanvasNodeSelectionChrome();
        expect(isCanvasConnectionSelectionChromeHidden()).toBe(false);
        expect(canvas.hasAttribute('data-connection-selection-hidden')).toBe(false);
        expect(repaints).toBe(2);
    });

    it('clears related connections for node deselection but preserves group-only gestures', () => {
        installDocument();
        applyPendingBlankDeselectChrome({ clearGroups: true });
        expect(isCanvasConnectionSelectionChromeHidden()).toBe(false);
        applyPendingBlankDeselectChrome({ clearNodes: true });
        expect(isCanvasConnectionSelectionChromeHidden()).toBe(true);
    });

    it('keeps toolbars hidden through release and restores them on reselection', () => {
        installDocument();
        applyPendingBlankDeselectChrome({ clearNodes: true });
        clearImmediateCanvasNodeSelection(selected as unknown as HTMLElement, false);
        expect(selected.style.getPropertyValue('--canvas-node-toolbar-visibility')).toBe('hidden');
        expect(idle.style.getPropertyValue('--canvas-node-toolbar-visibility')).toBe('');
        clearImmediateCanvasNodeSelection(selected as unknown as HTMLElement, true);
        expect(selected.style.getPropertyValue('--canvas-node-toolbar-visibility')).toBe('');
    });
});
