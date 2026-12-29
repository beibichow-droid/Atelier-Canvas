import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import GifMergeWorkspace from './GifMergeWorkspace';
vi.mock('react-dom', () => ({ createPortal: (content: ReactNode) => content }));
vi.mock('../../config', () => ({ apiConfigManager: { subscribe: vi.fn() } }));
const theme = { isDark: true };
vi.mock('../../app/studioShell/studioContentTheme', () => ({ useStudioContentTheme: () => theme }));
vi.mock('../../utils/teachingMode', () => ({ teachingDraftKey: (key: string) => key }));
vi.mock('./gifMergeRuntime', () => ({}));
afterEach(() => { theme.isDark = true; vi.unstubAllGlobals(); });
it.each([true, false])('uses the existing %s Canvas theme and shows restored timing and reorder controls without model settings', isDark => {
    theme.isDark = isDark; vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ sources: [{ id: 'gif', kind: 'gif', count: 3, media: { assetId: 'original', url: '', width: 64, height: 64 } }], frames: [{ id: 'a', sourceId: 'gif', index: 2, width: 64, height: 64, delay: 170 }], columns: 1, repeat: 2 }) });
    const html = renderToStaticMarkup(createElement(GifMergeWorkspace, { host: {} as HTMLElement, history: [], setHistory: vi.fn(), getCanvasNodes: () => [], onBack: vi.fn() }));
    expect(html).toContain(`gf-workspace is-${isDark ? 'dark' : 'light'}`); expect(html).toContain('170 ms'); expect(html).toContain('保存合并结果'); expect(html).toContain('删除第 1 行'); expect(html).toContain('前移'); expect(html).toContain('帧 ZIP'); expect(html).not.toMatch(/选择绘图模型|设置 Key|Nano Banana|data:image\/|blob:/);
});
