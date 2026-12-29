import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { ensureGroupMinSize, generateGroupName, isNodeInsideGroupFrame } from '../groupHelpers';
import { isGroupRunnableNodeType, planGroupRun, runNodeSequence } from '../groupRunScope';

const node = (id: string, type: CanvasNode['type'], x = 0, y = 0): CanvasNode => ({
    id,
    type,
    x,
    y,
    width: 100,
    height: 80,
});

describe('group run scope', () => {
    it('queues image, video, text and agent nodes', () => {
        expect(isGroupRunnableNodeType('gen-image')).toBe(true);
        expect(isGroupRunnableNodeType('gen-video')).toBe(true);
        expect(isGroupRunnableNodeType('text-node')).toBe(true);
        expect(isGroupRunnableNodeType('custom-agent')).toBe(true);
        expect(isGroupRunnableNodeType('gen-music')).toBe(false);
        const plan = planGroupRun(
            ['img', 'txt', 'agent', 'music', 'vid'],
            [
                node('img', 'gen-image'),
                node('txt', 'text-node'),
                node('agent', 'custom-agent'),
                node('music', 'gen-music'),
                node('vid', 'gen-video'),
            ],
            [],
        );
        expect(plan.items).toEqual(['img', 'txt', 'agent', 'vid']);
        expect(plan.skipped).toEqual(['music']);
    });

    it('orders runnable nodes by intra-group edges', () => {
        const connections: Connection[] = [
            { id: 'e1', from: 'a', to: 'b' },
        ];
        const plan = planGroupRun(
            ['b', 'a'],
            [node('a', 'gen-image'), node('b', 'gen-video')],
            connections,
        );
        expect(plan.items).toEqual(['a', 'b']);
    });

    it('runs connected text nodes before downstream image nodes', () => {
        const plan = planGroupRun(
            ['img', 'txt'],
            [node('img', 'gen-image'), node('txt', 'text-node')],
            [{ id: 'e1', from: 'txt', to: 'img' }],
        );
        expect(plan.items).toEqual(['txt', 'img']);
    });

    it('stops the queue between nodes and keeps going after one failure', async () => {
        const ran: string[] = [];
        let cancel = false;
        await runNodeSequence(
            ['a', 'b'],
            async (id) => {
                ran.push(id);
                if (id === 'a') cancel = true;
            },
            () => cancel,
        );
        expect(ran).toEqual(['a']);

        const ranAfterError: string[] = [];
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        await runNodeSequence(
            ['a', 'b'],
            async (id) => {
                ranAfterError.push(id);
                if (id === 'a') throw new Error('fail');
            },
            () => false,
        );
        expect(ranAfterError).toEqual(['a', 'b']);
        errorSpy.mockRestore();
    });
});

describe('group frame geometry', () => {
    it('expands undersized boxes from the center to 250', () => {
        expect(ensureGroupMinSize({ x: 10, y: 20, width: 80, height: 40 })).toEqual({
            x: 10 - 85,
            y: 20 - 105,
            width: 250,
            height: 250,
        });
    });

    it('uses full containment for membership', () => {
        const frame = { x: 0, y: 0, width: 200, height: 200 };
        expect(isNodeInsideGroupFrame(node('in', 'gen-image', 10, 10), frame)).toBe(true);
        expect(isNodeInsideGroupFrame(node('out', 'gen-image', 120, 10), frame)).toBe(false);
    });

    it('names new groups 新组件', () => {
        expect(generateGroupName([])).toBe('新组件');
        expect(generateGroupName([{ id: 'g', name: '新组件', color: '#fff', nodeIds: [], createdAt: 0, updatedAt: 0 }])).toBe('新组件 2');
    });
});
