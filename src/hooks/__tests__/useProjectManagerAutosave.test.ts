import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { autosaveFailureDelayMs, computeProjectAutosaveSignature } from '../useProjectManagerAutosave';

describe('autosaveFailureDelayMs', () => {
  it('backs off send failures, then keeps a slow retry, and parks capacity errors', () => {
    expect(autosaveFailureDelayMs(1)).toBe(2_000);
    expect(autosaveFailureDelayMs(2)).toBe(4_000);
    expect(autosaveFailureDelayMs(3)).toBe(8_000);
    expect(autosaveFailureDelayMs(4)).toBe(10_000);
    expect(autosaveFailureDelayMs(1, true)).toBe(30_000);
  });
});

describe('computeProjectAutosaveSignature', () => {
  it('ignores blob content churn when assetId is present', () => {
    const base = {
      connections: [],
      groups: [],
      canvasTextBoxes: [],
      canvasDoodleStrokes: [],
    };
    const a = {
      id: 'n1',
      type: 'gen-image',
      x: 10,
      y: 20,
      width: 100,
      height: 100,
      content: 'blob:http://localhost/aaa',
      settings: { _localCacheAssetId: 'asset-1' },
    } as unknown as CanvasNode;
    const b = {
      ...a,
      content: 'blob:http://localhost/bbb',
    } as unknown as CanvasNode;

    expect(computeProjectAutosaveSignature({ ...base, nodes: [a] })).toBe(
      computeProjectAutosaveSignature({ ...base, nodes: [b] })
    );
  });

  it('detects position changes', () => {
    const base = {
      connections: [],
      groups: [],
      canvasTextBoxes: [],
      canvasDoodleStrokes: [],
    };
    const a = {
      id: 'n1',
      type: 'gen-image',
      x: 10,
      y: 20,
      settings: { _assetId: 'a1' },
    } as unknown as CanvasNode;
    const b = { ...a, x: 40 } as unknown as CanvasNode;
    expect(computeProjectAutosaveSignature({ ...base, nodes: [a] })).not.toBe(
      computeProjectAutosaveSignature({ ...base, nodes: [b] })
    );
  });
});
