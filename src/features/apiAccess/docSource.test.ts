import { expect, it } from 'vitest';
import { apifoxMarkdownUrl, extractJsonObject, isApifoxUrl } from './docSource';
import { agentSetupDraft } from './agentProviderSetup';
import { parseModelAssistantProposal } from './modelConfigAssistant';
import { needsDocResearch } from './modelDocResearch';

it('extracts the JSON object from fences and surrounding prose', () => {
    const text = '好的，配置如下：\n```json\n{"summary":"ok","config":null}\n```\n请核对';
    expect(JSON.parse(extractJsonObject(text))).toEqual({ summary: 'ok', config: null });
});

it('ignores braces and quotes inside JSON strings', () => {
    const payload = { summary: 'say "hi" } {', config: null };
    expect(JSON.parse(extractJsonObject(`前言 ${JSON.stringify(payload)} 后记 }`))).toEqual(payload);
});

it('parses a proposal even when the model adds text around the JSON', () => {
    const base = agentSetupDraft({ name: '', url: '', modelName: '', key: '' }).model;
    const proposal = parseModelAssistantProposal('说明\n{"missing":["缺少结果字段"],"config":null}\n以上', base);
    expect(proposal.missing).toEqual(['缺少结果字段']);
});

it('recognises Apifox links and reads their markdown source', () => {
    const link = 'https://qmy27nhsd9.apifox.cn/452409160e0';
    expect(isApifoxUrl(link)).toBe(true);
    expect(isApifoxUrl('https://example.com/doc')).toBe(false);
    expect(apifoxMarkdownUrl(new URL(link))).toBe(`${link}.md`);
    expect(apifoxMarkdownUrl(new URL(`${link}.md`))).toBe(`${link}.md`);
    expect(apifoxMarkdownUrl(new URL('https://example.com/doc'))).toBe('https://example.com/doc');
});

it('reads Apifox links directly instead of searching for them', () => {
    expect(needsDocResearch('https://qmy27nhsd9.apifox.cn/452409160e0', null)).toBe(false);
    expect(needsDocResearch('SoonStudio gpt-image-2.5-flare', null)).toBe(true);
});

import { redactAssistantJson } from './modelConfigAssistant';

it('redacts credentials inside replies without breaking the JSON', () => {
    const reply = '```json\n' + JSON.stringify({ summary: 'ok', warnings: ['请求头 Authorization: Bearer sk-abcdefghijkl', 'api_key: 由画布管理'], config: null }) + '\n```';
    const parsed = JSON.parse(redactAssistantJson(reply, ['sk-abcdefghijkl']));
    expect(parsed.summary).toBe('ok');
    expect(JSON.stringify(parsed)).not.toContain('sk-abcdefghijkl');
    const base = agentSetupDraft({ name: '', url: '', modelName: '', key: '' }).model;
    expect(parseModelAssistantProposal(redactAssistantJson(reply), base).warnings).toHaveLength(2);
});
