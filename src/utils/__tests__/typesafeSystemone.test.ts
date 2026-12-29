import { expect, it } from 'vitest';
import {
    buildTypesafeSystemoneBody,
    formatTypesafeSystemoneResult,
    resolveTypesafeSystemoneUrl,
    rewriteJevChatRequest,
} from '../typesafeSystemone';

it('rewrites SoonStudio chat completions onto the TypeSafe systemone path', () => {
    expect(resolveTypesafeSystemoneUrl('https://soonstudio.ai/v1/chat/completions')).toBe(
        'https://soonstudio.ai/typesafe/v1/systemone',
    );
    expect(resolveTypesafeSystemoneUrl('https://soonstudio.ai/v1/chat/completions?group=typesafe')).toBe(
        'https://soonstudio.ai/typesafe/v1/systemone?group=typesafe',
    );
    expect(resolveTypesafeSystemoneUrl('https://api.typesafe.ai/v1/chat/completions')).toBe(
        'https://api.typesafe.ai/v1/systemone',
    );
});

it('turns a chat prompt into a systemone decision and keeps an explicit payload', () => {
    expect(buildTypesafeSystemoneBody('jev-latest', [
        { role: 'system', content: '只做判断' },
        { role: 'user', content: '这段话是否紧急？' },
    ])).toEqual({
        model: 'jev-latest',
        state: 'system: 只做判断',
        questions: { decision: { type: 'noul', instructions: '这段话是否紧急？' } },
    });

    expect(buildTypesafeSystemoneBody('jev-latest', [
        { role: 'user', content: JSON.stringify({ state: '退款', questions: { refund: { type: 'noul', instructions: '是否要求退款？' } } }) },
    ])).toEqual({
        model: 'jev-latest',
        state: '退款',
        questions: { refund: { type: 'noul', instructions: '是否要求退款？' } },
    });
});

it('formats systemone answers as text and only rewrites JEV chat calls', () => {
    expect(formatTypesafeSystemoneResult({
        answers: { decision: { type: 'noul', noul: 0.999 } },
    })).toBe('是（99.9%）');

    const rewritten = rewriteJevChatRequest('https://soonstudio.ai/v1/chat/completions', {
        method: 'POST',
        body: JSON.stringify({ model: 'jev-latest', messages: [{ role: 'user', content: '是否成立？' }], stream: true, group: 'typesafe' }),
    });
    expect(rewritten?.url).toBe('https://soonstudio.ai/typesafe/v1/systemone');
    expect(JSON.parse(String(rewritten?.init.body))).toMatchObject({
        model: 'jev-latest',
        questions: { decision: { type: 'noul', instructions: '是否成立？' } },
    });
    expect(rewriteJevChatRequest('https://ai.comfly.org/v1/chat/completions', {
        body: JSON.stringify({ model: 'gpt-5.5', messages: [] }),
    })).toBeNull();
});
