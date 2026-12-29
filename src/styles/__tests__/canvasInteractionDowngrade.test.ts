import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const downgradeCss = readFileSync(new URL('../canvasInteractionDowngrade.css', import.meta.url), 'utf8');
const indexCss = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

it('keeps ports hittable during zoom decoration hold', () => {
    expect(downgradeCss).not.toMatch(/\[data-gesture-lite\][^{}]*\.node-(?:input|output)-connector-hit/);
    // 端口不再随 pan-lite 切换：每次切换都会让所有端口重算样式；平移期间指针由 canvas-pan-hit-shield 挡住
    expect(downgradeCss).not.toMatch(/\[data-pan-lite\][^{}]*\.node-(?:input|output)-connector-hit/);
    expect(indexCss).not.toMatch(/#canvas-bg\.canvas-viewport-interacting \.node-wrapper\s*\{[^}]*pointer-events:\s*none/);
});

it('pauses every generation overlay animation during canvas gestures', () => {
    const block = downgradeCss.match(
        /\.canvas-world\[data-gesture-lite\] :is\(\s*\.sgso-spin[\s\S]*?\)\s*\{[^}]*\}/,
    )?.[0] ?? '';
    expect(block).toMatch(/animation-play-state:\s*paused !important/);
    for (const cls of [
        'sgso-spin',
        'tgo-f0', 'tgo-f1', 'tgo-f2', 'tgo-f3', 'tgo-f4', 'tgo-f5', 'tgo-ch', 'tgo-sweep',
        'bko-b', 'pgo-creep', 'pgo-head', 'vfo-corner', 'vfo-reticle', 'vfo-dot',
    ]) {
        expect(block).toContain(`.${cls}`);
    }
});

it('pauses the stopwatch hairline breathing during canvas gestures', () => {
    expect(downgradeCss).toMatch(
        /\.canvas-world\[data-gesture-lite\] \.gen-timer-pill::after\s*\{[^}]*animation-play-state:\s*paused !important/,
    );
});

it('keeps the prompt panel visible while the canvas is zooming', () => {
    expect(downgradeCss).toMatch(
        /#canvas-bg\.canvas-viewport-interacting :is\(\s*\[data-gen-prompt-panel-host\],\s*\[data-gen-prompt-panel\]\s*\)\s*\{[^}]*visibility:\s*visible/,
    );
});

it('does not hard-hide prompt hosts while a node is dragging', () => {
    const nodeDragHideBlock = downgradeCss.match(
        /#canvas-bg:is\(\s*\.canvas-node-dragging[\s\S]*?body\.canvas-node-dragging :is\([\s\S]*?\)\s*\{[\s\S]*?\}/,
    )?.[0] ?? '';
    expect(nodeDragHideBlock).toContain('[data-gen-media-toolbar]');
    expect(nodeDragHideBlock).toContain('[data-text-node-chrome]');
    expect(nodeDragHideBlock).toContain('[data-compact-media-toolbar]');
    expect(nodeDragHideBlock).not.toContain('[data-gen-prompt-panel-host]');
    expect(nodeDragHideBlock).not.toContain('[data-gen-prompt-panel]');
});

it('contains the text body and hides its external composer while dragging', () => {
    expect(indexCss).toMatch(
        /#canvas-bg\.canvas-node-dragging \.node-wrapper\.node-dragging-self\[data-node-type="text-node"\] \[data-text-node-body\][^{}]*\{[^}]*contain:\s*layout paint;[^}]*overflow:\s*hidden/,
    );
    expect(indexCss).toMatch(
        /#canvas-bg\.canvas-local-node-dragging \.node-wrapper\.node-dragging-self\[data-node-type="text-node"\] \[data-text-node-external-composer\]\s*\{[^}]*visibility:\s*hidden !important/,
    );
    expect(indexCss).toMatch(
        /\.node-wrapper\.node-dragging-self\[data-node-type="text-node"\] \[data-text-node-chrome\] > \*\s*\{[^}]*animation:\s*canvas-top-toolbar-exit 160ms/,
    );
});

it('hides floating prompt chrome during skipNotify pan without touching zoom', () => {
    expect(downgradeCss).toMatch(
        /\.canvas-world\[data-pan-lite\] :is\(\s*\[data-gen-prompt-panel-host\],/,
    );
    expect(downgradeCss).toMatch(/\[data-pan-lite\][\s\S]*\[data-gen-media-toolbar\]/);
    // visibility 隐藏即可；content-visibility:hidden 会让松手时整棵子树重建样式（实测 60ms+ 长帧）
    expect(downgradeCss).toMatch(
        /\.canvas-world\[data-pan-lite\] :is\([\s\S]*?\[data-compact-media-toolbar\]\s*\)\s*\{[^}]*opacity:\s*0/,
    );
    expect(downgradeCss).not.toMatch(
        /\.canvas-world\[data-pan-lite\] :is\([\s\S]*?\[data-compact-media-toolbar\]\s*\)\s*\{[^}]*content-visibility\s*:/,
    );
    expect(downgradeCss).toMatch(
        /\.canvas-world\[data-pan-lite\] \.node-wrapper\[data-node-type="custom-agent"\] \[data-agent-card\]/,
    );
    expect(downgradeCss).toMatch(
        /#canvas-bg\.canvas-node-dragging \.node-wrapper\.node-dragging-self\[data-node-type="text-node"\] \[data-text-node-body\]/,
    );
});

it('still hard-hides prompt panels while the canvas is panning', () => {
    expect(downgradeCss).toMatch(
        /#canvas-bg:is\(\.canvas-panning, \.canvas-local-panning\) :is\(\s*\[data-gen-prompt-panel-host\],\s*\[data-gen-prompt-panel\]\s*\)\s*\{[^}]*visibility:\s*hidden/,
    );
});

it('does not restyle an open prompt when its node starts dragging', () => {
    const block =
        indexCss.match(
            /\.node-wrapper\.node-dragging-self \[data-gen-prompt-panel-host\]\s*\{[^}]*\}/,
        )?.[0] ?? '';
    expect(block).toMatch(/pointer-events:\s*none/);
    expect(block).toMatch(/transition:\s*none !important/);
    expect(block).not.toMatch(/(?:^|\n)\s*(?:visibility|content-visibility|opacity)\s*:/);
});

it('opens the prompt panel with the same fade-in as drag release', () => {
    expect(indexCss).toMatch(
        /@keyframes gen-prompt-panel-enter-opacity\s*\{\s*from\s*\{\s*opacity:\s*0;/,
    );
    expect(indexCss).toMatch(
        /@keyframes gen-prompt-panel-enter-translate\s*\{\s*from\s*\{\s*translate:\s*0 calc\(14px \* var\(--float-scale, 1\)\);/,
    );
    expect(indexCss).toMatch(
        /\.gen-prompt-panel-enter\s*\{[^}]*gen-prompt-panel-enter-opacity 210ms cubic-bezier\(0\.42, 0, 0\.58, 1\) both/,
    );
    expect(indexCss).toMatch(
        /\.gen-prompt-panel-enter\s*\{[^}]*gen-prompt-panel-enter-translate 250ms cubic-bezier\(0\.25, 1, 0\.5, 1\) both/,
    );
});

it('keeps an already-open compact prompt mounted while the node is dragged', () => {
    const runtime = readFileSync(
        new URL('../../components/nodes/genImageVideo/useGenCompactWidgetRuntime.ts', import.meta.url),
        'utf8',
    );
    expect(runtime).toMatch(/clickStillValid = false;/);
    expect(runtime).not.toMatch(
        /clickStillValid = false;[\s\S]{0,200}closeCompactWidgetPromptPanel\(\)/,
    );
});

it('does not hide dense overview labels during zoom, pan, or gesture lite', () => {
    expect(downgradeCss).not.toMatch(/\[data-dense-overview-label\][^{}]*\{[^}]*display:\s*none/);
    expect(downgradeCss).not.toMatch(/\[data-(?:zoom|gesture|pan)-lite\][^{}]*\[data-dense-overview-label\]/);
    expect(downgradeCss).not.toMatch(/canvas-dense-labels-host/);
});
