import { expect, it, vi } from 'vitest';
import { prepareErasedEditImageLayers } from './prepareErasedEditImageLayers';
import type { EditImageLayerRecord } from './editImageDomain';
function setup() {
 const layers=[{id:'a',content:'old',resultWidth:10,resultHeight:20},{id:'b',content:'other'}] as EditImageLayerRecord[];
 return {layers,layerId:'a',mask:new Blob(),labels:['red'],erase:vi.fn(async()=>({url:'output',width:30,height:0})),persist:vi.fn(async()=> 'stored'),current:vi.fn(()=>true)};
}
it('replaces only the active layer and preserves zero-dimension fallback and unrelated identity',async()=>{
 const o=setup();const result=await prepareErasedEditImageLayers(o);
 expect(result?.[0]).toEqual({...o.layers[0],content:'stored',resultWidth:30});
 expect(result?.[1]).toBe(o.layers[1]);expect(o.layers[0].content).toBe('old');
 expect(o.erase).toHaveBeenCalledWith(o.mask,o.labels);
});
it('does not start an already invalid task',async()=>{
 const o=setup();o.current.mockReturnValue(false);expect(await prepareErasedEditImageLayers(o)).toBeNull();expect(o.erase).not.toHaveBeenCalled();
});
it('does not persist a late generation after project or layer replacement',async()=>{
 const o=setup();o.erase.mockImplementation(async()=>{o.current.mockReturnValue(false);return {url:'late',width:1,height:1};});
 expect(await prepareErasedEditImageLayers(o)).toBeNull();expect(o.persist).not.toHaveBeenCalled();
});
it('does not return stale layers when invalidated during persistence',async()=>{
 const o=setup();o.persist.mockImplementation(async()=>{o.current.mockReturnValue(false);return 'late';});
 expect(await prepareErasedEditImageLayers(o)).toBeNull();
});
it('propagates failures for the caller to present only while current',async()=>{
 const o=setup();o.erase.mockRejectedValue(new Error('failed'));await expect(prepareErasedEditImageLayers(o)).rejects.toThrow('failed');
});
