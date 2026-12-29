import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    shouldDismissCanvasEmptyStateForTool,
    toCanvasEmptyStateChrome,
} from './canvasEmptyStateSession';

it('dismisses welcome chrome for doodle only', () => {
    expect(shouldDismissCanvasEmptyStateForTool('doodle')).toBe(true);
    expect(shouldDismissCanvasEmptyStateForTool('select')).toBe(false);
    expect(shouldDismissCanvasEmptyStateForTool('text')).toBe(false);
});

it('projects chrome slots without generate, document writes, or the dismiss setter', () => {
    const handleCreateNewCanvasFromSwitcher = vi.fn();
    const chrome = toCanvasEmptyStateChrome(
        {
            emptyStateDismissed: true,
        },
        {
            nodeCount: 0,
            projectBar: {
                isDark: true,
                projects: [],
                projectLoading: false,
                refreshProjectList: vi.fn(),
                handleOpenProjectFromSwitcher: vi.fn(),
                handleCreateNewCanvasFromSwitcher,
            },
        },
    );
    expect(chrome.emptyState.emptyStateDismissed).toBe(true);
    expect(chrome.emptyState.nodeCount).toBe(0);
    expect(chrome.emptyState.projectBar.handleCreateNewCanvasFromSwitcher).toBe(
        handleCreateNewCanvasFromSwitcher,
    );
    expect('generate' in chrome).toBe(false);
    expect('setNodes' in chrome).toBe(false);
    expect('setEmptyStateDismissed' in chrome).toBe(false);
    expect('viewportEmptyHint' in chrome).toBe(false);
    expect('recenterViewportContent' in chrome).toBe(false);
});

it('App owns document clear and wires the empty-state session', () => {
    const source = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(source).toContain('useCanvasEmptyStateSession');
    expect(source).toContain('toCanvasEmptyStateChrome');
    expect(source).toContain('createNewCanvasFromSwitcher');
    expect(source).not.toMatch(/const \[emptyStateDismissed, setEmptyStateDismissed\]/);
    expect(source).not.toMatch(/useViewportEmptyHint\(/);
    expect(source).not.toMatch(/toastMessage: '请在左上角输入项目名称'/);
});

it('keeps the jumping boot splash on the canvas host, covering canvas chrome', () => {
    const chrome = fs.readFileSync(path.resolve('src/app/AppCanvasChrome.tsx'), 'utf8');
    const splash = fs.readFileSync(path.resolve('src/components/UI/CanvasBootSplash.tsx'), 'utf8');
    expect(chrome).toContain('<CanvasBootSplash isDark={hosts.isDark} />');
    expect(chrome).toContain('<CanvasEmptyState isDark={hosts.isDark} />');
    expect(chrome).not.toContain('bootSplash=');
    expect(splash).toContain('data-canvas-booting');
    expect(splash).not.toMatch(/\bgenerate\(/);
    expect(splash).not.toMatch(/\bsetNodes\b/);
});
