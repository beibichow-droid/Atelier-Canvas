import { describe, expect, it, vi } from 'vitest';
import { createSidebarController, sidebarPanelKeys, type SidebarPanelKey, type SidebarPanelPort } from './sidebarController';

function setup(initial?: SidebarPanelKey) {
    const state = Object.fromEntries(sidebarPanelKeys.map(key => [key, key === initial])) as Record<SidebarPanelKey, boolean>;
    const log: string[] = [];
    const panels = Object.fromEntries(sidebarPanelKeys.map(key => [key, {
        close: () => { log.push(`close:${key}`); state[key] = false; },
        toggle: () => { log.push(`toggle:${key}`); state[key] = !state[key]; },
    }])) as Record<SidebarPanelKey, SidebarPanelPort>;
    const tool = vi.fn((value: string) => { log.push(`tool:${value}`); });
    return { state, log, tool, actions: createSidebarController(panels, tool) };
}

describe('sidebar toolbar policy', () => {
    for (const from of sidebarPanelKeys) for (const to of sidebarPanelKeys) {
        if (to === 'pose' || to === 'material') continue;
        it(`${from} -> ${to}: closes others and toggles only target`, () => {
            const { actions, state, log } = setup(from);
            actions[to]();
            expect(sidebarPanelKeys.filter(key => state[key])).toEqual(from === to ? [] : [to]);
            expect(log.filter(item => item.startsWith('close:'))).toEqual(sidebarPanelKeys.filter(key => key !== to).map(key => `close:${key}`));
            expect(log.at(-1)).toBe(`toggle:${to}`);
        });
    }
    for (const modal of ['pose', 'material'] as const) for (const from of sidebarPanelKeys.filter(key => key !== modal)) {
        it(`${modal} library opens above ${from} without changing its state`, () => {
            const { actions, state, log } = setup(from);
            actions[modal]();
            expect(state[from]).toBe(true);
            expect(state[modal]).toBe(true);
            expect(sidebarPanelKeys.filter(key => state[key])).toHaveLength(2);
            expect(log).toEqual([`toggle:${modal}`]);
            actions[modal]();
            expect(sidebarPanelKeys.filter(key => state[key])).toEqual([from]);
        });
    }
    for (const key of sidebarPanelKeys) {
        it(`${key}: event boundary, active-tool contract and repeated toggle`, () => {
            const { actions, state, log, tool } = setup();
            actions[key]({ preventDefault: () => log.push('prevent'), stopPropagation: () => log.push('stop') });
            expect(log.slice(0, 2)).toEqual(['prevent', 'stop']);
            if (key === 'characters' || key === 'kling-subjects' || key === 'rh-app-library') {
                expect(tool).toHaveBeenCalledWith(key);
                expect(log[2]).toBe(`tool:${key}`);
            } else expect(tool).not.toHaveBeenCalled();
            expect(state[key]).toBe(true);
            actions[key]();
            expect(state[key]).toBe(false);
        });
    }
});
