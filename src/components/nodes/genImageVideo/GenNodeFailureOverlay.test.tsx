import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { GenNodeFailureOverlay } from './GenNodeFailureOverlay';

it.each(['overlay', 'banner', 'strip'] as const)('hides saved gateway HTML in the %s and its tooltip', variant => {
    const message = '<!doctype html><html lang="en"><title>comfly</title>';
    const html = renderToStaticMarkup(<GenNodeFailureOverlay message={message} variant={variant} />);
    expect(html).toContain('网页');
    expect(html).not.toContain('doctype');
});
