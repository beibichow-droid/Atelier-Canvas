import { describe, expect, it } from 'vitest';
import {
    collectDuplicateBlockedNodeIds,
    hasSamePortConnection,
    normalizeConnectionInputType,
} from '../connectionDuplicate';

describe('connectionDuplicate', () => {
    it('treats missing inputType and default as the same port', () => {
        expect(normalizeConnectionInputType(undefined)).toBe('default');
        expect(normalizeConnectionInputType(null)).toBe('default');
        expect(normalizeConnectionInputType('default')).toBe('default');
        expect(normalizeConnectionInputType('veo_start')).toBe('veo_start');
    });

    it('detects duplicate default edges even when one omits inputType', () => {
        const connections = [{ from: 'a', to: 'b' }];
        expect(hasSamePortConnection(connections, 'a', 'b', 'default')).toBe(true);
        expect(hasSamePortConnection(connections, 'a', 'b', undefined)).toBe(true);
        expect(hasSamePortConnection(connections, 'a', 'b', 'veo_start')).toBe(false);
        expect(hasSamePortConnection(connections, 'a', 'c', 'default')).toBe(false);
    });

    it('collects blocked downstream targets while dragging from an output', () => {
        const connections = [
            { from: 'a', to: 'b' },
            { from: 'a', to: 'c', inputType: 'default' },
            { from: 'a', to: 'd', inputType: 'veo_start' },
            { from: 'x', to: 'e' },
        ];
        const blocked = collectDuplicateBlockedNodeIds({
            connections,
            connectingSource: 'a',
        });
        expect([...blocked].sort()).toEqual(['b', 'c']);
    });

    it('only blocks multi-source targets when every source already connects', () => {
        const connections = [
            { from: 'a', to: 't1' },
            { from: 'b', to: 't1' },
            { from: 'a', to: 't2' },
        ];
        const blocked = collectDuplicateBlockedNodeIds({
            connections,
            multiConnectingSourceIds: ['a', 'b'],
        });
        expect([...blocked]).toEqual(['t1']);
    });

    it('collects blocked upstream sources while dragging into an input', () => {
        const connections = [
            { from: 's1', to: 't' },
            { from: 's2', to: 't', inputType: 'agent_user_input' },
        ];
        expect(
            [...collectDuplicateBlockedNodeIds({
                connections,
                connectingTarget: 't',
                connectingInputType: 'default',
            })],
        ).toEqual(['s1']);
        expect(
            [...collectDuplicateBlockedNodeIds({
                connections,
                connectingTarget: 't',
                connectingInputType: 'agent_user_input',
            })],
        ).toEqual(['s2']);
    });
});
