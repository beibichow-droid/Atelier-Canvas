// Run against Vite: node scripts/photocraft/check-fill.mjs <URL> <playwright-core path> <output directory> [model ID]
// All model requests use an intercepted synthetic response; no provider credits are used.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.argv[3] || 'playwright-core');
const out = resolve(process.argv[4] || '.tmp-photocraft-fill'); mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PHOTOCRAFT_TEST_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [], checks = []; let requests = 0, failRequest = false, holdResponse = false, releaseResponse;
const modelId = process.argv[5] || 'gpt-image-2-fal';
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript((modelId) => {
    sessionStorage.setItem('qiaodoumayi_studio_view', 'photocraft');
    localStorage.setItem('qiaodoumayi_studio_sidebar_collapsed', '1');
    localStorage.setItem('qiaodoumayi_studio_sidebar_theme', JSON.stringify({ mode: 'dark', customColor: '#2f3a4a' }));
    localStorage.setItem('qiaodoumayi_last_used_model', JSON.stringify({ 'edit-image': modelId }));
}, modelId);
try {
    await page.goto(process.argv[2] || 'http://127.0.0.1:5191/');
    await page.waitForFunction(() => document.querySelector('.pc-native-menus button')?.disabled === false, undefined, { timeout: 180000 });
    const fixture = await page.evaluate(async (modelId) => {
        const { apiConfigManager } = await import('/src/config/api.manager.ts');
        apiConfigManager.updateConfig(modelId, { url: 'https://fill.test.invalid', key: 'test-only-key', followGlobalBaseUrl: false, enabled: true });
        const c = document.createElement('canvas'); c.width = 640; c.height = 480;
        const ctx = c.getContext('2d'); ctx.fillStyle = '#b7d0c5'; ctx.fillRect(0, 0, 640, 480);
        ctx.fillStyle = '#f4d5ab'; ctx.fillRect(130, 105, 190, 220);
        ctx.fillStyle = '#325e55'; ctx.beginPath(); ctx.arc(420, 260, 90, 0, Math.PI * 2); ctx.fill();
        return c.toDataURL().split(',')[1];
    }, modelId);
    // Reload from persisted synthetic credentials: Vite HMR may version the application singleton.
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.pc-native-menus button')?.disabled === false, undefined, { timeout: 180000 });
    const editor = page.frames().find(frame => frame.url().includes('/photocraft/index.html'));
    const state = () => editor.evaluate(() => window.atelier.request('status'));
    assert('selection' in await state(), 'Rebuild the fill-enabled WASM before this check');
    await page.locator('.pc-workspace > input[type=file]').setInputFiles({ name: 'fill-test.png', mimeType: 'image/png', buffer: Buffer.from(fixture, 'base64') });
    await page.waitForFunction(() => document.querySelector('.pc-status-message')?.textContent.includes('图片已打开'));
    await editor.evaluate(async () => {
        await window.atelier.request('command', { id: 'select.all' });
        await window.atelier.request('command', { id: 'select.transformSelection', params: { scaleX: 40, scaleY: 40 } });
    });
    await page.locator('.pc-selection-bar').waitFor({ state: 'visible' });
    await page.screenshot({ path: resolve(out, '01-selection.png') });
    await page.getByRole('button', { name: '生成式填充', exact: true }).click();
    await page.getByRole('textbox', { name: '填充描述' }).fill('将选区变为红色花朵');
    await page.getByRole('button', { name: '填充分辨率', exact: true }).click();
    assert.equal(await page.locator('.pc-fill-menu').evaluate(el => getComputedStyle(el).boxShadow), 'none');
    await page.locator('.pc-fill-menu').getByRole('button', { name: '1K', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: '填充分辨率', exact: true }).innerText(), '1K');
    await page.locator('.pc-fill-model [data-platform-group-button-variant] button').click();
    await page.locator('[data-platform-group-picker-menu]').getByRole('button', { name: /模型 Key/ }).click();
    checks.push('neutral resolution menu and model Key selection use shared canvas controls');
    await page.screenshot({ path: resolve(out, '02-fill-bar.png') });
    const red = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#ff0000'; x.fillRect(0, 0, 512, 512); return c.toDataURL(); });
    await page.route(/^https:\/\/fill\.test\.invalid\//, async route => {
        if (/\/(?:file\/upload|files)(?:\?|$)/.test(route.request().url())) {
            await route.fulfill({ json: { data: { url: 'https://fill.test.invalid/reference.png' } } });
            return;
        }
        requests++;
        assert.equal(route.request().headers().authorization, 'Bearer test-only-key');
        if (holdResponse) await new Promise(resolve => { releaseResponse = resolve; });
        await new Promise(resolve => setTimeout(resolve, 350));
        await route.fulfill({ status: failRequest ? 400 : 200, contentType: 'application/json', body: JSON.stringify(failRequest ? { error: { message: 'Unknown name "imageOutputOptions" at generation_config.image_config (synthetic failure)' } } : { images: [{ url: red }], status: 'COMPLETED' }) });
    });
    const capture = () => editor.evaluate(async () => {
        const s = await window.atelier.request('snapshot');
        const img = await createImageBitmap(new Blob([s.image], { type: 'image/png' }));
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0); img.close();
        return { pixels: Array.from(ctx.getImageData(0, 0, c.width, c.height).data), layers: s.layers, revision: s.revision, width: c.width, height: c.height };
    });
    const before = await capture(), selection = (await state()).selection.bounds;
    await page.getByRole('textbox', { name: '填充描述' }).evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })));
    assert.equal(requests, 0, 'IME Enter must not submit');
    await page.getByRole('button', { name: '生成', exact: true }).evaluate(el => { el.click(); el.click(); });
    console.log('submitted synthetic model request');
    await page.waitForFunction(() => document.querySelector('.pc-fill-note')?.textContent.includes('已添加结果图层'), undefined, { timeout: 60000 });
    const after = await capture();
    assert.equal(requests, 1); assert.equal(after.layers, before.layers + 1);
    let changed = 0;
    for (let y = 0; y < before.height; y++) for (let x = 0; x < before.width; x++) {
        const p = (y * before.width + x) * 4, inside = x >= selection[0] && x < selection[2] && y >= selection[1] && y < selection[3];
        if (!inside) assert.deepEqual(after.pixels.slice(p, p + 4), before.pixels.slice(p, p + 4), `changed outside (${x},${y})`);
        else if (after.pixels[p] !== before.pixels[p]) changed++;
    }
    assert(changed > 100); checks.push('real UI → existing model runner → native masked layer; exactly one mocked provider request; outside pixels identical');
    await page.screenshot({ path: resolve(out, '03-filled.png') });
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.deepEqual((await capture()).pixels, before.pixels);
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.deepEqual((await capture()).pixels, after.pixels); checks.push('one undo/redo restores complete result');
    failRequest = true;
    await page.getByRole('button', { name: '生成', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.pc-fill-note.is-error'), undefined, { timeout: 60000 });
    assert.equal(requests, 2); assert.deepEqual((await capture()).pixels, after.pixels);
    assert((await state()).selection); checks.push('provider failure does not retry, alter pixels or discard selection');
    const oldSelection = (await state()).selection;
    await page.getByRole('button', { name: '调整选区', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.pc-fill-note')?.textContent.includes('完成选区调整'));
    const stage = await page.locator('.pc-stage').boundingBox(), s = oldSelection.screen;
    await page.mouse.move(stage.x + s.x + s.width / 4, stage.y + s.y + s.height / 4);
    await page.mouse.down(); await page.mouse.move(stage.x + s.x + s.width / 4 + 24, stage.y + s.y + s.height / 4 + 18, { steps: 5 }); await page.mouse.up();
    await page.keyboard.press('Enter');
    await page.locator('.pc-fill-bar').waitFor({ state: 'visible' });
    assert.notDeepEqual((await state()).selection.bounds, oldSelection.bounds);
    assert.deepEqual((await capture()).pixels, after.pixels);
    checks.push('native Transform Selection moves only the selection, not image pixels; IME and duplicate-submit guards');
    const oldZoom = (await state()).zoom;
    await page.mouse.move(stage.x + s.x, stage.y + s.y);
    await page.keyboard.down('Alt'); await page.mouse.wheel(0, -120); await page.keyboard.up('Alt');
    await editor.waitForFunction(async zoom => (await window.atelier.request('status')).zoom !== zoom, oldZoom);
    const floating = await page.locator('.pc-fill-bar').boundingBox();
    const viewport = (await state()).selection.viewport;
    assert(floating.x >= stage.x + viewport.x && floating.x + floating.width <= stage.x + viewport.x + viewport.width);
    checks.push('floating selection controls follow native zoom and stay inside viewport');
    await page.setViewportSize({ width: 900, height: 700 });
    await page.screenshot({ path: resolve(out, '04-narrow.png') });
    const bar = await page.locator('.pc-fill-bar').boundingBox(); assert(bar.x >= 0 && bar.x + bar.width <= 900);
    await page.getByRole('button', { name: '关闭填充栏' }).click();
    assert((await state()).selection);
    await page.getByRole('button', { name: '生成式填充', exact: true }).click();
    assert.equal(await page.getByRole('textbox', { name: '填充描述' }).inputValue(), '将选区变为红色花朵');
    checks.push('narrow layout and close/reopen preserve prompt and selection');
    await page.evaluate(() => {
        const value = JSON.stringify({ mode: 'light', customColor: '#2f3a4a' });
        localStorage.setItem('qiaodoumayi_studio_sidebar_theme', value);
        window.dispatchEvent(new StorageEvent('storage', { key: 'qiaodoumayi_studio_sidebar_theme', newValue: value }));
    });
    await page.screenshot({ path: resolve(out, '05-light.png') });
    const roundtrip = await editor.evaluate(async () => {
        const snap = await window.atelier.request('snapshot'), psd = await window.atelier.request('psd');
        await window.atelier.request('open', { name: 'roundtrip.pcraft' }, snap.project);
        const reopened = await window.atelier.request('snapshot');
        return { layers: reopened.layers, projectBytes: snap.project.length, psdBytes: psd.image.length };
    });
    assert.equal(roundtrip.layers, after.layers); assert(roundtrip.projectBytes > 0 && roundtrip.psdBytes > 0);
    checks.push('layered project reopens and PSD exports');
    const emptyResult = await page.evaluate(async () => {
        const { runPhotoCraftFill } = await import('/src/features/photocraft/fill.ts');
        const api = document.querySelector('.pc-stage iframe').contentWindow.atelier;
        const before = await api.request('snapshot'); let calls = 0, message = '';
        try {
            await runPhotoCraftFill({ api, run: async () => { calls++; return []; }, config: { id: 'test' }, prompt: '', resolution: '1K', settings: {}, valid: () => true, onProgress: () => {} });
        } catch (error) { message = error.message; }
        const after = await api.request('snapshot');
        return { calls, message, unchanged: before.image.length === after.image.length && before.image.every((b, i) => after.image[i] === b) };
    });
    assert.equal(emptyResult.calls, 1); assert(emptyResult.message.includes('未返回填充图片')); assert(emptyResult.unchanged);
    checks.push('empty provider output releases the native lock and leaves document pixels unchanged');
    failRequest = false; holdResponse = true;
    await page.getByRole('button', { name: '生成', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.pc-stage iframe')?.hasAttribute('inert'));
    for (let i = 0; !releaseResponse && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(requests, 3); assert(releaseResponse);
    await editor.evaluate(() => location.reload());
    await page.waitForFunction(() => document.querySelector('.pc-native-menus button')?.disabled === false, undefined, { timeout: 60000 });
    releaseResponse();
    await new Promise(resolve => setTimeout(resolve, 700));
    assert.equal((await state()).hasDocument, false);
    assert.equal(requests, 3);
    checks.push('engine reload cancels the pending document lifecycle; late model response never writes to replacement engine');
    assert.deepEqual(errors, []);
    writeFileSync(resolve(out, 'results.json'), JSON.stringify({ checks, requests, roundtrip, errors }, null, 2));
    console.log(JSON.stringify({ checks, requests, roundtrip }));
} catch (error) {
    await page.screenshot({ path: resolve(out, 'failure.png') }).catch(() => {});
    console.error(await page.locator('.pc-fill-note').textContent().catch(() => ''), errors);
    throw error;
} finally { await browser.close(); }
