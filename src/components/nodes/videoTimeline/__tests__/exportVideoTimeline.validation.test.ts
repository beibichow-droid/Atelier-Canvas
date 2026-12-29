import { describe, expect, it } from 'vitest';
import { timelineExportFileName, validateTimelineExport, buildNativeExportClips } from '../exportVideoTimeline';
const source = { id: 'video', url: 'D:/source.mp4', fileName: 'source.mp4', duration: 3, width: 1920, height: 1080 };
const clip = { id: 'clip', sourceId: source.id, sourceStart: 0.5, sourceEnd: 2.5 };
describe('timeline export validation', () => {
    it('rejects empty names and produces safe Windows MP4 filenames', () => {
        expect(() => timelineExportFileName(' . ')).toThrow('文件名');
        expect(timelineExportFileName(' CON.mp4 ')).toBe('_CON.mp4');
        expect(timelineExportFileName('成片:/版本?.mp4')).toBe('成片--版本-.mp4');
    });
    it('rejects empty, missing, pending and invalid or out-of-range clips', () => {
        expect(() => validateTimelineExport([], [])).toThrow('添加素材');
        expect(() => validateTimelineExport([clip], [])).toThrow('素材已丢失');
        expect(() => validateTimelineExport([clip], [{ ...source, duration: 0 }])).toThrow('尚未就绪');
        expect(() => validateTimelineExport([{ ...clip, sourceStart: -1 }], [source])).toThrow('裁剪范围');
        expect(() => validateTimelineExport([{ ...clip, sourceEnd: 4 }], [source])).toThrow('超出');
        expect(() => validateTimelineExport([{ ...clip, sourceEnd: Infinity }], [source])).toThrow('裁剪范围');
        expect(validateTimelineExport([clip, clip], [source])).toBe(4);
    });
    it('passes still images explicitly to native rendering and keeps repeated source ordering', () => {
        const image = { ...source, id: 'image', kind: 'image' as const, url: 'D:/picture.png' };
        const clips = [{ ...clip, sourceId: image.id }, clip, { ...clip, sourceId: image.id }];
        expect(buildNativeExportClips(clips, new Map([[source.id, source.url], [image.id, image.url]]), [source, image])).toEqual([
            { input: image.url, kind: 'image', sourceStart: .5, sourceEnd: 2.5 },
            { input: source.url, sourceStart: .5, sourceEnd: 2.5 },
            { input: image.url, kind: 'image', sourceStart: .5, sourceEnd: 2.5 },
        ]);
    });
});
