import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({persist:vi.fn(),unregister:vi.fn()}));
vi.mock('../../utils/doodleInputImageExport',()=>({persistDoodleBlobToInputImageNode:mocks.persist}));
vi.mock('../../utils/helpers',()=>({unregisterDisplayUrlMappings:mocks.unregister}));
vi.mock('../../utils/toastStore',()=>({addToast:vi.fn(),removeToast:vi.fn(),toastSuccess:vi.fn(),toastError:vi.fn()}));
import {browserDoodleExportServices} from '../doodleExport/doodleExportServices';
const request={strokes:[],bounds:{minX:0,minY:0,maxX:100,maxY:50},width:100,height:50};
beforeEach(()=>{vi.resetAllMocks();vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});});
afterEach(()=>vi.restoreAllMocks());
const publish=(options:any,url='blob:private')=>options.setNodes((nodes:any[])=>nodes.map(node=>({...node,content:url,width:100,height:50,settings:{_assetId:'asset'},_contentAssetId:'asset'})));
it('prepares privately using the existing pipeline and releases unadopted URLs once',async()=>{
    mocks.persist.mockImplementation(async options=>{publish(options);return 'local';});
    const prepared=await browserDoodleExportServices.prepare(new Blob(['png']),request,'id',()=>true);
    expect(prepared).toMatchObject({content:'blob:private',width:100,height:50,assetId:'asset'});
    expect(mocks.persist.mock.calls[0][0]).toMatchObject({nodeId:'id',assetId:'doodle_board_id',wPx:100,hPx:50});
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();prepared.dispose();prepared.dispose();expect(URL.revokeObjectURL).toHaveBeenCalledOnce();expect(mocks.unregister).toHaveBeenCalledWith('blob:private');
});
it('cleans an already prepared URL if the project is invalidated before return',async()=>{
    let current=true;mocks.persist.mockImplementation(async options=>{publish(options);current=false;});
    await expect(browserDoodleExportServices.prepare(new Blob(),request,'id',()=>current)).rejects.toMatchObject({name:'AbortError'});
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:private');
});
it('cleans staged content on a late storage failure and never revokes an OSS URL',async()=>{
    mocks.persist.mockImplementationOnce(async options=>{publish(options);throw new Error('failed');});
    await expect(browserDoodleExportServices.prepare(new Blob(),request,'id',()=>true)).rejects.toThrow('failed');expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
    mocks.persist.mockImplementationOnce(async options=>publish(options,'https://example.test/asset.png'));
    const prepared=await browserDoodleExportServices.prepare(new Blob(),request,'id',()=>true);prepared.dispose();expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
});
it('does not start storage when invalidated during service loading',async()=>{
    await expect(browserDoodleExportServices.prepare(new Blob(),request,'id',()=>false)).rejects.toMatchObject({name:'AbortError'});expect(mocks.persist).not.toHaveBeenCalled();
});
