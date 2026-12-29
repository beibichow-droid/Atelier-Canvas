import { describe, expect, it } from 'vitest';
import { buildSystemTraySnapshot } from './studioSystemTray';
import type { StudioHomeThread } from './studioHomeThreads';

describe('system tray recent items', () => {
    it('caps each kind at three recent items and excludes archived or foreign conversations', () => {
        const projects = [1, 4, 2, 3].map(n => ({ id: `p${n}`, name: `Project ${n}`, updatedAt: n, nodeCount: 1 }));
        const threads: StudioHomeThread[] = [1, 4, 2, 3].flatMap(n => [
            { id: `c${n}`, kind: 'chat', title: `Chat ${n}`, updatedAt: n },
            { id: `h${n}`, kind: 'local-skill', title: `Harness ${n}`, updatedAt: n, rootPath: 'D:/workspace' },
        ]);
        threads.push(
            { id: 'archived', kind: 'chat', title: 'Archived', updatedAt: 99, archived: true },
            { id: 'foreign', kind: 'local-skill', title: 'Canvas', updatedAt: 99, rootPath: 'D:/workspace', surfaceKind: 'canvas' },
            { id: 'unbound', kind: 'local-skill', title: 'No root', updatedAt: 99 },
        );
        const theme = { '--studio-content-surface': '#fedcba' };
        const snapshot = buildSystemTraySnapshot(projects, threads, theme, { canvas: new Set(), chat: new Set(['c4']), skill: new Set(['h2']) });
        expect(snapshot.items.map(item => item.id)).toEqual(['p4', 'p3', 'p2', 'c4', 'c3', 'c2', 'h4', 'h3', 'h2']);
        expect(snapshot.items.filter(item => item.busy).map(item => item.id)).toEqual(['c4', 'h2']);
        expect(snapshot.theme).toBe(theme);
        expect(projects.map(item => item.id)).toEqual(['p1', 'p4', 'p2', 'p3']);
        expect(snapshot.items[6]).not.toHaveProperty('rootPath');
    });
});
