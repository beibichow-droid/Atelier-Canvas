import { describe, expect, it } from 'vitest';
import {
    collectConnectableReferenceLinks,
    collectNumberedCanvasReferenceLinks,
    parseProductSequenceNumber,
    parsePromptReferenceIndexes,
    pickAutoConnectReferenceLinks,
} from '../canvasAgentReferenceAutoConnect';

describe('canvasAgentReferenceAutoConnect', () => {
    it('reads numbered canvas references in attachment order', () => {
        expect(collectNumberedCanvasReferenceLinks([
            { id: 'r4', type: 'input-image', nodeName: '参考图4-冰羽法' },
            { id: 'skip', type: 'gen-image', nodeName: '参考图2-不是参考' },
            { id: 'r2', type: 'input-image', nodeName: '参考图2-熔岩龙' },
            { id: 'r1', type: 'input-image', nodeName: '参考图1-浴室怪' },
            { id: 'r3', type: 'input-image', nodeName: '参考图3-火岩幼兽' },
        ]).map((item) => item.nodeId)).toEqual(['r1', 'r2', 'r3', 'r4']);
    });

    it('falls back to numbered canvas refs when the model never resolved planned node ids', () => {
        const numbered = collectNumberedCanvasReferenceLinks([
            { id: 'r1', type: 'input-image', nodeName: '参考图1-浴室怪' },
            { id: 'r2', type: 'input-image', nodeName: '参考图2-熔岩龙' },
        ]);
        expect(collectConnectableReferenceLinks({
            plannedLinks: [],
            numberedLinks: numbered,
            fallbackLinks: [{ nodeId: 'best', role: 'primary' }],
        })).toEqual(numbered);
    });

    it('pairs 海报1 with 图1+图2 even before the other posters exist', () => {
        const connectable = [
            { nodeId: 'style', role: 'primary' as const },
            { nodeId: 'ufo', role: 'primary' as const },
            { nodeId: 'horse', role: 'primary' as const },
            { nodeId: 'scorpion', role: 'primary' as const },
        ];
        expect(pickAutoConnectReferenceLinks({
            targetNodeId: 'poster-1',
            targetNodeName: '海报1-磁力飞碟',
            createdGenNodeIds: ['poster-1'],
            connectable,
        })).toEqual([
            { nodeId: 'style', role: 'primary' },
            { nodeId: 'ufo', role: 'primary' },
        ]);
    });

    it('ignores extra 图N mentions in a long prompt and keeps the style+subject pair', () => {
        expect(pickAutoConnectReferenceLinks({
            targetNodeId: 'poster-1',
            targetNodeName: '海报1-磁力飞碟',
            targetPrompt: '参考图1的风格给图2做海报，不要混入图3图4的角色',
            createdGenNodeIds: ['poster-1'],
            connectable: [
                { nodeId: 'style', role: 'primary' },
                { nodeId: 'ufo', role: 'primary' },
                { nodeId: 'horse', role: 'primary' },
                { nodeId: 'scorpion', role: 'primary' },
            ],
        })).toEqual([
            { nodeId: 'style', role: 'primary' },
            { nodeId: 'ufo', role: 'primary' },
        ]);
    });

    it('pairs 成品N with style + subject when there is one extra style reference', () => {
        const connectable = [
            { nodeId: 'style', role: 'primary' as const },
            { nodeId: 'dragon', role: 'primary' as const },
            { nodeId: 'rock', role: 'primary' as const },
            { nodeId: 'bird', role: 'primary' as const },
        ];
        const createdGenNodeIds = ['poster-1', 'poster-2', 'poster-3'];
        expect(pickAutoConnectReferenceLinks({
            targetNodeId: 'poster-3',
            targetNodeName: '成品3-冰羽法师海报',
            createdGenNodeIds,
            connectable,
        })).toEqual([
            { nodeId: 'style', role: 'primary' },
            { nodeId: 'bird', role: 'primary' },
        ]);
        expect(pickAutoConnectReferenceLinks({
            targetNodeId: 'poster-1',
            targetNodeName: '成品1-熔岩魔龙海报',
            createdGenNodeIds,
            connectable,
        })).toEqual([
            { nodeId: 'style', role: 'primary' },
            { nodeId: 'dragon', role: 'primary' },
        ]);
    });

    it('uses prompt @N / 图N mentions before node-name pairing', () => {
        expect(parsePromptReferenceIndexes('以图1画风给图四做一张独立卡牌 @4')).toEqual([1, 4]);
        expect(parseProductSequenceNumber('成品3-冰羽法师海报')).toBe(3);
        expect(pickAutoConnectReferenceLinks({
            targetNodeId: 'poster-3',
            targetNodeName: '成品3-冰羽法师海报',
            targetPrompt: '参考图1的风格，单独给图4设计一张独立二维卡牌',
            createdGenNodeIds: ['poster-1', 'poster-2', 'poster-3'],
            connectable: [
                { nodeId: 'style', role: 'primary' },
                { nodeId: 'dragon', role: 'primary' },
                { nodeId: 'rock', role: 'primary' },
                { nodeId: 'bird', role: 'primary' },
            ],
        })).toEqual([
            { nodeId: 'style', role: 'primary' },
            { nodeId: 'bird', role: 'primary' },
        ]);
    });
});
