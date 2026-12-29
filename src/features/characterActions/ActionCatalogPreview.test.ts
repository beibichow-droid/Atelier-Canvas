import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHARACTER_ACTIONS } from './characterActions';
import { actionPreviewAnimation } from './ActionCatalogPreview';

const preview = (name: string) => actionPreviewAnimation(CHARACTER_ACTIONS.find(action => action.name === name)!);
describe('original AI action catalog previews', () => {
    it('covers every existing action with bounded animation cells while leaving recipes intact', () => {
        const before = JSON.stringify(CHARACTER_ACTIONS), urls = new Set<string>();
        for (const action of CHARACTER_ACTIONS) {
            const value = actionPreviewAnimation(action); urls.add(value.url);
            expect(value.url).toContain('/previews/'); expect(value.url).not.toContain('/poses/');
            expect(value.row).toBeGreaterThanOrEqual(0); expect(value.row).toBeLessThan(value.rows);
            expect(value.top).toBeGreaterThanOrEqual(0); expect(value.top + value.cellHeight).toBeLessThanOrEqual(value.height);
            expect(value.column).toBeGreaterThanOrEqual(0); expect(value.column + value.frames).toBeLessThanOrEqual(8);
            expect(value.poster).toBeGreaterThanOrEqual(0); expect(value.poster).toBeLessThan(value.frames);
        }
        expect(urls.size).toBe(5); expect(JSON.stringify(CHARACTER_ACTIONS)).toBe(before);
    });
    it('separates movement, weapon readiness, attacks and heavy attacks', () => {
        expect(new Set(['待机', '行走', '跑步', '爬梯', '倒地'].map(name => preview(name).motion)).size).toBe(5);
        for (const weapon of ['斧', '剑', '弓', '短剑', '长枪', '杖']) {
            const ready = preview(`${weapon}待机`), attack = preview(`${weapon}攻击`), heavy = preview(`攻击 · ${weapon} · 强化`);
            expect(ready.motion).not.toBe(attack.motion); expect(heavy.motion).not.toBe(attack.motion);
        }
        expect(preview('倒地').poster).toBe(3); expect(preview('受伤跪地').motion).toBe('kneel');
        expect(preview('睡眠').motion).toBe('sleep'); expect(preview('坐下').motion).toBe('sit');
    });
    it('keeps weaponless skills weaponless and uses complete aligned four-frame sequences', () => {
        const unarmed = CHARACTER_ACTIONS.filter(action => action.category === '技能动作' && action.name.includes('无武器'));
        expect(unarmed.length).toBeGreaterThan(0);
        for (const action of unarmed) expect(actionPreviewAnimation(action).motion).not.toMatch(/axe|sword|dagger|spear|bow|staff/i);
        for (const action of CHARACTER_ACTIONS) {
            const value = actionPreviewAnimation(action);
            expect(value.frames).toBe(4); expect(value.column % 4).toBe(0);
            expect(value.top).toBeGreaterThanOrEqual(value.row * 128);
            expect(value.top + value.cellHeight).toBeLessThanOrEqual((value.row + 1) * 128);
            expect(value.width / 8).toBe(128); expect(value.height / value.rows).toBe(128);
        }
    });
    it('matches the actual PNG dimensions to the fixed cell layout', () => {
        for (const name of ['movement-weapons', 'combat-attacks', 'combat-support', 'magic-items', 'gestures-life']) {
            const png = readFileSync(new URL(`./previews/${name}.png`, import.meta.url));
            expect(png.subarray(1, 4).toString()).toBe('PNG');
            expect(png.readUInt32BE(16)).toBe(1024);
            expect(png.readUInt32BE(20)).toBe(name === 'movement-weapons' ? 1024 : 512);
        }
    });
});
