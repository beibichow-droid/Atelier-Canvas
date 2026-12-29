import { expect, it } from 'vitest';
import { captureNodeUpdate } from '../nodeUpdateScope';
import { commandFixture, node } from './commandFixture';
const fixture = (nodes: ReturnType<typeof node>[]) => { const f = commandFixture(); f.nodesRef.current = nodes; return f; };

it('异步开始捕获项目，切换后不把结果绑定到新项目', () => {
    const f = fixture([node('a')]);
    const scope = captureNodeUpdate(f.queue.updateNode, 'a', () => true)!;
    f.ports.document.replace('new', false);
    scope.update({ content: 'old-result' }); f.frame();
    expect(scope.isCurrent()).toBe(false);
    expect(f.nodesRef.current[0].content).toBe('');
});

it('删除版本失效，即使同 ID 重建也不接受旧结果', () => {
    const f = fixture([node('a')]);
    const scope = captureNodeUpdate(f.queue.updateNode, 'a', () => true)!;
    f.queue.cancel(new Set(['a']));
    f.nodesRef.current = [node('a')];
    scope.update({ content: 'old-result' }); f.frame();
    expect(scope.isCurrent()).toBe(false);
    expect(f.nodesRef.current[0].content).toBe('');
});

it('队列入队后更换素材，执行时仍检查原来源', () => {
    const f = fixture([node('a', { content: 'source' })]);
    const scope = captureNodeUpdate(f.queue.updateNode, 'a', current => current.content === 'source')!;
    scope.update({ settings: { privateMaterialValidation: { status: 'failed' } } });
    f.nodesRef.current = [node('a', { content: 'new-source' })];
    f.frame();
    expect(f.nodesRef.current[0].settings?.privateMaterialValidation).toBeUndefined();
});

it('React updater 延迟求值时检查其实际文档，而不是陈旧引用', () => {
    const f = fixture([node('a', { content: 'source' })]);
    const scope = captureNodeUpdate(f.queue.updateNode, 'a', current => current.content === 'source')!;
    f.defer();
    scope.update({ settings: { privateMaterialValidation: { status: 'failed' } } }); f.frame();
    f.nodesRef.current = [node('a', { content: 'new-source' })]; f.commit();
    expect(f.nodesRef.current[0].settings?.privateMaterialValidation).toBeUndefined();
});

it('普通节点更新不使捕获失效，合法结果保持设置合并', () => {
    const f = fixture([node('a', { content: 'source' })]);
    const scope = captureNodeUpdate(f.queue.updateNode, 'a', current => current.content === 'source')!;
    f.queue.updateNode('a', { nodeName: '重命名' }); f.frame();
    scope.update({ settings: { privateMaterialValidation: { status: 'failed' } } }); f.frame();
    expect(f.nodesRef.current[0].nodeName).toBe('重命名');
    expect(f.nodesRef.current[0].settings?.privateMaterialValidation?.status).toBe('failed');
});
