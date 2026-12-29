import { expect, it, vi } from 'vitest';
vi.mock('../stores/projectMemoryStore', () => ({ ensureProjectMemoryHydrated: async () => {}, retrieveProjectMemories: () => [], buildProjectMemoryPromptParts: () => ({ standing: '', related: '', usageHint: '' }), recordProjectMemoryUsage: () => [] }));
import { wellFormedHarnessValue } from './localSkillAgent.service';

it('replaces half emoji left by truncation so the request body stays valid JSON', () => {
    const cut = '镜头😀'.slice(0, 3); // 只剩高位代理
    const message = { role: 'tool', content: [{ type: 'text', text: `${cut}结尾` }], tool_call_id: 'a', note: '\uDE00开头' };
    const fixed = wellFormedHarnessValue(message);
    const body = JSON.stringify(fixed);
    expect(body).not.toMatch(/\\ud[89a-f]/i);
    expect(fixed.content[0].text).toBe('镜头�结尾');
    expect(fixed.note).toBe('�开头');
    // 完整的表情和普通文字保持不变，重复调用结果一致（正则不带状态）。
    expect(wellFormedHarnessValue('完整😀')).toBe('完整😀');
    expect(wellFormedHarnessValue(`${cut}${cut}`)).toBe('镜头�镜头�');
    expect(wellFormedHarnessValue(`${cut}${cut}`)).toBe('镜头�镜头�');
});
