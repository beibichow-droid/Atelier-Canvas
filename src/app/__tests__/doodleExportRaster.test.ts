import {afterEach,it,expect,vi} from 'vitest';
import {encodeDoodleExport} from '../doodleExport/doodleExportRaster';
const request={strokes:[],bounds:{minX:0,minY:0,maxX:100,maxY:50},width:100,height:50};
afterEach(()=>vi.unstubAllGlobals());
it.each(['context','null-blob','throw'] as const)('reports %s failure and releases the raster surface',async failure=>{
    const canvas={width:0,height:0,getContext:()=>failure==='context'?null:{fillRect:vi.fn()},toBlob:(callback:(blob:Blob|null)=>void)=>{if(failure==='throw')throw new Error('encode');callback(null);}};
    vi.stubGlobal('document',{createElement:()=>canvas});await expect(encodeDoodleExport(request)).rejects.toThrow();expect(canvas.width).toBe(0);expect(canvas.height).toBe(0);
});
