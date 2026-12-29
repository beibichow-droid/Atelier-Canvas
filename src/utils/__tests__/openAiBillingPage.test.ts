import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const script = readFileSync(new URL('../../../src-tauri/src/openai_billing_page.js', import.meta.url), 'utf8');
const parse = (
    text: string,
    links = ['https://chatgpt.com/redeem?api_organization_id=org-test'],
    origin = 'https://platform.openai.com',
    pathname = '/settings/organization/billing/overview',
    inputs: string[] = [],
) => runInNewContext(script, {
    performance: { timeOrigin: 123 },
    location: { origin, pathname, search: '' },
    URL,
    URLSearchParams,
    document: {
        body: { innerText: text },
        querySelectorAll: (selector: string) => {
            if (selector === 'a[href]') return links.map(href => ({ href }));
            return inputs.map(value => ({ value, getAttribute: () => value }));
        },
    },
});

it('reads credit balance, never the wallet or next expiring amount', () => {
    expect(parse('API credit balance\n$71.70\n下一笔到期额度： US$20.00 ，到期日期为 2026年12月3日 。\nWallet balance\n$0.00')).toMatchObject({
        balance: 71.70, organizationId: 'org-test', nextExpiringBalance: 20, nextExpiresOn: '2026-12-03',
    });
});

it('accepts zero, grouped dollars, translated labels and English expiry dates', () => {
    expect(parse('API credit balance\n$0.00').balance).toBe(0);
    expect(parse('API 额度余额\nUS$1,234.56').balance).toBe(1234.56);
    expect(parse('API credit balance\n$9.72\nNext expiring credits: $9.72 expiring on Dec 3, 2026')).toMatchObject({
        balance: 9.72, nextExpiringBalance: 9.72, nextExpiresOn: '2026-12-03',
    });
});

it('signals organization fallback when billing overview has no org link, and reads org from general settings', () => {
    expect(parse('API credit balance\n$71.70', [])).toMatchObject({
        balance: 71.70, organizationId: null, needsOrganizationCheck: true,
    });
    expect(parse('API credit balance\n$71.70', ['https://example.com/redeem?api_organization_id=org-test'])).toMatchObject({
        balance: 71.70, organizationId: null, needsOrganizationCheck: true,
    });
    expect(parse('Organization ID\norg-vgHD9s87JqWjGSIH2HqseZ35', [], 'https://platform.openai.com', '/settings/organization/general')).toMatchObject({
        organizationId: 'org-vgHD9s87JqWjGSIH2HqseZ35',
    });
    expect(parse('General settings', [], 'https://platform.openai.com', '/settings/organization/general', ['org-vgHD9s87JqWjGSIH2HqseZ35'])).toMatchObject({
        organizationId: 'org-vgHD9s87JqWjGSIH2HqseZ35',
    });
});

it('does not turn login, missing balance, bad currency or wrong origin into zero', () => {
    for (const text of ['Sign in', 'Wallet balance\n$0.00', 'API credit balance\n€71.70', 'API credit balance\n$12.345']) {
        expect(parse(text).error).toBeTruthy();
    }
    expect(parse('API credit balance\n$71.70', undefined, 'https://auth.openai.com').error).toBeTruthy();
});

it('rejects ambiguous organizations', () => {
    expect(parse('API credit balance\n$71.70', ['https://chatgpt.com/redeem?api_organization_id=org-one', 'https://chatgpt.com/redeem?api_organization_id=org-two']).error).toBeTruthy();
});
