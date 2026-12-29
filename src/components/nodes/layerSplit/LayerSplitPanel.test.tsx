import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { LayerSplitPanel } from './LayerSplitPanel';
import type { LayerSplitSession } from './useLayerSplit';
import { LAYER_SPLIT_CHANNELS } from '../../../utils/layerSplit';

vi.mock('../../../i18n/uiLanguage', () => ({ useUiLanguage: () => {}, tUi: (text: string) => text }));
const session = {
    channel: 'soon', prompt: '', regions: [], isPicking: false, isSubmitting: false,
    keyChoice: '__model_key__', keyOptions: [{ value: '__model_key__', label: '模型默认 Key' }], setKeyChoice: () => {},
    setPrompt: () => {}, setChannel: () => {}, setPicking: () => {}, removeRegion: () => {}, submitCustom: () => {}, exit: () => {},
} as unknown as LayerSplitSession;

it.each([true, false])('uses the shared model-list trigger and shows Soon output details (dark=%s)', isDark => {
    const html = renderToStaticMarkup(<LayerSplitPanel session={session} imageUrl="" isDark={isDark} />);
    expect(html).not.toContain('<select');
    expect(html).toContain('node-dropdown-button');
    expect(html).toContain('aria-haspopup="true"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Seedream 5.5 · Soon');
    expect(html).toContain('seedream-v5.5/layer-decomposition');
    expect(html).toContain('最多 30 层');
    expect(html).toContain('PNG');
    expect(html).toContain('已框选');
    expect(html).toContain('aria-label="拆分 API Key"');
    expect(html).toContain('模型默认 Key');
});

it.each(LAYER_SPLIT_CHANNELS)('preserves the selected $label model label', ({ id, label }) => {
    const html = renderToStaticMarkup(<LayerSplitPanel session={{ ...session, channel: id }} imageUrl="" isDark />);
    expect(html).toContain(label);
});

it('disables model and prompt editing during submission and keeps the legacy limit', () => {
    const html = renderToStaticMarkup(<LayerSplitPanel session={{ ...session, channel: 'api', isSubmitting: true }} imageUrl="" isDark />);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="拆分模型"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="拆分 API Key"/);
    expect(html).toMatch(/<textarea[^>]*disabled=""/);
    expect(html).toContain('最多 16 个区域');
    expect(html).not.toContain('最多 30 层');
});

it('shows Seedream 5.5 Fal endpoint and 30-layer output hint', () => {
    const html = renderToStaticMarkup(<LayerSplitPanel session={{ ...session, channel: 'fal55' }} imageUrl="" isDark />);
    expect(html).toContain('Seedream 5.5 · Fal');
    expect(html).toContain('bytedance/seedream/v5.5/layerize');
    expect(html).toContain('最多 30 层');
    expect(html).toContain('使用 Fal 渠道密钥 · 自动分辨率 · PNG');
    expect(html).not.toContain('Seedream 5.0 Pro Layerize');
});
