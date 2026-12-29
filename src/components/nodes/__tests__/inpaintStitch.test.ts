import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CanvasNode } from '../../../types';
import { InpaintStitchNodeInline, resolveInpaintFeatherEdges, resolveInpaintPlacement } from '../InpaintStitchNodeInline';
import type { CropStitcher } from '../InpaintCropNodeInline';

const stitcher: CropStitcher = {
  sourceWidth: 1200,
  sourceHeight: 900,
  cropX: 232,
  cropY: 180,
  cropWidth: 512,
  cropHeight: 384,
  x0: 200,
  y0: 148,
  outWidth: 576,
  outHeight: 448,
  contextPixels: 32,
};

describe('inpaint stitch placement', () => {
  it.each([
    ['original patch size', 576, 448],
    ['upscaled patch', 1152, 896],
    ['downscaled patch', 288, 224],
    ['model output matching only the core size', 512, 384],
    ['model output using its standard aspect ratio', 1536, 1024],
  ])('pastes the complete exported region for %s', (_, width, height) => {
    expect(resolveInpaintPlacement(width, height, stitcher)).toEqual({
      destX: 200, destY: 148, destW: 576, destH: 448,
      srcX: 0, srcY: 0, srcW: width, srcH: height,
      mode: 'full-patch',
    });
  });

  it('uses the actual exported region where context is clipped by the original edge', () => {
    const edge = { ...stitcher, cropX: 8, cropY: 12, x0: 0, y0: 0, outWidth: 552, outHeight: 428 };
    expect(resolveInpaintPlacement(1536, 1024, edge)).toEqual({
      destX: 0, destY: 0, destW: 552, destH: 428,
      srcX: 0, srcY: 0, srcW: 1536, srcH: 1024,
      mode: 'full-patch',
    });
  });
});

describe('inpaint stitch PSD action', () => {
  const render = (settings = {}) => renderToStaticMarkup(createElement(InpaintStitchNodeInline, {
    node: { id: 'stitch', type: 'inpaint-stitch', content: 'saved-result', settings } as CanvasNode,
    nodes: [], connections: [], isDark: true, updateNode: () => {}, getConnectedInputImages: () => [],
  }));

  it('exports a saved pair of layers even after the upstream nodes are disconnected', () => {
    const html = render({ _stitchPsdLayers: { width: 800, height: 600, original: 'original', patch: 'patch', x: 80, y: 60 } });
    const action = html.match(/<button[^>]*title="导出原图[^>]*>/)?.[0];
    expect(action).toBeDefined();
    expect(action).not.toContain('disabled=""');
    expect(html).toContain('导出 PSD');
  });

  it('explains that a legacy flattened result needs stitching again before layered export', () => {
    const html = render();
    const action = html.match(/<button[^>]*title="请重新拼回一次[^>]*>/)?.[0];
    expect(action).toContain('disabled=""');
    expect(html).toContain('保存两个独立图层后导出 PSD');
  });
});

describe('inpaint stitch feathering', () => {
  it('limits feathering to the context so the whole core is opaque', () => {
    expect(resolveInpaintFeatherEdges(stitcher, 80)).toEqual({ left: 32, top: 32, right: 32, bottom: 32 });
    expect(resolveInpaintFeatherEdges(stitcher, 16)).toEqual({ left: 16, top: 16, right: 16, bottom: 16 });
  });

  it('does not fade the selected region when no context was exported', () => {
    const exact = { ...stitcher, x0: 232, y0: 180, outWidth: 512, outHeight: 384, contextPixels: 0 };
    expect(resolveInpaintFeatherEdges(exact, 64)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  });

  it('does not reveal the original along the image edges', () => {
    const edge = { ...stitcher, cropX: 8, cropY: 12, x0: 0, y0: 0, outWidth: 552, outHeight: 428 };
    expect(resolveInpaintFeatherEdges(edge, 64)).toEqual({ left: 0, top: 0, right: 32, bottom: 32 });
    const bottomRight = { ...stitcher, cropX: 680, cropY: 504, x0: 648, y0: 472, outWidth: 552, outHeight: 428 };
    expect(resolveInpaintFeatherEdges(bottomRight, 64)).toEqual({ left: 32, top: 32, right: 0, bottom: 0 });
  });

  it('supports legacy crop metadata without explicit core bounds', () => {
    const legacy = { sourceWidth: 1200, sourceHeight: 900, x0: 200, y0: 148, outWidth: 576, outHeight: 448 } as CropStitcher;
    expect(resolveInpaintFeatherEdges(legacy, 64)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  });
});
