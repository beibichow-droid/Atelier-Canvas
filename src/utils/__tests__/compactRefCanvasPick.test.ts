import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    getCanvasReferencePickSourceKind,
    isValidCanvasReferencePickSource,
} from '../compactRefCanvasPick';

const node = (
    id: string,
    type: CanvasNode['type'],
    content = '',
    settings: CanvasNode['settings'] = {},
): CanvasNode =>
    ({ id, type, content, settings, x: 0, y: 0, width: 100, height: 100 }) as CanvasNode;

describe('qiaodomayi-style canvas reference picking', () => {
    it('classifies available canvas outputs', () => {
        expect(getCanvasReferencePickSourceKind(node('text', 'text-node'))).toBe('text');
        expect(getCanvasReferencePickSourceKind(node('image', 'input-image', 'data:image/png;base64,a'))).toBe('image');
        expect(getCanvasReferencePickSourceKind(node('video', 'video-input', 'https://cdn.test/a.mp4'))).toBe('video');
        expect(getCanvasReferencePickSourceKind(node('audio', 'gen-music', '', { audioUrl: 'blob:music' }))).toBe('audio');
        expect(getCanvasReferencePickSourceKind(node('empty', 'input-image'))).toBeNull();
    });

    it('allows only references the target prompt panel can consume', () => {
        const image = node('image', 'input-image', 'data:image/png;base64,a');
        const video = node('video', 'video-input', 'https://cdn.test/a.mp4');
        const audio = node('audio', 'gen-music', '', { audioUrl: 'blob:music' });
        const text = node('text', 'text-node');

        expect(isValidCanvasReferencePickSource(image, node('draw', 'gen-image'))).toBe(true);
        expect(isValidCanvasReferencePickSource(text, node('draw', 'gen-image'))).toBe(true);
        expect(isValidCanvasReferencePickSource(video, node('draw', 'gen-image'))).toBe(false);
        expect(isValidCanvasReferencePickSource(audio, node('movie', 'gen-video'))).toBe(true);
        expect(isValidCanvasReferencePickSource(audio, node('music', 'gen-music'))).toBe(true);
        expect(isValidCanvasReferencePickSource(image, node('music', 'gen-music'))).toBe(false);
        expect(isValidCanvasReferencePickSource(text, node('speech', 'gen-speech'))).toBe(true);
        expect(isValidCanvasReferencePickSource(image, node('speech', 'gen-speech'))).toBe(false);
        expect(isValidCanvasReferencePickSource(image, node('edit', 'input-image', 'data:image/png;base64,b'))).toBe(true);
        expect(isValidCanvasReferencePickSource(text, node('edit', 'input-image', 'data:image/png;base64,b'))).toBe(false);
        expect(isValidCanvasReferencePickSource(image, node('d3', 'gen-3d'))).toBe(true);
        expect(isValidCanvasReferencePickSource(text, node('d3', 'gen-3d'))).toBe(true);
        expect(isValidCanvasReferencePickSource(video, node('d3', 'gen-3d'))).toBe(false);
        expect(isValidCanvasReferencePickSource(audio, node('d3', 'gen-3d'))).toBe(false);
    });

    it('never offers the target node as its own source', () => {
        const target = node('same', 'text-node');
        expect(isValidCanvasReferencePickSource(target, target)).toBe(false);
    });

    it('blocks a source already connected on the same port', () => {
        const image = node('image', 'input-image', 'data:image/png;base64,a');
        const draw = node('draw', 'gen-image');

        expect(
            isValidCanvasReferencePickSource(image, draw, {
                connections: [{ from: 'image', to: 'draw' }],
            }),
        ).toBe(false);
        expect(
            isValidCanvasReferencePickSource(image, draw, {
                connections: [{ from: 'other', to: 'draw' }],
            }),
        ).toBe(true);
        expect(
            isValidCanvasReferencePickSource(image, draw, {
                connections: [{ from: 'image', to: 'draw', inputType: 'oref' }],
                inputType: 'default',
            }),
        ).toBe(true);
        expect(
            isValidCanvasReferencePickSource(image, draw, {
                connections: [{ from: 'image', to: 'draw', inputType: 'oref' }],
                inputType: 'oref',
            }),
        ).toBe(false);
    });

    it('allows the same text node to connect to another downstream gen node', () => {
        const text = node('text', 'text-node');
        const draw1 = node('draw-1', 'gen-image');
        const draw2 = node('draw-2', 'gen-image');
        const movie = node('movie', 'gen-video');

        expect(
            isValidCanvasReferencePickSource(text, draw2, {
                connections: [{ from: 'text', to: 'draw-1' }],
            }),
        ).toBe(true);
        expect(
            isValidCanvasReferencePickSource(text, movie, {
                connections: [{ from: 'text', to: 'draw-1' }],
            }),
        ).toBe(true);
        expect(
            isValidCanvasReferencePickSource(text, draw1, {
                connections: [{ from: 'text', to: 'draw-1' }],
            }),
        ).toBe(false);
    });
});
