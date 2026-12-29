import { describe, expect, it } from 'vitest';
import {
    buildCanvasAgentPlatformGroupsCapability,
    isAllowedPlatformGroupValue,
} from '../canvasAgentPlatformGroups';
import { PLATFORM_GROUP_AUTO, PLATFORM_GROUP_MODEL_KEY } from '../platformGroupTokens';
import { platformGroupForSavedApiKey } from '../savedApiKeys';

describe('isAllowedPlatformGroupValue', () => {
    it('allows auto and model key always', () => {
        const empty = buildCanvasAgentPlatformGroupsCapability([], null);
        expect(isAllowedPlatformGroupValue(PLATFORM_GROUP_AUTO, empty)).toBe(true);
        expect(isAllowedPlatformGroupValue(PLATFORM_GROUP_MODEL_KEY, empty)).toBe(true);
    });

    it('allows real groups once catalog is built from tokens', () => {
        const catalog = buildCanvasAgentPlatformGroupsCapability(
            [
                { name: 'a', group: 'gemini-t3', key: 'k1' },
                { name: 'b', group: 'default', key: 'k2' },
            ] as any,
            { usableGroups: ['gemini-t3', 'default'], allGroups: ['gemini-t3', 'default'] } as any,
        );
        expect(isAllowedPlatformGroupValue('gemini-t3', catalog)).toBe(true);
        expect(isAllowedPlatformGroupValue('default', catalog)).toBe(true);
        expect(isAllowedPlatformGroupValue('not-a-real-group', catalog)).toBe(false);
        expect(isAllowedPlatformGroupValue(platformGroupForSavedApiKey('user-soon'), catalog)).toBe(true);
    });

    it('does not hard-fail when catalog has no group options yet', () => {
        const empty = buildCanvasAgentPlatformGroupsCapability([], null);
        expect(empty.options.some((o) => o.kind === 'group')).toBe(false);
        expect(isAllowedPlatformGroupValue('gemini-t3', empty)).toBe(true);
        expect(isAllowedPlatformGroupValue('default', empty)).toBe(true);
    });
});
