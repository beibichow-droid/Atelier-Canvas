(() => {
    const loadedAt = performance.timeOrigin;
    if (location.origin !== 'https://console.cloud.google.com') {
        return { loadedAt, error: '请在 Google Cloud 控制台完成登录并打开结算 → 赠金页面。' };
    }

    const accountMatch = location.pathname.match(/\/billing\/([A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6})\b/i);
    let billingAccountId = accountMatch ? accountMatch[1].toUpperCase() : '';
    const isCreditsPage = /^\/billing\/[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}\/credits/i.test(location.pathname);

    if (!billingAccountId) {
        const found = new Set();
        for (const link of document.querySelectorAll('a[href*="/billing/"]')) {
            const m = String(link.getAttribute('href') || '').match(/\/billing\/([A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6})\b/i);
            if (m) found.add(m[1].toUpperCase());
        }
        if (found.size === 0) {
            const bodyText = document.body?.innerText || '';
            for (const m of bodyText.matchAll(/\b([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\b/gi)) {
                found.add(m[1].toUpperCase());
            }
        }
        if (found.size >= 1) {
            billingAccountId = [...found][0];
        }
    }

    if (!isCreditsPage) {
        if (billingAccountId) {
            return { loadedAt, billingAccountId, needsCreditsPage: true };
        }
        const loading = document.querySelector('[role="progressbar"], mat-progress-bar, mat-spinner, .cfc-progress-spinner');
        if (loading) return { loadedAt, pending: true };
        return { loadedAt, error: '请打开 Google Cloud 结算 → 赠金页面，或在画布中填写结算账号 ID（形如 01128C-A8A803-E981CD）。' };
    }

    const MONEY_RE = /(US\$|HK\$|NT\$|CA\$|AU\$|S\$|CN¥|JP¥|[¥$€£]|USD|HKD|CNY|EUR|GBP|SGD|TWD)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/i;
    const INACTIVE_STATUS_RE = /已过期|已用完|已失效|已停用|已取消|已结束|expired|depleted|exhausted|inactive|canceled|cancelled|used\s*up/i;
    const parseMoney = (raw) => {
        const text = String(raw || '').replace(/\u00a0/g, ' ').trim();
        const match = text.match(MONEY_RE);
        if (!match) return null;
        const amount = Number(match[2].replaceAll(',', ''));
        if (!Number.isFinite(amount) || amount < 0) return null;
        const rawCur = match[1].trim();
        const currency = /^[A-Z]{3}$/i.test(rawCur) ? `${rawCur.toUpperCase()} ` : rawCur;
        return { currency, amount };
    };
    const cellText = (el) => String(el?.innerText ?? el?.textContent ?? '').replace(/\s+/g, ' ').trim();

    const tables = Array.from(document.querySelectorAll('table, [role="table"], [role="grid"]'));
    let parsedCredits = null;
    let detectedCurrency = '$';

    for (const table of tables) {
        const headerRow = table.querySelector('thead tr') || table.querySelector('tr, [role="row"]');
        if (!headerRow) continue;
        const headerCells = Array.from(headerRow.querySelectorAll('th, [role="columnheader"]'));
        if (headerCells.length === 0) continue;
        const headers = headerCells.map(cellText);
        const remIdx = headers.findIndex(h =>
            (/剩余金额|剩余值|remaining\s*(?:value|amount|balance)|^remaining$/i.test(h)) && !/%|百分比|percent/i.test(h),
        );
        if (remIdx < 0) continue;

        const origIdx = headers.findIndex(h => /原始值|原始金额|original\s*(?:value|amount)/i.test(h));
        const statusIdx = headers.findIndex(h => /状态|status|state/i.test(h));
        const nameIdx = headers.findIndex(h => /赠金名称|credit\s*name|^名称$|^name$/i.test(h));
        const idIdx = headers.findIndex(h => /赠金\s*id|credit\s*id/i.test(h));

        const bodyRows = Array.from(table.querySelectorAll('tbody tr, [role="rowgroup"]:not(:first-child) [role="row"]'));
        const rows = bodyRows.length
            ? bodyRows
            : Array.from(table.querySelectorAll('tr, [role="row"]')).filter(r => r !== headerRow);

        const items = [];
        for (const row of rows) {
            const cells = Array.from(row.querySelectorAll('td, [role="cell"], [role="gridcell"]'));
            if (cells.length === 0) continue;
            const remCell = cells[remIdx];
            if (!remCell) continue;
            const remMoney = parseMoney(cellText(remCell));
            if (!remMoney) continue;

            const statusText = statusIdx >= 0 && cells[statusIdx] ? cellText(cells[statusIdx]) : '';
            if (statusText && INACTIVE_STATUS_RE.test(statusText)) continue;

            const origMoney = origIdx >= 0 && cells[origIdx] ? parseMoney(cellText(cells[origIdx])) : null;
            const nameText = nameIdx >= 0 && cells[nameIdx] ? cellText(cells[nameIdx]) : '';
            const idText = idIdx >= 0 && cells[idIdx] ? cellText(cells[idIdx]) : '';
            detectedCurrency = remMoney.currency || detectedCurrency;
            items.push({
                name: (nameText || idText || `赠金 ${items.length + 1}`).slice(0, 120),
                remaining: Math.round(remMoney.amount * 100) / 100,
                original: origMoney ? Math.round(origMoney.amount * 100) / 100 : null,
                creditId: idText.slice(0, 80) || null,
            });
        }

        if (items.length > 0) {
            parsedCredits = items;
            break;
        }
    }

    if (parsedCredits && parsedCredits.length > 0) {
        const balance = Math.round(parsedCredits.reduce((sum, item) => sum + item.remaining, 0) * 100) / 100;
        const hasOriginal = parsedCredits.some(item => typeof item.original === 'number');
        const originalTotal = hasOriginal
            ? Math.round(parsedCredits.reduce((sum, item) => sum + (item.original ?? item.remaining), 0) * 100) / 100
            : null;
        return {
            loadedAt,
            balance,
            originalTotal,
            currency: detectedCurrency,
            billingAccountId,
            credits: parsedCredits.slice(0, 20),
        };
    }

    const bodyText = document.body?.innerText || '';
    if (/没有可显示的赠金|暂无赠金|没有符合条件|no credits to display|no rows to display|0\s*credits/i.test(bodyText)) {
        return {
            loadedAt,
            balance: 0,
            originalTotal: 0,
            currency: '$',
            billingAccountId,
            credits: [],
        };
    }

    const loading = document.querySelector('[role="progressbar"], mat-progress-bar, mat-spinner, .cfc-progress-spinner');
    if (loading || !tables.length) {
        return { loadedAt, pending: true };
    }
    return { loadedAt, error: '赠金页面尚未显示“剩余金额”列，请确认已切换到 Google Cloud 结算 → 赠金页面。' };
})()
