import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import SpriteSheetAdjustWorkspace from './SpriteSheetAdjustWorkspace';

vi.mock('react-dom', () => ({ createPortal: (content: ReactNode) => content }));
vi.mock('../../config', () => ({ apiConfigManager: { subscribe: vi.fn() } }));
const theme = { isDark: true };
vi.mock('../../app/studioShell/studioContentTheme', () => ({ useStudioContentTheme: () => theme }));
vi.mock('../../utils/teachingMode', () => ({ teachingDraftKey: (key: string) => key }));
vi.mock('./spriteSheetAdjustRuntime', () => ({ createSpriteRunner: () => vi.fn() }));
afterEach(() => { theme.isDark = true; vi.unstubAllGlobals(); });
it.each([true, false])('renders the existing %s Canvas theme and saved local settings without model or Key inputs', isDark => {
    theme.isDark = isDark; vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ source: { assetId: 'source-original', url: '', name: 'saved-sprite.png', width: 128, height: 96 }, columns: 4, rows: 3, selected: [0, 2, 3], delay: 170, scale: 2 }) });
    const html = renderToStaticMarkup(createElement(SpriteSheetAdjustWorkspace, { host: {} as HTMLElement, history: [], setHistory: vi.fn(), getCanvasNodes: () => [], onBack: vi.fn() }));
    expect(html).toContain(`ssa-workspace is-${isDark ? 'dark' : 'light'}`); expect(html).toContain('saved-sprite.png'); expect(html).toContain('12 帧 · 3 已选'); expect(html).toContain('value="170"'); expect(html).toContain('保存序列图'); expect(html).toContain('洋葱皮'); expect(html).not.toMatch(/选择绘图模型|设置 Key|Nano Banana|data:image\/|blob:/);
});
