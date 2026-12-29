import { expect, it } from 'vitest';
import { getPileUnstackWaitingNodeIds, setPileUnstackWaitingNodeIds } from '../pileUnstackEdgeStore';

it('records member ids while unstacking and clears them after', () => {
    setPileUnstackWaitingNodeIds(['a', 'b']);
    expect([...getPileUnstackWaitingNodeIds()]).toEqual(['a', 'b']);
    setPileUnstackWaitingNodeIds([]);
    expect(getPileUnstackWaitingNodeIds().size).toBe(0);
});
