import { describe,it,expect,vi } from 'vitest';
import { createDoodleExportRuntime } from '../doodleExport/doodleExportRuntime';
import { captureDoodleExport } from '../doodleExport/doodleExportRaster';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import type { DoodleExportBindings,DoodleExportServices,PreparedDoodleImage } from '../doodleExport/doodleExportTypes';
import type { CanvasNode } from '../../types';
const deferred=<T>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return{resolve,promise};};
function setup(){
    const document=createGenerationDocumentSession();document.commit('A',false);let id=0;
    const r:DoodleExportBindings={document,strokes:[{id:'a',color:'blue',width:4,points:[{x:-10,y:20},{x:30,y:40}]}],selectedIds:['a'],
        nodesRef:{current:[]},setNodes:vi.fn(),setSelectedNodeId:vi.fn(),generateId:vi.fn(()=>`node-${++id}`)};
    const image:PreparedDoodleImage={content:'blob:ready',width:200,height:100,settings:{_localCacheAssetId:'full'},assetId:'full',dispose:vi.fn()};
    const stop=vi.fn(),services:DoodleExportServices={encode:vi.fn(async()=>new Blob(['png'])),prepare:vi.fn(async()=>image),loading:vi.fn(()=>stop),success:vi.fn(),error:vi.fn()};
    const runtime=createDoodleExportRuntime(()=>r,services);runtime.activate();document.subscribe(runtime.cancel);
    const apply=(previous:CanvasNode[]=[]) =>(vi.mocked(r.setNodes).mock.calls.at(-1)![0] as (p:CanvasNode[])=>CanvasNode[])(previous);
    return {r,services,image,stop,runtime,apply};
}
describe('doodle export document action',()=>{
    it('freezes selected points/bounds before yielding',()=>{
        const s=setup(),request=captureDoodleExport(s.r)!;s.r.strokes[0].points[0].x=999;s.r.selectedIds=[];
        expect(request).toMatchObject({width:46,height:26,bounds:{minX:-13,minY:17}});expect(request.strokes[0].points[0].x).toBe(-10);
    });
    it('ignores empty/deleted selection and reports nonfinite coordinates',async()=>{
        const s=setup();s.r.selectedIds=['missing'];expect(await s.runtime.run()).toBe(false);expect(s.services.loading).not.toHaveBeenCalled();
        s.r.selectedIds=['a'];s.r.strokes[0].points[0].x=Infinity;expect(await s.runtime.run()).toBe(false);expect(s.services.error).toHaveBeenCalledOnce();
    });
    it('inserts only a prepared node and keeps replayable updates free of IDs/selection effects',async()=>{
        const s=setup(),gate=deferred<PreparedDoodleImage>();vi.mocked(s.services.prepare).mockReturnValue(gate.promise);
        const run=s.runtime.run();await Promise.resolve();expect(s.r.setNodes).not.toHaveBeenCalled();gate.resolve(s.image);expect(await run).toBe(true);
        const previous=[{id:'latest'} as CanvasNode],first=s.apply(previous);expect(s.apply(previous)).toEqual(first);
        expect(first[0]).toBe(previous[0]);expect(first[1]).toMatchObject({id:'node-1',nodeName:'涂鸦画板',type:'input-image',x:-13,y:17,content:'blob:ready',_contentAssetId:'full',width:200,height:100});
        expect(s.r.generateId).toHaveBeenCalledOnce();expect(s.r.setSelectedNodeId).toHaveBeenCalledOnce();expect(s.services.success).not.toHaveBeenCalled();
        s.r.nodesRef.current=first;s.runtime.reconcile();expect(s.services.success).toHaveBeenCalledOnce();expect(s.stop).toHaveBeenCalledOnce();s.runtime.cancel();expect(s.image.dispose).not.toHaveBeenCalled();
    });
    it('deduplicates repeated clicks until insertion is adopted',async()=>{
        const s=setup();const run=s.runtime.run();expect(await s.runtime.run()).toBe(false);await run;expect(await s.runtime.run()).toBe(false);
        s.r.nodesRef.current=s.apply();s.runtime.reconcile();expect(await s.runtime.run()).toBe(true);expect(s.services.encode).toHaveBeenCalledTimes(2);
    });
    it.each(['encoding','storage','queued'] as const)('cancels at %s and never writes/success-notifies another project',async stage=>{
        const s=setup(),encode=deferred<Blob>(),storage=deferred<PreparedDoodleImage>();
        if(stage==='encoding')vi.mocked(s.services.encode).mockReturnValue(encode.promise);
        if(stage==='storage')vi.mocked(s.services.prepare).mockReturnValue(storage.promise);
        const run=s.runtime.run();await Promise.resolve();if(stage==='queued')await run;
        s.r.document.replace('B',false);encode.resolve(new Blob(['late']));storage.resolve(s.image);await run;
        expect(s.services.success).not.toHaveBeenCalled();expect(s.services.error).not.toHaveBeenCalled();expect(s.stop).toHaveBeenCalledOnce();
        if(stage==='encoding')expect(s.services.prepare).not.toHaveBeenCalled();else expect(s.image.dispose).toHaveBeenCalledOnce();
        if(stage==='queued'){const p:CanvasNode[]=[];expect(s.apply(p)).toBe(p);}
    });
    it('old completion cannot clear a newer export loading state',async()=>{
        const s=setup(),gate=deferred<Blob>();vi.mocked(s.services.encode).mockReturnValueOnce(gate.promise);
        const old=s.runtime.run();s.r.document.replace('B',false);await s.runtime.run();gate.resolve(new Blob(['old']));await old;
        expect(await s.runtime.run()).toBe(false);s.r.nodesRef.current=s.apply();s.runtime.reconcile();expect(s.services.success).toHaveBeenCalledOnce();
    });
    it('disposes pending images on unmount but retains adopted URLs',async()=>{
        for(const adopted of [false,true]){const s=setup();await s.runtime.run();if(adopted)s.r.nodesRef.current=s.apply();s.runtime.dispose();s.runtime.activate();
            expect(s.image.dispose).toHaveBeenCalledTimes(adopted?0:1);expect(s.apply()).toEqual([]);}
    });
    it.each(['encode','prepare','commit'] as const)('recovers from %s failure without an empty node or stuck busy state',async stage=>{
        const s=setup();if(stage==='encode')vi.mocked(s.services.encode).mockRejectedValueOnce(new Error('failed'));
        if(stage==='prepare')vi.mocked(s.services.prepare).mockRejectedValueOnce(new Error('failed'));
        if(stage==='commit')vi.mocked(s.r.setNodes).mockImplementationOnce(()=>{throw new Error('failed');});
        expect(await s.runtime.run()).toBe(false);expect(s.services.error).toHaveBeenCalledOnce();expect(s.stop).toHaveBeenCalledOnce();
        expect(s.image.dispose).toHaveBeenCalledTimes(stage==='commit'?1:0);expect(await s.runtime.run()).toBe(true);
    });
});
