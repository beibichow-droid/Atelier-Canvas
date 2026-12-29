// Run inside the account WebView so the website's session and request hooks apply.
(async () => {
    if (location.origin !== 'https://xyq.jianying.com') return { pending: true };
    const url = new URL('/passport/web/account/info/?aid=795647&language=zh&account_app_language=zh-CN&account_sdk_source=web', location.origin);
    const cookie = (name) => {
        const part = document.cookie.split(';').map((value) => value.trim()).find((value) => value.startsWith(`${name}=`));
        if (!part) return '';
        try { return decodeURIComponent(part.slice(name.length + 1)); } catch { return part.slice(name.length + 1); }
    };
    const stored = (...keys) => {
        for (const key of keys) {
            try { const value = localStorage.getItem(key) || sessionStorage.getItem(key); if (value) return value; } catch { /* storage may be unavailable during navigation */ }
        }
        return '';
    };
    const fingerprint = stored('verifyFp', 's_v_web_id', 'passport_fp') || cookie('s_v_web_id') || cookie('passport_fp');
    for (const [key, value] of Object.entries({ verifyFp: fingerprint, fp: fingerprint || stored('fp'), msToken: cookie('msToken') || stored('msToken') })) {
        if (value) url.searchParams.set(key, value);
    }
    const signer = window.byted_acrawler || window.Bogus || window.__acrawler;
    if (typeof signer?.sign === 'function') {
        try {
            const signed = signer.sign({ url: url.pathname + url.search });
            const signature = typeof signed === 'string' ? signed : signed?.a_bogus;
            if (signature) url.searchParams.set('a_bogus', signature);
        } catch { /* The website may still be initializing its request SDK. */ }
    }
    const response = await fetch(url.href, {
        credentials: 'include',
        headers: { accept: 'application/json, text/plain, */*', appid: '795647', appvr: '1.1.4', 'entrance-from': 'web', pf: '7' },
        signal: AbortSignal.timeout(12000),
    });
    // Only the profile response returns to native code; never return session values or the request URL.
    return { ok: response.ok, status: response.status, profile: response.ok ? await response.json() : null };
})()
