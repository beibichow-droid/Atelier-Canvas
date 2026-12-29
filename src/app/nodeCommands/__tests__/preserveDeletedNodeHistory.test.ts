import { expect, it } from 'vitest';
import { preserveDeletedNodeHistory } from '../preserveDeletedNodeHistory';
import { node, historyItem } from './commandFixture';

const outputs = () => [0, 1, 2, 3].map(slot => node('slot-' + slot, {
    type: 'input-image', content: 'https://fixture.oss-cn-hangzhou.aliyuncs.com/images/slot-' + slot + '.png',
    settings: { _genBatchOutputSourceId: 'gen', _genBatchOutputSlot: slot, _historySourceTaskId: 'task',
        _ossRemoteUrl: 'https://fixture.oss-cn-hangzhou.aliyuncs.com/images/slot-' + slot + '.png' },
}));
it('retains all four MJ originals when deleting just one output', () => {
    const all = outputs(), history = [{ ...historyItem('task', 'gen'), selectedMjImageIndex: 2 }];
    const next = preserveDeletedNodeHistory([all[0]], all, history);
    expect(next[0].mjImages).toEqual(all.map(n => n.content));
    expect(next[0].originalUrl).toBe(all[2].content);
    expect(history[0].mjImages).toBeUndefined();
    expect(preserveDeletedNodeHistory([all[1]], all.slice(1), next)).toBe(next);
});
it('ordinary deletions do not clone history', () => {
    const history = [historyItem('task', 'a')];
    expect(preserveDeletedNodeHistory([node('a')], [node('a')], history)).toBe(history);
});

