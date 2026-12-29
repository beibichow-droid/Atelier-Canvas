import { describe, expect, it } from 'vitest';
import { appendRequestHeaders, providerHeaderRecord, validateProviderHeaders } from './providerHeaders';

describe('服务商自定义请求头', () => {
    it('保留 User-Agent，拒绝认证头和重复项', () => {
        expect(validateProviderHeaders([{ name: 'User-Agent', value: 'Canvas/1.0' }])).toBeNull();
        expect(providerHeaderRecord([{ name: 'User-Agent', value: 'Canvas/1.0' }])).toEqual({ 'User-Agent': 'Canvas/1.0' });
        expect(validateProviderHeaders([{ name: 'Authorization', value: 'Bearer secret' }])).toMatch(/管理/);
        expect(validateProviderHeaders([{ name: 'X-Title', value: 'a' }, { name: 'x-title', value: 'b' }])).toMatch(/重复/);
    });

    it('补充请求头时不覆盖已有认证', () => {
        const headers = appendRequestHeaders(
            { Authorization: 'Bearer live', 'Content-Type': 'application/json' },
            { 'User-Agent': 'Canvas/1.0', Authorization: 'Bearer other' },
        );
        expect(headers).toEqual({ Authorization: 'Bearer live', 'Content-Type': 'application/json', 'User-Agent': 'Canvas/1.0' });
    });
});
