import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CustomSizeMappingCard } from './CustomSizeMappingCard';
import { createCustomMediaProtocol } from '../../../config/customMediaProtocol';
import type { ApiConfig } from '../../../config/api.types';

const makeConfig = (body: Record<string, unknown>, extra?: Partial<ApiConfig>): ApiConfig => ({
    id: 'custom-size-test',
    isCustom: true,
    provider: 'Test Image',
    modelName: 'gpt-image-test',
    type: 'Image',
    key: '',
    url: 'https://example.test',
    customProtocol: { ...createCustomMediaProtocol(), body },
    ratios: ['1:1', '16:9', '9:16'],
    ...extra,
});

describe('CustomSizeMappingCard', () => {
    it('shows muted default notice when no ratio or size field is mapped', () => {
        const html = renderToStaticMarkup(
            <CustomSizeMappingCard config={makeConfig({ model: '$model', prompt: '$prompt' })} inputClass="" update={() => {}} />,
        );
        expect(html).toContain('未映射，由服务商默认决定');
        expect(html).toContain('aria-checked="true"');
        expect(html).toContain('不传');
    });

    it('renders live ratio preview and field chips in ratio mode', () => {
        const html = renderToStaticMarkup(
            <CustomSizeMappingCard
                config={makeConfig({ model: '$model', prompt: '$prompt', size: '$ratio' })}
                inputClass=""
                update={() => {}}
            />,
        );
        expect(html).toContain('发送 size: &quot;1:1&quot;');
        expect(html).toContain('aspect_ratio');
        expect(html).toContain('size');
        expect(html).toContain('自适应');
    });

    it('renders computed pixel preview and resolution tier chips in size mode', () => {
        const html = renderToStaticMarkup(
            <CustomSizeMappingCard
                config={makeConfig(
                    { model: '$model', prompt: '$prompt', size: '$size' },
                    { ratios: ['16:9'], resolutions: ['2K'] },
                )}
                inputClass=""
                update={() => {}}
            />,
        );
        expect(html).toContain('发送 size: &quot;2048x1152&quot;');
        expect(html).toContain('像素档');
        expect(html).toContain('4K');
    });
});
