import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GptImage2SizeControls, type GptImage2SizeControlsProps } from './GptImage2SizeControls';
import type { GenRatioResolutionPopoverProps } from '../UI/GenRatioResolutionPopover';
import { syncCustomModelTemplates } from '../../config/customModelTemplates';
import { createCustomMediaProtocol } from '../../config/customMediaProtocol';
import { buildCustomMediaRequest } from '../../hooks/useGeneration/customMediaRequest';
import { normalizeGenProviderModelSelection } from './genImageVideo/normalizeGenProviderModelSelection';

const captured = vi.hoisted(() => ({ popover: null as GenRatioResolutionPopoverProps | null }));
vi.mock('../UI/GenRatioResolutionPopover', async (original) => {
    const actual = await original<typeof import('../UI/GenRatioResolutionPopover')>();
    return { ...actual, GenRatioResolutionPopover: (props: GenRatioResolutionPopoverProps) => {
        captured.popover = props;
        return <actual.GenRatioResolutionPopover {...props} />;
    } };
});
vi.mock('../UI/GenNodePortalDropdownMenu', () => ({
    GenNodePortalDropdownMenu: ({ open, className, children }: { open?: boolean; className?: string; children: React.ReactNode }) =>
        open === false ? null : <div data-portal-class={className}>{children}</div>,
}));

function render(overrides: Partial<GptImage2SizeControlsProps> = {}) {
    return renderToStaticMarkup(<GptImage2SizeControls variant="dropdown" nodeId="image" isDark
        currentModel="gpt-image-2.6-sunburst" settings={{ ratio: 'auto', gptImage2Resolution: 'auto' }}
        activeDropdown={{ nodeId: 'image', type: 'gpt2_ar' }} setActiveDropdown={() => {}}
        onApply={() => {}} onSaveModelMemory={() => {}} {...overrides} />);
}

afterEach(() => syncCustomModelTemplates([]));

describe('GPT image resolution controls', () => {
    it('uses saved compatible-template resolution choices and repairs a stale node selection', () => {
        syncCustomModelTemplates([{ id: 'custom-options', provider: 'Custom GPT', type: 'Image', key: '', url: '',
            modelName: 'provider-gpt', isCustom: true, templateId: 'gpt-image-2.6-sunburst', resolutions: ['2K', '4K', 'custom'] }]);
        const settings: Record<string, unknown> = { ratio: 'auto', gptImage2Resolution: 'auto' };
        normalizeGenProviderModelSelection(settings, 'gen-image', 'custom-options');
        expect(settings.gptImage2Resolution).toBe('2k');
        render({ currentModel: 'custom-options', settings });
        expect(captured.popover?.resolutionOptions).toEqual(['2k', '4k', 'custom']);
        expect(captured.popover?.ratioOptions).not.toContain('Auto');
        expect(captured.popover?.ratioOptions).toContain('自定义');
    });
    it('shows resolution choices immediately in adaptive mode, separately from quality', () => {
        const markup = render({ qualityOptions: [{ value: 'auto', label: '自动' }], selectedQuality: 'auto', onSelectQuality: () => {} });
        expect(captured.popover?.resolutionOptions).toEqual(['auto', '1k', '2k', '4k', 'custom']);
        expect(captured.popover?.selectedResolution).toBe('auto');
        expect(markup).toContain('aria-label="分辨率"');
        expect(markup).toContain('aria-label="质量"');
        expect(markup).toContain('自适应 · 自动');
        expect(markup).not.toContain('自适应 · 自适应');
    });

    it('maps a custom GPT template selection to request size and preserves quality', async () => {
        const protocol = { ...createCustomMediaProtocol(), body: { model: '$model', prompt: '$prompt', size: '$size', quality: '$quality' } };
        syncCustomModelTemplates([{ id: 'custom-gpt', provider: 'Custom GPT', type: 'Image', key: '', url: '',
            modelName: 'provider-gpt', isCustom: true, templateId: 'gpt-image-2.6-sunburst',
            canvasUiTemplateId: 'gpt-image-2.6-sunburst', customProtocol: protocol }]);
        const settings = { ratio: 'auto', gptImage2Resolution: 'auto', gptImage2AspectRatio: '16:9', gptImageQuality: 'high' };
        const onApply = vi.fn();
        const onSaveModelMemory = vi.fn();
        render({ currentModel: 'custom-gpt', settings, onApply, onSaveModelMemory });
        expect(captured.popover?.resolutionOptions).toContain('4k');
        captured.popover!.onSelectResolution!('4k');
        const patch = onApply.mock.calls[0][0];
        expect(patch).toMatchObject({ ratio: '3840x2160', gptImage2Resolution: '4k', gptImage2AspectRatio: '16:9' });
        expect(onSaveModelMemory).toHaveBeenCalledWith(expect.objectContaining({ gptImage2Resolution: '4k', aspectRatio: '3840x2160' }));
        const request = await buildCustomMediaRequest({ protocol, baseUrl: 'https://example.test', modelName: 'provider-gpt',
            prompt: 'draw', ratio: patch.ratio, resolution: '2K', refImages: [], canvasUiTemplateId: 'gpt-image-2.6-sunburst',
            settings: { ...settings, ...patch } }, { getBlob: vi.fn(), toDataUrl: vi.fn(), toRemoteUrl: vi.fn() });
        expect(request.payload).toMatchObject({ model: 'provider-gpt', size: '3840x2160', quality: 'high' });
        render({ settings: { ...settings, ...patch }, onApply });
        expect(captured.popover?.selectedResolution).toBe('4k');
        captured.popover!.onSelectResolution!('auto');
        expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ ratio: 'auto', gptImage2Resolution: 'auto' }));
    });

    it('keeps locked expand and Codex image controls hidden', () => {
        render({ hideAspectRatio: true });
        expect(captured.popover?.resolutionOptions).toEqual([]);
        render({ currentModel: 'codex-image' });
        expect(captured.popover?.resolutionOptions).toEqual([]);
    });

    it('offers resolution in the inline adaptive controls too', () => {
        const markup = render({ variant: 'inline' });
        expect(markup).toContain('分辨率');
        expect(markup).toContain('4K');
    });

    it('renders full readable custom dimensions and an ergonomic portal editor with swap and symmetric presets', () => {
        const markup = render({
            currentModel: 'gpt-image-2.5-sunburst',
            settings: {
                ratio: '1024x1024',
                gptImage2Resolution: 'custom',
                gptImage2CustomSize: '1024x1024',
            },
            activeDropdown: { nodeId: 'image', type: 'gpt2_custom' },
        });
        expect(markup).toContain('>1024×1024</button>');
        expect(markup).not.toContain('>102...<');
        expect(markup).toContain('qiaodoumayi-gpt2-custom-panel');
        expect(markup).toContain('aria-label="宽度"');
        expect(markup).toContain('aria-label="高度"');
        expect(markup).toContain('aria-label="互换宽高"');
        expect(markup).toContain('1:1 · 1.0 MP');
        expect(markup).toContain('1440×2560');
        expect(markup).toContain('2160×3840');
        expect(markup).toContain('data-custom-preset-active="true"');
        expect(markup).toContain('>应用</button>');
    });
});
