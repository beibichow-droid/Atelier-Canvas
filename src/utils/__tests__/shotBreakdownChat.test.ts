import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { parseShotBreakdownResult } from '../shotBreakdown';
import {
    buildShotBreakdownComposerChip,
    collectShotBreakdownNodesFromSelection,
    composeShotBreakdownIntoChatMessage,
    displayShotBreakdownUserMessage,
    expandShotBreakdownMarqueeSelection,
    isShotBreakdownChatChip,
    SHOT_BREAKDOWN_CHAT_CHIP,
} from '../shotBreakdownChat';

function node(partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>): CanvasNode {
    return { x: 0, y: 0, width: 120, height: 80, ...partial } as CanvasNode;
}

function sampleResult() {
    return parseShotBreakdownResult(
        JSON.stringify({
            storyboard: [{ scene: '室内', content: '驻足', promptZh: '暖光中景' }],
            cameraMoves: [{ cameraMove: '前推', subjectAction: '走近' }],
            musicRef: { overall: { mood: '时尚', genre: '电子' } },
        }),
        {
            videoName: 'demo.mp4',
            durationSec: 11,
            dims: { storyboard: true, cameraMoves: true, musicRef: true },
            model: 'gemini-3-pro',
        },
    );
}

describe('shotBreakdownChat', () => {
    it('collects the 拉片 source from output cards and the node itself', () => {
        const source = node({
            id: 'sb1',
            type: 'shot-breakdown',
            settings: { shotBreakdownResult: sampleResult() },
        });
        const still = node({
            id: 's1',
            type: 'input-image',
            settings: { shotBreakdownSourceNodeId: 'sb1', shotBreakdownRole: 'storyboard' },
        });
        const music = node({
            id: 'm1',
            type: 'input-image',
            settings: { shotBreakdownSourceNodeId: 'sb1', shotBreakdownRole: 'music', mediaType: 'audio' },
        });
        expect(collectShotBreakdownNodesFromSelection(['s1', 'm1'], [source, still, music]).map((n) => n.id)).toEqual([
            'sb1',
        ]);
        expect(collectShotBreakdownNodesFromSelection(['sb1'], [source, still]).map((n) => n.id)).toEqual(['sb1']);
    });

    it('builds a 逐帧拉片 composer chip from markdown metadata', () => {
        const source = node({
            id: 'sb1',
            type: 'shot-breakdown',
            settings: { shotBreakdownResult: sampleResult() },
        });
        const chip = buildShotBreakdownComposerChip(source);
        expect(chip?._chipKind).toBe(SHOT_BREAKDOWN_CHAT_CHIP);
        expect(chip?.displayName).toBe('逐帧拉片');
        expect(chip?.content).toContain('暖光中景');
        expect(chip?.content).toContain('## 音乐');
        expect(isShotBreakdownChatChip(chip)).toBe(true);
        expect(buildShotBreakdownComposerChip(node({ id: 'empty', type: 'shot-breakdown' }))).toBeNull();
    });

    it('injects 拉片 metadata into the chat API text and keeps the user question', () => {
        const composed = composeShotBreakdownIntoChatMessage('按这个复刻一组分镜', [
            { _chipKind: SHOT_BREAKDOWN_CHAT_CHIP, content: '## 分镜\n镜头1' },
        ]);
        expect(composed).toContain('【逐帧拉片】');
        expect(composed).toContain('分镜组');
        expect(composed).toContain('镜头1');
        expect(composed).toContain('【用户】');
        expect(composed).toContain('按这个复刻一组分镜');
        expect(composeShotBreakdownIntoChatMessage('hello', [])).toBe('hello');
        expect(displayShotBreakdownUserMessage(composed)).toBe('按这个复刻一组分镜');
        expect(
            displayShotBreakdownUserMessage(
                '根据这个拉片写提示词\n\n【逐帧拉片】框选带入的拉片元数据（分镜组 / 运镜动态 / 音乐参考）。\n请结合对话里的关键帧',
            ),
        ).toBe('根据这个拉片写提示词');
        expect(displayShotBreakdownUserMessage('普通提问，不含拉片包装')).toBe('普通提问，不含拉片包装');
    });

    it('expands a 拉片 group to all members and the source node', () => {
        const source = node({ id: 'sb1', type: 'shot-breakdown', x: 0, y: 0, width: 80, height: 80 });
        const a = node({
            id: 's1',
            type: 'input-image',
            x: 200,
            y: 40,
            settings: { shotBreakdownSourceNodeId: 'sb1' },
        });
        const b = node({
            id: 's2',
            type: 'input-image',
            x: 340,
            y: 40,
            settings: { shotBreakdownSourceNodeId: 'sb1' },
        });
        const groups = [
            {
                id: 'g1',
                name: '分镜组01｜室内',
                color: '#888',
                nodeIds: ['s1', 's2'],
                createdAt: 1,
                updatedAt: 1,
            },
        ];
        const expanded = expandShotBreakdownMarqueeSelection(
            new Set(['s1']),
            [source, a, b],
            groups,
        );
        expect([...expanded].sort()).toEqual(['s1', 's2', 'sb1']);
    });
});
