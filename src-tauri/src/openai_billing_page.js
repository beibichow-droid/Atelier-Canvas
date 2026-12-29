(() => {
    const loadedAt = performance.timeOrigin;
    const isOverview = location.origin === 'https://platform.openai.com'
        && location.pathname.startsWith('/settings/organization/billing/overview');
    const isGeneral = location.origin === 'https://platform.openai.com'
        && location.pathname.startsWith('/settings/organization/general');
    if (!isOverview && !isGeneral) {
        return { loadedAt, error: '请在 OpenAI 窗口完成登录并打开 Billing → Overview。' };
    }

    const validOrg = (value) => typeof value === 'string' && /^org-[a-zA-Z0-9_-]+$/.test(value);
    const collectOrganizations = (includeBodyText) => {
        const organizations = new Set();
        const addFromParams = (params) => {
            for (const key of ['api_organization_id', 'organization_id', 'org_id', 'org']) {
                const id = params.get(key);
                if (validOrg(id)) organizations.add(id);
            }
        };
        try {
            if (location.search) addFromParams(new URLSearchParams(location.search));
        } catch { /* ignore */ }
        for (const link of document.querySelectorAll('a[href]')) {
            try {
                const url = new URL(link.href);
                if (url.origin !== 'https://chatgpt.com' && url.origin !== 'https://platform.openai.com') continue;
                if (url.origin === 'https://chatgpt.com' && url.pathname !== '/redeem') continue;
                addFromParams(url.searchParams);
            } catch { /* Not an account link. */ }
        }
        if (organizations.size === 0 && typeof document.querySelectorAll === 'function') {
            try {
                for (const el of document.querySelectorAll('input, textarea, [data-org-id], [data-organization-id]')) {
                    const candidates = [
                        el?.value,
                        el?.getAttribute?.('value'),
                        el?.getAttribute?.('data-org-id'),
                        el?.getAttribute?.('data-organization-id'),
                    ];
                    for (const candidate of candidates) {
                        if (typeof candidate !== 'string') continue;
                        const trimmed = candidate.trim();
                        if (/^org-[a-zA-Z0-9]{16,}$/.test(trimmed)) organizations.add(trimmed);
                    }
                }
            } catch { /* ignore */ }
        }
        if (organizations.size === 0 && includeBodyText) {
            const text = document.body?.innerText || '';
            for (const match of text.matchAll(/\borg-[a-zA-Z0-9]{16,}\b/g)) {
                organizations.add(match[0]);
            }
        }
        return organizations;
    };

    if (isGeneral) {
        const organizations = collectOrganizations(true);
        if (organizations.size !== 1) {
            return { loadedAt, error: '无法确认官网当前组织，余额未更新。请在账单页确认组织后重试。' };
        }
        return { loadedAt, organizationId: [...organizations][0] };
    }

    const text = document.body?.innerText || '';
    // Anchor to the credit label: Wallet balance and next expiring credits are different values.
    const match = text.match(/(?:API credit balance|API\s*(?:额度|信用|赠金)余额)\s*[:：]?\s*(?:US\s*)?\$\s*((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?![\d.])/i);
    if (!match) return { loadedAt, error: '官网尚未显示 API credit balance，请确认已登录并打开额度页面。' };

    const organizations = collectOrganizations(true);
    if (organizations.size > 1) {
        return { loadedAt, error: '无法确认官网当前组织，余额未更新。请在账单页确认组织后重试。' };
    }

    const parseExpiry = (source) => {
        const zh = source.match(/下一笔到期额度[：:]?\s*(?:US)?\$\s*([\d,.]+)[\s\S]{0,40}?到期日期为\s*(\d{4})年(\d{1,2})月(\d{1,2})日/);
        if (zh) {
            return {
                nextExpiresOn: `${zh[2]}-${zh[3].padStart(2, '0')}-${zh[4].padStart(2, '0')}`,
                nextExpiringBalance: Number(zh[1].replaceAll(',', '')),
            };
        }
        const enIso = source.match(/Next expiring credits?[:：]?\s*(?:US\s*)?\$\s*([\d,.]+)[\s\S]{0,40}?(\d{4}-\d{2}-\d{2})/i);
        if (enIso) {
            return {
                nextExpiresOn: enIso[2],
                nextExpiringBalance: Number(enIso[1].replaceAll(',', '')),
            };
        }
        const months = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
        const enWord = source.match(/Next expiring credits?[:：]?\s*(?:US\s*)?\$\s*([\d,.]+)[\s\S]{0,40}?\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})/i);
        if (enWord) {
            const month = months[enWord[2].slice(0, 3).toLowerCase()];
            if (month) {
                return {
                    nextExpiresOn: `${enWord[4]}-${month}-${enWord[3].padStart(2, '0')}`,
                    nextExpiringBalance: Number(enWord[1].replaceAll(',', '')),
                };
            }
        }
        return { nextExpiresOn: null, nextExpiringBalance: null };
    };

    const { nextExpiresOn, nextExpiringBalance } = parseExpiry(text);
    const balance = Number(match[1].replaceAll(',', ''));
    if (organizations.size === 0) {
        return { loadedAt, balance, organizationId: null, needsOrganizationCheck: true, nextExpiresOn, nextExpiringBalance };
    }
    return { loadedAt, balance, organizationId: [...organizations][0], nextExpiresOn, nextExpiringBalance };
})()
