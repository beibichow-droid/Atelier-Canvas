import { beforeEach, expect, it, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
import flowPage from './flowWebPage.js?raw';

const { evaluate, create, destroy, flowDownload, flowDownloadBytes, press } = vi.hoisted(() => ({
    evaluate: vi.fn(), create: vi.fn(), destroy: vi.fn(), flowDownload: vi.fn(), flowDownloadBytes: vi.fn(), press: vi.fn(),
}));
vi.mock('./workspaceBrowserBridge', () => ({ workspaceBrowserBridge: { native: true, scoped: () => ({ evaluate, create, destroy, flowDownload, flowDownloadBytes, press }) } }));
vi.mock('./workspaceBrowserAgent', () => ({ waitBrowser: async () => {} }));
import { flowProjectPath, generateInFlow, imageBytesToDataUrl } from './flowWebGeneration';
import { getVideoMetadata } from '../../utils/image';
vi.mock('../../utils/image', () => ({ getVideoMetadata: vi.fn() }));

const options = { scope: 'canvas:example', kind: 'image' as const, prompt: 'apple',
    references: async () => [new Blob(['reference'], { type: 'image/png' })], progress: () => {}, check: () => {} };
const steps: string[] = [];
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
beforeEach(() => {
    steps.length = 0;
    press.mockReset().mockResolvedValue(undefined);
    create.mockReset();
    destroy.mockReset();
    flowDownload.mockReset();
    flowDownloadBytes.mockReset();
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ index: 0, tabs: [{ url: 'https://flow.google.com/project/demo' }] }) });
    evaluate.mockReset().mockImplementation(async (id: string, script: string) => {
        expect(id).toMatch(/^wsb-flow-job-/);
        const args = JSON.parse(script.slice(script.lastIndexOf(')({') + 2, -1));
        steps.push(args.action);
        if (args.action === 'result') return steps.filter(s => s === 'result').length === 1 ? { waiting: true } : { size: 3, mime:'image/png' };
        if (args.action === 'read') return { data: 'QUJD' };
        return { ok: true };
    });
});

it('binds the project to the exact Flow origin', () => {
    expect(flowProjectPath('https://flow.google.com/project/demo?pli=1')).toBe('/project/demo');
    for (const url of ['https://flow.google.com.example.com/project/demo', 'https://example.org', 'https://flow.google.com/', 'https://flow.google.com:8000/project/demo'])
        expect(flowProjectPath(url)).toBeUndefined();
});
it('uploads the reference, submits once, and reads the returned bytes', async () => {
    expect(await generateInFlow(options)).toBe('data:image/png;base64,QUJD');
    expect(steps.filter(s => s === 'submit')).toHaveLength(1);
    expect(press.mock.calls).toEqual([[create.mock.calls[0][0],'Enter']]);
    expect(steps.indexOf('file')).toBeLessThan(steps.indexOf('submit'));
    expect(steps.at(-1)).toBe('end');
});
it('waits for Flow settings to be confirmed before sending the prompt', async () => {
    const run = evaluate.getMockImplementation()!;
    let attempts = 0;
    evaluate.mockImplementation(async (id, script) => {
        if (script.includes('"action":"settings"') && ++attempts < 3) return { waiting: true };
        return run(id, script);
    });
    await generateInFlow(options);
    expect(attempts).toBe(3);
    expect(press).toHaveBeenCalledTimes(1);
});
it.each([[undefined, '图片模式'], ['count', '单次生成数量']] as const)('closes the worker without submitting when settings remain unconfirmed (%s)', async (pending, message) => {
    const run = evaluate.getMockImplementation()!;
    vi.useFakeTimers();
    try {
        evaluate.mockImplementation(async (id, script) => {
            if (script.includes('"action":"settings"')) {
                vi.setSystemTime(Date.now() + 30_000);
                return { waiting: true, pending };
            }
            return run(id, script);
        });
        await expect(generateInFlow(options)).rejects.toThrow(message);
        expect(steps).not.toContain('fill');
        expect(press).not.toHaveBeenCalled();
        expect(destroy).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
});
it('gives concurrent nodes separate background composers and closes both', async () => {
    await Promise.all([generateInFlow(options), generateInFlow({ ...options, prompt: 'pear' })]);
    expect(new Set(create.mock.calls.map(([id]) => id)).size).toBe(2);
    expect(destroy).toHaveBeenCalledTimes(2);
});
it.each(['1K', '2K', '4K'] as const)('returns the native %s original from the same worker', async size => {
    const run = evaluate.getMockImplementation()!;
    evaluate.mockImplementation(async (id, script) => script.includes('"action":"result"') ? { downloadReady: true } : run(id, script));
    flowDownloadBytes.mockResolvedValueOnce(new Uint8Array()).mockResolvedValueOnce(PNG);
    const result = await generateInFlow({ ...options, image: { model: 'Nano Banana Pro', ratio: '3:4', size } });
    expect(result).toBe(await imageBytesToDataUrl(PNG));
    expect(result?.startsWith('data:image/png;base64,')).toBe(true);
    const tab = create.mock.calls[0][0];
    expect(flowDownload.mock.calls).toEqual([[tab, true, size]]);
    expect(flowDownloadBytes.mock.calls).toEqual([[tab], [tab]]);
});
it.each(['2K', '4K'] as const)('retrieves a %s image from its recorded project and activates only its download option', async size => {
    const run = evaluate.getMockImplementation()!;
    evaluate.mockImplementation(async (id, script) => {
        if (script.includes('"action":"result"')) return { downloadReady: true };
        if (script.includes('"action":"download"')) {
            expect(JSON.parse(script.slice(script.lastIndexOf(')({') + 2, -1)).download).toBe(size);
            return { ok: true, pressEnter: true };
        }
        return run(id, script);
    });
    flowDownloadBytes.mockResolvedValueOnce(new Uint8Array()).mockResolvedValueOnce(JPEG);
    const image = { model: 'Nano Banana 2 Lite', ratio: '3:4', size };
    const receipt = { project: '/project/original', prompt: options.prompt, mediaId: 'bird' };
    await expect(generateInFlow({ ...options, image, receipt, recoverOnly: true })).resolves.toContain('image/jpeg');
    expect(create.mock.calls[0][1]).toBe('https://flow.google.com/project/original');
    expect(steps).toContain('recover');
    expect(steps).not.toContain('submit');
    expect(press.mock.calls).toEqual([[create.mock.calls[0][0], 'Enter']]);
});

it('retrieves an existing Flow video through its original download without a second generation', async () => {
    const run = evaluate.getMockImplementation()!;
    evaluate.mockImplementation(async (id, script) => script.includes('"action":"result"') ? { downloadReady: true } : run(id, script));
    flowDownload.mockResolvedValueOnce(null).mockResolvedValueOnce('data:video/mp4;base64,AAAA');
    const video = { model: 'Veo 3.1 - Lite', duration: '8s', ratio: '16:9', resolution: '720p', frames: true };
    expect(await generateInFlow({ ...options, kind: 'video', video, recoverOnly: true })).toBe('data:video/mp4;base64,AAAA');
    const tab = create.mock.calls[0][0];
    expect(flowDownload.mock.calls).toEqual([[tab, true, undefined, true], [tab, false, undefined, true]]);
    expect(steps).toContain('download');
    expect(press).not.toHaveBeenCalled();
});
it.each([[1920, 1080, true], [1080, 1920, true], [1280, 720, false]] as const)('checks the 1080p download at %d × %d without generating again', async (w, h, valid) => {
    const run = evaluate.getMockImplementation()!;
    const selected: string[] = [];
    evaluate.mockImplementation(async (id, script) => {
        const args = JSON.parse(script.slice(script.lastIndexOf(')({') + 2, -1));
        if (args.action === 'result') return { downloadReady: true };
        if (args.action === 'download') selected.push(args.download);
        return run(id, script);
    });
    vi.mocked(getVideoMetadata).mockResolvedValue({ w, h, duration: 8 });
    const mp4 = 'data:video/mp4;base64,AAAA';
    flowDownload.mockResolvedValueOnce(null).mockResolvedValueOnce(mp4);
    const video = { model: 'Veo 3.1 - Lite', duration: '8s', ratio: '16:9', resolution: '1080p', frames: true };
    const result = generateInFlow({ ...options, kind: 'video', video, recoverOnly: true });
    if (valid) await expect(result).resolves.toBe(mp4);
    else await expect(result).rejects.toThrow('1280 × 720');
    expect(selected).toEqual(['1080p']);
    expect(press).not.toHaveBeenCalled();
});
it('takes back a finished work without uploading references or pressing generate', async () => {
    const references = vi.fn();
    expect(await generateInFlow({ ...options, recoverOnly: true, references })).toBe('data:image/png;base64,QUJD');
    expect(steps).toContain('recover');
    expect(steps).not.toContain('settings');
    expect(references).not.toHaveBeenCalled();
    expect(press).not.toHaveBeenCalled();
});
it('does not retry a submission whose acknowledgement was lost', async () => {
    press.mockRejectedValue(Error('tab closed'));
    await expect(generateInFlow(options)).rejects.toThrow();
    expect(steps.filter(s => s === 'submit')).toHaveLength(1);
    expect(press).toHaveBeenCalledTimes(1);
});
it('rejects a partial media transfer without submitting the job again', async () => {
    const run = evaluate.getMockImplementation()!;
    evaluate.mockImplementation(async (id, script) => {
        const args = JSON.parse(script.slice(script.lastIndexOf(')({') + 2, -1));
        if (args.action === 'result') return { size: 12, mime: 'image/png' };
        return run(id, script);
    });
    await expect(generateInFlow(options)).rejects.toThrow('传输不完整');
    expect(press).toHaveBeenCalledTimes(1);
});

it('reassembles a video across bridge chunks and preserves the order of its references', async () => {
    const video = Buffer.alloc(900_005, 0x62);
    const refs = [new Blob([video.subarray(0, 70_000)], { type: 'image/png' }), new Blob(['second'], { type: 'video/mp4' })];
    const uploaded: Buffer[] = [];
    let chunks: Buffer[] = [];
    const offsets: number[] = [];
    evaluate.mockImplementation(async (_id, script) => {
        const args = JSON.parse(script.slice(script.lastIndexOf(')({') + 2, -1));
        if (args.action === 'chunk') chunks.push(Buffer.from(args.data, 'base64'));
        if (args.action === 'file') {
            uploaded.push(Buffer.concat(chunks));
            chunks = [];
        }
        if (args.action === 'result') return { size: video.length, mime: 'video/mp4' };
        if (args.action === 'read') {
            offsets.push(args.offset);
            return { data: video.subarray(args.offset, args.offset + 384 * 1024).toString('base64') };
        }
        return { ok: true };
    });
    const data = await generateInFlow({ ...options, kind: 'video', references: async () => refs });
    expect(data === 'data:video/mp4;base64,' + video.toString('base64')).toBe(true);
    expect(offsets).toEqual([0, 384 * 1024, 768 * 1024]);
    expect(uploaded[0].equals(video.subarray(0, 70_000))).toBe(true);
    expect(uploaded[1].toString()).toBe('second');
    expect(press).toHaveBeenCalledTimes(1);
});

it('rides out passive Google auth redirects and transient evaluation errors while opening a Flow project', async () => {
    const authBounce = await runInNewContext(`(${flowPage})({action:'begin',project:'/project/demo',job:'j1',kind:'image'})`, {
        location: { origin: 'https://accounts.google.com', pathname: '/CheckCookie', href: 'https://accounts.google.com/CheckCookie' },
        window: {},
        document: { querySelector: () => null, querySelectorAll: () => [] },
    });
    expect(authBounce).toEqual({ waiting: true, stage: 'auth-redirect' });

    const run = evaluate.getMockImplementation()!;
    let beginCalls = 0;
    evaluate.mockImplementation(async (id, script) => {
        const args = JSON.parse(script.slice(script.lastIndexOf(')({') + 2, -1));
        if (args.action === 'begin') {
            beginCalls++;
            if (beginCalls === 1) throw new Error('页面没有返回可读取的结果');
            if (beginCalls === 2) return { waiting: true, stage: 'auth-redirect' };
        }
        return run(id, script);
    });
    expect(await generateInFlow(options)).toBe('data:image/png;base64,QUJD');
    expect(beginCalls).toBe(3);
});
it('gives only Nano Banana 3 the 8K download and passes its thinking level', async () => {
    const { flowImageOptions } = await import('../../config/flowWebModels');
    expect(flowImageOptions('flow-web:image-3', { ratio: '4:3', resolution: '8K', reasoningEffort: 'low' }))
        .toEqual({ model: 'Nano Banana 3', ratio: '4:3', size: '8K', thinking: 'low' });
    expect(flowImageOptions('flow-web:image-3', { resolution: '2K' })).toMatchObject({ size: '2K', thinking: 'high' });
    expect(flowImageOptions('flow-web:image-pro', { resolution: '8K' })).toEqual({ model: 'Nano Banana Pro', ratio: '16:9', size: '1K' });
});
it('arms and waits for an 8K download like 4K', async () => {
    const run = evaluate.getMockImplementation()!;
    evaluate.mockImplementation(async (id, script) => {
        if (script.includes('"action":"result"')) return { downloadReady: true };
        if (script.includes('"action":"download"')) {
            expect(JSON.parse(script.slice(script.lastIndexOf(')({') + 2, -1)).download).toBe('8K');
            return { ok: true, pressEnter: true };
        }
        return run(id, script);
    });
    flowDownloadBytes.mockResolvedValueOnce(new Uint8Array()).mockResolvedValueOnce(PNG);
    await expect(generateInFlow({ ...options, image: { model: 'Nano Banana 3', ratio: '16:9', size: '8K', thinking: 'high' } })).resolves.toContain('image/png');
    expect(flowDownload.mock.calls).toEqual([[create.mock.calls[0][0], true, '8K']]);
    expect(flowDownloadBytes).toHaveBeenCalledTimes(2);
});
it('encodes downloaded image bytes into a data URL without changing them', async () => {
    expect(await imageBytesToDataUrl(new Uint8Array())).toBeNull();
    const url = await imageBytesToDataUrl(JPEG);
    expect(url?.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(Uint8Array.from(atob(url!.split(',')[1]), c => c.charCodeAt(0))).toEqual(JPEG);
});

it('reports the missing direct slash command when the new Flow Agent UI times out', async () => {
    const run = evaluate.getMockImplementation()!;
    vi.useFakeTimers();
    try {
        evaluate.mockImplementation(async (id, script) => {
            if (script.includes('"action":"settings"')) {
                vi.setSystemTime(Date.now() + 30_000);
                return { waiting: true, pending: 'direct-command' };
            }
            return run(id, script);
        });
        await expect(generateInFlow({ ...options, kind: 'video', video: { model: 'Omni 1.2 Flash', duration: '6s', ratio: '16:9', resolution: '360p', frames: true } }))
            .rejects.toThrow('/animate');
        expect(press).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
});

function createFlowAgentDom(kind: 'image' | 'video', frames = false) {
    type El = {
        tag: string;
        attrs: Record<string, string>;
        classes: Set<string>;
        innerText: string;
        textContent: string;
        value: string;
        disabled: boolean;
        rect: { width: number; height: number };
        children: El[];
        parent?: El;
        events: string[];
        clicks: number;
        getAttribute: (name: string) => string | null;
        setAttribute: (name: string, val: string) => void;
        getClientRects: () => unknown[];
        getBoundingClientRect: () => { width: number; height: number };
        matches: (sel: string) => boolean;
        closest: (sel: string) => El | null;
        contains: (other: El) => boolean;
        querySelector: (sel: string) => El | null;
        querySelectorAll: (sel: string) => El[];
        click: () => void;
        focus: () => void;
        dispatchEvent: (ev: { type: string }) => boolean;
        classList: { contains: (c: string) => boolean };
    };
    const matchSingle = (el: El, sel: string): boolean => {
        if (sel.includes(':disabled') && el.disabled) return true;
        const clean = sel.trim();
        if (!clean || clean === '*') return true;
        const parts = clean.match(/^[a-z0-9-]+|\.[a-z0-9_-]+|\[[^\]]+\]/gi) || [];
        if (parts.join('') !== clean) return false;
        return parts.every(part => {
            if (part.startsWith('.')) return el.classes.has(part.slice(1));
            if (part.startsWith('[')) {
                const m = part.match(/^\[([^=\]]+)(?:=["']?([^"'\]]*)["']?)?\]$/);
                if (!m) return false;
                const val = el.getAttribute(m[1]);
                return m[2] === undefined ? val !== null : val === m[2];
            }
            return el.tag === part.toLowerCase();
        });
    };
    const matchesAny = (el: El, sel: string): boolean => sel.split(',').some(part => {
        const tokens = part.trim().split(/\s+/);
        if (!matchSingle(el, tokens.at(-1)!)) return false;
        if (tokens.length === 1) return true;
        let cur = el.parent;
        for (let i = tokens.length - 2; i >= 0; i--) {
            while (cur && !matchSingle(cur, tokens[i])) cur = cur.parent;
            if (!cur) return false;
            cur = cur.parent;
        }
        return true;
    });
    const mk = (tag: string, opts: Partial<Pick<El, 'attrs' | 'innerText' | 'rect' | 'disabled' | 'value'>> & { cls?: string[]; onClick?: (el: El) => void } = {}): El => {
        const el: El = {
            tag,
            attrs: { ...(opts.attrs || {}) },
            classes: new Set(opts.cls || []),
            innerText: opts.innerText ?? '',
            textContent: opts.innerText ?? '',
            value: opts.value ?? '',
            disabled: opts.disabled ?? false,
            rect: opts.rect ?? { width: 80, height: 32 },
            children: [],
            events: [],
            clicks: 0,
            classList: { contains: (c: string) => el.classes.has(c) },
            getAttribute: name => (name in el.attrs ? el.attrs[name] : null),
            setAttribute: (name, val) => { el.attrs[name] = val; },
            getClientRects: () => (el.rect.width > 0 && el.rect.height > 0 ? [el.rect] : []),
            getBoundingClientRect: () => el.rect,
            matches: sel => matchesAny(el, sel),
            closest: sel => { let cur: El | undefined = el; while (cur) { if (matchesAny(cur, sel)) return cur; cur = cur.parent; } return null; },
            contains: other => { let cur: El | undefined = other; while (cur) { if (cur === el) return true; cur = cur.parent; } return false; },
            querySelector: sel => el.querySelectorAll(sel)[0] ?? null,
            querySelectorAll: sel => {
                const out: El[] = [];
                const walk = (node: El) => { for (const c of node.children) { if (matchesAny(c, sel)) out.push(c); walk(c); } };
                walk(el);
                return out;
            },
            click: () => { el.clicks++; opts.onClick?.(el); },
            focus: () => {},
            dispatchEvent: ev => { el.events.push(ev.type); return true; },
        };
        return el;
    };
    const append = (parent: El, ...kids: El[]) => { for (const k of kids) { k.parent = parent; parent.children.push(k); } return parent; };
    const removeChild = (parent: El, kid: El) => { parent.children = parent.children.filter(c => c !== kid); };

    const body = mk('body');
    const box = mk('flow-base-prompt-box');
    const editor = mk('div', { attrs: { contenteditable: 'true', role: 'textbox' } });
    const hiddenSettings = mk('button', { attrs: { 'aria-label': '设置触发器' }, cls: ['settings-trigger-button'], rect: { width: 0, height: 0 } });
    const agentPopover = mk('flow-agent-settings-popover');
    const agentBtn = mk('button', { attrs: { 'aria-label': 'Agent settings, Standard', 'aria-haspopup': 'dialog' }, innerText: '标准 settings_2' });
    append(agentPopover, agentBtn);
    const submitBtn = mk('button', { attrs: { 'aria-label': '开始生成' }, innerText: 'arrow_forward' });
    append(box, editor, hiddenSettings, agentPopover, submitBtn);
    append(body, box);

    let activeChip: El | null = null;
    let visibleSettings: El | null = null;
    let settingsPane: El | null = null;
    let slashPane: El | null = null;
    let ratioMenu: El | null = null;
    let modelMenu: El | null = null;
    let model = kind === 'image' ? 'Nano Banana 3' : 'Veo 3.1 - Lite';
    let ratio = kind === 'image' ? '3:4' : '9:16';
    let resolution = '720p';
    let thinking = 'high';
    let duration = 10;
    let count = 'x2';

    const syncTriggerText = () => {
        if (!visibleSettings) return;
        visibleSettings.innerText = kind === 'image'
            ? `🍌 ${model} crop_portrait ${count}`
            : `${model} crop_${ratio.replace(':', '_')} ${duration} 秒 ${count}`;
        visibleSettings.textContent = visibleSettings.innerText;
    };
    const renderSettingsPane = () => {
        if (!settingsPane) return;
        settingsPane.children = [];
        const modelBtn = mk('button', {
            attrs: { 'aria-label': '选择模型系列', 'aria-haspopup': 'menu' },
            innerText: kind === 'image' ? `🍌 ${model} arrow_drop_down` : `${model} arrow_drop_down`,
            onClick: () => {
                if (modelMenu) removeChild(body, modelMenu);
                modelMenu = mk('div', { cls: ['cdk-overlay-pane'] });
                const list = kind === 'image' ? ['Nano Banana 2.1', 'Nano Banana 3'] : ['Omni 1.2 Flash', 'Veo 3.1 - Lite'];
                for (const name of list) append(modelMenu, mk('button', { attrs: { role: 'menuitem' }, innerText: name, onClick: () => { model = name; syncTriggerText(); removeChild(body, modelMenu!); modelMenu = null; renderSettingsPane(); } }));
                append(body, modelMenu);
            },
        });
        append(settingsPane, modelBtn);
        if (kind === 'image') {
            append(settingsPane, mk('button', {
                attrs: { 'aria-label': `宽高比：${ratio}`, 'aria-haspopup': 'menu' },
                innerText: `${ratio} arrow_drop_down`,
                onClick: () => {
                    if (ratioMenu) removeChild(body, ratioMenu);
                    ratioMenu = mk('div', { cls: ['cdk-overlay-pane'] });
                    for (const [r, caption] of [['16:9', '宽屏'], ['3:4', '纵向']]) {
                        append(ratioMenu, mk('button', { innerText: `${r} ${caption}`, onClick: () => { ratio = r; syncTriggerText(); removeChild(body, ratioMenu!); ratioMenu = null; renderSettingsPane(); } }));
                    }
                    append(body, ratioMenu);
                },
            }));
            if (model === 'Nano Banana 2.1' || model === 'Nano Banana 3') {
                for (const [lv, lbl] of [['low', '低'], ['medium', '中'], ['high', '高']]) {
                    append(settingsPane, mk('button', { attrs: { role: 'radio', 'aria-checked': String(thinking === lv) }, innerText: lbl, onClick: () => { thinking = lv; renderSettingsPane(); } }));
                }
            }
        } else {
            for (const r of ['16:9', '9:16']) {
                append(settingsPane, mk('button', { attrs: { role: 'radio', 'aria-checked': String(ratio === r) }, innerText: `crop_${r.replace(':', '_')} ${r}`, onClick: () => { ratio = r; syncTriggerText(); renderSettingsPane(); } }));
            }
            if (model === 'Omni 1.2 Flash') {
                for (const res of ['360p', '720p']) {
                    append(settingsPane, mk('button', { attrs: { role: 'radio', 'aria-checked': String(resolution === res) }, innerText: res === '360p' ? '360p info' : '720p', onClick: () => { resolution = res; renderSettingsPane(); } }));
                }
                const slider = mk('input', { attrs: { type: 'range', 'aria-label': '时长' }, value: String(duration - 3) });
                const origDispatch = slider.dispatchEvent;
                slider.dispatchEvent = ev => { if (ev.type === 'change') { duration = Number(slider.value) + 3; syncTriggerText(); } return origDispatch(ev); };
                append(settingsPane, slider);
            } else if (model === 'Veo 3.1 - Lite') {
                for (const sec of [4, 6, 8]) {
                    append(settingsPane, mk('button', { attrs: { role: 'radio', 'aria-checked': String(duration === sec) }, innerText: `${sec} 秒`, onClick: () => { duration = sec; syncTriggerText(); renderSettingsPane(); } }));
                }
            }
        }
        for (const c of ['x1', 'x2', 'x3', 'x4']) {
            append(settingsPane, mk('button', { attrs: { role: 'radio', 'aria-checked': String(count === c) }, innerText: c, onClick: () => { count = c; syncTriggerText(); renderSettingsPane(); } }));
        }
    };
    const chooseDirectCommand = (cmd: string) => {
        if (slashPane) { removeChild(body, slashPane); slashPane = null; }
        editor.innerText = ''; editor.textContent = '';
        removeChild(box, agentPopover);
        activeChip = mk('flow-direct-command-chip', { innerText: cmd });
        visibleSettings = mk('button', {
            attrs: { 'aria-label': '设置触发器', 'aria-expanded': 'false' },
            cls: ['settings-trigger-button'],
            onClick: () => {
                if (settingsPane) { removeChild(body, settingsPane); settingsPane = null; visibleSettings!.setAttribute('aria-expanded', 'false'); }
                else { settingsPane = mk('div', { cls: ['cdk-overlay-pane'] }); renderSettingsPane(); append(body, settingsPane); visibleSettings!.setAttribute('aria-expanded', 'true'); }
            },
        });
        syncTriggerText();
        append(box, activeChip, visibleSettings);
        if (cmd === '/animate') {
            append(box, mk('div', { cls: ['frame-trigger'], innerText: '开始' }), mk('div', { cls: ['frame-trigger'], innerText: '结束' }));
        }
    };

    const doc = {
        activeElement: null,
        querySelector: (sel: string) => body.querySelector(sel),
        querySelectorAll: (sel: string) => body.querySelectorAll(sel),
        execCommand: (cmd: string, _ui?: boolean, value?: string) => {
            if (cmd === 'insertText' && value === '/') {
                editor.innerText = '/'; editor.textContent = '/';
                if (slashPane) removeChild(body, slashPane);
                slashPane = mk('div', { cls: ['cdk-overlay-pane'] });
                for (const [c, caption] of [['/image', '直接生成图片'], ['/video', '直接生成视频'], ['/animate', '根据起始帧和结束帧生成动画']]) {
                    append(slashPane, mk('button', { cls: ['direct-command-option'], attrs: { role: 'option' }, innerText: `${c} ${caption}`, onClick: () => chooseDirectCommand(c) }));
                }
                append(body, slashPane);
            }
            return true;
        },
    };
    class FakeTextArea {}
    const ctx = {
        location: { origin: 'https://flow.google.com', pathname: '/project/demo', href: 'https://flow.google.com/project/demo' },
        window: {} as Record<string, unknown>,
        document: doc,
        HTMLTextAreaElement: FakeTextArea,
        Event: class { type: string; constructor(type: string) { this.type = type; } },
        setTimeout: (fn: () => void) => { fn(); return 0; },
    };
    const call = (args: Record<string, unknown>) =>
        runInNewContext(`(${flowPage})(${JSON.stringify({ project: '/project/demo', job: 'j-agent', kind, ...args })})`, ctx);
    return { call, hiddenSettings, getVisibleSettings: () => visibleSettings, getState: () => ({ model, ratio, resolution, thinking, duration, count, chip: activeChip?.innerText, paneOpen: !!settingsPane, frames }) };
}

it('selects /image in the new Flow Agent UI and uses the visible settings trigger', async () => {
    const dom = createFlowAgentDom('image');
    expect(await dom.call({ action: 'begin' })).toEqual({ ok: true });
    let reply: Record<string, unknown> = {};
    for (let i = 0; i < 6 && !reply.ok; i++) reply = await dom.call({ action: 'settings', image: { model: 'Nano Banana 2.1', ratio: '16:9', size: '1K' } });
    expect(reply).toEqual({ ok: true });
    expect(dom.hiddenSettings.clicks).toBe(0);
    expect(dom.getVisibleSettings()?.clicks).toBe(2);
    expect(dom.getState()).toMatchObject({ chip: '/image', model: 'Nano Banana 2.1', ratio: '16:9', count: 'x1', paneOpen: false });
});

it('selects /video and /animate in the new Flow Agent UI without requiring resolution in trigger text', async () => {
    const videoDom = createFlowAgentDom('video', false);
    expect(await videoDom.call({ action: 'begin' })).toEqual({ ok: true });
    let reply: Record<string, unknown> = {};
    for (let i = 0; i < 6 && !reply.ok; i++) reply = await videoDom.call({ action: 'settings', video: { model: 'Omni 1.2 Flash', ratio: '16:9', resolution: '360p', duration: '6s', frames: false } });
    expect(reply).toEqual({ ok: true });
    expect(videoDom.getState()).toMatchObject({ chip: '/video', model: 'Omni 1.2 Flash', ratio: '16:9', resolution: '360p', duration: 6, count: 'x1', paneOpen: false });

    const animateDom = createFlowAgentDom('video', true);
    expect(await animateDom.call({ action: 'begin' })).toEqual({ ok: true });
    reply = {};
    for (let i = 0; i < 6 && !reply.ok; i++) reply = await animateDom.call({ action: 'settings', video: { model: 'Omni 1.2 Flash', ratio: '16:9', resolution: '720p', duration: '8s', frames: true } });
    expect(reply).toEqual({ ok: true });
    expect(animateDom.getState()).toMatchObject({ chip: '/animate', model: 'Omni 1.2 Flash', ratio: '16:9', resolution: '720p', duration: 8, count: 'x1', paneOpen: false });
});

it('keeps upload chunk evaluate scripts under the 100 KB native limit', async () => {
    const sizes: number[] = [];
    const run = evaluate.getMockImplementation()!;
    evaluate.mockImplementation(async (id, script) => {
        sizes.push(Buffer.byteLength(script, 'utf8'));
        return run(id, script);
    });
    await generateInFlow({ ...options, references: async () => [new Blob([new Uint8Array(90_000)], { type: 'image/png' })] });
    expect(Math.max(...sizes)).toBeLessThanOrEqual(100_000);
});

it('applies Nano Banana 2.1 thinking without requiring panel resolution buttons and picks Veo Lite duration radios', async () => {
    const imgModel = (await import('../../config/flowWebModels')).flowImageOptions('flow-web:image', { ratio: '16:9', resolution: '1K', reasoningEffort: 'low' });
    expect(imgModel).toEqual({ model: 'Nano Banana 2.1', ratio: '16:9', size: '1K', thinking: 'low' });
    const imgDom = createFlowAgentDom('image');
    expect(await imgDom.call({ action: 'begin' })).toEqual({ ok: true });
    let reply: Record<string, unknown> = {};
    for (let i = 0; i < 6 && !reply.ok; i++) reply = await imgDom.call({ action: 'settings', image: imgModel });
    expect(reply).toEqual({ ok: true });
    expect(imgDom.getState()).toMatchObject({ model: 'Nano Banana 2.1', ratio: '16:9', thinking: 'low', count: 'x1', paneOpen: false });

    const veoModel = (await import('../../config/flowWebModels')).flowVideoOptions('flow-web:video-veo-lite', { ratio: '16:9', duration: '4s', resolution: '720p' });
    expect(veoModel).toEqual({ model: 'Veo 3.1 - Lite', duration: '4s', resolution: '720p', ratio: '16:9', frames: false });
    const veoDom = createFlowAgentDom('video', false);
    expect(await veoDom.call({ action: 'begin' })).toEqual({ ok: true });
    reply = {};
    for (let i = 0; i < 6 && !reply.ok; i++) reply = await veoDom.call({ action: 'settings', video: veoModel });
    expect(reply).toEqual({ ok: true });
    expect(veoDom.getState()).toMatchObject({ model: 'Veo 3.1 - Lite', ratio: '16:9', duration: 4, count: 'x1', paneOpen: false });
});
