import { describe, expect, it } from 'vitest';
import { parseBulkPlatformGroupKeys } from '../parseBulkPlatformGroupKeys';

const KNOWN = ['default', 'origin', 'ssvip', 'svip', 'vip', 'vvip', 'fal', 'openrouter'];

describe('parseBulkPlatformGroupKeys', () => {
    it('parses single-line mappings with colons, equals, tabs, arrows, and qdm- prefixes', () => {
        const text = [
            'default: sk-soon_1111111111111111',
            'origin = sk-soon_2222222222222222',
            'svip\tsk-soon_3333333333333333',
            'VIP -> sk-soon_4444444444444444',
            'qdm-fal Bearer sk-soon_5555555555555555',
            'ssvip   sk-soon_6666666666666666',
        ].join('\n');

        const result = parseBulkPlatformGroupKeys(text, KNOWN);
        expect(result.skippedInvalid).toBe(0);
        expect(result.unmatchedKeys).toEqual([]);
        expect(result.items).toEqual([
            { group: 'default', key: 'sk-soon_1111111111111111', isNewGroup: false },
            { group: 'origin', key: 'sk-soon_2222222222222222', isNewGroup: false },
            { group: 'svip', key: 'sk-soon_3333333333333333', isNewGroup: false },
            { group: 'vip', key: 'sk-soon_4444444444444444', isNewGroup: false },
            { group: 'fal', key: 'sk-soon_5555555555555555', isNewGroup: false },
            { group: 'ssvip', key: 'sk-soon_6666666666666666', isNewGroup: false },
        ]);
    });

    it('parses flat JSON objects, arrays, and Soon sync responses', () => {
        const flat = parseBulkPlatformGroupKeys(
            '```json\n{"default":"sk-soon_aaaaaaaaaaaaaaaa","customgrp":"sk-soon_bbbbbbbbbbbbbbbb"}\n```',
            KNOWN,
        );
        expect(flat.items).toEqual([
            { group: 'default', key: 'sk-soon_aaaaaaaaaaaaaaaa', isNewGroup: false },
            { group: 'customgrp', key: 'sk-soon_bbbbbbbbbbbbbbbb', isNewGroup: true },
        ]);

        const soon = parseBulkPlatformGroupKeys(
            JSON.stringify({
                ok: true,
                data: [
                    { group: { id: 'openrouter' }, apiKey: 'sk-soon_cccccccccccccccc' },
                    { group: { id: 'fal' }, apiKey: null },
                ],
            }),
            KNOWN,
        );
        expect(soon.items).toEqual([
            { group: 'openrouter', key: 'sk-soon_cccccccccccccccc', isNewGroup: false },
        ]);
        expect(soon.skippedInvalid).toBe(1);
    });

    it('parses multi-line copied cards and skips masked/integration/query keys', () => {
        const text = [
            '分组名称：svip',
            '状态：已启用',
            'sk-soon_dddddddddddddddd',
            'vip',
            'sk-soon_75****8ffd',
            'fal',
            'sk-soon-integration_1234567890abcdef',
            'vvip',
            'sk-soon-query_1234567890abcdef',
        ].join('\n');

        const result = parseBulkPlatformGroupKeys(text, KNOWN);
        expect(result.items).toEqual([
            { group: 'svip', key: 'sk-soon_dddddddddddddddd', isNewGroup: false },
        ]);
        expect(result.skippedInvalid).toBe(3);
    });

    it('matches known groups in space-separated table rows and reports unmatched standalone keys', () => {
        const text = [
            '2026-12-20 启用 openrouter sk-soon_eeeeeeeeeeeeeeee',
            'sk-soon_ffffffffffffffff',
        ].join('\n');

        const result = parseBulkPlatformGroupKeys(text, KNOWN);
        expect(result.items).toEqual([
            { group: 'openrouter', key: 'sk-soon_eeeeeeeeeeeeeeee', isNewGroup: false },
        ]);
        expect(result.unmatchedKeys).toEqual(['sk-soon_ffffffffffffffff']);
    });
});
