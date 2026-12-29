import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const script = readFileSync(new URL('../../../src-tauri/src/xyq_account_profile.js', import.meta.url), 'utf8');
function environment() {
    return {
        location: { origin: 'https://xyq.jianying.com' }, URL, AbortSignal,
        document: { cookie: 'msToken=fixture-session; s_v_web_id=fixture-fp' },
        localStorage: { getItem: () => null }, sessionStorage: { getItem: () => null },
        window: { byted_acrawler: { sign: vi.fn(() => ({ a_bogus: 'fixture-signature' })) } },
        fetch: vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 0, data: { user_id: '123' } }) }),
    };
}
describe('小云雀网页登录回传', () => {
    it('在登录网页会话内检查账户，保留网站参数，回传结果不含会话凭据', async () => {
        const env = environment();
        const result = await runInNewContext(script, env);
        const [address, options] = env.fetch.mock.calls[0];
        expect(new URL(address).origin).toBe('https://xyq.jianying.com');
        expect(new URL(address).pathname).toBe('/passport/web/account/info/');
        expect(new URL(address).searchParams.get('msToken')).toBe('fixture-session');
        expect(new URL(address).searchParams.get('a_bogus')).toBe('fixture-signature');
        expect(options.credentials).toBe('include'); expect(options.headers.appid).toBe('795647');
        expect(result.profile.data.user_id).toBe('123');
        expect(JSON.stringify(result)).not.toMatch(/fixture-session|fixture-fp|fixture-signature/);
    });
    it('正在授权跳转时等待原站返回，不在其他网站读取或发送账号信息', async () => {
        const env = environment(); env.location.origin = 'https://open.douyin.com';
        expect(await runInNewContext(script, env)).toEqual({ pending: true });
        expect(env.fetch).not.toHaveBeenCalled();
    });
    it('拒绝和网络错误不当作成功', async () => {
        const env = environment();
        env.fetch.mockResolvedValueOnce({ ok: false, status: 401 });
        expect(await runInNewContext(script, env)).toEqual({ ok: false, status: 401, profile: null });
        env.fetch.mockRejectedValueOnce(new Error('timeout'));
        await expect(runInNewContext(script, env)).rejects.toThrow('timeout');
    });
});
