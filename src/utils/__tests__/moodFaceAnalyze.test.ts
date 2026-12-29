import { describe, expect, it } from 'vitest';
import {
    extractMoodAnalyzeContent,
    mergeAnalyzedMoodFaces,
    moodFacesFromAnalyze,
    parseMoodAnalyzeResult,
} from '../moodFaceAnalyze';

describe('moodFaceAnalyze', () => {
    it('parses relative face boxes and snaps known emotions', () => {
        const parsed = parseMoodAnalyzeResult(`
            这是结果
            {"faces":[{"name":"角色1","bbox":{"x":0.2,"y":0.1,"w":0.25,"h":0.3},"emotion":"淡然自若"}]}
        `);
        expect(parsed).toEqual([
            {
                name: '角色1',
                bbox: { x: 0.2, y: 0.1, w: 0.25, h: 0.3 },
                emotion: '淡然自若',
            },
        ]);
        const faces = moodFacesFromAnalyze(parsed, 1000, 800);
        expect(faces[0]?.presetName).toBe('淡然自若');
        expect(faces[0]?.bbox).toEqual({ x: 200, y: 80, w: 250, h: 240 });
    });

    it('keeps an existing pad when analysis only updates boxes', () => {
        const analyzed = moodFacesFromAnalyze(
            [{ name: '角色1', bbox: { x: 0.2, y: 0.1, w: 0.25, h: 0.3 }, emotion: '淡然自若' }],
            1000,
            800,
        );
        const merged = mergeAnalyzedMoodFaces(
            [{ id: 'mood-face-1', name: '角色1', x: 0.9, y: 1, presetName: '疏离冷淡' }],
            analyzed,
        );
        expect(merged[0]).toMatchObject({
            id: 'mood-face-1',
            x: 0.9,
            y: 1,
            presetName: '疏离冷淡',
            bbox: { x: 200, y: 80, w: 250, h: 240 },
        });
    });

    it('drops tiny boxes and empty payloads', () => {
        expect(parseMoodAnalyzeResult('{"faces":[{"bbox":{"x":0.1,"y":0.1,"w":0.01,"h":0.01}}]}')).toEqual([]);
        expect(parseMoodAnalyzeResult('没有人脸')).toEqual([]);
    });

    it('reads chat completions text from string or part arrays', () => {
        expect(extractMoodAnalyzeContent({ choices: [{ message: { content: '{"faces":[]}' } }] })).toBe(
            '{"faces":[]}',
        );
        expect(
            extractMoodAnalyzeContent({
                choices: [{ message: { content: [{ type: 'text', text: '{"faces":[]}' }] } }],
            }),
        ).toBe('{"faces":[]}');
        expect(
            extractMoodAnalyzeContent(
                { candidates: [{ content: { parts: [{ text: '{"faces":[]}' }] } }] },
                'gemini-official',
            ),
        ).toBe('{"faces":[]}');
    });
});
