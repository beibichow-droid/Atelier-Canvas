import { it,expect,vi } from 'vitest';
import { createDoodleTransientStore } from '../doodleTool/doodleTransientStore';
it('isolates draft/HUD subscribers and coalesces cursor updates',()=>{
    const queue=new Map<number,FrameRequestCallback>();let id=0;
    const store=createDoodleTransientStore({request:cb=>{queue.set(++id,cb);return id;},cancel:id=>{queue.delete(id);}});
    const draft=vi.fn(),hud=vi.fn();store.subscribeDraft(draft);store.subscribeHud(hud);
    for(let i=0;i<200;i++)store.setHud({x:i,y:i});expect(queue.size).toBe(1);expect(draft).not.toHaveBeenCalled();expect(hud).not.toHaveBeenCalled();
    [...queue.values()].forEach(cb=>cb(0));queue.clear();expect(store.getHud()).toEqual({x:199,y:199});expect(hud).toHaveBeenCalledOnce();
    store.setDraft({mode:'brush',points:[],input:[]});expect(draft).toHaveBeenCalledOnce();expect(hud).toHaveBeenCalledOnce();
    store.setHud({x:800,y:800});store.setHud(null);expect(queue.size).toBe(0);expect(store.getHud()).toBeNull();
});
