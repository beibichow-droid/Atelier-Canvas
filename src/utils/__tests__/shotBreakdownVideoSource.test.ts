import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    findShotBreakdownVideoSource,
    isShotBreakdownVideoSourceNode,
    looksLikeCanvasVideoUrl,
    resolveShotBreakdownVideoUrl,
} from '../shotBreakdownVideoSource';

function node(partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>): CanvasNode {
    return {
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        ...partial,
    };
}

describe('shotBreakdownVideoSource', () => {
    it('treats upload Video (mediaType) and gen-video as sources even without .mp4', () => {
        expect(looksLikeCanvasVideoUrl('https://cdn.example.com/videos/abc')).toBe(true);
        expect(isShotBreakdownVideoSourceNode(node({
            id: 'u1',
            type: 'input-image',
            content: 'https://cdn.example.com/videos/abc',
            settings: { mediaType: 'video' },
        }))).toBe(true);
        expect(isShotBreakdownVideoSourceNode(node({
            id: 'g1',
            type: 'gen-video',
        }))).toBe(true);
        expect(isShotBreakdownVideoSourceNode(node({
            id: 'p1',
            type: 'input-image',
            content: 'https://cdn.example.com/images/abc.jpg',
            settings: { mediaType: 'image' },
        }))).toBe(false);
    });

    it('finds the connected video node for shot-breakdown', () => {
        const source = node({
            id: 'video',
            type: 'gen-video',
            content: 'https://cdn.example.com/videos/clip',
        });
        const found = findShotBreakdownVideoSource(
            'break',
            [{ from: 'video', to: 'break' }],
            new Map([['video', source]]),
        );
        expect(found?.id).toBe('video');
    });

    it('prefers a connected video source with URL over an empty video-input node', () => {
        const empty = node({ id: 'empty-v', type: 'video-input', content: '' });
        const ready = node({
            id: 'ready-v',
            type: 'input-image',
            content: 'https://cdn.example.com/videos/ready.mp4',
            settings: { mediaType: 'video' },
        });
        const found = findShotBreakdownVideoSource(
            'break',
            [
                { from: 'empty-v', to: 'break' },
                { from: 'ready-v', to: 'break' },
            ],
            new Map([
                ['empty-v', empty],
                ['ready-v', ready],
            ]),
        );
        expect(found?.id).toBe('ready-v');
    });

    it('resolves upstream input-image video URL behind an empty video-input node', () => {
        const upload = node({
            id: 'upload',
            type: 'input-image',
            content: 'https://cdn.example.com/videos/upstream.mp4',
            settings: { mediaType: 'video' },
        });
        const videoInput = node({ id: 'vi', type: 'video-input', content: '' });
        const url = resolveShotBreakdownVideoUrl(
            videoInput,
            [{ from: 'upload', to: 'vi' }],
            new Map([
                ['upload', upload],
                ['vi', videoInput],
            ]),
        );
        expect(url).toBe('https://cdn.example.com/videos/upstream.mp4');
    });
});
