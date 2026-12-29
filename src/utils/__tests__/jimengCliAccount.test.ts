import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../jimengCliUrl', () => ({ ensureJimengCliProxy: vi.fn(), JIMENG_CLI_BUILTIN_PROXY_URL: 'http://127.0.0.1:9531' }));
import { getJimengCanvasAccountSnapshot, requestJimengCanvasAccount } from '../jimengCanvasAccount';
afterEach(() => vi.unstubAllGlobals());

it('shares concurrent status reads and invalidates an in-flight old balance on logout', async () => {
    let complete!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { complete = resolve; }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'logged_out' }))));
    const first = requestJimengCanvasAccount('status');
    const second = requestJimengCanvasAccount('status');
    expect(first).toBe(second);
    await Promise.resolve();
    await requestJimengCanvasAccount('logout');
    complete(new Response(JSON.stringify({ userId: 123, credits: { available: '626' } })));
    await first;
    expect(getJimengCanvasAccountSnapshot()).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
});

it('uses the canvas account endpoint for server-verified membership', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({userId:123,isVip:true,vipLevel:'standard'}))));
    expect(await requestJimengCanvasAccount('status')).toEqual({userId:123,isVip:true,vipLevel:'standard'});
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:9531/api/jimeng/canvas/auth/status', expect.any(Object));
});
it.each([{userId:0},{loggedIn:true},{total_credit:1104,user_id:123}])('never mistakes cached/legacy/local authorization for verified account: %j',async data=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify(data))));
    await expect(requestJimengCanvasAccount('status')).rejects.toThrow('有效账号');
});
it('keeps official authorization errors visible instead of displaying cached membership',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({error:'service access denied'}),{status:403})));
    await expect(requestJimengCanvasAccount('status')).rejects.toThrow('service access denied');
});
it('uses the current canvas challenge to finish authorization',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({status:'logged_in'}))));
    await requestJimengCanvasAccount('wait','current-device-code');
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toEqual({device_code:'current-device-code'});
});
