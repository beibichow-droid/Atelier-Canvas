import { describe, expect, it, vi } from 'vitest';
import { createSkillWorkflowSession } from './skillWorkflowSession';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';

function fixture() {
    const document = createGenerationDocumentSession(); document.replace('A', false);
    return { document, session: createSkillWorkflowSession() };
}
describe('Skill 弹窗会话', () => {
    it('打开时捕获文档身份，切项目立即失效并关闭', () => {
        const { document, session } = fixture(); const listener = vi.fn(); session.subscribe(listener);
        session.open('原输入', document); const old = session.getSnapshot()!;
        expect(session.isCurrent(old)).toBe(true); document.replace('B', false);
        expect(session.getSnapshot()).toBeNull(); expect(session.isCurrent(old)).toBe(false);
        expect(listener).toHaveBeenCalledTimes(2);
    });
    it('同文本重新打开也建立新身份，旧关闭不能关闭新会话', () => {
        const { document, session } = fixture(); session.open('相同', document); const old = session.getSnapshot()!;
        session.open('相同', document); const next = session.getSnapshot()!;
        session.close(old); expect(session.getSnapshot()).toBe(next);
        expect(session.isCurrent(old)).toBe(false); expect(session.isCurrent(next)).toBe(true);
    });
    it('关闭解除文档监听，未就绪文档不能打开', () => {
        const { document, session } = fixture(); const listener = vi.fn(); session.subscribe(listener);
        session.open('', document); session.close(); document.replace('B', true); session.open('', document);
        expect(session.getSnapshot()).toBeNull(); expect(listener).toHaveBeenCalledTimes(2);
    });
    it('不同应用实例不共享弹窗状态', () => {
        const a = fixture(), b = fixture(); a.session.open('A', a.document);
        expect(b.session.getSnapshot()).toBeNull();
        const off = a.session.subscribe(() => { throw Error('已取消订阅'); }); off(); a.session.close();
    });
});
