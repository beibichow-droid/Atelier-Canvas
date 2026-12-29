import { expect, it, vi } from 'vitest';
import { createTextNodeStream } from './textNodeStream';

it('isolates node streams and retains a stable snapshot until content actually changes', () => {
    const a = createTextNodeStream(), b = createTextNodeStream(), first = a.getSnapshot();
    const changedA = vi.fn(), changedB = vi.fn(), off = a.subscribe(changedA);
    b.subscribe(changedB);
    a.setText(''); expect(a.getSnapshot()).toBe(first);
    a.setText('正在输出'); a.setText('正在输出');
    expect(changedA).toHaveBeenCalledOnce(); expect(changedB).not.toHaveBeenCalled();
    expect(a.getSnapshot().text).toBe('正在输出');
    off(); a.setText('最终文本'); expect(changedA).toHaveBeenCalledOnce();
    expect(a.getSnapshot().text).toBe('最终文本');
});

it('clears stream text independently of usage details, preserving completed-reply behavior', () => {
    const stream = createTextNodeStream();
    const reply = { id: 'r', role: 'assistant' as const, content: '结果', agentReasoning: '思考' };
    stream.setText(reply.content); stream.setReply(reply); stream.setText('');
    expect(stream.getSnapshot()).toEqual({ text: '', reply, status: '' });
    stream.setReply(null); expect(stream.getSnapshot()).toEqual({ text: '', reply: null, status: '' });
});

it('keeps empty-body status visible until real tokens arrive', () => {
    const stream = createTextNodeStream();
    stream.setStatus('正在生成…');
    expect(stream.getSnapshot().status).toBe('正在生成…');
    stream.setText('');
    stream.setStatus('网关返回的 content 是空的。正在重试一次…');
    expect(stream.getSnapshot()).toMatchObject({ text: '', status: '网关返回的 content 是空的。正在重试一次…' });
    stream.setText('机械皮鞋');
    expect(stream.getSnapshot()).toMatchObject({ text: '机械皮鞋', status: '' });
});
