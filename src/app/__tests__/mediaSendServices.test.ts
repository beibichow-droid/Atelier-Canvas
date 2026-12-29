import { describe,it,expect,vi,beforeEach,afterEach } from 'vitest';
const mock=vi.hoisted(()=>({url:vi.fn(),history:vi.fn(),full:vi.fn(),save:vi.fn(),get:vi.fn(),closed:vi.fn()}));
vi.mock('../../utils/inputImageCanvasDrop',()=>({resolveUrlForInputImageCanvas:mock.url,resolveHistoryItemForInputImageCanvas:mock.history}));
vi.mock('../../utils/helpers',()=>({getFullBlobForDisplayUrl:mock.full}));
vi.mock('../../utils/assetStore',()=>({assetStore:{saveBlobAsset:mock.save,getAssetUrl:mock.get}}));
vi.mock('../../utils/compactGenVersions',()=>({notifyCompactLightboxClosed:mock.closed}));
vi.mock('../../utils/toastStore',()=>({toastError:vi.fn()}));
import { browserMediaSendServices as services } from '../mediaSend/mediaSendServices';
const drop={content:'preview',mediaType:'image',settings:{}};
describe('media send browser IO adapter',()=>{
    beforeEach(()=>{vi.resetAllMocks();mock.save.mockResolvedValue(true);mock.get.mockResolvedValue('blob:cached');});
    afterEach(()=>vi.unstubAllGlobals());
    it('uses the shared URL resolver with source metadata without duplicate reads',async()=>{
        mock.url.mockResolvedValue(drop);const options={assetId:'asset'};expect(await services.url('url',options,()=>true)).toBe(drop);expect(mock.url).toHaveBeenCalledExactlyOnceWith('url',options);expect(mock.full).not.toHaveBeenCalled();
    });
    it('persists full blob instead of display thumbnail and restores asset reference',async()=>{
        const blob=new Blob(['original']);mock.full.mockResolvedValue(blob);mock.url.mockResolvedValueOnce(null).mockResolvedValueOnce(drop);
        expect(await services.url('blob:display',{},()=>true)).toBe(drop);
        expect(mock.save).toHaveBeenCalledWith(expect.stringMatching(/^sendToCanvas_/),blob,'blob:display');
        expect(mock.url).toHaveBeenLastCalledWith('blob:cached',{assetId:mock.save.mock.calls[0][0]});
    });
    it('falls back to fetching the blob only if the full blob is unavailable',async()=>{
        const blob=new Blob(['fallback']),fetcher=vi.fn(async()=>({ok:true,blob:async()=>blob}));vi.stubGlobal('fetch',fetcher);
        mock.full.mockResolvedValue(null);mock.url.mockResolvedValueOnce(null).mockResolvedValueOnce(drop);
        await services.url('blob:display',{},()=>true);expect(fetcher).toHaveBeenCalledWith('blob:display');expect(mock.save.mock.calls[0][1]).toBe(blob);
    });
    it('does not attach an asset ID when persistence failed',async()=>{
        mock.full.mockResolvedValue(new Blob(['x']));mock.url.mockResolvedValue(null);mock.save.mockResolvedValue(false);
        expect(await services.url('blob:display',{},()=>true)).toBeNull();expect(mock.get).not.toHaveBeenCalled();expect(mock.url).toHaveBeenCalledOnce();
    });
    it('stops post-resolution and post-save work on project invalidation',async()=>{
        let current=true;mock.url.mockImplementation(async()=>{current=false;return null;});
        expect(await services.url('blob:x',{},()=>current)).toBeNull();expect(mock.full).not.toHaveBeenCalled();
        current=true;mock.url.mockResolvedValue(null);mock.full.mockResolvedValue(new Blob(['x']));mock.save.mockImplementation(async()=>{current=false;return true;});
        expect(await services.url('blob:x',{},()=>current)).toBeNull();expect(mock.get).not.toHaveBeenCalled();
    });
    it('notifies compact preview close synchronously',()=>{
        services.notifyClosed();expect(mock.closed).toHaveBeenCalledOnce();
    });
});
