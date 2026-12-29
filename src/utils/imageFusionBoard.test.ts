import { describe, expect, it } from 'vitest';
import {
    annotationHit, buildFusionPrompt, canDeleteFusionMember, canRunFusion, createFusionBoard, eraseAnnotations,
    placeFusionMember, scaleFusionMember, isFusionDropCandidate, findAnnotationAt, translateAnnotation, annotationBounds, syncFusionBoardFrame, absorbNodeIntoFusionBoard, fusionContentFromNode, toPercentRect, type FusionMember,
} from './imageFusionBoard';
import { resolveCanvasNodeCreationDescriptor } from '../app/canvasNodes/canvasNodeCreationPolicy';
import type { CanvasNode } from '../types';

const member = (patch: Partial<FusionMember> = {}): FusionMember => ({
    id: 'm', name: '猫', content: 'x', x: 100, y: 50, width: 200, height: 100, rotation: 0, flipX: false, flipY: false, ...patch,
});

describe('imageFusionBoard', () => {
    it('renders members as percentages of the board', () => {
        const rect = toPercentRect(member(), { width: 1000, height: 500 });
        expect(rect).toEqual({ left: '10%', top: '10%', width: '20%', height: '20%', transform: 'rotate(0deg)' });
    });

    it('gates fusion on two images, or one image plus marks or a prompt', () => {
        const board = createFusionBoard();
        const arrow = { id: 'a', kind: 'arrow' as const, from: [0, 0] as [number, number], to: [10, 0] as [number, number], color: '#fff', size: 4 };
        expect(canRunFusion({ ...board, members: [] })).toMatchObject({ ok: false });
        expect(canRunFusion({ ...board, members: [member()] })).toMatchObject({ ok: false, reason: '再添加一张图片，或在画板上绘制内容后即可生成融合图' });
        expect(canRunFusion({ ...board, members: [member(), member({ id: 'b', visible: false })] }).ok).toBe(false);
        expect(canRunFusion({ ...board, members: [member(), member({ id: 'b' })] }).ok).toBe(true);
        expect(canRunFusion({ ...board, members: [member()], annotations: [arrow] }).ok).toBe(true);
        expect(canRunFusion({ ...board, members: [member()], prompt: '换成夜景' }).ok).toBe(true);
        expect(canRunFusion({ ...board, members: [member()], prompt: '   ' }).ok).toBe(false);
        expect(canRunFusion({ ...board, mode: 'merge', members: [member()] }).ok).toBe(true);
        expect(canRunFusion({ ...board, mode: 'merge', members: [member()] }, { busy: true }).ok).toBe(false);
    });

    it('keeps at least one layer', () => {
        expect(canDeleteFusionMember(1)).toBe(false);
        expect(canDeleteFusionMember(2)).toBe(true);
    });

    it('follows the native node frame at the same pixel density', () => {
        const board = { ...createFusionBoard(), members: [member()] };
        const first = syncFusionBoardFrame(board, { x: 0, y: 0, width: 623, height: 368.5 })!;
        expect(first.height).toBeCloseTo(737);
        expect(syncFusionBoardFrame(first, { x: 0, y: 0, width: 623, height: 368.5 })).toBeNull();
        // 拖动节点：成员不动
        expect(syncFusionBoardFrame(first, { x: 50, y: 20, width: 623, height: 368.5 })!.members[0].x).toBe(100);
        // 拖左边 20px（画板单位 40）：成员反向平移，屏幕上原地不动
        const left = syncFusionBoardFrame(first, { x: 20, y: 0, width: 603, height: 368.5 })!;
        expect(left.width).toBeCloseTo(1206);
        expect(left.members[0].x).toBeCloseTo(60);
    });

    it('absorbs a dropped image node into the board under the pointer', () => {
        const owner = { id: 'board', type: 'input-image', x: 0, y: 0, width: 623, height: 368.5, content: '',
            settings: { imageFusionBoard: createFusionBoard() } } as unknown as CanvasNode;
        const image = { id: 'img', type: 'input-image', nodeName: '猫', x: 200, y: 130, width: 200, height: 100,
            content: 'blob:x', settings: { _localCacheAssetId: 'a1', imageSize: '400×200' } } as unknown as CanvasNode;
        const result = absorbNodeIntoFusionBoard([owner, image], 'img', { x: 300, y: 180 }, 'm1')!;
        expect(result.nodes.map(node => node.id)).toEqual(['board']);
        expect(result.member).toMatchObject({ name: '猫', content: 'local-asset://a1', width: 400, height: 200, x: 400, y: 260 });
        expect(absorbNodeIntoFusionBoard([owner, image], 'img', { x: 2000, y: 2000 }, 'm1')).toBeNull();
        expect(absorbNodeIntoFusionBoard([owner, owner], 'board', { x: 10, y: 10 }, 'm1')).toBeNull();
        expect(fusionContentFromNode({ ...image, settings: { _ossRemoteUrl: 'https://cdn/x.png' } } as CanvasNode)).toBe('https://cdn/x.png');
    });

    it('accepts generated and preview image nodes, using the injected output resolver', () => {
        const owner = { id: 'board', type: 'input-image', x: 0, y: 0, width: 623, height: 368.5, content: '',
            settings: { imageFusionBoard: createFusionBoard() } } as unknown as CanvasNode;
        const gen = { id: 'gen', type: 'gen-image', nodeName: '图片_24', x: 900, y: 0, width: 300, height: 169,
            content: '', settings: { previewActualSize: '1672 × 941' } } as unknown as CanvasNode;
        expect(isFusionDropCandidate(gen)).toBe(true);
        expect(isFusionDropCandidate({ ...gen, type: 'gen-video' } as CanvasNode)).toBe(false);
        expect(isFusionDropCandidate({ ...gen, type: 'preview', previewType: 'video' } as CanvasNode)).toBe(false);
        expect(absorbNodeIntoFusionBoard([owner, gen], 'gen', { x: 300, y: 180 }, 'm', () => '')).toBeNull();
        const result = absorbNodeIntoFusionBoard([owner, gen], 'gen', { x: 300, y: 180 }, 'm', () => 'local-asset://out')!;
        expect(result.member.content).toBe('local-asset://out');
        expect(result.member.width / result.member.height).toBeCloseTo(1672 / 941);
    });

    it('scales a member from its corner keeping the opposite corner fixed', () => {
        const next = scaleFusionMember(member(), 'se', 200, 100);
        expect(next.width).toBeCloseTo(400);
        expect(next.height).toBeCloseTo(200);
        expect(next.x).toBeCloseTo(100);
        expect(next.y).toBeCloseTo(50);
    });

    it('places new images inside the board', () => {
        const box = placeFusionMember({ width: 1246, height: 737 }, 4000, 2000, 0);
        expect(box.width).toBeLessThanOrEqual(1246 * 0.6 + 1e-6);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(737);
    });

    it('erases whole annotations under the eraser', () => {
        const arrow = { id: 'a', kind: 'arrow' as const, from: [0, 0] as [number, number], to: [100, 0] as [number, number], color: '#fff', size: 4 };
        expect(annotationHit(arrow, [50, 3], 2)).toBe(true);
        expect(eraseAnnotations([arrow], [50, 40], 2)).toHaveLength(1);
        expect(eraseAnnotations([arrow], [50, 1], 2)).toHaveLength(0);
    });

    it('picks and moves the top annotation under the move tool', () => {
        const arrow = { id: 'a', kind: 'arrow' as const, from: [0, 0] as [number, number], to: [100, 0] as [number, number], color: '#fff', size: 4 };
        const text = { id: 't', kind: 'text' as const, at: [40, -10] as [number, number], text: '改成猪', color: '#f00', size: 20 };
        expect(findAnnotationAt([arrow, text], [50, 0], 2)?.id).toBe('t');
        expect(findAnnotationAt([arrow, text], [5, 0], 2)?.id).toBe('a');
        expect(findAnnotationAt([arrow, text], [300, 300], 2)).toBeUndefined();
        expect(annotationBounds(text).width).toBe(60);
        expect(translateAnnotation(arrow, 10, 5)).toMatchObject({ from: [10, 5], to: [110, 5] });
        expect(translateAnnotation(text, 10, 5)).toMatchObject({ at: [50, -5] });
    });

    it('describes the composite and references in the prompt', () => {
        const prompt = buildFusionPrompt('夜晚月光', [{ name: '黑猫' }, { name: '白猫' }], true);
        expect(prompt).toContain('@1 是画板构图');
        expect(prompt).toContain('@2 黑猫、@3 白猫 是各素材的原图');
        expect(prompt).toContain('不要出现这些标注');
        expect(prompt).toContain('用户要求：夜晚月光');
    });

    it('creates the board as an input-image node with its own size', () => {
        const descriptor = resolveCanvasNodeCreationDescriptor('image-fusion', () => ({}));
        expect(descriptor.createType).toBe('input-image');
        expect(descriptor.name).toBe('图层编辑');
        expect(descriptor.size).toEqual({ width: 623, height: 368.5 });
        expect(descriptor.defaultSettings.imageFusionBoard).toMatchObject({ width: 1246, height: 737, members: [], mode: 'fusion' });
    });
});
