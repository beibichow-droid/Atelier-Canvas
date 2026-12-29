import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { createLightboxRecoveryRuntime } from '../lightboxPresentation/lightboxRecoveryRuntime';
import type { LightboxRecoveryBindings, LightboxRecoveryServices, LightboxResolution } from '../lightboxPresentation/lightboxRecoveryTypes';
const base='https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/';
const full=base+'images/full.png',thumb=base+'thumbnails/full-list.webp';
const initial=():LightboxItem=>({id:'h',type:'image',url:'',_globalOssUrlOnly:true,prompt:'current'});
const result:LightboxResolution={url:full,item:{...initial(),_ossRemoteUrl:full} as HistoryItem};
const deferred=<T>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};};
const settle=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
function setup(){
    const document=createGenerationDocumentSession();document.commit('A',false);
    const r:LightboxRecoveryBindings={document,item:initial(),open:true,nodes:[],history:[{...initial(),url:thumb} as HistoryItem],setItem:vi.fn(),setHistory:vi.fn()};
    const services:LightboxRecoveryServices={resolve:vi.fn(async()=>result),now:()=>Date.now(),schedule:(cb,ms)=>setTimeout(cb,ms),clear:id=>clearTimeout(id),report:vi.fn()};
    const runtime=createLightboxRecoveryRuntime(()=>r,services);runtime.activate();document.subscribe(runtime.reset);
    const commit=()=>{
        const itemUpdate=vi.mocked(r.setItem).mock.calls.at(-1)?.[0],historyUpdate=vi.mocked(r.setHistory).mock.calls.at(-1)?.[0];
        const nextItem=typeof itemUpdate==='function'?itemUpdate(r.item):r.item;
        const nextHistory=typeof historyUpdate==='function'?historyUpdate(r.history):r.history;
        r.item=nextItem;r.history=nextHistory;
    };
    return {r,services,runtime,commit};
}
describe('lightbox recovery runtime',()=>{
    beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(100000);});afterEach(()=>vi.useRealTimers());
    it('guards synchronous presentation writeback after unmount/remount too',()=>{
        const s=setup();s.r.item={...initial(),_ossRemoteUrl:full};s.runtime.reconcile();
        const current=s.runtime.guard();expect(current()).toBe(true);
        s.runtime.dispose();s.runtime.activate();expect(current()).toBe(false);
    });
    it('does not restart IO for 100 unrelated progress updates',async()=>{
        const s=setup(),gate=deferred<LightboxResolution|null>();vi.mocked(s.services.resolve).mockReturnValue(gate.promise);
        s.runtime.reconcile();
        for(let i=0;i<100;i++){s.r.item={...s.r.item!,progress:i,prompt:'edited'};s.r.nodes=[...s.r.nodes];s.r.history=[...s.r.history];s.runtime.reconcile();}
        expect(s.services.resolve).toHaveBeenCalledOnce();gate.resolve(result);await settle();s.commit();
        expect(s.r.item).toMatchObject({url:full,progress:99,prompt:'edited'});expect(s.r.history[0].url).toBe(thumb);
    });
    it.each(['close','project','slot','unmount'] as const)('blocks old recovery after %s',async action=>{
        const s=setup(),gate=deferred<LightboxResolution|null>();vi.mocked(s.services.resolve).mockReturnValue(gate.promise);s.runtime.reconcile();
        if(action==='close')s.r.open=false;
        if(action==='project')s.r.document.replace('B',false);
        if(action==='slot')s.r.item={...s.r.item!,selectedMjImageIndex:1};
        if(action==='unmount')s.runtime.dispose();
        gate.resolve(result);await settle();expect(s.r.setItem).not.toHaveBeenCalled();expect(s.r.setHistory).not.toHaveBeenCalled();
    });
    it('queued setters cannot write into a replaced project with the same history ID',async()=>{
        const s=setup();s.runtime.reconcile();await settle();s.r.document.replace('B',false);
        const current=s.r.item,history=s.r.history;s.commit();expect(s.r.item).toBe(current);expect(s.r.history).toBe(history);
    });
    it('reopening the same item does not accept the old request',async()=>{
        const s=setup(),first=deferred<LightboxResolution|null>(),second=deferred<LightboxResolution|null>();
        vi.mocked(s.services.resolve).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        s.runtime.reconcile();s.r.open=false;s.runtime.reconcile();s.r.open=true;s.runtime.reconcile();
        first.resolve(result);await settle();expect(s.r.setItem).not.toHaveBeenCalled();
        second.resolve(result);await settle();s.commit();expect(s.r.item?.url).toBe(full);
    });
    it('retries failed recovery after 8 seconds without requiring history updates',async()=>{
        const s=setup();vi.mocked(s.services.resolve).mockResolvedValueOnce(null).mockResolvedValueOnce(result);
        s.runtime.reconcile();await settle();s.commit();expect(s.r.item?.url).toBe('pending-oss://failed');s.runtime.reconcile();
        expect(vi.getTimerCount()).toBe(1);for(let i=0;i<20;i++)s.runtime.reconcile();expect(vi.getTimerCount()).toBe(1);
        await vi.advanceTimersByTimeAsync(7999);expect(s.services.resolve).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1);expect(s.services.resolve).toHaveBeenCalledTimes(2);s.commit();expect(s.r.item?.url).toBe(full);
        s.runtime.dispose();expect(vi.getTimerCount()).toBe(0);
    });
    it.each(['close','project','unmount'] as const)('clears retry timers on %s',async action=>{
        const s=setup();vi.mocked(s.services.resolve).mockResolvedValue(null);s.runtime.reconcile();await settle();s.commit();s.runtime.reconcile();
        if(action==='close'){s.r.open=false;s.runtime.reconcile();}
        if(action==='project')s.r.document.replace('B',false);
        if(action==='unmount')s.runtime.dispose();
        expect(vi.getTimerCount()).toBe(0);await vi.advanceTimersByTimeAsync(9000);expect(s.services.resolve).toHaveBeenCalledOnce();
    });
    it('makes thrown resolver errors recoverable and suppresses reports after close',async()=>{
        const s=setup();vi.mocked(s.services.resolve).mockRejectedValue(new Error('IO'));
        s.runtime.reconcile();await settle();s.commit();expect(s.services.report).toHaveBeenCalledOnce();expect(s.r.item?.url).toBe('pending-oss://failed');
    });
    it('rejects video posters from async recovery',async()=>{
        const s=setup();s.r.item={...initial(),type:'video'};s.runtime.reconcile();await settle();s.commit();
        expect(s.r.item?.url).toBe('pending-oss://failed');expect(s.r.setHistory).not.toHaveBeenCalled();
    });
    it('does not request local, ready, closed or loading-project previews',()=>{
        const s=setup();s.r.item={id:'h',type:'image',url:'blob:local'};s.runtime.reconcile();
        s.r.item={...initial(),_ossRemoteUrl:full};s.runtime.reconcile();
        s.r.item=initial();s.r.open=false;s.runtime.reconcile();
        s.r.open=true;s.r.document.replace('B',true);s.runtime.reconcile();expect(s.services.resolve).not.toHaveBeenCalled();
    });
});
