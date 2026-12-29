import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { apiConfigManager } from '../../config/api.manager';
import { getStudioHomeChat, resolveStudioHomeApiKey } from '../../app/studioShell/studioHomeChat';
import { loadPlatformGroupTokens, loadPricingCache } from '../../utils/platformGroupTokens';
import { createNetworkChecks, diagnosticOrigin, runNetworkCheck } from './networkDiagnostics';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: {
    getGlobalBaseUrl: vi.fn(), getGlobalApiKey: vi.fn(), getConfigById: vi.fn(), getResolvedModelBaseUrl: vi.fn(),
} }));
vi.mock('../../app/studioShell/studioHomeChat', () => ({
    getStudioHomeChat: vi.fn(() => ({ modelId: 'chat-model', platformGroup: 'chat-group' })),
    resolveStudioHomeApiKey: vi.fn(),
}));
vi.mock('../../app/studioShell/studioHomeLocalSkill', () => ({ getStudioHomeLocalSkill: () => ({ modelId: 'harness-model' }) }));
vi.mock('../../utils/promptEnhance', () => ({ resolveEnhanceChatModelId: (id: string) => id }));
vi.mock('../../utils/platformGroupTokens', async importOriginal => ({
    ...await importOriginal<typeof import('../../utils/platformGroupTokens')>(), loadPlatformGroupTokens: vi.fn(), loadPricingCache: vi.fn(),
}));
vi.mock('../../utils/tauriProxy', () => ({ ensureBuiltinHttpProxy: async () => {} }));

const origin = 'https://api.soonstudio.ai';
const row = (label: string, checks = createNetworkChecks(origin, 'agent-model', 'agent-group')) => checks.find(check => check.label === label)!;
const reply = (body: unknown, status = 200, url = origin + '/v1/models') => ({
    status, httpVersion: 'HTTP/1.1', finalURL: url, body: JSON.stringify(body),
});
beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(apiConfigManager.getGlobalBaseUrl).mockReturnValue('https://soonstudio.ai');
    vi.mocked(apiConfigManager.getGlobalApiKey).mockReturnValue('main-key');
    vi.mocked(loadPlatformGroupTokens).mockReturnValue([]);
    vi.mocked(loadPricingCache).mockReturnValue(null);
    vi.mocked(apiConfigManager.getConfigById).mockImplementation(id => ({ id, modelName: id, type: 'Chat', key: '', url: origin, provider: 'test' }));
    vi.mocked(apiConfigManager.getResolvedModelBaseUrl).mockReturnValue(origin);
    vi.mocked(resolveStudioHomeApiKey).mockReturnValue('model-key');
});

describe('desktop network diagnostics', () => {
    it('preserves configured paths and regional gateways and rejects credential-bearing URLs', () => {
        expect(diagnosticOrigin('https://api-hk.soonstudio.ai/v1')).toBe('https://api-hk.soonstudio.ai');
        expect(diagnosticOrigin('https://soonstudio.ai/v1')).toBe(origin);
        expect(diagnosticOrigin('https://example.org:8443/api/v1/')).toBe('https://example.org:8443/api/v1');
        expect(diagnosticOrigin('http://localhost:1234/v1')).toBe('http://localhost:1234/v1');
        for (const url of ['http://soonstudio.ai', 'https://user@soonstudio.ai', 'https://soonstudio.ai:1234', 'https://example.org/?key=fixture']) expect(diagnosticOrigin(url)).toBeUndefined();
        expect(createNetworkChecks('https://example.org')).toEqual([]);
    });

    it('isolates the main credential from channel tokens and the public Fal probes', async () => {
        vi.mocked(loadPlatformGroupTokens).mockReturnValue(['fal', 'media', 'origin'].map(group => ({ group, key: group + '-key', name: group, updatedAt: 0 })));
        vi.mocked(loadPricingCache).mockReturnValue({ source: 'soonstudio', usableGroups: ['advertised'] } as ReturnType<typeof loadPricingCache>);
        vi.mocked(invoke).mockImplementation(async (command, payload) => {
            if (command === 'diagnose_gateway_dns') return 2;
            if (command === 'probe_remote_media_prefix') {
                expect(Object.keys(payload!)).toEqual(['url']);
                return { bytes: [137, 80, 78, 71, 13, 10, 26, 10] };
            }
            const { method, url, headers } = (payload as { args: { method: string; url: string; headers: Record<string,string> } }).args;
            expect(method).toBe('GET');
            if (url.includes('/health?')) {
                expect(headers).toEqual({});
                return reply({ groups: { fal: { live: false } } }, 200, url);
            }
            expect(new URL(url).origin).toBe(origin);
            if (url.endsWith('/balance')) {
                expect(headers.Authorization).toBe('Bearer fal-key');
                return reply({ object: 'account_balance', balance: 0 }, 200, url);
            }
            if (headers.Authorization === 'Bearer media-key') return reply({}, 403);
            const ids = headers.Authorization === 'Bearer main-key' ? ['m'] : ['a', 'b'];
            return reply({ data: ids.map(id => ({ id, groups: ['origin'] })) });
        });
        const checks = createNetworkChecks(origin);
        expect(checks.filter(c => c.section === '平台渠道').map(c => c.label)).toEqual(['fal', 'media', 'origin', 'advertised']);
        const results = await Promise.all(checks.filter(c => c.section !== '画布功能').map(async c => [c.label, await c.run()] as const));
        const byLabel = Object.fromEntries(results);
        expect(byLabel['默认 Key · 模型 API'].detail).toContain('1');
        expect(byLabel['默认 Key · 模型声明的渠道'].detail).toBe('origin');
        expect(byLabel.fal.detail).toContain('2');
        expect(byLabel.media.state).toBe('failed');
        expect(byLabel.advertised.state).toBe('skipped');
        expect(byLabel['Fal 密钥认证'].state).toBe('ok');
        const nativeGets = vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'proxy_fetch_raw');
        expect(nativeGets).toHaveLength(6);
    });

    it('uses each feature’s selected model and group and shares identical catalog requests', async () => {
        vi.mocked(invoke).mockResolvedValue(reply({ data: [{ id: 'agent-model' }, { id: 'harness-model' }] }));
        const checks = createNetworkChecks(origin, 'agent-model', 'agent-group').filter(c => c.section === '画布功能');
        const result = await Promise.all(checks.map(c => c.run()));
        expect(result.map(r => r.state)).toEqual(['skipped', 'ok', 'ok']);
        expect(result.map(r => r.detail.split(' · ')[0])).toEqual(['chat-model', 'agent-model', 'harness-model']);
        expect(resolveStudioHomeApiKey).toHaveBeenCalledWith(expect.objectContaining({ id: 'agent-model' }), false, 'agent-group');
        expect(resolveStudioHomeApiKey).toHaveBeenCalledWith(expect.objectContaining({ id: 'harness-model' }), true, 'chat-group');
        expect(vi.mocked(invoke)).toHaveBeenCalledTimes(1);
        expect(getStudioHomeChat).toHaveBeenCalled();
    });

    it('does not forward a default gateway key to a model on an independent server', async () => {
        vi.mocked(apiConfigManager.getResolvedModelBaseUrl).mockReturnValue('https://other.example/v1');
        vi.mocked(resolveStudioHomeApiKey).mockReturnValue('main-key');
        expect(await row('Agent').run()).toMatchObject({ state: 'skipped', detail: expect.stringContaining('独立接口缺少专用密钥') });
        expect(invoke).not.toHaveBeenCalled();
    });

    it('distinguishes a Runware channel wildcard from an individually listed model', async () => {
        const id = 'runware:anthropic-claude-opus-5-5';
        vi.mocked(apiConfigManager.getConfigById).mockReturnValue({ id, type: 'Chat', provider: 'Runware', modelName: 'anthropic:claude@opus-5.5', key: '', url: origin });
        vi.mocked(invoke).mockResolvedValue(reply({ data: [{ id: 'runware/*' }] }));
        expect(await row('Agent', createNetworkChecks(origin, id)).run()).toMatchObject({ state: 'skipped', detail: expect.stringContaining('runware/*') });
        vi.mocked(invoke).mockResolvedValue(reply({ data: [{ id: 'runware/anthropic-claude-opus-5-5' }] }));
        expect(await row('Agent', createNetworkChecks(origin, id)).run()).toMatchObject({ state: 'ok' });
    });

    it('distinguishes TLS reachability from missing authentication and reports only safe errors', async () => {
        vi.mocked(apiConfigManager.getGlobalApiKey).mockReturnValue('');
        vi.mocked(invoke).mockResolvedValue(reply({}, 401));
        const checks = createNetworkChecks(origin);
        expect(await row('TLS 与 HTTP 协议', checks).run()).toMatchObject({ state: 'ok', detail: expect.stringContaining('HTTP/1.1') });
        expect(await row('默认 Key · 模型 API', checks).run()).toMatchObject({ state: 'skipped' });
        expect(await row('Fal 密钥认证', checks).run()).toMatchObject({ state: 'skipped' });
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(invoke).toHaveBeenCalledWith('proxy_fetch_raw', { args: expect.objectContaining({ headers: {} }) });
        vi.mocked(invoke).mockRejectedValue(new Error('TLS handshake failed with private-fixture'));
        expect(await runNetworkCheck(row('TLS 与 HTTP 协议'))).toMatchObject({ state: 'failed', detail: 'TLS 握手失败' });
    });

    it('does not attach platform credentials or Fal checks to a custom API', async () => {
        const base = 'https://example.org/path/v1';
        vi.mocked(apiConfigManager.getGlobalBaseUrl).mockReturnValue(base);
        vi.mocked(invoke).mockResolvedValue(reply({ data: [] }, 200, base + '/models'));
        const checks = createNetworkChecks(base);
        expect(checks.some(c => c.section === '平台渠道' || c.section === 'Fal 服务')).toBe(false);
        expect(await row('默认 Key · 模型 API', checks).run()).toMatchObject({ state: 'skipped' });
        expect(invoke).toHaveBeenCalledWith('proxy_fetch_raw', { args: expect.objectContaining({ url: base + '/models', headers: { Authorization: 'Bearer main-key' } }) });
    });
});
