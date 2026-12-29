import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { resolveRefImagesFromUpstreamOss } from '../genNodeOutputUrl';

const first = 'blob:http://localhost/first-final';
const second = 'blob:http://localhost/second-final';
const secondOriginal = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/second.png';
const nodes = [
    { id: 'first', type: 'gen-image', content: first, settings: {} },
    { id: 'second', type: 'gen-image', content: second, settings: { generatedImages: [{ thumbUrl: second, fullUrl: secondOriginal }] } },
] as CanvasNode[];
const edges = nodes.map(n => ({ id: n.id, from: n.id, to: 'video' })) as Connection[];

describe('OSS reference identity and order', () => {
    it('does not shift the second original into a first reference with no OSS original', () => {
        expect(resolveRefImagesFromUpstreamOss([first, second], 'video', nodes, edges)).toEqual([first, secondOriginal]);
    });
    it('follows the reference image when the user changes the strip order', () => {
        expect(resolveRefImagesFromUpstreamOss([second, first], 'video', nodes, edges)).toEqual([secondOriginal, first]);
    });
    it('never replaces an unmatched reference with the first available upstream original', () => {
        expect(resolveRefImagesFromUpstreamOss(['blob:http://localhost/manual-final'], 'video', nodes, edges)).toEqual(['blob:http://localhost/manual-final']);
    });
});
