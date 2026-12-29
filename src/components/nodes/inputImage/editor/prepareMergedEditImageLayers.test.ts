import { expect, it, vi } from 'vitest';
import { prepareMergedEditImageLayers } from './prepareMergedEditImageLayers';
import type { EditImageLayerRecord } from './editImageDomain';
function setup() {
 const options={source:'base',width:100,height:80,opacity:0.5,layers:[{id:'old'}] as EditImageLayerRecord[],resolveSource:vi.fn(async()=> 'resolved'),current:vi.fn(()=>true),generateId:vi.fn(()=> 'new')};
 const merge=vi.fn(async()=>({contentRef:'merged',blob:new Blob(),width:200,height:160}));return {options,merge};
}
it('appends a layer with canvas bounds and output dimensions without mutating source layers',async()=>{
 const t=setup();const result=await prepareMergedEditImageLayers(t.options,t.merge);
 expect(result?.nextLayers[0]).toBe(t.options.layers[0]);expect(t.options.layers).toHaveLength(1);
 expect(result?.nextLayers[1]).toMatchObject({id:'new',name:'合并图层',bounds:{x:0,y:0,width:100,height:80},resultWidth:200,resultHeight:160,opacity:100,visible:true});
 expect(t.merge).toHaveBeenCalledWith('resolved',100,80,0.5,t.options.layers);
});
it('does not resolve an invalid task',async()=>{
 const t=setup();t.options.current.mockReturnValue(false);expect(await prepareMergedEditImageLayers(t.options,t.merge)).toBeNull();expect(t.options.resolveSource).not.toHaveBeenCalled();
});
it('does not rasterize if source resolution outlives the layer snapshot',async()=>{
 const t=setup();t.options.resolveSource.mockImplementation(async()=>{t.options.current.mockReturnValue(false);return 'late';});
 expect(await prepareMergedEditImageLayers(t.options,t.merge)).toBeNull();expect(t.merge).not.toHaveBeenCalled();
});
it('does not allocate a layer identity for a stale raster result',async()=>{
 const t=setup();t.merge.mockImplementation(async()=>{t.options.current.mockReturnValue(false);return {contentRef:'late',blob:new Blob(),width:1,height:1};});
 expect(await prepareMergedEditImageLayers(t.options,t.merge)).toBeNull();expect(t.options.generateId).not.toHaveBeenCalled();
});
it('propagates raster failures to the existing UI handler',async()=>{
 const t=setup();t.merge.mockRejectedValue(new Error('raster'));await expect(prepareMergedEditImageLayers(t.options,t.merge)).rejects.toThrow('raster');
});
