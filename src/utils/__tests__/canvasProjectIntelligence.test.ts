import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { deriveCanvasProjectIntelligence } from '../canvasProjectIntelligence';

function node(id: string, type: CanvasNode['type'], overrides: Partial<CanvasNode> = {}): CanvasNode {
  return { id, type, x: 0, y: 0, width: 200, height: 200, ...overrides } as CanvasNode;
}

describe('deriveCanvasProjectIntelligence', () => {
  it('rebuilds lineage and recognizes an explicitly locked reference', () => {
    const nodes = [
      node('concept', 'gen-image', { nodeName: '角色方向 B', content: 'image-url' }),
      node('key-art', 'gen-image', { nodeName: '角色正稿 - 已锁定', content: 'image-url' }),
      node('rules', 'text-node', { nodeName: '规则', prompt: '后续必须使用正稿作为唯一参考' }),
    ];
    const connections: Connection[] = [{ id: 'edge', from: 'concept', to: 'key-art', referenceRole: 'style' }];
    const result = deriveCanvasProjectIntelligence({ projectName: 'Demo', nodes, connections });

    expect(result.currentPhase.id).toBe('model_sheet');
    expect(result.assetAnchors).toContainEqual(expect.objectContaining({ nodeId: 'key-art', role: 'canonical_reference' }));
    expect(result.lineage).toEqual([{ fromNodeId: 'concept', toNodeId: 'key-art', relation: 'derived', referenceRole: 'style' }]);
    expect(result.memories).toContainEqual(expect.objectContaining({ category: 'rule', sourceNodeIds: ['rules'] }));
  });

  it('keeps project identity explicit so derived context cannot cross projects', () => {
    const result = deriveCanvasProjectIntelligence({ projectId: 'project-a', projectName: 'Demo', nodes: [], connections: [] });
    expect(result.projectId).toBe('project-a');
  });

  it('requires confirmation when outputs exist but no canonical reference is labeled', () => {
    const result = deriveCanvasProjectIntelligence({
      projectName: 'Demo',
      nodes: [node('candidate', 'gen-image', { nodeName: '方向 A', content: 'image-url' })],
      connections: [],
    });
    expect(result.currentPhase.id).toBe('concept_exploration');
    expect(result.risks.join('\n')).toMatch(/正稿/);
  });
  it('indexes generatedImages output and respects explicit asset lifecycle metadata', () => {
    const result = deriveCanvasProjectIntelligence({
      projectName: 'Demo',
      nodes: [
        node('image-12', 'gen-image', {
          nodeName: 'Image_12',
          settings: {
            generatedImages: [{ url: 'https://example.test/image-12.png' }],
            projectAssetRole: 'canonical_reference',
            projectVersionGroup: 'role-option-a',
            projectAssetNote: 'Approved silhouette',
          },
        }),
      ],
      connections: [],
    });

    expect(result.assetAnchors).toContainEqual(expect.objectContaining({
      nodeId: 'image-12',
      role: 'canonical_reference',
      versionGroup: 'role-option-a',
    }));
    expect(result.integrity).toMatchObject({ generatedOutputCount: 1, indexedOutputCount: 1 });
    expect(result.versionGroups).toContainEqual(expect.objectContaining({
      id: 'role-option-a',
      canonicalNodeId: 'image-12',
    }));
    expect(result.integrity.namingSuggestions).toContainEqual(expect.objectContaining({ nodeId: 'image-12' }));
  });

  it('surfaces conflicting canonical anchors and generic output names', () => {
    const result = deriveCanvasProjectIntelligence({
      projectName: 'Demo',
      nodes: [
        node('image-1', 'gen-image', { nodeName: 'Image', content: 'first', settings: { projectAssetRole: 'canonical_reference' } }),
        node('image-2', 'gen-image', { nodeName: 'Image_1', content: 'second', settings: { projectAssetRole: 'canonical_reference' } }),
      ],
      connections: [],
    });

    expect(result.integrity.multipleCanonicalNodeIds).toEqual(['image-1', 'image-2']);
    expect(result.integrity.genericNameNodeIds).toEqual(['image-1', 'image-2']);
    expect(result.qualityChecks).toContainEqual(expect.objectContaining({ id: 'canonical-anchor', status: 'pass' }));
  });

  it('distinguishes technical IDs from actual encoding anomalies', () => {
    const result = deriveCanvasProjectIntelligence({
      projectName: 'Demo',
      nodes: [
        node('source-id', 'input-image', { nodeName: '350315-1-ave1r5cdl' }),
        node('source-bad', 'input-image', { nodeName: 'bad\uFFFDname' }),
      ],
      connections: [],
    });

    expect(result.integrity.technicalIdNameNodeIds).toEqual(['source-id']);
    expect(result.integrity.encodingAnomalyNodeIds).toEqual(['source-bad']);
  });

  it('recognizes Chinese generic media names as naming issues', () => {
    const result = deriveCanvasProjectIntelligence({
      projectName: 'Demo',
      nodes: [
        node('image-cn', 'gen-image', { nodeName: '图片_1', content: 'image-url' }),
      ],
      connections: [],
    });
    expect(result.integrity.genericNameNodeIds).toEqual(['image-cn']);
    expect(result.qualityChecks).toContainEqual(expect.objectContaining({ id: 'naming', status: 'warn' }));
  });
});
