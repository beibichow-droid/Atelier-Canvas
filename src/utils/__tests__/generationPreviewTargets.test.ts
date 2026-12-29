import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { resolveGenerationPreviewTargetIds } from '../generationPreviewTargets';

const source = (settings: Record<string, unknown> = {}): CanvasNode => ({
  id: 'source',
  type: 'gen-image',
  x: 0,
  y: 0,
  settings,
} as CanvasNode);

const preview = (id: string): CanvasNode => ({
  id,
  type: 'preview',
  x: 0,
  y: 0,
} as CanvasNode);

describe('generation preview targets', () => {
  it('falls back to the live connection when a stored preview id is stale', () => {
    expect(resolveGenerationPreviewTargetIds({
      sourceNode: source({ selectedPreviewId: 'deleted-preview' }),
      connections: [{ from: 'source', to: 'live-preview' } as Connection],
      nodes: [source(), preview('live-preview')],
      initialPreviewId: 'also-deleted',
    })).toEqual(['live-preview']);
  });

  it('supports legacy reverse-direction preview connections', () => {
    expect(resolveGenerationPreviewTargetIds({
      sourceNode: source(),
      connections: [{ from: 'live-preview', to: 'source' } as Connection],
      nodes: [source(), preview('live-preview')],
    })).toEqual(['live-preview']);
  });

  it('keeps an existing explicitly selected preview as the target', () => {
    expect(resolveGenerationPreviewTargetIds({
      sourceNode: source({ selectedPreviewId: 'selected-preview' }),
      connections: [{ from: 'source', to: 'other-preview' } as Connection],
      nodes: [source(), preview('selected-preview'), preview('other-preview')],
    })).toEqual(['selected-preview']);
  });
});
