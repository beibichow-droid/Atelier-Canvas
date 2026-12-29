import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import Hd2dOptimizeWorkspace from './Hd2dOptimizeWorkspace';
vi.mock('react-dom', () => ({ createPortal: (content: ReactNode) => content }));
vi.mock('../../config', () => ({ apiConfigManager: { subscribe: vi.fn() } }));
const theme = { isDark: true };
vi.mock('../../app/studioShell/studioContentTheme', () => ({ useStudioContentTheme: () => theme }));
vi.mock('../../utils/teachingMode', () => ({ teachingDraftKey: (key: string) => key }));
vi.mock('./hd2dOptimizeRuntime', () => ({}));
afterEach(() => { theme.isDark = true; vi.unstubAllGlobals(); });
it.each([true, false])('uses Canvas theme %s and restores local optimization controls without model/Key settings', isDark => {
    theme.isDark = isDark; vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ options: { keepRatio: .35, textureSize: 1024, walls: true }, source: { model: { assetId: 'source', url: '', name: 'my-house.glb', bytes: 2000 }, originals: [{ assetId: 'raw', url: '', name: 'my-house.glb', bytes: 2000 }], stats: { bytes: 2000, triangles: 512, vertices: 289, meshes: 1, textures: 0, textureBytes: 0, animations: 0, skins: 0 } } }) });
    const html = renderToStaticMarkup(createElement(Hd2dOptimizeWorkspace, { host: {} as HTMLElement, history: [], setHistory: vi.fn(), getCanvasNodes: () => [], onBack: vi.fn() }));
    expect(html).toContain('hd-workspace'); expect(html.includes('ed-light')).toBe(!isDark); expect(html).toContain('35%'); expect(html).toContain('my-house.glb'); expect(html).toContain('墙面简化'); expect(html).toContain('优化并保存模型'); expect(html).toContain('处理记录'); expect(html).toContain('文件夹'); expect(html).not.toMatch(/设置 Key|Nano Banana|生成提示词|blob:/);
});
it('unloads the visible workspace when its portal host is absent', () => {
    vi.stubGlobal('localStorage', { getItem: () => null }); expect(renderToStaticMarkup(createElement(Hd2dOptimizeWorkspace, { host: null, history: [], setHistory: vi.fn(), getCanvasNodes: () => [], onBack: vi.fn() }))).toBe('');
});
