import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GenVideoSettingsPopover } from './GenVideoSettingsPopover';
import { ModelBrandLogo } from './ModelBrandLogo';
import { KLING_45_REPLICATE } from '../../utils/replicate';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { listVideoGenModeOptions } from '../nodes/genImageVideo/prepareGenVideoModeChange';

vi.mock('./GenNodePortalDropdownMenu', () => ({
    GenNodePortalDropdownMenu: ({ className, children }: { className?: string; children: React.ReactNode }) => (
        <div data-portal-class={className}>{children}</div>
    ),
}));

const props = {
    nodeId: 'video', isDark: true, activeDropdown: { nodeId: 'video', type: 'video-settings' }, setActiveDropdown: () => {},
    selectedRatio: '16:9', ratioOptions: ['Auto', '16:9'], onSelectRatio: () => {}, onSelectDuration: () => {},
};

describe('video settings choices', () => {
    it('shows Replicate video controls without a draft workflow or automatic duration', () => {
        const { id, ratios } = KLING_45_REPLICATE;
        const options = resolveVideoToolbarParamOptions(id, {});
        const markup = renderToStaticMarkup(<GenVideoSettingsPopover {...props} {...options}
            selectedMode={options.customMode} modeOptions={listVideoGenModeOptions(id)} onSelectMode={() => {}}
            ratioOptions={ratios} compactWorkflowPanel="wide" onSelectResolution={() => {}} />);
        for (const label of ['常规生产', '首尾帧', '480p', '1080p', '自定义时长 3 到 45 秒', ...ratios]) {
            expect(markup).toContain(label);
        }
        expect(markup).not.toContain('>草稿转高清<');
        expect(markup).not.toContain('>自动<');
    });

    it.each(['flow-web:video', 'flow-web:video-veo-lite'])('shows the Flow output sizes and drawing icon for %s', model => {
        const options = resolveVideoToolbarParamOptions(model, { resolution: '1080P' });
        expect(options.selectedResolution).toBe('1080p');
        expect(resolveVideoToolbarParamOptions(model, {}).selectedResolution).toBe('720p');
        const markup = renderToStaticMarkup(<GenVideoSettingsPopover {...props} {...options} onSelectResolution={() => {}} />);
        expect(markup).toContain('aria-label="清晰度"');
        expect(markup).toContain('>720p<');
        expect(markup).toContain('>1080p<');
        expect(markup.includes('>360p<')).toBe(model === 'flow-web:video');
        for (const isDark of [false, true]) {
            const icon = renderToStaticMarkup(<ModelBrandLogo modelId={model} kind="video" isDark={isDark} />);
            expect(icon).toContain('model-brand-logo--');
            expect(icon).toEqual(renderToStaticMarkup(<ModelBrandLogo modelId="flow-web:image" kind="image" isDark={isDark} />));
        }
    });
    it.each(['seedance-2.5-sdols', 'seedance-2-5-260628', 'seedance-2.5-fal'])(
        'renders %s editing without stale generation controls', (model) => {
            const options = resolveVideoToolbarParamOptions(model, { seedance25WorkflowMode: 'edit', duration: '30s', ratio: '16:9', resolution: '720p' });
            const markup = renderToStaticMarkup(<GenVideoSettingsPopover {...props} {...options}
                selectedMode={options.customMode} modeOptions={listVideoGenModeOptions(model)} onSelectMode={() => {}}
                compactWorkflowPanel onSelectResolution={() => {}} onSelectAudio={() => {}} />);
            expect(markup).toContain('视频编辑');
            expect(markup).toContain('视频延长');
            expect(markup).toContain('比例和时长沿用原视频');
            expect(markup).not.toContain('aria-label="生成时长"');
            expect(markup).not.toContain('30s');
            expect(markup).not.toContain('16:9');
        },
    );
    it('restores duration pills without restoring adaptive duration in canvas nodes', () => {
        const markup = renderToStaticMarkup(<GenVideoSettingsPopover {...props} durationOptions={['自适应', '5s', '10s']} selectedDuration="自适应" />);
        expect(markup).toContain('aria-label="生成时长"');
        expect(markup).toContain('qiaodoumayi-gen-video-duration-pills');
        expect(markup).toContain('>5s<');
        expect(markup).toContain('>10s<');
        expect(markup).not.toContain('自定义时长');
        expect(markup).not.toContain('type="range"');
        expect(markup).not.toContain('label="自适应"');
        expect(markup).toContain('data-dropdown-option-key="Auto"');
    });

    it('uses the seedance duration row for other contiguous second ranges', () => {
        const markup = renderToStaticMarkup(<GenVideoSettingsPopover {...props} durationOptions={['5s', '6s', '7s', '8s', '9s', '10s']} selectedDuration="8s" />);
        expect(markup).toContain('qiaodoumayi-gen-video-duration-pills');
        expect(markup).toContain('自定义时长 5 到 10 秒');
        expect(markup).not.toContain('qiaodoumayi-gen-sliding-thumb');
    });

    it('keeps long duration lists scrollable and retains supported custom seconds input', () => {
        const markup = renderToStaticMarkup(<GenVideoSettingsPopover {...props} durationOptions={Array.from({ length: 27 }, (_, i) => `${i + 4}s`)}
            selectedDuration="17s" customDurationSeconds={{ min: 4, max: 30 }} />);
        expect(markup).toContain('qiaodoumayi-gen-video-duration-pills');
        expect(markup).toContain('自定义时长 4 到 30 秒');
        expect(markup).not.toContain('type="range"');
    });

    it('shows the original mode, ratio, resolution and duration summary', () => {
        const markup = renderToStaticMarkup(<GenVideoSettingsPopover {...props} modeOptions={[{ value: 'reference', label: '全能参考' }]}
            selectedMode="reference" selectedRatio="9:16" resolutionOptions={['720p']} selectedResolution="720p"
            durationOptions={['30s']} selectedDuration="30s" onSelectResolution={() => {}} />);
        const trigger = markup.match(/<button[^>]*data-gen-dropdown-type="video-settings"[\s\S]*?<\/button>/)?.[0] || '';
        expect(trigger).toContain('全能参考 · 9:16 · 720p · 30s');
    });

    it('marks the selected resolution grid button for the existing filled-pill style', () => {
        const markup = renderToStaticMarkup(<GenVideoSettingsPopover {...props} resolutionOptions={['480P', '480P（极速版）', '720P', '720P（极速版）', '1080P', '1080P（极速版）']}
            selectedResolution="1080P" onSelectResolution={() => {}} />);
        expect(markup).toMatch(/aria-selected="true" data-quality-pill-active="true"[^>]*class="qiaodoumayi-gen-workflow-mode-grid-item qiaodoumayi-gen-quality-pill[^>]*>1080P<\/button>/);
    });

    it('keeps selected duration pills light on dark track in split prompt panel preset', () => {
        const css = readFileSync(new URL('../../styles/promptPanelStylePresets.css', import.meta.url), 'utf8');
        expect(css).not.toMatch(
            /html\[data-prompt-panel-style="split"\]\s+\.qiaodoumayi-gen-size-panel\s+\.qiaodoumayi-gen-quality-pills\s+button\[aria-selected="true"\]/,
        );
        expect(css).toMatch(
            /html\[data-prompt-panel-style="split"\]\s+\.qiaodoumayi-gen-size-panel\s+\.qiaodoumayi-gen-sliding-pills\s+button\[aria-selected="true"\]\s*\{[^}]*color:\s*var\(--pps-contrast-fg\)\s*!important/,
        );
        expect(css).toMatch(
            /html\[data-prompt-panel-style="split"\]\s+\.qiaodoumayi-gen-size-panel\s+\.qiaodoumayi-gen-video-duration-pills\s+button\[aria-selected="true"\]\s*\{[^}]*color:\s*var\(--pps-fg\)\s*!important/,
        );
    });

    it('lays out multi-tier resolution controls compactly without wrapping 9:16 or hiding audio below the fold', () => {
        const markup = renderToStaticMarkup(
            <GenVideoSettingsPopover
                {...props}
                compactWorkflowPanel="wide"
                selectedMode="reference"
                modeOptions={[
                    { value: 'frames', label: '首尾帧' },
                    { value: 'reference', label: '全能参考' },
                    { value: 'edit', label: '视频编辑' },
                ]}
                onSelectMode={() => {}}
                ratioOptions={['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']}
                selectedRatio="9:16"
                resolutionOptions={[
                    '480P（标准版）',
                    '480P（极速版、贵、慎用）',
                    '720P（低价版）',
                    '720P（标准版）',
                    '1080P（低价版）',
                ]}
                selectedResolution="720P（低价版）"
                durationOptions={['5s', '10s', '15s', '27s']}
                selectedDuration="27s"
                customDurationSeconds={{ min: 2, max: 45 }}
                showAudio
                audioEnabled
                onSelectResolution={() => {}}
                onSelectAudio={() => {}}
            />,
        );
        expect(markup).toContain('qiaodoumayi-gen-video-settings-panel--one-row-ratio');
        expect(markup).toContain('qiaodoumayi-gen-video-settings-panel--wide');
        expect(markup).toContain('qiaodoumayi-gen-resolution-tier-grid');
        expect(markup).toContain('aria-hidden="true"');
        expect(markup).toContain('title="480P（标准版）"');
        expect(markup).toContain('title="480P（极速版、贵、慎用）"');
        expect(markup).toContain('title="720P（低价版）"');
        expect(markup).toContain('title="720P（标准版）"');
        expect(markup).toContain('title="1080P（低价版）"');
        expect(markup).toContain('qiaodoumayi-gen-resolution-cost-tag');
        expect(markup).toContain('aria-label="生成音频"');
    });

    it('aligns sparse Seedance low-price resolution tiers under their base resolutions', () => {
        const markup = renderToStaticMarkup(
            <GenVideoSettingsPopover
                {...props}
                resolutionOptions={['480P', '720P（低价版）', '720P', '1080P（低价版）', '1080P']}
                selectedResolution="720P（低价版）"
                onSelectResolution={() => {}}
            />,
        );
        expect(markup).toContain('qiaodoumayi-gen-resolution-tier-grid');
        expect(markup).toContain('aria-hidden="true"');
        expect(markup).toContain('title="720P（低价版）"');
        expect(markup).toContain('低价版');
        expect(markup).not.toContain('qiaodoumayi-gen-resolution-cost-tag');
    });
});
