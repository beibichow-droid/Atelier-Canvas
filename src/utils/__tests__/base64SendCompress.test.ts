import { describe, expect, it } from 'vitest';
import { BASE64_SEND_MAX_EDGE, base64SendCandidateEdges } from '../image';

describe('base64SendCandidateEdges', () => {
    it('starts at the 1K cap, then only smaller edges', () => {
        expect(base64SendCandidateEdges(4000, BASE64_SEND_MAX_EDGE)).toEqual([1024, 768, 512, 384]);
    });

    it('keeps the original long edge when it is already under 1K', () => {
        expect(base64SendCandidateEdges(800, BASE64_SEND_MAX_EDGE)).toEqual([800, 768, 512, 384]);
    });
});
