import { beforeEach, expect, it, vi } from 'vitest';
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../utils/tauriProxy', () => ({ fetchWithTauriProxy: request }));
import { testAliyunConnection } from './aliyunConnectionTest';

beforeEach(() => request.mockReset());

it.each(['https://dashscope.aliyuncs.com', 'https://workspace.cn-beijing.maas.aliyuncs.com/api/v1'])('uses one read-only task query at %s', async base => {
    request.mockResolvedValue(Response.json({ output: { task_id: '00000000-0000-4000-8000-000000000000', task_status: 'UNKNOWN' } }));
    expect(await testAliyunConnection(base, 'fixture-key')).toMatchObject({ success: true, message: expect.stringContaining('未创建生成任务') });
    expect(request).toHaveBeenCalledExactlyOnceWith(`${base.replace(/\/api\/v1$/, '')}/api/v1/tasks/00000000-0000-4000-8000-000000000000`, {
        method: 'GET', headers: { Authorization: 'Bearer fixture-key' },
    });
});

it.each([
    [401, { code: 'InvalidApiKey', message: 'Invalid API-key provided.' }, '所属地域'],
    [403, { code: 'Endpoint.AccessDenied', message: 'Workspace endpoint access denied.' }, '业务空间'],
    [404, {}, 'BASE URL'],
    [500, { code: 'InternalError', message: 'upstream error' }, 'InternalError'],
    [500, { error: 'proxy_dashscope_request not allowed. Command not found' }, 'proxy_dashscope_request not allowed'],
    [502, { error: { message: 'desktop proxy unavailable' } }, 'desktop proxy unavailable'],
    [500, {}, '代理或上游服务错误'],
    [200, { data: [] }, 'BASE URL'],
    [200, { code: 'InvalidApiKey', output: { task_status: 'UNKNOWN' } }, 'InvalidApiKey'],
] as const)('rejects HTTP %s without treating arbitrary responses as success', async (status, body, hint) => {
    request.mockResolvedValue(Response.json(body, { status }));
    expect(await testAliyunConnection('https://dashscope.aliyuncs.com', 'fixture-key')).toMatchObject({ success: false, message: expect.stringContaining(hint) });
});

it('handles non-JSON and network failures without exposing credentials', async () => {
    request.mockResolvedValueOnce(new Response('<html>Not found</html>', { status: 404 })).mockRejectedValueOnce(new Error('Failed to fetch fixture-key'));
    expect(await testAliyunConnection('https://dashscope.aliyuncs.com', 'fixture-key')).toMatchObject({ success: false });
    const result = await testAliyunConnection('https://dashscope.aliyuncs.com', 'fixture-key');
    expect(result.success).toBe(false);
    expect(result.message).not.toContain('fixture-key');
});
