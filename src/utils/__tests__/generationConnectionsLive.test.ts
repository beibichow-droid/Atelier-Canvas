import { afterEach, describe, expect, it } from 'vitest';
import {
    addGenerationConnectionExtras,
    clearGenerationConnectionExtras,
    mergeGenerationConnections,
} from '../generationConnectionsLive';

describe('generationConnectionsLive', () => {
    afterEach(() => {
        clearGenerationConnectionExtras();
    });

    it('merges pending fanout edges without duplicating ids', () => {
        addGenerationConnectionExtras([{ id: 'e1', from: 'ref', to: 'clone' }]);
        addGenerationConnectionExtras([{ id: 'e1', from: 'ref', to: 'clone' }]);
        const merged = mergeGenerationConnections([{ id: 'base', from: 'a', to: 'b' }]);
        expect(merged.map((c) => c.id)).toEqual(['base', 'e1']);
    });
});
