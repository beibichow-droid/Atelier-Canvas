import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    applyPushedGoogleWebsiteBilling,
    extractGoogleBillingAccountId,
    formatGoogleCreditAmount,
    googleCreditsPageUrl,
    importGoogleCreditsFromCsv,
    loadGoogleWebsiteBilling,
    parseGoogleCloudCreditsCsv,
    trackGoogleBillingResponse,
} from '../googleWebsiteBilling';

let store: Map<string, string>;

beforeEach(() => {
    store = new Map();
    const storage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
    };
    const events = new EventTarget();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', {
        localStorage: storage,
        dispatchEvent: events.dispatchEvent.bind(events),
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Google Cloud Credits sync, CSV import & DOM reader', () => {
    it('extracts billing account IDs from raw strings and full Google Cloud Console URLs', () => {
        expect(extractGoogleBillingAccountId('01128c-a8a803-e981cd')).toBe('01128C-A8A803-E981CD');
        expect(
            extractGoogleBillingAccountId(
                'https://console.cloud.google.com/billing/01128C-A8A803-E981CD/credits/all?organizationId=0',
            ),
        ).toBe('01128C-A8A803-E981CD');
        expect(extractGoogleBillingAccountId('invalid')).toBe('');
        expect(googleCreditsPageUrl('01128C-A8A803-E981CD')).toBe(
            'https://console.cloud.google.com/billing/01128C-A8A803-E981CD/credits/all',
        );
        expect(formatGoogleCreditAmount(3134.9, '$')).toBe('$3,134.90');
    });

    it('parses Chinese and English Google Cloud Credits CSV exports and skips expired rows', () => {
        const zhCsv = [
            '\uFEFF赠金名称,状态,剩余百分比,剩余金额,原始值,类型,赠金 ID,使用范围',
            '"迎新赠金","可用","100%","$2,351.17","$2,351.17","一次性","Starter:Credit-01128C-A8A803-E981CD","特定使用情况"',
            '"Google Developer Program premium benefit - CREDIT_TYPE_MONTHLY","可用","100%","$783.73","$783.73","一次性","c8a6f187-test","整个 Google Cloud"',
            '"旧试用赠金","已过期","0%","$500.00","$500.00","一次性","old-credit","整个 Google Cloud"',
        ].join('\n');

        const parsed = importGoogleCreditsFromCsv(zhCsv);
        expect(parsed.balance).toBe(3134.9);
        expect(parsed.originalTotal).toBe(3134.9);
        expect(parsed.currency).toBe('$');
        expect(parsed.billingAccountId).toBe('01128C-A8A803-E981CD');
        expect(parsed.credits).toHaveLength(2);
        expect(loadGoogleWebsiteBilling().snapshot?.balance).toBe(3134.9);

        const enCsv = [
            'Credit name,Status,Remaining value,Original value,Credit ID',
            '"Free Trial","Available","HK$1,200.50","HK$2,350.00","trial-1"',
            '"Expired Bonus","Expired","HK$100.00","HK$100.00","exp-1"',
        ].join('\n');
        const enParsed = parseGoogleCloudCreditsCsv(enCsv, '01128C-A8A803-E981CD');
        expect(enParsed.balance).toBe(1200.5);
        expect(enParsed.currency).toBe('HK$');
        expect(enParsed.credits).toHaveLength(1);
    });

    it('google_billing_page.js extracts active credits and sums remaining balance from Google Cloud Console DOM', () => {
        const script = readFileSync(
            resolve(process.cwd(), 'src-tauri/src/google_billing_page.js'),
            'utf8',
        );
        const makeEl = (text: string, children: Record<string, unknown[]> = {}) => ({
            innerText: text,
            textContent: text,
            querySelector: (sel: string) => (children[sel]?.[0] as unknown) ?? null,
            querySelectorAll: (sel: string) => children[sel] ?? [],
        });

        const headerRow = makeEl('', {
            'th, [role="columnheader"]': [
                makeEl('赠金名称'),
                makeEl('状态'),
                makeEl('剩余百分比'),
                makeEl('剩余金额'),
                makeEl('原始值'),
                makeEl('类型'),
                makeEl('赠金 ID'),
            ],
        });
        const row1 = makeEl('', {
            'td, [role="cell"], [role="gridcell"]': [
                makeEl('迎新赠金'),
                makeEl('可用'),
                makeEl('100%'),
                makeEl('$2,351.17'),
                makeEl('$2,351.17'),
                makeEl('一次性'),
                makeEl('Starter:Credit-01128C-A8A803-E981CD'),
            ],
        });
        const row2 = makeEl('', {
            'td, [role="cell"], [role="gridcell"]': [
                makeEl('Google Developer Program premium benefit - CREDIT_TYPE_MONTHLY'),
                makeEl('可用'),
                makeEl('100%'),
                makeEl('$783.73'),
                makeEl('$783.73'),
                makeEl('一次性'),
                makeEl('c8a6f187-test'),
            ],
        });
        const expiredRow = makeEl('', {
            'td, [role="cell"], [role="gridcell"]': [
                makeEl('过期赠金'),
                makeEl('已过期'),
                makeEl('0%'),
                makeEl('$99.00'),
                makeEl('$99.00'),
                makeEl('一次性'),
                makeEl('expired-1'),
            ],
        });
        const table = makeEl('', {
            'thead tr': [headerRow],
            'tbody tr, [role="rowgroup"]:not(:first-child) [role="row"]': [row1, row2, expiredRow],
        });

        const doc = {
            body: { innerText: '赠金 剩余金额 $2,351.17 $783.73' },
            querySelector: () => null,
            querySelectorAll: (sel: string) =>
                sel.includes('table') ? [table] : [],
        };
        const run = new Function('location', 'document', 'performance', `return (${script});`);
        const result = run(
            {
                origin: 'https://console.cloud.google.com',
                pathname: '/billing/01128C-A8A803-E981CD/credits/all',
            },
            doc,
            { timeOrigin: 12345 },
        );

        expect(result).toMatchObject({
            balance: 3134.9,
            originalTotal: 3134.9,
            currency: '$',
            billingAccountId: '01128C-A8A803-E981CD',
        });
        expect(result.credits).toHaveLength(2);
    });

    it('schedules delayed billing sync only after successful Google official generation POST responses', async () => {
        applyPushedGoogleWebsiteBilling({
            balance: 3134.9,
            originalTotal: 3134.9,
            currency: '$',
            billingAccountId: '01128C-A8A803-E981CD',
            credits: [],
            source: 'extension',
            checkedAt: Date.now() - 600_000,
        });
        expect(loadGoogleWebsiteBilling().remaining).toBe(0);

        // GET /v1beta/models should not schedule sync
        const getResp = trackGoogleBillingResponse(
            'https://generativelanguage.googleapis.com/v1beta/models',
            { method: 'GET' },
            new Response('{"models":[]}'),
        );
        await getResp.text();
        expect(loadGoogleWebsiteBilling().remaining).toBe(0);

        // POST /v1beta/models/gemini-4-neon:streamGenerateContent should schedule sync on stream completion
        const postResp = trackGoogleBillingResponse(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse',
            { method: 'POST' },
            new Response('data: {"ok":true}\n\n'),
        );
        await postResp.text();
        expect(loadGoogleWebsiteBilling().remaining).toBe(2);
    });
});
