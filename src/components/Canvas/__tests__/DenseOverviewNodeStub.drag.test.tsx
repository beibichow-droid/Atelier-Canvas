import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../types';
import { clearCanvasNodeDragLivePositions, setCanvasNodeDragLivePosition } from '../../../utils/canvasNodeDragLive';

vi.mock('../../nodes/genImageVideo/GenImageVideoNodeRouter', () => ({ preloadGenImageVideoNodeChunks: () => {} }));

vi.mock('react', async importOriginal => {
    const actual = await importOriginal<typeof import('react')>();
    return { ...actual, useLayoutEffect: () => {} };
});
const group = vi.hoisted(() => ({ attached: false }));
vi.mock('../../../utils/boxSelectDragGroupLayer', () => ({
    shouldFreezeBoxSelectDragGroupAnchor: () => group.attached,
    getBoxSelectDragGroupAnchor: () => ({ x: 20, y: 40 }),
}));
import { DenseOverviewNodeStub } from '../DenseOverviewNodeStub';

afterEach(() => { group.attached = false; clearCanvasNodeDragLivePositions(); });

it('keeps the painted position through a stale render and the group-layer release', () => {
    const node = { id: 'drag-stub', type: 'input-image', x: 20, y: 40, width: 100, height: 100, content: '', settings: {} } as CanvasNode;
    const render = () => renderToStaticMarkup(createElement(DenseOverviewNodeStub, {
        node, isDark: true, isSelected: true, hideHeaderLabel: true,
        onMouseDown: () => {}, onMouseUp: () => {},
    }));
    expect(render()).toContain('translate(20px, 40px)');
    setCanvasNodeDragLivePosition(node.id, 120.25, 80.5);
    expect(render()).toContain('translate(120.25px, 80.5px)');
    group.attached = true;
    expect(render()).toContain('translate(20px, 40px)');
    group.attached = false;
    expect(render()).toContain('translate(120.25px, 80.5px)');
    node.x = 120.25; node.y = 80.5;
    clearCanvasNodeDragLivePositions();
    expect(render()).toContain('translate(120.25px, 80.5px)');
});

it('shows the in-progress generation surface instead of a gray thumbnail when zoomed out', () => {
    const node = {
        id: 'gen-stub',
        type: 'gen-image',
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        content: '',
        isGenerating: true,
        settings: {},
    } as CanvasNode;
    const html = renderToStaticMarkup(createElement(DenseOverviewNodeStub, {
        node, isDark: true, onMouseDown: () => {}, onMouseUp: () => {},
    }));
    expect(html).toContain('data-dense-overview-generating');
    expect(html).toContain('qiaodoumayi-generation-overlay');
    expect(html).not.toContain('data-dense-media-color-proxy');
});

it('omits side plus connectors while a multi-result gallery is expanded and restores them when collapsed', () => {
    const generationVersions = ['a', 'b'].map((id) => ({
        id,
        mediaType: 'image',
        content: `https://example.com/${id}.png`,
    }));
    const connectorCallbacks = {
        onStartConnectFromInput: () => {},
        onStartConnectFromOutput: () => {},
    };
    const expandedNode = {
        id: 'multi-gen-stub',
        type: 'gen-image',
        x: 0,
        y: 0,
        width: 240,
        height: 180,
        content: generationVersions[0].content,
        settings: {
            compactImageWidget: true,
            compactResultsExpanded: true,
            generationVersions,
        },
    } as CanvasNode;
    const expandedHtml = renderToStaticMarkup(createElement(DenseOverviewNodeStub, {
        node: expandedNode,
        isDark: true,
        connectorCallbacks,
        onMouseDown: () => {},
        onMouseUp: () => {},
    }));
    expect(expandedHtml).toContain('data-compact-results-owner="true"');
    expect(expandedHtml).not.toContain('dense-overview-connector');

    const collapsedNode = {
        ...expandedNode,
        settings: { ...expandedNode.settings, compactResultsExpanded: false },
    } as CanvasNode;
    const collapsedHtml = renderToStaticMarkup(createElement(DenseOverviewNodeStub, {
        node: collapsedNode,
        isDark: true,
        connectorCallbacks,
        onMouseDown: () => {},
        onMouseUp: () => {},
    }));
    expect(collapsedHtml).not.toContain('data-compact-results-owner="true"');
    expect(collapsedHtml).toContain('dense-overview-connector');
});
