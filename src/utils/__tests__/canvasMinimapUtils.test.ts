import { describe, expect, it } from 'vitest';
import type { CanvasNode, NodeGroup } from '../../types';
import {
    buildNavigatorGalleryEntries,
    getCanvasNodeDisplayLabel,
    getCanvasNodeFilterCategory,
    getCanvasNodeTextPreview,
    getCanvasNodeTypeTag,
    matchNavigatorGalleryEntry,
    matchNavigatorNodeText,
    subsequenceMatch,
} from '../canvasMinimapUtils';

function node(partial: Partial<CanvasNode> & { id: string; type: CanvasNode['type'] }): CanvasNode {
    return {
        x: 0,
        y: 0,
        width: 200,
        height: 150,
        ...partial,
    } as CanvasNode;
}

describe('canvasMinimapUtils navigator', () => {
    it('matches search as a subsequence, not a substring', () => {
        expect(subsequenceMatch('图片生成', '图生')).toBe(true);
        expect(subsequenceMatch('图片生成', '生图')).toBe(false);
        expect(subsequenceMatch('视频生成', '图生')).toBe(false);
        expect(matchNavigatorNodeText(node({ id: 'a', type: 'gen-image', nodeName: '图片生成' }), '图生')).toBe(true);
        expect(matchNavigatorNodeText(node({ id: 'a', type: 'gen-image', nodeName: '图片生成' }), '生图')).toBe(false);
    });

    it('classifies canvas node families into locate chips', () => {
        expect(getCanvasNodeFilterCategory(node({ id: 'i', type: 'gen-image' }))).toBe('image');
        expect(getCanvasNodeFilterCategory(node({ id: 'c', type: 'smart-clip' }))).toBe('video');
        expect(getCanvasNodeFilterCategory(node({ id: 'a', type: 'gen-music' }))).toBe('audio');
        expect(getCanvasNodeFilterCategory(node({ id: 't', type: 'text-node' }))).toBe('text');
        expect(getCanvasNodeFilterCategory(node({ id: 's', type: 'storyboard-node' }))).toBe('text');
        expect(getCanvasNodeFilterCategory(node({ id: 'w', type: 'gen-3d' }))).toBe('world');
        expect(getCanvasNodeFilterCategory(node({ id: 'd', type: 'director-3d' }))).toBe('director');
        expect(getCanvasNodeFilterCategory(node({ id: 'p', type: 'preview', previewType: 'video' }))).toBe('video');
    });

    it('uses short type tags and text preview for unnamed text nodes', () => {
        expect(getCanvasNodeTypeTag(node({ id: 'd', type: 'director-3d' }))).toBe('导演台');
        expect(getCanvasNodeTypeTag(node({ id: 'w', type: 'gen-3d' }))).toBe('3D');
        expect(getCanvasNodeTextPreview(node({ id: 't', type: 'text-node', content: '<p>你好世界</p>' }))).toBe('你好世界');
        expect(getCanvasNodeTextPreview(node({ id: 'i', type: 'gen-image', content: 'https://x/a.png' }))).toBe('');
        expect(getCanvasNodeDisplayLabel(node({ id: 't', type: 'text-node', content: '一段提示词正文' }))).toBe('一段提示词正文');
    });

    it('lets a collapsed stack match any member category or name', () => {
        const image = node({ id: 'i', type: 'gen-image', nodeName: '角色定妆' });
        const video = node({ id: 'v', type: 'gen-video', nodeName: '镜头A' });
        const group: NodeGroup = {
            id: 'g1',
            name: '第一场',
            nodeIds: ['i', 'v'],
            collapsed: true,
            collapsedX: 10,
            collapsedY: 20,
            stackMode: 'card',
            color: '#888',
        } as NodeGroup;
        const [entry] = buildNavigatorGalleryEntries([image, video], [group]);
        expect(entry.kind).toBe('collapsed-group');
        expect(matchNavigatorGalleryEntry(entry, '', 'video')).toBe(true);
        expect(matchNavigatorGalleryEntry(entry, '', 'image')).toBe(true);
        expect(matchNavigatorGalleryEntry(entry, '', 'audio')).toBe(false);
        expect(matchNavigatorGalleryEntry(entry, '镜a', 'all')).toBe(true);
        expect(matchNavigatorGalleryEntry(entry, '定妆', 'all')).toBe(true);
    });
});
