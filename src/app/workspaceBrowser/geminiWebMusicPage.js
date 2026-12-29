// Runs in the same signed-in, offscreen tab as the Gemini composer.
(async ({ action, controls }) => {
    if (location.origin !== 'https://gemini.google.com') return { error: '请先在内置浏览器登录 Gemini。' };
    const state = window.__atelierGeminiDraft;
    if (!state) return { error: 'Gemini 音乐页面已重新加载，请检查网页记录。' };
    const visible = el => el.getBoundingClientRect().width > 0;
    const all = selector => [...document.querySelectorAll(selector)].filter(visible);
    const wait = async get => {
        for (let i = 0; i < 60; i++) {
            const result = get();
            if (result) return result;
            await new Promise(resolve => setTimeout(resolve, 80));
        }
    };
    const label = el => (el?.innerText || '').trim().split('\n')[0].trim().toLowerCase();
    try {
        if (action === 'musicSetup') {
            const chips = () => all('input-companion-chip button');
            if (!chips().length) {
                const tools = all('input-container button,input-area-v2 button,input-area button,toolbox-drawer button,button[aria-label]').find(b =>
                    /上传和工具|上傳和工具|新增檔案和工具|upload.*tools|add files and tools|^(?:工具|tools)$/i.test(b.ariaLabel || b.title || label(b)));
                tools?.click();
                const music = await wait(() => all('gem-menu-item,[role="menuitemcheckbox"],.cdk-overlay-pane [role="menuitem"]').find(el =>
                    /^(制作音乐|創作音樂|create music|make music)$/i.test(label(el))));
                if (!music || music.getAttribute('aria-disabled') === 'true') return { error: '当前 Gemini 账号未提供「制作音乐」。' };
                music.click();
            }
            if (!await wait(() => chips().length === controls.length)) return { error: 'Gemini 未显示音乐参数。' };
            for (const [index, control] of controls.entries()) {
                const chip = chips()[index];
                chip.click();
                const row = await wait(() => all('input-companion-item[role="menuitemradio"]').find(el => {
                    const menu = el.closest('[role="menu"]');
                    return menu && control.labels.includes(label(menu)) && control.values.includes(label(el));
                }));
                if (!row || row.getAttribute('aria-disabled') === 'true') {
                    return { error: 'Gemini 网页未提供所选' + control.labels[0] + '选项。' };
                }
                row.click();
                if (!await wait(() => control.values.includes(label(chips()[index])) && chips()[index].getAttribute('aria-expanded') !== 'true')) return { error: 'Gemini 未完成音乐参数选择。' };
            }
            return { ok: true };
        }
        const response = document.querySelector('model-response');
        const card = response?.querySelector('generated-music');
        const download = [...(card?.querySelectorAll('button') || [])].find(el =>
            /下载音乐作品|下載音樂作品|download (?:music|track|song)/i.test(el.ariaLabel || el.title));
        if (action === 'musicResult') {
            if (download && !download.disabled) {
                const duration = card.querySelector('audio,video')?.duration;
                return { ready: true, duration: Number.isFinite(duration) ? duration : undefined };
            }
            if (!card && response?.querySelector('message-actions button')) {
                const message = response.querySelector('message-content')?.innerText?.trim();
                if (message) {
                    state.musicTextAt ??= Date.now();
                    if (Date.now() - state.musicTextAt > 5000) return { error: 'Gemini 本次仅返回文字：' + message.slice(0, 220) };
                }
            }
            return { waiting: true };
        }
        if (action === 'musicDownload') {
            if (!download || download.disabled) return { error: 'Gemini 音乐下载尚未就绪。' };
            download.click();
            const option = await wait(() => all('[role="menu"] [role="menuitem"]').find(el =>
                /^(纯音频|純音訊|audio only)$/i.test(label(el)) && /mp3/i.test(el.innerText)));
            if (!option || option.disabled) return { error: 'Gemini 未提供纯音频 MP3 下载。' };
            option.click();
            return { ok: true };
        }
    } catch (error) { return { error: error.message }; }
})
