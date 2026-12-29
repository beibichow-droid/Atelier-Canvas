import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS, isMetasoModel } from '../../config/api.constants';
import { PlatformGroupPicker } from './PlatformGroupPicker';

vi.mock('../../hooks/usePlatformGroupTokens', () => ({ usePlatformGroupTokens: () => ({ tokens: [], pricing: null }) }));

it.each(DEFAULT_API_CONFIGS.filter(config => isMetasoModel(config.id)))('$id hides the key label and group picker', config => {
    const html = renderToStaticMarkup(<PlatformGroupPicker modelId={config.id} modelName={config.modelName} platformGroup="default" isDark />);
    expect(html).toBe('');
});
