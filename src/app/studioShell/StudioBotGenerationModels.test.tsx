import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { StudioBotMediaSettings } from './StudioBotGenerationModels';
import { StudioHarnessImagePrefs } from './StudioHarnessImagePrefs';

const modelId = 'gpt-image-2.6-soon';
vi.mock('../../config/api.manager', () => ({ apiConfigManager: {
    getConfigsByType: (kind: string) => kind === 'Image' ? [{ id: 'gpt-image-2.6-soon', provider: 'Soon GPT 2.6', type: 'Image', key: '', url: '' }] : [{ id: 'minimax-h3-metaso', provider: '秘塔H3', type: 'Video', key: '', url: '' }],
    subscribe: () => () => {},
} }));
vi.mock('./studioHarnessImages', () => ({ currentHarnessImagePrefs: () => ({ auto: true, mediaType: 'image' }) }));
vi.mock('./studioContentTheme', () => ({ useStudioContentTheme: () => ({ isDark: true }) }));
vi.mock('../../components/UI/PlatformGroupPicker', () => ({ PlatformGroupPicker: () => null }));
vi.mock('../../components/nodes/genImageVideo/useGenModelChannelFilter', () => ({
    useGenModelChannelFilter: () => ({ visibleModels: [], selectedChannel: 'all', onSelectChannel: () => {} }),
    formatGenModelChannelLabel: () => '',
}));

it('uses the flat inline size, image policies and unified engine card layout in Bot image settings', () => {
    const markup = renderToStaticMarkup(<StudioBotMediaSettings disabled={false} onChange={() => {}} bot={{
        id: 'test', name: '测试', role: '', instructions: '', modelId: '', imageModelId: modelId, skills: [],
        imageRatio: 'Auto', imageBackground: 'opaque',
    }} />);
    expect(markup).toContain('harness-engine-card');
    expect(markup).toContain('harness-param-pills');
    expect(markup.match(/aria-pressed="true"[^>]*>(?:<[^>]+>)*自适应/g)).toHaveLength(1);
    expect(markup).toContain('aria-label="选择背景"');
    expect(markup).toContain('aria-pressed="true">不透明</button>');
    expect(markup).not.toContain('更多设置');
});

it('uses the flat inline layout for video duration and resolution', () => {
    const markup = renderToStaticMarkup(<StudioBotMediaSettings disabled={false} onChange={() => {}} bot={{
        id: 'test', name: '测试', role: '', instructions: '', modelId: '', imageModelId: modelId, skills: [],
        videoModelId: 'minimax-h3-metaso', videoDuration: '10s', videoResolution: '480p',
    }} />);
    expect(markup.match(/class="harness-engine-card"/g)).toHaveLength(2);
    expect(markup).toContain('aria-label="选择时长"');
    expect(markup).toContain('aria-pressed="true" title="10s"><span>10s</span>');
    expect(markup).toContain('aria-pressed="true" title="480p">480p</button>');
});

it('offers a separate Harness video-settings button without starting generation', () => {
    const onChange = vi.fn();
    const markup = renderToStaticMarkup(<StudioHarnessImagePrefs prefs={{ auto: true, mediaType: 'video' }}
        imageConfigs={[]} videoConfigs={[]} onChange={onChange} isDark />);
    expect(markup).toContain('aria-label="视频生成设置"');
    expect(markup).toContain('生视频');
    expect(onChange).not.toHaveBeenCalled();
});
