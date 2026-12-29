import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
vi.mock('../../../hooks/useApplyCanvasLockedUiScale', () => ({ useApplyCanvasLockedUiScale: () => {} }));
vi.mock('../../../hooks/useNodeToolsOrder', () => ({ useNodeToolsOrder: () => ({ itemKeys: [], orderModalOpen: false, setItemKeys: vi.fn(), setOrderModalOpen: vi.fn() }) }));
vi.mock('../../../i18n/uiLanguage', () => ({ tUi: (text: string) => text, useUiLanguage: () => 'zh' }));
import { GenMediaTopToolbar, type GenMediaTopToolbarProps } from './GenMediaTopToolbar';
const props: GenMediaTopToolbarProps = { isSelected: true, isDark: true, canvasZoomMediaOpacity: 1,
    isVideoNode: true, onHdUpscale: () => {}, onDownload: () => {}, onFullscreen: () => {} };

it('shows sample promotion directly on the video toolbar and hides it for ordinary videos and images', () => {
    const toolbar = renderToStaticMarkup(<GenMediaTopToolbar {...props} canPromoteSample isJimengPromotionOpen />);
    expect(toolbar).toContain('aria-label="样片转正"');
    expect(toolbar).toContain('data-toolbar-active="true" data-tip="样片转正"');
    expect(renderToStaticMarkup(<GenMediaTopToolbar {...props} />)).not.toContain('样片转正');
    expect(renderToStaticMarkup(<GenMediaTopToolbar {...props} isVideoNode={false} canPromoteSample />)).not.toContain('样片转正');
});
