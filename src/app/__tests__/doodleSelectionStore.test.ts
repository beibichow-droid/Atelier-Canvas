import { expect,it,vi } from 'vitest';
import { createDoodleSelectionStore } from '../doodleSelection/doodleSelectionStore';
it('keeps unselected snapshots stable and clears subscriptions correctly',()=>{
    const store=createDoodleSelectionStore(),listener=vi.fn(),unsubscribe=store.subscribe(listener),initial=store.getSnapshot();
    store.clear();expect(listener).not.toHaveBeenCalled();
    const selected=[{x:10,y:20}];store.publish({points:new Map([['selected',selected]]),bounds:null,marquee:null});
    expect(store.getPoints('selected')).toBe(selected);expect(store.getPoints('unselected')).toBeUndefined();
    store.clear();expect(store.getSnapshot()).toBe(initial);expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();store.publish({points:new Map(),bounds:null,marquee:null});expect(listener).toHaveBeenCalledTimes(2);
});
