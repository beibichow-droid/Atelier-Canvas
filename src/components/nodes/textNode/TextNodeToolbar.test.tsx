import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { TextNodeToolbar } from './TextNodeToolbar';
import { DEFAULT_TEXT_TOOLBAR_STATE } from './textNodeRichText';

it('keeps the canvas toolbar compact and retains formatting controls in fullscreen', () => {
    const props = {
        isDark: true,
        backgroundColor: '',
        activeState: DEFAULT_TEXT_TOOLBAR_STATE,
        onAction: () => {},
        onBackgroundColorChange: () => {},
        onCopy: () => {},
        onToggleFullscreen: () => {},
    };
    const compact = renderToStaticMarkup(<TextNodeToolbar {...props} isFullscreen={false} />);
    const fullscreen = renderToStaticMarkup(<TextNodeToolbar {...props} isFullscreen />);

    expect(compact).not.toContain('title="标题 1"');
    expect(compact).not.toContain('自适应高度');
    expect(fullscreen).toContain('title="标题 1"');
    expect(fullscreen).toContain('title="粗体"');
});
