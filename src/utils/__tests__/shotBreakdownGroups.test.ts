import { describe, expect, it } from 'vitest';
import {
    clusterStoryboardShots,
    formatCameraClipName,
    formatMusicNodeName,
    formatStoryboardCardName,
    pickClosestKeyframeUrl,
    planShotBreakdownCanvas,
} from '../shotBreakdownGroups';
import type { ShotBreakdownResult, ShotBreakdownStoryboardItem } from '../shotBreakdown';

function shot(partial: Partial<ShotBreakdownStoryboardItem> & Pick<ShotBreakdownStoryboardItem, 'shotNo'>): ShotBreakdownStoryboardItem {
    return {
        shotTime: { startSec: 0, endSec: 2, tcStart: '00:00:00.000', tcEnd: '00:00:02.000' },
        keyframeAtSec: 1,
        scene: '',
        content: '',
        shotSize: '',
        camera: '',
        lighting: '',
        artStyle: '',
        transition: '',
        promptZh: '',
        promptEn: '',
        ...partial,
    };
}

describe('shotBreakdownGroups', () => {
    it('clusters consecutive shots with the same scene', () => {
        const clusters = clusterStoryboardShots([
            shot({ shotNo: 1, scene: '人物登场', content: '走入' }),
            shot({ shotNo: 2, scene: '人物登场', content: '递袋' }),
            shot({ shotNo: 3, scene: '产品展示', content: '项链特写' }),
            shot({ shotNo: 4, scene: '产品展示', content: '耳饰特写' }),
            shot({ shotNo: 5, scene: '产品展示', content: '飞吻' }),
        ]);
        expect(clusters).toHaveLength(2);
        expect(clusters[0].name).toContain('分镜组01');
        expect(clusters[0].name).toContain('人物登场');
        expect(clusters[0].shots.map((s) => s.shotNo)).toEqual([1, 2]);
        expect(clusters[1].name).toContain('分镜组02');
        expect(clusters[1].shots).toHaveLength(3);
    });

    it('splits a single vague scene into 人物登场 vs 产品特写/飞吻收尾 beats', () => {
        const clusters = clusterStoryboardShots([
            shot({ shotNo: 1, scene: '纯白背景棚拍', content: '模特走入画面', shotSize: '全景' }),
            shot({ shotNo: 2, scene: '纯白背景棚拍', content: '模特递出手提袋', shotSize: '中近景' }),
            shot({ shotNo: 3, scene: '纯白背景棚拍', content: '项链特写', shotSize: '特写' }),
            shot({ shotNo: 4, scene: '纯白背景棚拍', content: '耳饰特写', shotSize: '特写' }),
            shot({ shotNo: 5, scene: '纯白背景棚拍', content: '飞吻收尾', shotSize: '中景' }),
        ]);
        expect(clusters).toHaveLength(2);
        expect(clusters[0].shots.map((s) => s.shotNo)).toEqual([1, 2]);
        expect(clusters[1].shots.map((s) => s.shotNo)).toEqual([3, 4, 5]);
    });

    it('packs many unique-scene singles into groups of three', () => {
        const clusters = clusterStoryboardShots([
            shot({ shotNo: 1, scene: 'A' }),
            shot({ shotNo: 2, scene: 'B' }),
            shot({ shotNo: 3, scene: 'C' }),
            shot({ shotNo: 4, scene: 'D' }),
        ]);
        expect(clusters).toHaveLength(2);
        expect(clusters[0].shots).toHaveLength(3);
        expect(clusters[1].shots).toHaveLength(1);
    });

    it('formats card names like qiaodomayi S/M/BGM labels and preserves full descriptive text', () => {
        expect(formatStoryboardCardName(shot({
            shotNo: 1,
            shotSize: '全景',
            camera: '固定正面',
            content: '人物走入画面',
        }))).toMatch(/^S01｜全景-固定正面/);
        expect(formatStoryboardCardName(shot({
            shotNo: 3,
            shotSize: '近景',
            camera: '平视',
            content: '模特走近镜头，抬手向镜头递出白色手提袋',
        }))).toBe('S03｜近景-平视 | 模特走近镜头，抬手向镜头递出白色手提袋');
        expect(formatCameraClipName({ shotNo: 2, durationSec: 6, cameraMove: '缓慢前推' })).toBe('M02｜6s·缓慢前推');
        expect(formatMusicNodeName(11)).toBe('BGM01｜11s-全段背景音');
    });

    it('picks the closest keyframe url', () => {
        expect(pickClosestKeyframeUrl([
            { url: 'a', time: 0.2 },
            { url: 'b', time: 3.1 },
            { url: 'c', time: 8 },
        ], 2.8)).toBe('b');
        expect(pickClosestKeyframeUrl([], 1)).toBe('');
    });

    it('plans storyboard / camera / music groups from analysis result', () => {
        const result: ShotBreakdownResult = {
            meta: {
                videoName: 'demo.mp4',
                durationSec: 11,
                fps: 24,
                dimsUsed: { storyboard: true, cameraMoves: true, musicRef: true },
                engine: 'vlm',
                createdAt: '2026-01-01T00:00:00.000Z',
            },
            storyboard: [
                shot({ shotNo: 1, scene: '登场', content: '走入', shotTime: { startSec: 0, endSec: 5, tcStart: '', tcEnd: '' } }),
                shot({ shotNo: 2, scene: '登场', content: '递袋', shotTime: { startSec: 5, endSec: 11, tcStart: '', tcEnd: '' } }),
            ],
            cameraMoves: [{
                shotNo: 1,
                shotTime: { startSec: 0, endSec: 5, tcStart: '', tcEnd: '' },
                cameraMove: '固定',
                moveSpeed: 'slow',
                subjectAction: '走入',
                intention: '',
            }],
            musicRef: {
                overall: { mood: '轻快', bpmHint: '100', genre: '流行', instruments: ['吉他'] },
                segments: [],
                sfx: [],
            },
        };
        const plan = planShotBreakdownCanvas(result);
        expect(plan.clusters).toHaveLength(1);
        expect(plan.cameraClips).toHaveLength(1);
        expect(plan.music?.groupName).toBe('音乐｜BGM参考·全段');
        expect(plan.music?.name).toContain('BGM01');
    });

    it('forwards isLastShot when choosing the final camera clip keyframe', () => {
        const result: ShotBreakdownResult = {
            meta: {
                videoName: 'demo.mp4',
                durationSec: 10,
                fps: 24,
                dimsUsed: { storyboard: false, cameraMoves: true, musicRef: false },
                engine: 'vlm',
                createdAt: '2026-01-01T00:00:00.000Z',
            },
            storyboard: [],
            cameraMoves: [
                {
                    shotNo: 1,
                    shotTime: { startSec: 6, endSec: 10, tcStart: '', tcEnd: '' },
                    cameraMove: '缓慢推近',
                    moveSpeed: 'slow',
                    subjectAction: '收尾动作',
                    intention: '结束',
                },
            ],
            musicRef: null,
        };
        const plan = planShotBreakdownCanvas(result);
        expect(plan.cameraClips[0].keyframeAtSec).toBeGreaterThan(9);
    });
});
