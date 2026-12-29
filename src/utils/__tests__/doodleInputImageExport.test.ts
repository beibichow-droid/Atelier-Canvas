import { beforeEach,afterEach,describe,it,expect,vi } from 'vitest';
import type { CanvasNode } from '../../types';
const mocks=vi.hoisted(()=>({init:vi.fn(),save:vi.fn(),resize:vi.fn(),upload:vi.fn(),ensure:vi.fn(),disk:vi.fn(),register:vi.fn(),unregister:vi.fn(),oss:vi.fn()}));
vi.mock('../assetStore',()=>({assetStore:{init:mocks.init,saveBlobAsset:mocks.save}}));
vi.mock('../helpers',()=>({resizeBlobForDisplay:mocks.resize,registerDisplayUrlAssetId:mocks.register,unregisterDisplayUrlMappings:mocks.unregister,PREVIEW_CALLBACK_MAX_DIM:1280,PREVIEW_CALLBACK_QUALITY:.85}));
vi.mock('../imageOptimizer',()=>({calcInputImageNodeDisplaySize:()=>({width:200,height:100})}));
vi.mock('../mediaHostingOss',()=>({isGlobalOssUploadEnabled:mocks.oss}));
vi.mock('../globalOssMaterial',()=>({OSS_UPLOADING_SETTING_KEY:'uploading',uploadBlobUrlToGlobalMaterialImage:mocks.upload,buildUrlOnlyNodePatch:(url:string,settings:unknown)=>({content:url,settings:{...(settings as object),uploading:false,urlOnly:true}})}));
vi.mock('../editImageHistoryLocalCache',()=>({patchInputImageAssetSettings:(settings:unknown,id:string)=>({...settings as object,_localCacheAssetId:id})}));
vi.mock('../../hooks/useCacheDirectory',()=>({ensureCacheRootReadyForWrite:mocks.ensure,localCacheManager:{isAvailable:()=>true,saveAsset:mocks.disk}}));
import { persistDoodleBlobToInputImageNode } from '../doodleInputImageExport';
beforeEach(()=>{
    vi.resetAllMocks();mocks.init.mockResolvedValue(undefined);mocks.save.mockResolvedValue(true);mocks.resize.mockImplementation(async b=>b);mocks.upload.mockResolvedValue('https://example.test/export.png');mocks.ensure.mockResolvedValue(undefined);mocks.disk.mockResolvedValue(true);mocks.oss.mockReturnValue(false);
    vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:preview');vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
});
afterEach(()=>vi.restoreAllMocks());
function setup(){let nodes=[{id:'target',type:'input-image',settings:{custom:'keep'}}] as CanvasNode[];let current=true;
    const options={blob:new Blob(['png'],{type:'image/png'}),nodeId:'target',wPx:46,hPx:26,isCurrent:()=>current,setNodes:(update:CanvasNode[]|((p:CanvasNode[])=>CanvasNode[]))=>{nodes=typeof update==='function'?update(nodes):update;}};
    return{options,nodes:()=>nodes,cancel:()=>{current=false;}};
}
describe('shared doodle image persistence safety',()=>{
    it('retains local preview/original asset metadata and display dimensions',async()=>{
        const s=setup();expect(await persistDoodleBlobToInputImageNode(s.options)).toBe('local');
        expect(s.nodes()[0]).toMatchObject({content:'blob:preview',width:200,height:100,_contentAssetId:'doodle_board_target',settings:{imageSize:'46×26',_localCacheAssetId:'doodle_board_target',uploading:false}});
        expect(mocks.disk).toHaveBeenCalledOnce();expect(mocks.register).toHaveBeenCalledWith('blob:preview','doodle_board_target');expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    });
    it('uses OSS URL-only settings and releases its upload URL',async()=>{
        const s=setup();mocks.oss.mockReturnValue(true);expect(await persistDoodleBlobToInputImageNode(s.options)).toBe('oss');
        expect(s.nodes()[0]).toMatchObject({content:'https://example.test/export.png',settings:{custom:'keep',urlOnly:true,uploading:false}});
        expect(mocks.save).not.toHaveBeenCalled();expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
    });
    it.each(['null','reject'] as const)('falls back locally when OSS returns %s',kind=>{
        const s=setup();mocks.oss.mockReturnValue(true);if(kind==='null')mocks.upload.mockResolvedValue(null);else mocks.upload.mockRejectedValue(new Error('offline'));
        return expect(persistDoodleBlobToInputImageNode(s.options)).resolves.toBe('local');
    });
    it('keeps IDB fallback if disk is unavailable, but surfaces IDB failure',async()=>{
        const s=setup();mocks.ensure.mockRejectedValue(new Error('disk'));await expect(persistDoodleBlobToInputImageNode(s.options)).resolves.toBe('local');
        mocks.save.mockResolvedValue(false);await expect(persistDoodleBlobToInputImageNode(s.options)).rejects.toThrow('本地缓存写入失败');
    });
    it('keeps a successful disk copy usable when IDB rejects the write',async()=>{
        const s=setup();mocks.save.mockResolvedValue(false);await expect(persistDoodleBlobToInputImageNode(s.options)).resolves.toBe('local');
        expect(s.nodes()[0]._contentAssetId).toBe('doodle_board_target');
    });
    it.each(['init','save','ensure','disk','resize','upload'] as const)('stops after cancellation during %s',stage=>{
        const s=setup();if(stage==='upload')mocks.oss.mockReturnValue(true);
        mocks[stage].mockImplementation(async()=>{s.cancel();return stage==='resize'?s.options.blob:true;});
        return expect(persistDoodleBlobToInputImageNode(s.options)).rejects.toMatchObject({name:'AbortError'}).then(()=>{
            expect(s.nodes()[0].content).toBeUndefined();expect(mocks.register).not.toHaveBeenCalled();
            if(stage==='upload'){expect(mocks.save).not.toHaveBeenCalled();expect(URL.revokeObjectURL).toHaveBeenCalledOnce();}
        });
    });
    it('retains the existing caller contract when no lifecycle guard is passed',async()=>{
        const s=setup();const {isCurrent,...options}=s.options;await expect(persistDoodleBlobToInputImageNode(options)).resolves.toBe('local');
    });
    it('releases a preview if a synchronous destination setter throws',async()=>{
        const s=setup();s.options.setNodes=()=>{throw new Error('setter');};await expect(persistDoodleBlobToInputImageNode(s.options)).rejects.toThrow('setter');
        expect(mocks.unregister).toHaveBeenCalledWith('blob:preview');expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
    });
});
