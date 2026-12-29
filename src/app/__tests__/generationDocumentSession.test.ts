import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    captureGenerationDocumentGuard,
    createGenerationDocumentSession,
    requireCurrentGenerationDocument,
} from '../generation/generationDocumentSession';

describe('generation document session', () => {
    it('aborts requests on disposal, keeps ordinary project switches running and gives reopened tools a fresh signal', () => {
        const session = createGenerationDocumentSession(); session.commit('toolbox', false);
        const first = session.current().signal;
        session.commit('other', false);
        expect(first.aborted).toBe(false);
        session.dispose();
        expect(first.aborted).toBe(true);
        session.activate();
        expect(session.current().signal).not.toBe(first);
        expect(session.current().signal.aborted).toBe(false);
    });
    it('requires an initialized ready document and retains identity across ordinary commits', () => {
        const s = createGenerationDocumentSession(), changed = vi.fn(); s.subscribe(changed);
        expect(() => s.lease().assertCurrent()).toThrow('尚未就绪');
        s.commit(null, false); const lease = s.lease();
        expect(lease.isCurrent()).toBe(true);
        s.commit(null, false); expect(lease.isCurrent()).toBe(true); expect(changed).toHaveBeenCalledOnce();
    });
    it('invalidates on loading, project change and unload, including returning to the same project', () => {
        const s = createGenerationDocumentSession(); s.commit('a', false);
        const original = s.lease(); s.commit('a', true); expect(original.isCurrent()).toBe(false);
        s.commit('a', false); expect(original.isCurrent()).toBe(false);
        const second = s.lease(); s.commit('b', false); expect(second.isCurrent()).toBe(false);
        const third = s.lease(); s.dispose(); s.activate(); expect(third.isCurrent()).toBe(false);
        expect(s.lease().isCurrent()).toBe(true);
    });
    it('付费入口在文档失效时拒绝提交，当前会话放行', () => {
        expect(() => requireCurrentGenerationDocument(() => false, '启动扩图')).toThrow('画布会话已失效，未启动扩图。');
        expect(() => requireCurrentGenerationDocument(() => true, '启动改图')).not.toThrow();
        const s = createGenerationDocumentSession();
        s.commit('项目甲', false);
        const lease = s.lease();
        expect(() => requireCurrentGenerationDocument(lease.isCurrent, '启动生成')).not.toThrow();
        s.replace('项目乙', false);
        expect(() => requireCurrentGenerationDocument(lease.isCurrent, '启动生成')).toThrow('未启动生成');
    });

    it('扩图/改图捕获点击时租约，切项目后即使活文档已就绪也不派发', () => {
        const s = createGenerationDocumentSession();
        s.commit('项目甲', false);
        let live = true;
        const guard = captureGenerationDocumentGuard(s, () => live, '启动扩图');
        expect(guard()).toBe(true);
        s.replace('项目乙', false);
        live = true;
        expect(guard()).toBe(false);
        expect(() => requireCurrentGenerationDocument(guard, '启动扩图')).toThrow('未启动扩图');
        expect(() => captureGenerationDocumentGuard(undefined, () => false, '启动改图')).toThrow('未启动改图');
        const open = captureGenerationDocumentGuard(undefined, () => true, '启动改图');
        expect(open()).toBe(true);
    });

    it('闸门只拦文档身份，不写节点、不另开队列', () => {
        const source = fs.readFileSync(path.resolve('src/app/generation/generationDocumentSession.ts'), 'utf8');
        expect(source).not.toContain('setNodes');
        expect(source).not.toContain('updateNode');
        expect(source).not.toContain('beginGenerationRunWrites');
        const host = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
        expect(host).toContain("requireCurrentGenerationDocument(isCanvasWriteCurrent, '启动生成')");
        expect(host).toContain("captureGenerationDocumentGuard(documentSession, isCanvasWriteCurrent, '启动扩图')");
        expect(host).toContain("captureGenerationDocumentGuard(documentSession, isCanvasWriteCurrent, '启动改图')");
        expect(host).toContain("captureGenerationDocumentGuard(documentSession, isCanvasWriteCurrent, '启动分镜批量')");
        expect(host).not.toContain("requireCurrentGenerationDocument(isCanvasWriteCurrent, '启动扩图')");
        expect(host).not.toContain("requireCurrentGenerationDocument(isCanvasWriteCurrent, '启动改图')");
        expect(host).not.toContain("requireCurrentGenerationDocument(isCanvasWriteCurrent, '启动分镜批量')");
        expect(host).toContain("return { generate, generateMusic, generateSpeech, runExpandImage, runEditImage, generateChartBatch }");
        const runner = fs.readFileSync(path.resolve('src/app/GenerationRunner.tsx'), 'utf8');
        expect(runner).toContain('documentSession: document');
        const deferred = fs.readFileSync(path.resolve('src/app/useDeferredGeneration.tsx'), 'utf8');
        expect(deferred.split('document.lease()').length - 1).toBeGreaterThanOrEqual(4);
        expect(deferred).toContain("api.runExpandImage(...args)");
        expect(deferred).toContain("api.runEditImage(...args)");
        expect(deferred).toContain("api.generateChartBatch(...args)");
        expect(deferred).toContain('lease.assertCurrent()');
    });

    it('cleans listener subscriptions without discarding other owners', () => {
        const s = createGenerationDocumentSession(), first = vi.fn(), second = vi.fn();
        const stop = s.subscribe(first); s.subscribe(second); stop(); s.commit('a', false);
        expect(first).not.toHaveBeenCalled(); expect(second).toHaveBeenCalledOnce();
    });
});
