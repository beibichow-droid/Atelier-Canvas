import { describe, expect, it } from 'vitest';
import { applyFactRegister, MAX_FACT_CHARS, MAX_FACTS, normalizeHarnessFacts, renderWorkingContext, withWorkingContext } from '../harnessFacts';

describe('harness fact register', () => {
    it('appends facts, ignores duplicates and revokes by tag or exact text', () => {
        let facts = applyFactRegister([], { fact: '严格 TypeScript', tag: 'constraints' }).facts;
        facts = applyFactRegister(facts, { fact: '认证用 JWT' }).facts;
        facts = applyFactRegister(facts, { fact: '严格 TypeScript' }).facts;
        expect(facts.map(fact => fact.text)).toEqual(['严格 TypeScript', '认证用 JWT']);
        expect(applyFactRegister(facts, { revoke: 'constraints' }).facts).toEqual([{ text: '认证用 JWT' }]);
        expect(applyFactRegister(facts, { revoke: '认证用 JWT' }).facts).toEqual([{ text: '严格 TypeScript', tag: 'constraints' }]);
        expect(() => applyFactRegister(facts, {})).toThrow();
    });

    it('clips each fact and keeps only the newest facts', () => {
        expect(applyFactRegister([], { fact: 'x'.repeat(MAX_FACT_CHARS + 20) }).facts[0].text).toHaveLength(MAX_FACT_CHARS);
        let facts = normalizeHarnessFacts([]);
        for (let index = 0; index < MAX_FACTS + 3; index += 1) facts = applyFactRegister(facts, { fact: `fact ${index}` }).facts;
        expect(facts).toHaveLength(MAX_FACTS);
        expect(facts[0].text).toBe('fact 3');
        expect(normalizeHarnessFacts([{ text: ' a ' }, { text: 'a' }, { nope: 1 }, 'x'])).toEqual([{ text: 'a' }]);
    });

    it('renders the working-context line only when a field has content', () => {
        expect(renderWorkingContext({})).toBeUndefined();
        expect(renderWorkingContext({ goal: { objective: '完成', phase: 'complete' }, plan: [{ text: '已完成', status: 'done' }] })).toBeUndefined();
        expect(renderWorkingContext({
            goal: { objective: '出三张海报', phase: 'active' },
            plan: [{ text: '画第一张', status: 'running' }, { text: '画第二张', status: 'pending' }],
            facts: [{ text: '3:4', tag: 'ratio' }, { text: '不加文字' }],
        })).toBe('[Working Context: 目标（active）: 出三张海报 | 进行中: 画第一张 | 关键事实: 3:4 [ratio] ; 不加文字]');
    });

    it('adds the line to a copy of the newest user or tool message only', () => {
        const history = [{ role: 'system' as const, content: 's' }, { role: 'user' as const, content: 'hi' }];
        const sent = withWorkingContext(history, '[Working Context: x]');
        expect(sent.at(-1)).toEqual({ role: 'user', content: 'hi\n\n[Working Context: x]' });
        expect(history[1].content).toBe('hi');
        const parts = withWorkingContext([{ role: 'user', content: [{ type: 'text', text: 'a' }] }], 'L');
        expect(parts[0]).toEqual({ role: 'user', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'L' }] });
        const tool = withWorkingContext([{ role: 'tool', tool_call_id: '1', content: 'r' }], 'L');
        expect(tool[0]).toEqual({ role: 'tool', tool_call_id: '1', content: 'r\n\nL' });
        const assistant = [{ role: 'assistant' as const, content: 'done' }];
        expect(withWorkingContext(assistant, 'L')).toBe(assistant);
    });
});
