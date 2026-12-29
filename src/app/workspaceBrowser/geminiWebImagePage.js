// Executed in the dedicated, signed-in Gemini tab for this node.
(async ({ action, ratio, format, allowNoChips }) => {
    if (location.origin !== 'https://gemini.google.com') return { error: '请先在内置浏览器登录 Gemini。' };
    const state = window.__atelierGeminiDraft;
    if (!state) return { error: 'Gemini 页面已重新加载，请在网页对话记录中查看本次作品。' };
    const visible = el => !!el && el.getBoundingClientRect().width > 0;
    const all = selector => [...document.querySelectorAll(selector)].filter(visible);
    const wait = async (get, tries = 36, delay = 70) => {
        for (let i = 0; i < tries; i++) {
            const found = get();
            if (found) return found;
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    };
    const linesOf = el => (el?.innerText || '').trim().split('\n').map(s => s.trim()).filter(Boolean);
    const label = el => linesOf(el)[0] || '';
    const textMatches = (el, pattern) => linesOf(el).some(line => pattern.test(line)) ||
        pattern.test(el?.getAttribute?.('aria-label') || '') || pattern.test(el?.title || '');
    const video = format === 'video';
    const closeOverlay = async () => {
        for (let i = 0; i < 3; i++) {
            const backdrop = all('.cdk-overlay-backdrop').at(-1);
            if (!backdrop) break;
            backdrop.click();
            await wait(() => !backdrop.isConnected || !visible(backdrop), 12, 50);
        }
    };
    const ratioChipPattern = /\b\d+:\d+\b|横向|橫向|纵向|縱向|直向|宽屏|寬屏|竖屏|豎屏|方形|正方形|landscape|portrait|square|aspect|ratio|宽高比|寬高比|比例/i;
    const formatChipPattern = /^(?:图片|圖片|圖像|图像|image|gif|视频|視頻|影片|video|格式|format)$/i;
    const rawChips = () => {
        const direct = all('input-companion-chip button,input-companion-chip [role="button"]');
        if (direct.length) return direct;
        return all('input-area-v2 button[aria-haspopup],input-container button[aria-haspopup],input-area button[aria-haspopup]').filter(b =>
            !b.matches('[data-test-id="bard-mode-menu-button"]') && (textMatches(b, ratioChipPattern) || textMatches(b, formatChipPattern)));
    };
    const resolveChips = () => {
        const list = rawChips();
        let ratioChip = list.find(b => textMatches(b, ratioChipPattern));
        let formatChip = list.find(b => b !== ratioChip && textMatches(b, formatChipPattern));
        if (!ratioChip && !formatChip && list.length === 2) {
            [ratioChip, formatChip] = list;
        } else if (!ratioChip && formatChip && list.length === 2) {
            ratioChip = list.find(b => b !== formatChip);
        } else if (ratioChip && !formatChip && list.length === 2) {
            formatChip = list.find(b => b !== ratioChip);
        }
        return { list, ratioChip, formatChip };
    };
    const toolItemPattern = video
        ? /^(?:制作视频|製作影片|生成影片|create videos?|generate videos?)$/i
        : /^(?:制作图片|建立圖像|生成圖片|create images?|generate images?)$/i;
    const toolBadgePattern = video
        ? /制作视频|製作影片|生成影片|视频|視頻|影片|create videos?|generate videos?|video/i
        : /制作图片|建立圖像|生成圖片|图片|圖片|圖像|图像|create images?|generate images?|image/i;
    const hasActiveToolBadge = () => all(
        'toolbox-drawer-item-deselect-button,button.toolbox-drawer-item-deselect-button,' +
        'input-area-v2 [aria-label*="取消选择"],input-area-v2 [aria-label*="取消選取"],input-area-v2 [aria-label*="移除"],' +
        'input-area-v2 [aria-label*="deselect" i],input-area-v2 [aria-label*="remove" i],' +
        'input-container [aria-label*="取消选择"],input-container [aria-label*="deselect" i]'
    ).some(el => toolBadgePattern.test((el.getAttribute('aria-label') || '') + ' ' + (el.innerText || '')));
    const findToolsButton = () => all('input-container button,input-area-v2 button,input-area button,toolbox-drawer button,button[aria-label]').find(b =>
        /上传和工具|上傳和工具|新增檔案和工具|upload.*tools|add files and tools|^(?:工具|tools)$/i.test(b.ariaLabel || b.title || label(b)));
    try {
        if (action === 'imageSetup') {
            const tool = video ? '制作视频' : '制作图片';
            const existing = resolveChips();
            const existingFormatOk = !existing.formatChip ||
                (video ? textMatches(existing.formatChip, /^(?:视频|視頻|影片|video)$/i) : textMatches(existing.formatChip, /^(?:图片|圖片|圖像|图像|image|gif)$/i));
            if (state.imageToolActive === format && existing.ratioChip && existing.formatChip && existingFormatOk) {
                return { ok: true, chipsReady: true, toolActive: true, hasRatioChip: true, hasFormatChip: true };
            }
            await closeOverlay();
            const tools = await wait(findToolsButton, 25, 70);
            if (!tools) return { waiting: true, stage: 'no-tools' };
            tools.click();
            const menuItems = () => all('gem-menu-item,[role="menuitemcheckbox"],.cdk-overlay-pane [role="menuitem"]');
            const item = await wait(() => menuItems().find(el => textMatches(el, toolItemPattern)), 30, 70);
            if (!item) {
                const menuOpen = menuItems().length > 0;
                await closeOverlay();
                if (menuOpen) return { error: `当前 Gemini 网页未显示「${tool}」。` };
                return { waiting: true, stage: 'no-tool-item' };
            }
            if (item.getAttribute('aria-disabled') === 'true') {
                await closeOverlay();
                return { error: `Gemini 网页上的「${tool}」暂不可用。请在内置浏览器查看账号提示。` };
            }
            const alreadyChecked = item.getAttribute('aria-checked') === 'true';
            if (alreadyChecked) {
                await closeOverlay();
                if (all('.cdk-overlay-backdrop').length) tools.click();
            } else {
                item.click();
                await wait(() => !all('.cdk-overlay-backdrop').length, 15, 60);
            }
            const foundBoth = await wait(() => {
                const { ratioChip, formatChip } = resolveChips();
                return ratioChip && formatChip ? { ratioChip, formatChip } : undefined;
            }, 28, 75);
            if (foundBoth) {
                state.imageToolActive = format;
                return { ok: true, chipsReady: true, toolActive: true, hasRatioChip: true, hasFormatChip: true };
            }
            const partial = resolveChips();
            if (partial.ratioChip || partial.formatChip) {
                // Give a brief grace window in case the second chip mounts slightly later.
                await wait(() => {
                    const next = resolveChips();
                    return next.ratioChip && next.formatChip;
                }, 8, 75);
                const settled = resolveChips();
                state.imageToolActive = format;
                return {
                    ok: true,
                    chipsReady: true,
                    toolActive: true,
                    hasRatioChip: !!settled.ratioChip,
                    hasFormatChip: !!settled.formatChip,
                };
            }
            const toolActive = alreadyChecked || hasActiveToolBadge();
            if (toolActive) state.imageToolActive = format;
            if (toolActive && allowNoChips) {
                return { ok: true, chipsReady: false, toolActive: true, hasRatioChip: false, hasFormatChip: false };
            }
            return { waiting: true, stage: 'waiting-chips', toolActive };
        }
        if (action === 'imageRatio' || action === 'imageFormat') {
            const isRatio = action === 'imageRatio';
            await closeOverlay();
            const getChip = () => isRatio ? resolveChips().ratioChip : resolveChips().formatChip;
            const chip = await wait(getChip, 28, 75);
            if (!chip) return { needSetup: true };
            const options = () => all('input-companion-item[role="menuitemradio"],.cdk-overlay-pane [role="menuitemradio"]');
            const ratioLabel = ratio === '9:16' ? /纵向|縱向|直向|竖屏|豎屏|portrait/i : /横向|橫向|宽屏|寬屏|landscape/i;
            const formatPattern = video ? /^(?:视频|視頻|影片|video)$/i : format === 'gif' ? /^gif$/i : /^(?:图片|圖片|圖像|图像|image)$/i;
            const match = el => {
                if (!el) return false;
                const lines = linesOf(el);
                if (isRatio) {
                    return video
                        ? lines.some(line => line.includes(ratio) || ratioLabel.test(line))
                        : lines.some(line => line === ratio || new RegExp(`(?:^|\\s)${ratio.replace(':', '\\:')}(?:$|\\s)`).test(line));
                }
                return lines.some(line => formatPattern.test(line));
            };
            if (chip.getAttribute('aria-expanded') !== 'true' && match(chip)) return { ok: true };
            let row;
            for (let attempt = 0; attempt < 2 && !row; attempt++) {
                if (attempt > 0) await closeOverlay();
                const liveChip = getChip();
                if (!liveChip) return { needSetup: true };
                liveChip.click();
                row = await wait(() => options().find(match), 28, 75);
            }
            if (!row || row.getAttribute('aria-disabled') === 'true') {
                await closeOverlay();
                return { error: 'Gemini 网页未提供所选' + (isRatio ? '宽高比' : '格式') + '。' };
            }
            row.click();
            const confirmed = await wait(() => {
                const liveChip = getChip();
                return liveChip && liveChip.getAttribute('aria-expanded') !== 'true' && !options().length && match(liveChip);
            }, 30, 75);
            if (!confirmed) return { error: 'Gemini 未确认所选参数。' };
            return { ok: true };
        }
        if (action === 'imageResult' || action === 'imageDownload') {
            const response = document.querySelector('model-response');
            const card = response?.querySelector(video || format === 'gif' ? 'generated-video' : 'generated-image');
            const button = video ? [...(card?.querySelectorAll('button') || [])].find(b => /下载视频|下載影片|download video/i.test(b.ariaLabel || b.title)) : format === 'gif'
                ? [...(card?.querySelectorAll('button') || [])].find(b => /下载 GIF|下載 GIF|download gif/i.test(b.ariaLabel))
                : card?.querySelector('download-generated-image-button button') ||
                  [...(card?.querySelectorAll('button') || [])].find(b => /下载原尺寸图片|下载图片|下載圖片|download (?:full size|image)/i.test(b.ariaLabel || b.title || ''));
            const ready = !!button && !button.disabled && button.getAttribute('aria-disabled') !== 'true';
            if (action === 'imageResult') {
                const preparing = video
                    ? /正在生成视频|正在製作影片|generating your video|your video is being generated|working on your video/i.test(response?.innerText || '')
                    : /正在(?:制作|生成|创建)图片|正在(?:建立|生成)圖像|creating (?:your )?image|generating (?:your )?image/i.test(response?.innerText || '');
                return { ready, pending: !!card || preparing,
                    ...(video && /^\/(?:u\/\d+\/)?app\/[a-zA-Z0-9_-]+\/?$/.test(location.pathname) && { conversation: location.href }) };
            }
            if (!ready || state.imageDownloadStarted) return { error: 'Gemini 作品下载尚未就绪或已开始。' };
            state.imageDownloadStarted = true;
            button.click();
            return { ok: true };
        }
    } catch (error) { return { error: error.message }; }
})
