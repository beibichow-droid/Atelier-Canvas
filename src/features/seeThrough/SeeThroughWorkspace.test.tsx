import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import SeeThroughWorkspace from './SeeThroughWorkspace';

vi.mock('react-dom', () => ({ createPortal: (content: ReactNode) => content }));
vi.mock('../../config', () => ({ apiConfigManager: { subscribe: vi.fn() } }));
const themeState = { isDark: true, vars: {} };
vi.mock('../../app/studioShell/studioContentTheme', () => ({ useStudioContentTheme: () => themeState }));
vi.mock('../../utils/teachingMode', () => ({ teachingDraftKey: (key: string) => key }));
vi.mock('../localEdit/LocalEditStage', () => ({ useLocalMediaUrl: () => ({ url: '', error: '' }) }));
vi.mock('./seeThroughRuntime', () => ({}));

afterEach(() => { themeState.isDark = true; vi.unstubAllGlobals(); });

it('follows the light interface theme', () => {
    themeState.isDark = false;
    vi.stubGlobal('localStorage', { getItem: () => 'null' });
    const html = renderToStaticMarkup(createElement(SeeThroughWorkspace, {
        host: {} as HTMLElement, history: [], setHistory: vi.fn(), getCanvasNodes: () => [], onBack: vi.fn(),
    }));
    expect(html).toContain('st-workspace is-light');
});

it.each(['api', 'local', undefined])('opens a %s draft with only local controls while preserving its source and layers', mode => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ version: 1, mode,
        source: { name: 'saved-character.png', url: '', assetId: 'saved-source' }, width: 928, height: 1232,
        parts: ['face'], pendingParts: ['mouth'], modelId: 'old-api-model',
        options: { resolution: 768, steps: 21, lowVram: false, splitSides: false },
        layers: [{ id: 'saved-layer', name: '已保存的脸部', width: 928, height: 1232, visible: true, history: { id: 'saved-layer' } }],
    }) });
    const html = renderToStaticMarkup(createElement(SeeThroughWorkspace, {
        host: {} as HTMLElement, history: [], setHistory: vi.fn(), getCanvasNodes: () => [], onBack: vi.fn(),
    }));
    expect(html).toContain('本地模型');
    expect(html).toContain('See-through · 原版 bf16');
    expect(html).toContain('title="768"');
    expect(html).toContain('value="21"');
    expect(html).toContain('saved-character.png');
    expect(html).toContain('928 × 1232');
    expect(html).toContain('已保存的脸部');
    expect(html).toContain('导出分层 PSD');
    expect(html).not.toMatch(/API 部位分层|分层方式|选择绘图模型|生成分辨率|提取部位|补全被遮挡部分|继续剩余|old-api-model/);
});
