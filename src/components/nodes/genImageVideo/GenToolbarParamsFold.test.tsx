import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CanvasFeatureCanvasPane } from '../../canvasFeatures/panes/CanvasFeatureCanvasPane';
import { getCompactPromptParams, setCompactPromptParams } from '../../../utils/compactPromptParams';
import { GenToolbarParamsFold } from './GenToolbarParamsFold';
import { GenFullBottomToolbarChrome } from './GenFullBottomToolbarChrome';
import { StudioGenerationParameters } from '../../../app/studioShell/StudioGenerationParameters';
import { DEFAULT_API_CONFIGS } from '../../../config/api.constants';
import { studioGenerationDraft, buildStudioGenerationRound } from '../../../app/studioShell/studioGeneration';

let storage: Map<string, string>;
beforeEach(() => {
    storage = new Map();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
    });
});
afterEach(() => {
    setCompactPromptParams(true);
    vi.unstubAllGlobals();
});

const renderParams = () => renderToStaticMarkup(
    <GenToolbarParamsFold summary="1×"><button>批量参数</button></GenToolbarParamsFold>,
);
const renderChrome = () => renderToStaticMarkup(
    <GenFullBottomToolbarChrome isDark nodeType="gen-image" currentModel="gemini-image" />,
);

it('shows the fixed aesthetic batch in both toolbars while one group remains one request node', () => {
    const model = DEFAULT_API_CONFIGS.find(m => m.id === 'jimeng-cli-canvas-aesthetic-v8.2')!;
    expect(renderToStaticMarkup(<GenFullBottomToolbarChrome isDark nodeType="gen-image" currentModel={model.id} ratio="16:9" resolution="2K" />)).toContain('4 张');
    for (const count of [1, 2, 4]) {
        const draft = { ...studioGenerationDraft(model), prompt: 'test', count };
        const html = renderToStaticMarkup(<StudioGenerationParameters draft={draft} model={model} activeDropdown={null} setActiveDropdown={() => {}} onChange={() => {}} />);
        expect(html).toContain(`${count * 4} 张`);
        const graph = buildStudioGenerationRound({ draft, model, nodes: [], sessionId: 'test', id: () => crypto.randomUUID(), now: 1 });
        expect(graph.nodes).toHaveLength(count);
    }
});

it('defaults to compact parameters in settings, the toolbar and its loading shell', () => {
    expect(getCompactPromptParams()).toBe(true);
    expect(renderParams()).toContain('aria-label="展开参数"');
    expect(renderParams()).not.toContain('批量参数');
    expect(renderChrome()).toContain('qiaodoumayi-gen-params-fold-trigger');
    expect(renderToStaticMarkup(<CanvasFeatureCanvasPane />)).toContain(
        'aria-checked="true" aria-label="简约提示词参数"',
    );
});

it('keeps parameters visible when disabled and restores folding when enabled', () => {
    setCompactPromptParams(false);
    expect(renderParams()).toContain('批量参数');
    expect(renderParams()).not.toContain('aria-label="展开参数"');
    expect(renderChrome()).not.toContain('qiaodoumayi-gen-params-fold-trigger');
    expect(renderToStaticMarkup(<CanvasFeatureCanvasPane />)).toContain(
        'aria-checked="false" aria-label="简约提示词参数"',
    );
    expect(storage.get('qiaodoumayi_compact_prompt_params')).toBe('false');
    setCompactPromptParams(true);
    expect(renderParams()).not.toContain('批量参数');
});

it('loads the saved choice after a restart', async () => {
    setCompactPromptParams(false);
    vi.resetModules();
    const reloaded = await import('../../../utils/compactPromptParams');
    expect(reloaded.getCompactPromptParams()).toBe(false);
});
