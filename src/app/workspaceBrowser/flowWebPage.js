// Runs in the selected Flow project. Only the visible composer and its media tiles are used.
(async ({ project, job, action, prompt, kind, index, data, mime, name, offset, image, video, frameSlots, download, recoverOnly, savedId }) => {
    const isAuthBounce = origin => /^https:\/\/(?:accounts|consent|myaccount)\.google\.com$/i.test(origin || '');
    if (action === 'begin') {
        if (location.href === 'about:blank') return { waiting: true, stage: 'blank' };
        if (isAuthBounce(location.origin)) {
            const interactive = !!document.querySelector('input[type="email"],input[type="password"],[data-identifier]');
            return { waiting: true, stage: interactive ? 'auth-interactive' : 'auth-redirect' };
        }
        if (location.origin === 'https://flow.google.com' && location.pathname.replace(/\/$/, '') !== project.replace(/\/$/, '')) {
            const hasSignIn = !![...document.querySelectorAll('a,button')].find(el =>
                /^(?:sign in|log in|登录|登入)$/i.test((el.innerText || el.getAttribute('aria-label') || '').trim()));
            return { waiting: true, stage: hasSignIn ? 'flow-signin' : 'flow-redirect' };
        }
    }
    if (location.origin !== 'https://flow.google.com' || location.pathname.replace(/\/$/, '') !== project.replace(/\/$/, ''))
        return { error: 'Flow 项目已切换，请回到原项目查看任务。' };
    const box = document.querySelector('flow-base-prompt-box');
    const editor = box?.querySelector('[contenteditable="true"][role="textbox"],textarea,[contenteditable="true"]');
    const label = el => el?.getAttribute('aria-label') || '';
    const norm = text => String(text || '').replace(/\s+/g, ' ').trim();
    const button = (root, pattern) => [...root?.querySelectorAll('button') || []].find(b =>
        pattern.test(label(b)) || pattern.test((b.innerText || '').trim()) ||
        (b.innerText || '').trim().split('\n').some(line => pattern.test(line.trim())));
    const isVisible = el => {
        if (!el) return false;
        if (typeof el.getBoundingClientRect === 'function') {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        }
        return !!el.getClientRects?.().length;
    };
    const settingsPattern = /设置触发器|設[定置]觸發器|生成設[定置]|模型設[定置]|settings trigger|generation settings|model settings|^(设置|設[定置]|settings)$/i;
    const settingsButton = () => {
        const all = [...box?.querySelectorAll('button') || []];
        const primary = all.filter(b =>
            settingsPattern.test(label(b)) || settingsPattern.test((b.innerText || '').trim()) ||
            (b.innerText || '').trim().split('\n').some(line => settingsPattern.test(line.trim())));
        const fallback = [...box?.querySelectorAll('button[aria-haspopup],button[aria-expanded]') || []].filter(b =>
            !b.closest('flow-add-menu') && !b.closest('flow-agent-settings-popover') && !b.classList.contains('frame-trigger') &&
            /Nano Banana|Omni |Veo |[x×]\s*[1-4]\b|16:9|9:16|720p|1080p|图片|圖片|视频|視頻|影片|image|video/i.test(label(b) + ' ' + (b.innerText || '')));
        const candidates = [...primary, ...fallback];
        return candidates.find(isVisible) || candidates[0];
    };
    const directChip = () => box?.querySelector('flow-direct-command-chip');
    const agentTrigger = () => [...box?.querySelectorAll('flow-agent-settings-popover button') || []].find(isVisible);
    const settings = settingsButton();
    const stripArrow = text => norm(text).replace(/\s*(?:arrow_drop_down|arrow_drop_up|expand_more)\s*$/i, '').trim();
    const submit = button(box, /[开開]始生成|^(?:生成|创建|建立|generate(?: image| video)?|create(?: image| video)?|start generation|arrow_forward|arrow_upward|send)$/i);
    const text = () => norm(editor?.value ?? editor?.innerText);
    const tiles = () => [...document.querySelectorAll('flow-grid-tile-container')];
    const tileMedia = tile => tile.querySelector(kind === 'video' ? 'flow-video-tile video' : 'flow-image-tile img[data-media-id]');
    const mediaId = (tile, media) => {
        const id = tile.querySelector('[data-media-id]')?.getAttribute('data-media-id');
        if (id || kind !== 'video') return id || media?.currentSrc || media?.src;
        const thumbnail = tile.querySelector('flow-video-tile img.thumbnail');
        if (!thumbnail?.src) return undefined;
        const name = new URL(thumbnail.src, location.href).searchParams.get('name');
        return name?.match(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/i)?.[0];
    };
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const until = async find => {
        for (let i = 0; i < 12; i++) {
            const item = find();
            if (item) return item;
            await wait(80);
        }
    };
    const menuItems = () => [...document.querySelectorAll('.cdk-overlay-pane [role=menuitem]')];
    const detailMatches = async tile => {
        const detail = tile.querySelector('button.footer-left');
        if (!detail) return undefined;
        const existing = document.querySelector('.cdk-overlay-pane .prompt-text');
        const title = existing?.closest('.cdk-overlay-pane')?.querySelector('.title');
        if (existing && state.detailTile === tile && norm(title?.textContent) === norm(label(tile)))
            return norm(existing.textContent) === norm(prompt);
        const previous = new Set(document.querySelectorAll('.cdk-overlay-pane .prompt-text'));
        state.detailTile = tile;
        detail.click();
        const full = await until(() => [...document.querySelectorAll('.cdk-overlay-pane .prompt-text')].find(el => !previous.has(el)));
        const matches = full ? [full.textContent, full.innerText].some(v => norm(v) === norm(prompt)) : undefined;
        document.querySelector('.cdk-overlay-backdrop')?.click();
        return matches;
    };
    const frameTriggers = () => [...box.querySelectorAll('.frame-trigger')];
    const frameAt = slot => frameTriggers()[slot === 'end' ? 1 : 0];
    const isFilledFrame = slot => !!frameAt(slot)?.querySelector('img.chip-image');
    let state = window.__atelierFlowJob;
    if (action === 'begin') {
        if (!editor || (!settings && !agentTrigger()) || !submit) {
            return { waiting: true, stage: !box ? 'no-box' : !editor ? 'no-editor' : !submit ? 'no-submit' : 'no-settings' };
        }
        if (state && state.job !== job && Date.now() - state.touched < 20 * 60_000) return { error: '此 Flow 标签正在生成，请稍后再试。' };
        if (!recoverOnly && (text() || box.querySelector('img[data-media-id],flow-ingredient-chip,flow-media-chip'))) return { error: 'Flow 提示框已有草稿，请先保存或清空草稿。' };
        state = window.__atelierFlowJob = { job, touched: Date.now(), files: [], chunks: [], submitted: false };
        return { ok: true };
    }
    if (!state || state.job !== job) return { error: 'Flow 网页已刷新或任务已结束，请在网页查看生成记录。' };
    state.touched = Date.now();
    if (action === 'end') { delete window.__atelierFlowJob; return { ok: true }; }
    if (action === 'recover') {
        const available = tiles().filter(t => t.querySelector(kind === 'video' ? 'flow-video-tile' : 'flow-image-tile'));
        if (!state.recovery) {
            if (!available.length) {
                state.galleryDeadline ??= Date.now() + 15000;
                return Date.now() < state.galleryDeadline ? { waiting:true } : { error:'当前 Flow 项目中未找到可取回的作品。' };
            }
            const saved = savedId && available.find(t => mediaId(t, tileMedia(t)) === savedId);
            state.recovery = { remaining: saved ? [saved] : available, matches: [] };
        }
        const tile = state.recovery.remaining.shift();
        if (tile) {
            if ((savedId && mediaId(tile, tileMedia(tile)) === savedId) || norm(label(tile)) === norm(prompt) || await detailMatches(tile)) {
                state.recovery.matches.push(tile);
                if (savedId && mediaId(tile, tileMedia(tile)) === savedId) state.recovery.remaining.length = 0;
            }
            if (state.recovery.remaining.length) return { waiting: true };
        }
        if (state.recovery.matches.length !== 1) return { error: state.recovery.matches.length ? '项目中有多张相同提示词的成品，无法确定属于这个节点。' : '当前项目中未找到与该节点提示词一致的成品。' };
        state.resultTile = state.recovery.matches[0];
        state.resultId = mediaId(state.resultTile, tileMedia(state.resultTile));
        state.before = new Set(); state.oldTiles = new WeakSet(); state.excluded = new Set();
        return { ok:true };
    }
    if (action === 'settings') {
        const choice = (root, pattern) => [...root?.querySelectorAll('[role=radio],[role=tab],button[aria-pressed]') || []]
            .find(el => el.getClientRects().length && [label(el), el.innerText?.trim().split('\n').at(-1)].some(value => pattern.test(norm(value))));
        const modeLabel = kind === 'image' ? /^(图片|圖片|图像|圖像|images?)(?:模式| mode)?$/i : /^(视频|視頻|影片|videos?)(?:模式| mode)?$/i;
        const mode = () => [...document.querySelectorAll('.cdk-overlay-pane')].map(pane => choice(pane, modeLabel)).find(Boolean);
        const directCommand = kind === 'image' ? '/image' : video?.frames ? '/animate' : '/video';
        const directCommandPattern = new RegExp('(?:^|\\s)\\/' + directCommand.slice(1) + '(?:\\s|$)', 'i');
        const directChipMatches = chip => {
            const txt = norm(chip?.innerText || chip?.textContent || '');
            if (directCommandPattern.test(txt)) return true;
            if (directCommand === '/image') return /(图片|圖片|图像|圖像|image)/i.test(txt);
            if (directCommand === '/animate') return /(动画|動畫|帧|幀|animate|motion_blur)/i.test(txt);
            return /(视频|視頻|影片|video)/i.test(txt);
        };
        const directPane = () => [...document.querySelectorAll('.cdk-overlay-pane')].find(p =>
            !p.querySelector('.direct-command-option,.agent-settings-popover') &&
            (button(p, /选择模型系列|選擇模型系列|select model family|Nano Banana|Omni |Veo /i) || choice(p, /^[x×]\s*[1-4]\b/i)));
        const selected = el => el?.matches('[aria-checked=true],[aria-selected=true],[aria-pressed=true]');
        const selectOnce = (el, flag) => {
            if (selected(el)) return true;
            if (el && !state[flag] && !el.matches(':disabled,[aria-disabled=true]')) {
                state[flag] = true;
                el.click();
            }
            return false;
        };
        // Flow's Agent UI keeps settings-trigger-button hidden until a direct slash command chip (/image, /video, /animate) is chosen.
        if (!state.directMode && !mode() && (directChip() || agentTrigger())) {
            const existingChip = directChip();
            if (existingChip) {
                if (directChipMatches(existingChip)) {
                    state.directMode = true;
                    return { waiting: true };
                }
                const removeBtn = button(existingChip, /移除命令|remove command|close|取消/i);
                if (removeBtn && !text()) {
                    removeBtn.click();
                    await until(() => !directChip());
                } else {
                    return { error: 'Flow 提示框已选中其他直接生成命令，请先清空草稿。' };
                }
            }
            const currentEditor = box?.querySelector('[contenteditable="true"][role="textbox"],textarea,[contenteditable="true"]');
            if (!currentEditor) return { waiting: true, pending: 'direct-command' };
            if (text() && text() !== '/') return { error: 'Flow 提示框已有草稿，请先保存或清空草稿。' };
            if (!state.directCommandClicked) {
                state.directCommandClicked = true;
                if (document.querySelector('.cdk-overlay-backdrop')) {
                    document.querySelector('.cdk-overlay-backdrop').click();
                    await wait(120);
                }
                currentEditor.focus();
                if (text() !== '/') {
                    if (currentEditor instanceof HTMLTextAreaElement) {
                        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(currentEditor, '/');
                        currentEditor.dispatchEvent(new Event('input', { bubbles: true }));
                    } else document.execCommand('insertText', false, '/');
                }
                const option = await until(() => [...document.querySelectorAll('.cdk-overlay-pane button.direct-command-option,.cdk-overlay-pane [role=option]')]
                    .find(el => directCommandPattern.test(norm(el.innerText || el.textContent || ''))));
                if (!option || option.matches(':disabled,[aria-disabled=true]')) {
                    if (text() === '/') {
                        currentEditor.focus();
                        if (currentEditor instanceof HTMLTextAreaElement) {
                            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(currentEditor, '');
                            currentEditor.dispatchEvent(new Event('input', { bubbles: true }));
                        } else {
                            document.execCommand('selectAll');
                            document.execCommand('delete');
                        }
                    }
                    state.directCommandClicked = false;
                    return { waiting: true, pending: 'direct-command' };
                }
                option.click();
            }
            if (!await until(() => directChip() && isVisible(settingsButton()))) {
                return { waiting: true, pending: 'direct-command' };
            }
            state.directMode = true;
            return { waiting: true };
        }
        const activeSettings = settingsButton();
        if (!activeSettings) return { waiting: true };
        const target = state.directMode ? undefined : mode();
        if (!state.settingsOpened && !activeSettings.matches(':disabled,[aria-disabled=true]')) {
            state.settingsOpened = true;
            const alreadyOpen = state.directMode ? !!directPane() : !!target;
            if (!alreadyOpen && activeSettings.getAttribute('aria-expanded') !== 'true') activeSettings.click();
        }
        if (state.directMode) {
            if (!directPane()) return { waiting: true };
        } else {
            if (state.parametersSet && target && !selected(target)) return {error:'Flow 生成模式已变化，请检查网页设置。'};
            if (!selectOnce(target, 'modeClicked')) return { waiting: true };
        }
        const pane = () => state.directMode ? directPane() : mode()?.closest('.cdk-overlay-pane');
        if (image && !state.parametersSet) {
            const modelButton = () => button(pane(), /选择模型系列|選擇模型系列|select model family|Nano Banana/i);
            const modelName = el => el?.innerText.match(/Nano Banana (?:2\.1|2 Lite|Pro|3)\b/i)?.[0];
            const trigger = await until(modelButton);
            if (!trigger) return {error:'找不到 Flow 的图片模型选项。'};
            if (modelName(trigger) !== image.model) {
                trigger.click();
                const option = await until(() => menuItems().find(b => modelName(b) === image.model));
                if (!option || option.disabled || option.getAttribute('aria-disabled') === 'true') return {error:'Flow 未提供所选模型：' + image.model};
                option.click();
                if (!await until(() => modelName(modelButton()) === image.model)) return {error:'Flow 未确认模型选择。'};
            }
            // Older Flow builds list ratios as radios. Current builds show one dropdown ("16:9 宽屏 ▾") whose
            // menu lists every ratio with a caption, so read the first "W:H" word of each candidate.
            const ratioOf = el => norm(el?.innerText || label(el)).split(/\s+/).find(word => /^\d+:\d+$/.test(word));
            const radio = () => [...pane()?.querySelectorAll('button[role=radio]') || []].find(b => ratioOf(b) === image.ratio);
            const dropdown = () => [...pane()?.querySelectorAll('button') || []].find(b =>
                b.getAttribute('role') !== 'radio' && !/Nano Banana/i.test(b.innerText) && ratioOf(b));
            const ratioSet = () => radio()?.getAttribute('aria-checked') === 'true' || (!radio() && ratioOf(dropdown()) === image.ratio);
            if (!ratioSet()) {
                const control = await until(() => radio() || dropdown());
                if (!control) return {error:'找不到 Flow 的图片比例选项。'};
                control.click();
                if (control.getAttribute('role') !== 'radio') {
                    const option = await until(() => [...document.querySelectorAll(
                        '.cdk-overlay-pane button,.cdk-overlay-pane [role=menuitem],.cdk-overlay-pane [role=menuitemradio],.cdk-overlay-pane [role=option]')]
                        .find(el => el !== control && !el.contains(control) && el.getClientRects().length && ratioOf(el) === image.ratio));
                    if (!option || option.matches(':disabled,[aria-disabled=true]')) {
                        document.querySelector('.cdk-overlay-backdrop')?.click();
                        return {error:'Flow 未提供所选比例：' + image.ratio};
                    }
                    option.click();
                }
            }
            if (!await until(ratioSet)) return {error:'Flow 未确认图片比例：' + image.ratio};
            // Nano Banana 3 shows 1K / 2K and 低 / 中 / 高; Nano Banana 2.1 shows only 低 / 中 / 高.
            const pick = async (pattern, message) => {
                const get = () => choice(pane(), pattern);
                const option = await until(get);
                if (!option) return message;
                if (!selected(option)) {
                    if (option.matches(':disabled,[aria-disabled=true]')) return message;
                    option.click();
                }
                return await until(() => selected(get())) ? undefined : message;
            };
            if (image.model === 'Nano Banana 3') {
                // 4K / 8K come from the finished image's download menu, so generate at 2K.
                const generationSize = image.size === '4K' || image.size === '8K' ? '2K' : image.size;
                const sizeError = await pick(new RegExp('^' + generationSize + '$', 'i'), 'Flow 未确认图片清晰度：' + generationSize);
                if (sizeError) return {error: sizeError};
            }
            if (image.thinking) {
                const levels = { low: /^(低|low)$/i, medium: /^(中|medium)$/i, high: /^(高|high)$/i };
                const thinkingError = await pick(levels[image.thinking], 'Flow 未确认思考等级。');
                if (thinkingError) return {error: thinkingError};
            }
        }
        if (video && !state.parametersSet) {
            const modelButton = () => button(pane(), /选择模型系列|選擇模型系列|select model family|Omni |Veo /i);
            const matchesModel = el => (el?.innerText || '').trim().split('\n').some(line => stripArrow(line) === video.model);
            const trigger = await until(modelButton);
            if (!trigger) return {error:'找不到 Flow 的视频模型选项。'};
            if (!matchesModel(trigger)) {
                trigger.click();
                const option = await until(() => menuItems().find(matchesModel));
                if (!option || option.disabled) return {error:'Flow 未提供所选模型：' + video.model};
                option.click();
                if (!await until(() => matchesModel(modelButton()))) return {error:'Flow 未确认视频模型。'};
            }
            const select = async pattern => {
                const get = () => [...pane()?.querySelectorAll('button[role=radio]') || []].find(b =>
                    b.innerText.trim().split(/\s+/).some(word => pattern.test(word)));
                const option = await until(get);
                if (option?.getAttribute('aria-checked') !== 'true') option?.click();
                return until(() => get()?.getAttribute('aria-checked') === 'true');
            };
            // In Agent UI, /video already selects ingredients mode and /animate already exposes start/end frames.
            if (state.directMode) {
                if (video.frames && !await until(() => frameTriggers().length === 2)) return {error:'Flow 未确认视频参考模式。'};
            } else {
                if (!await select(video.frames ? /^(帧|幀|影格|frames?)$/i : /^(素材|ingredients?|assets?)$/i)) return {error:'Flow 未确认视频参考模式。'};
            }
            if (!await select(new RegExp('^' + video.ratio + '$'))) return {error:'Flow 未确认视频比例。'};
            // Flow offers 1080p in the finished clip’s download menu after a 720p generation.
            const generationResolution = video.resolution === '1080p' ? '720p' : video.resolution;
            if (video.model === 'Omni 1.2 Flash') {
                if (!await select(new RegExp('^' + generationResolution + '$', 'i'))) return {error:'Flow 未确认视频分辨率。'};
                const slider = pane()?.querySelector('input[type=range]');
                if (!slider) return {error:'找不到 Flow 时长滑杆。'};
                slider.value = String(parseInt(video.duration, 10) - 3);
                slider.dispatchEvent(new Event('input', {bubbles:true}));
                slider.dispatchEvent(new Event('change', {bubbles:true}));
            } else if (video.model === 'Veo 3.1 - Lite') {
                const durationSec = parseInt(video.duration, 10);
                const getDuration = () => choice(pane(), new RegExp('^' + durationSec + '\\s*(?:秒|s)$', 'i'));
                const durOption = await until(getDuration);
                if (durOption) {
                    if (!selected(durOption)) durOption.click();
                    if (!await until(() => selected(getDuration()))) return {error:'Flow 未确认视频时长。'};
                }
            }
            const summary = () => norm(settingsButton()?.innerText);
            if (!await until(() => (state.directMode || summary().toLowerCase().includes(generationResolution)) &&
                Number(summary().match(/(\d+)\s*(?:秒|s\b)/i)?.[1]) === parseInt(video.duration, 10)))
                return {error:'Flow 网页显示的时长或分辨率与所选值不一致。'};
        }
        state.parametersSet = true;
        if (!selectOnce(choice(pane(), /^[x×]\s*1$/i), 'countClicked')) return { waiting: true, pending: 'count' };
        if (!state.directMode && !selected(mode())) return {error:'Flow 生成模式已变化，请检查网页设置。'};
        activeSettings.click();
        return { ok: true };
    }
    if (action === 'chunk') { state.chunks.push(Uint8Array.from(atob(data), c => c.charCodeAt(0))); return {ok:true}; }
    if (action === 'file') {
        const file = new File(state.chunks, name, { type: mime }); state.chunks = []; state.files.push(file);
        return {ok:true};
    }
    if (action === 'fill') {
        if (!editor || text()) return {error:'Flow 提示框已有内容或已关闭。'};
        editor.focus();
        if (editor instanceof HTMLTextAreaElement) {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(editor, prompt);
            editor.dispatchEvent(new Event('input', { bubbles: true }));
        } else document.execCommand('insertText', false, prompt);
        if (text() !== norm(prompt)) return {error:'Flow 未接收完整提示词。'};
        state.slots = frameSlots;
        if (state.slots && state.slots.length !== state.files.length) return {error:'首尾帧位置与素材数量不一致。'};
        if (state.files.length) {
            const transfer = new DataTransfer();
            for (const f of state.files) transfer.items.add(f);
            for (const type of ['dragenter','dragover','drop'])
                editor.dispatchEvent(new DragEvent(type, { bubbles:true, cancelable:true, composed:true, dataTransfer:transfer }));
        }
        return {ok:true};
    }
    if (action === 'attach') {
        const fileName = state.files[index].name;
        const emptySlot = () => [...box.querySelectorAll('button.empty-chip')].find(el =>
            (state.slots?.[index] === 'end' ? /^(结束|end|last)$/i : /^(开始|start|first)$/i).test(el.innerText.trim()));
        const chips = () => box.querySelectorAll('flow-ingredient-chip').length;
        if (state.slots) {
            if (isFilledFrame(state.slots[index])) return {ok:true};
            if (!emptySlot()) return {error:'找不到 Flow 的首尾帧输入。'};
        } else {
            if (chips() === state.files.length || chips() === index + 1) return {ok:true};
            if (chips() !== index) return {error:'Flow 参考素材数量已变化，请检查网页草稿。'};
        }
        if (!tiles().some(t => label(t) === fileName)) return {waiting:true};
        const pickerItem = () => [...document.querySelectorAll('.cdk-overlay-pane button.asset-item')]
            .find(b => b.innerText.split('\n').some(line => line.trim() === fileName));
        const addMenuBtn = () => box.querySelector('flow-add-menu button') ||
            button(box, /在提示框中添加素材|添加素材|新增素[材料]|add (?:ingredients?|media|assets?) to prompt/i);
        if (!document.querySelector('.cdk-overlay-pane button.asset-item')) (state.slots ? emptySlot() : addMenuBtn())?.click();
        for (let i=0; i<8 && !pickerItem(); i++) await wait(100);
        const item = pickerItem();
        if (!item) return {waiting:true};
        const attached = () => state.slots ? isFilledFrame(state.slots[index]) : chips() === index + 1;
        const confirmBtn = () => document.querySelector('.cdk-overlay-pane button.detail-add-to-prompt-btn');
        // New Flow UI can auto-highlight the uploaded item as .asset-item-active before the tile finishes indexing;
        // once ready, clicking the active item attaches it immediately (while older builds require clicking detail-add-to-prompt-btn).
        const wasActive = item.classList.contains('asset-item-active');
        if (!wasActive || (confirmBtn() && !confirmBtn().disabled)) item.click();
        const add = await until(() => {
            if (attached()) return true;
            const selected = pickerItem();
            const confirm = confirmBtn();
            return selected?.classList.contains('asset-item-active') && confirm && !confirm.disabled ? confirm : undefined;
        });
        if (add && add !== true) add.click();
        return await until(attached) ? {ok:true} : {waiting:true};
    }
    if (action === 'submit') {
        if (state.submitted) return {error:'本次请求已提交。'};
        if (!submit || text() !== norm(prompt)) return {error:'Flow 草稿已变化，任务未提交。'};
        const referencesReady = state.slots
            ? frameTriggers().length === 2 && ['start','end'].every(slot => isFilledFrame(slot) === state.slots.includes(slot))
            : box.querySelectorAll('flow-ingredient-chip').length === state.files.length;
        if (!referencesReady ||
            box.querySelector('[role=progressbar],mat-spinner,mat-progress-spinner') || submit.disabled)
            return {waiting:true};
        state.files = [];
        state.before = new Set(tiles().map(t => mediaId(t,tileMedia(t))).filter(Boolean));
        state.oldTiles = new WeakSet(tiles());
        state.excluded = new Set();
        submit.focus();
        if (document.activeElement !== submit) return {error:'Flow 生成按钮没有取得焦点。'};
        state.submitted = true;
        state.sentAt = Date.now();
        return {ok:true};
    }
    if (action === 'result') {
        const alert = [...document.querySelectorAll('mat-snack-bar-container,[role=alert]')].find(el => /失败|出错|错误|额度不足|failed|error|quota|unable to generate/i.test(el.innerText));
        if (alert) return {error:'Flow 提示：' + alert.innerText.trim().slice(0,200)};
        const fresh = state.resultTile?.isConnected ? [state.resultTile] : tiles().filter(tile => {
            if (state.excludedTiles?.has(tile)) return false;
            const media = tileMedia(tile), id = mediaId(tile,media);
            return id ? !state.before.has(id) && !state.excluded.has(id) : !state.oldTiles.has(tile);
        });
        // Error cards have generated titles and no details footer. The reuse action exposes
        // the original prompt in this job's private composer without resubmitting.
        const failure = kind === 'video' && fresh.find(t => t.querySelector('flow-error-tile') && !state.checkedErrors?.has(t));
        if (failure && !text()) {
            if (failure === state.pendingTile) return {error:'Flow 未完成生成：' + failure.querySelector('flow-error-tile').innerText.slice(0,210)};
            const reuse = button(failure, /重复使用提示|reuse prompt/i);
            if (reuse) {
                reuse.click();
                if (await until(() => text())) {
                    if (text() === norm(prompt)) return {error:'Flow 未完成生成：' + failure.querySelector('flow-error-tile').innerText.replace(/^warning\s*/i,'').slice(0,210)};
                    state.checkedErrors ??= new WeakSet();
                    state.checkedErrors.add(failure);
                    editor.focus();
                    if (editor instanceof HTMLTextAreaElement) { editor.value = ''; editor.dispatchEvent(new Event('input',{bubbles:true})); }
                    else { document.execCommand('selectAll'); document.execCommand('delete'); }
                }
            }
        }
        const matchingTiles = fresh.filter(tile => [label(tile), tileMedia(tile)?.alt,
            ...(kind === 'video' ? (tile.querySelector('flow-pending-tile')?.innerText || '').split('\n') : []),
        ].some(v => norm(v) === norm(prompt)));
        const candidates = fresh.filter(t => tileMedia(t) || t.querySelector(kind === 'video' ? 'flow-video-tile' : 'flow-image-tile'));
        const found = [];
        for (const tile of candidates) {
            const id = mediaId(tile, tileMedia(tile));
            if (tile === state.resultTile) { found.push(tile); continue; }
            if (state.resultId) {
                if (id === state.resultId) found.push(tile);
                continue;
            }
            if (matchingTiles.includes(tile) && !tile.querySelector('flow-error-tile')) { found.push(tile); continue; }
            // Generated titles are summaries. The footer opens the unabridged prompt for this specific tile.
            if (tile.querySelector('flow-error-tile') || (!id && !tile.querySelector('button.footer-left'))) continue;
            const matches = await detailMatches(tile);
            if (matches === undefined) continue;
            if (matches) found.push(tile);
            else if (id) state.excluded.add(id);
            else { state.excludedTiles ??= new WeakSet(); state.excludedTiles.add(tile); }
            // Inspect at most one unrelated tile per native call.
            if (!matches) return { waiting: true };
        }
        if (found.length > 1) return {error:'Flow 出现多个同名新结果，请在网页确认。'};
        if (!found.length) {
            const status = matchingTiles[0]?.innerText || '';
            if (/生成失败|未能生成|generation failed|couldn.t generate/i.test(status)) return {error:'Flow 未完成生成：' + status.slice(0,180)};
            const percent = status.match(/\b(\d{1,3})%/);
            if (percent) return {waiting:true, percent:Number(percent[1])};
            if (Date.now()-state.sentAt > 35_000 && text() === norm(prompt) && !tiles().some(t => !state.oldTiles.has(t)))
                return {error:'Flow 尚未确认提交，提示框仍保留原草稿。请检查网页提示。'};
            return {waiting:true};
        }
        if (kind === 'video' && found[0].querySelector('flow-pending-tile')) {
            const percent = found[0].innerText.match(/(\d{1,3})%/);
            state.pendingTile = found[0];
            return {waiting:true, percent:percent ? Number(percent[1]) : undefined};
        }
        state.resultTile = found[0];
        const media = tileMedia(found[0]);
        state.resultId = mediaId(found[0], media);
        if (download && (state.resultId || kind === 'video')) return { downloadReady: true, mediaId: state.resultId };
        if (!media && kind === 'video') {
            const videoTile = found[0].querySelector('flow-video-tile > .container');
            if (!videoTile) return {waiting:true};
            videoTile.dispatchEvent(new PointerEvent('pointerenter'));
            videoTile.dispatchEvent(new MouseEvent('mouseenter'));
            videoTile.dispatchEvent(new MouseEvent('mouseover', {bubbles:true}));
            return {waiting:true};
        }
        if (!media) return {waiting:true};
        const src = media.currentSrc || media.src || media.querySelector('source')?.src;
        if (!src) return {waiting:true};
        if (!state.read) {
            state.read = true;
            void (async () => {
                try {
                    const url = new URL(src, location.href);
                    if (!['https:','blob:'].includes(url.protocol)) throw Error('无效媒体地址');
                    const response = await fetch(url, { credentials:'same-origin' });
                    if (!response.ok) throw Error('读取媒体失败 ' + response.status);
                    const blob = await response.blob();
                    if (!blob.size || !blob.type.startsWith(kind+'/')) throw Error('结果格式不符');
                    state.blob = blob;
                } catch (e) { state.error = String(e.message || e); }
            })();
        }
        if (state.error) return {error:state.error};
        return state.blob ? {size:state.blob.size, mime:state.blob.type, mediaId:state.resultId} : {waiting:true};
    }
    if (action === 'download') {
        const tile = state.resultTile?.isConnected ? state.resultTile : tiles().find(t => state.resultId && mediaId(t, tileMedia(t)) === state.resultId);
        const more = tile?.querySelector('button[aria-haspopup=menu]');
        if (!more) return {error:'找不到本次作品的下载菜单。'};
        more.click();
        await wait(220);
        const item = await until(() => menuItems().find(b => /^(下载|下載|download)$/i.test(b.innerText.trim().split('\n').at(-1))));
        if (!item) return {error:'Flow 未显示下载菜单。'};
        const option = () => menuItems().find(b => {
            const text = (b.innerText || b.textContent).trim();
            if (download === '1080p') return /^1080p\b/i.test(text);
            if (download === 'original-video') return /^\d+p\b/i.test(text) && /原始尺寸|original (size|resolution)/i.test(text);
            return text.match(/^[1248]K\b/i)?.[0]?.toUpperCase() === download;
        });
        if (!option()) item.click();
        await wait(250);
        const choice = await until(option);
        if (!choice) return {error:`Flow 下载菜单未显示 ${download} 选项。`};
        if (choice.disabled || choice.getAttribute('aria-disabled') === 'true' || ((download === '1080p' || download === '4K' || download === '8K') && /升[级級]|\bupgrade\b/i.test(choice.innerText))) return {error:`该作品的 ${download} 下载当前不可用。`};
        if (download === '2K' || download === '4K' || download === '8K') {
            choice.focus();
            if (document.activeElement !== choice) return {error:'Flow 高清下载选项未取得焦点。'};
            return {ok:true, pressEnter:true};
        }
        choice.click();
        return {ok:true};
    }
    if (action === 'read' && state.blob) {
        const part = state.blob.slice(offset, offset + 384 * 1024);
        const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = reject;
            reader.readAsDataURL(part);
        });
        return { data: base64 };
    }
    return {error:'未知 Flow 操作'};
})
