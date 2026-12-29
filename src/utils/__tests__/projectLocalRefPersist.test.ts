import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
  collectLocalCacheAssetIdsFromNode,
  isLocalRefProjectPayload,
  stripEphemeralMediaKeepAssetRefs,
  PROJECT_PERSIST_FORMAT_LOCAL_REFS,
} from '../projectLocalRefPersist';

describe('projectLocalRefPersist', () => {
  it('keeps both image-wash asset ids while stripping the session comparison URL', () => {
    const node = { id: 'wash', type: 'image-wash', content: 'blob:result', _contentAssetId: 'result-id',
      settings: { washOriginalAssetId: 'original-id', washOriginalUrl: 'blob:original' } } as CanvasNode;
    expect(collectLocalCacheAssetIdsFromNode(node)).toEqual(['result-id', 'original-id']);
    stripEphemeralMediaKeepAssetRefs(node);
    expect(node.settings).toMatchObject({ washOriginalAssetId: 'original-id', washOriginalUrl: '', _localPreviewAssetId: 'result-id' });
  });
  it('detects local-ref payload by persistFormat or path map', () => {
    expect(isLocalRefProjectPayload({ persistFormat: PROJECT_PERSIST_FORMAT_LOCAL_REFS })).toBe(true);
    expect(isLocalRefProjectPayload({ assetIdToLocalPath: { a: '/x/a.jpg' } })).toBe(true);
    expect(isLocalRefProjectPayload({})).toBe(false);
    expect(isLocalRefProjectPayload(null)).toBe(false);
  });

  it('collects asset ids from node settings and generated images', () => {
    const node = {
      id: 'n1',
      type: 'gen-image',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      settings: {
        _localCacheAssetId: 'asset-main',
        _mjAssetIds: ['mj-0', 'mj-1'],
        generatedImages: [{ id: 'gi-0' }, { id: 'gi-1' }],
      },
      _contentAssetId: 'content-id',
    } as unknown as CanvasNode;

    const ids = collectLocalCacheAssetIdsFromNode(node);
    expect(ids).toEqual(
      expect.arrayContaining(['n1', 'asset-main', 'mj-0', 'mj-1', 'gi-0', 'gi-1', 'content-id'])
    );
  });

  it('strips blob/data urls but keeps asset id fields', () => {
    const node = {
      id: 'n2',
      type: 'input-image',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      content: 'blob:http://localhost/abc',
      selectedPreviewImage: 'data:image/png;base64,AAAA',
      settings: {
        _assetId: 'keep-me',
        _localCacheAssetId: 'keep-me',
        _blobUrl: 'blob:http://localhost/dead',
        generatedImages: [{ id: 'g1', fullUrl: 'blob:http://localhost/full', thumbUrl: 'blob:http://localhost/thumb' }],
      },
    } as unknown as CanvasNode;

    stripEphemeralMediaKeepAssetRefs(node);

    expect(node.content).toBe('');
    expect(node.selectedPreviewImage).toBe('');
    expect((node.settings as Record<string, unknown>)._assetId).toBe('keep-me');
    expect((node.settings as Record<string, unknown>)._localCacheAssetId).toBe('keep-me');
    expect((node.settings as Record<string, unknown>)._localPreviewAssetId).toBe('keep-me');
    expect((node.settings as Record<string, unknown>)._blobUrl).toBe('');
    const gi = (node.settings as { generatedImages: Array<Record<string, string>> }).generatedImages[0]!;
    expect(gi.id).toBe('g1');
    expect(gi.fullUrl).toBe('');
    expect(gi.thumbUrl).toBe('');
  });

  it('strips convertFileSrc / asset.localhost so reopen re-resolves from assetId', () => {
    const node = {
      id: 'n3',
      type: 'gen-image',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      content: 'http://asset.localhost/E:/old-cache/images/a.jpg',
      settings: {
        _assetId: 'keep-me',
        _localCacheAssetId: 'keep-me',
        _canvasDisplayPreviewUrl: 'http://asset.localhost/E:/old-cache/thumbnails/preview_keep-me.jpg',
      },
    } as unknown as CanvasNode;

    stripEphemeralMediaKeepAssetRefs(node);

    expect(node.content).toBe('');
    expect((node.settings as Record<string, unknown>)._canvasDisplayPreviewUrl).toBe('');
    expect((node.settings as Record<string, unknown>)._localCacheAssetId).toBe('keep-me');
    expect((node.settings as Record<string, unknown>)._localPreviewAssetId).toBe('keep-me');
  });
});
