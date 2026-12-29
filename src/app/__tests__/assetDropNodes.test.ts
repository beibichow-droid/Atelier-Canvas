import { describe, expect, it } from 'vitest';
import type { HistoryItem, CanvasNode } from '../../types';
import type { MaterialLibraryAsset } from '../../config/materialLibrary';
import { buildHistoryDropNode, buildMaterialDropNode, buildPoseDropNode, buildLocalSkillDropNode } from '../assetDrop/assetDropNodes';
import { defaultCanvasNodeSizeForMediaDrop } from '../../utils/canvasMediaDropSize';
import { calcWrappedInputImageNodeSize } from '../appPureHelpers';
const point = { x: 500, y: 400 }, item = { id: 'h', type: 'image', prompt: '测试', url: 'thumb' } as HistoryItem;
describe('asset drop node plans', () => {
    it('keeps original image dimensions and centers the frame at the frozen drop point', () => {
        const size = calcWrappedInputImageNodeSize(3840, 2160);
        const node = buildHistoryDropNode('a', item, { content: 'thumb', mediaType: 'image', settings: { imageSize: '3840×2160', _localCacheAssetId: 'original' } }, point, []);
        expect(node).toMatchObject({ ...size, x: 500 - Math.round(size.width / 2), y: 400 - Math.round(size.height / 2), _contentAssetId: 'original', thumbnailUrl: 'thumb' });
    });
    it('retains video playback, poster and source-task metadata without attaching a local ID to OSS-only content', () => {
        const node = buildHistoryDropNode('v', { ...item, type: 'video' }, {
            content: 'https://example.invalid/poster.webp', mediaType: 'video', videoPosterUrl: 'poster',
            settings: { _ossRemoteUrl: 'https://example.invalid/video.mp4', _assetId: 'old', _historySourceTaskId: 'h' },
        }, point, []);
        expect(node).toMatchObject({ width: 250, height: 250, thumbnailUrl: 'poster', videoPosterUrl: 'poster', settings: { mediaType: 'video', _historySourceTaskId: 'h' } });
        expect(node._contentAssetId).toBeUndefined();
    });
    it('sizes history video from a generation ratio when pixels are missing', () => {
        const size = calcWrappedInputImageNodeSize(16, 9);
        const node = buildHistoryDropNode('v', { ...item, type: 'video', ratio: '16:9' }, {
            content: 'poster', mediaType: 'video', videoPosterUrl: 'poster', settings: {},
        }, point, []);
        expect(node).toMatchObject({ ...size, settings: { mediaType: 'video', imageSize: '16×9' } });
    });
    it('sizes history video from known pixels like images, instead of a 250 square', () => {
        const size = calcWrappedInputImageNodeSize(1920, 1080);
        const node = buildHistoryDropNode('v', { ...item, type: 'video', width: 1920, height: 1080 }, {
            content: 'poster', mediaType: 'video', videoPosterUrl: 'poster',
            settings: { imageSize: '1920×1080', _ossRemoteUrl: 'https://example.invalid/video.mp4' },
        }, point, []);
        expect(node).toMatchObject({
            ...size,
            x: 500 - Math.round(size.width / 2),
            y: 400 - Math.round(size.height / 2),
            settings: { mediaType: 'video', imageSize: '1920×1080' },
        });
    });
    it('preserves distinct history-audio and library-audio size/title conventions', () => {
        const history = buildHistoryDropNode('h', { ...item, type: 'audio' }, { content: 'audio', mediaType: 'audio', settings: { lyrics: '歌词' } }, point, []);
        const material = buildMaterialDropNode('m', { name: '音乐.mp3', kind: 'audio' } as MaterialLibraryAsset, { content: 'audio', settingsExtras: { _materialLibraryPath: 'music' } }, point);
        expect(history).toMatchObject({ width: 444, height: 250, settings: { lyrics: '歌词', mediaType: 'audio' } });
        expect(material).toMatchObject({ width: 320, height: 200, prompt: '音乐.mp3', settings: { musicTitle: '音乐', _materialLibraryPath: 'music' } });
        expect(defaultCanvasNodeSizeForMediaDrop('audio')).toEqual({ width: 444, height: 250 });
    });
    it('deduplicates names using the latest document, not the pre-IO node array', () => {
        const nodes = [{ id: 'source', nodeName: '源节点' }, { id: 'other', nodeName: '源节点-1' }] as CanvasNode[];
        const node = buildHistoryDropNode('new', { ...item, sourceNodeId: 'source' }, { content: 'image', mediaType: 'image', settings: {} }, point, nodes);
        expect(node.nodeName).toBe('源节点-2'); expect(nodes).toHaveLength(2);
    });
    it('preserves library video defaults and image resolved settings', () => {
        const video = buildMaterialDropNode('v', { name: 'movie.mp4', kind: 'video' } as MaterialLibraryAsset, { content: 'poster', settingsExtras: { mediaType: 'video', _ossRemoteUrl: 'video' } }, point);
        expect(video).toMatchObject({ nodeName: 'movie', width: 320, height: 280, settings: { mediaType: 'video', _ossRemoteUrl: 'video' } });
        const image = buildMaterialDropNode('i', { name: 'a.png', kind: 'image' } as MaterialLibraryAsset, { content: 'thumb', settingsExtras: { imageSize: '1200x800', _blobUrl: 'original' } }, point);
        expect(image.settings).toMatchObject({ imageSize: '1200×800', _blobUrl: 'original' });
    });
    it('keeps pose naming/280px frame and local Skill cache fields', () => {
        const pose = buildPoseDropNode('p', '姿势', { url: 'blob:pose', settingsExtras: { _assetId: 'pose-asset' }, contentAssetId: 'pose-asset' }, point, []);
        expect(pose).toMatchObject({ x: 360, y: 260, width: 280, height: 280, content: 'blob:pose', _contentAssetId: 'pose-asset' });
        const local = buildLocalSkillDropNode('s', { content: 'blob:local', nodeName: '本地图', settings: { _localCacheAssetId: 'local' }, mediaType: 'image' }, point, []);
        expect(local).toMatchObject({ x: 340, y: 260, width: 320, height: 280, nodeName: '本地图', _contentAssetId: 'local' });
        const clip = buildLocalSkillDropNode('v', {
            content: 'blob:video', nodeName: '参考片', mediaType: 'video',
            settings: { _assetId: 'vid', _localSkillSource: 'workspace', _localSkillPath: 'refs/a.mp4' },
        }, point, []);
        expect(clip).toMatchObject({ type: 'video-input', width: 444, height: 250, nodeName: '参考片', _contentAssetId: 'vid' });
        expect(clip.settings).toMatchObject({ mediaType: 'video', _localSkillSource: 'workspace' });
    });
});
