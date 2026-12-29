import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ChatGenerationPrefsContent } from './ChatGenerationPrefsContent';
import { GenRatioResolutionPopover } from '../UI/GenRatioResolutionPopover';
import type { ApiConfig } from '../../config/api.types';

vi.mock('../UI/GenNodePortalDropdownMenu', () => ({ GenNodePortalDropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../nodes/genImageVideo/useGenModelChannelFilter', () => ({
    useGenModelChannelFilter: () => ({ visibleModels: [], selectedChannel: 'platform', onSelectChannel: () => {} }),
    formatGenModelChannelLabel: (config: ApiConfig) => config.provider,
}));

describe('图片与视频生成设置布局', () => {
    it('labels adaptive ratio and resolution consistently', () => {
        const modelId = 'nano-banana-2-fal';
        const markup = renderToStaticMarkup(<ChatGenerationPrefsContent isDark onClose={() => {}} onChange={() => {}}
            imageConfigs={[{ id: modelId, provider: 'Nano Banana Pro - Fal', type: 'Image', key: '', url: '' }]}
            prefs={{ auto: false, mediaType: 'image', modelId, ratio: 'Auto', resolution: 'Auto' }} />);
        expect(markup.match(/aria-pressed="true"[^>]*>(?:<[^>]+>)*自适应/g)).toHaveLength(2);
        expect(markup).not.toContain('>Auto<');
    });
    it('puts background and moderation between quality and the ratio grid', () => {
        const backgroundOptions = [
            { value: 'auto', label: '自动' },
            { value: 'transparent', label: '透明底' },
            { value: 'opaque', label: '不透明' },
        ];
        const moderationOptions = [
            { value: 'auto', label: '自动' },
            { value: 'low', label: '宽松' },
        ];
        const markup = renderToStaticMarkup(<GenRatioResolutionPopover nodeId="node" isDark
            activeDropdown={{ nodeId: 'node', type: 'ratio' }} setActiveDropdown={() => {}}
            selectedRatio="9:16" ratioOptions={['1:1', '9:16']} onSelectRatio={() => {}}
            resolutionOptions={['1K', '2K']} selectedResolution="2K" onSelectResolution={() => {}}
            backgroundOptions={backgroundOptions} selectedBackground="opaque" onSelectBackground={() => {}}
            moderationOptions={moderationOptions} selectedModeration="low" onSelectModeration={() => {}} />);
        expect(markup).toContain('不透明');
        expect(markup).toContain('宽松');
        expect(markup.indexOf('aria-label="分辨率"')).toBeGreaterThan(-1);
        expect(markup.indexOf('aria-label="背景"')).toBeGreaterThan(markup.indexOf('aria-label="分辨率"'));
        expect(markup.indexOf('aria-label="审核"')).toBeGreaterThan(markup.indexOf('aria-label="背景"'));
        expect(markup.indexOf('aria-label="审核"')).toBeLessThan(markup.indexOf('qiaodoumayi-gen-ratio-grid'));
    });

    it.each([
        ['gpt-image-2.6-sunburst', true],
        ['gpt-image-2.6-flare', true],
        ['nano-banana-2', false],
    ])('Harness shows only supported image settings for %s', (modelId, hasBackground) => {
        const imageConfigs: ApiConfig[] = [{ id: modelId, provider: modelId, type: 'Image', key: '', url: '' }];
        const markup = renderToStaticMarkup(<ChatGenerationPrefsContent isDark onClose={() => {}} onChange={() => {}} imageConfigs={imageConfigs}
            prefs={{ auto: false, mediaType: 'image', modelId, background: 'transparent' }} />);
        expect(markup.includes('aria-label="选择背景"')).toBe(hasBackground);
        expect(markup).not.toContain('aria-label="选择审核"');
        if (hasBackground) expect(markup).toContain('aria-pressed="true">透明底</button>');
        expect(markup).not.toContain('更多设置');
    });

    it('shows the GPT transparent background choice on image generation settings', () => {
        const modelId = 'gpt-image-2.6-flare';
        const markup = renderToStaticMarkup(<ChatGenerationPrefsContent isDark onClose={() => {}} onChange={() => {}}
            imageConfigs={[{ id: modelId, provider: 'GPT Image 2.6 Fast', type: 'Image', key: '', url: '' }]}
            prefs={{ auto: false, mediaType: 'image', modelId, background: 'transparent' }} />);
        expect(markup).toContain('aria-label="选择背景"');
        expect(markup).toContain('aria-pressed="true">透明底</button>');
        expect(markup).not.toContain('aria-label="选择审核"');
        expect(markup).toContain('harness-engine-card');
        expect(markup).toContain('aria-label="运行方式"');
    });

    it('renders horizontal dial, numeric input and range slider for contiguous video durations', () => {
        const modelId = 'happywan-metaso';
        const markup = renderToStaticMarkup(<ChatGenerationPrefsContent isDark onClose={() => {}} onChange={() => {}}
            imageConfigs={[]}
            videoConfigs={[{ id: modelId, provider: 'HappyWan', type: 'Video', key: '', url: '' }]}
            prefs={{ auto: false, mediaType: 'video', modelId, duration: '12s' }} />);
        expect(markup).toContain('harness-duration-dial');
        expect(markup).toContain('aria-label="选择时长"');
        expect(markup).toContain('type="range"');
        expect(markup).toContain('harness-duration-custom');
    });
});
