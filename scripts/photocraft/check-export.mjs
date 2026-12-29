// node scripts/photocraft/check-export.mjs <Vite URL> <playwright-core> <output>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.argv[3] || 'playwright-core');
const out = resolve(process.argv[4]); mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(new URL('/photocraft/index.html', process.argv[2]).href);
    await page.waitForFunction(() => window.atelier);
    await page.evaluate(async () => {
        await window.atelier.ready;
        await window.atelier.request('theme', { dark: true, language: 'zh-hans', tokens: { radius: 20 } });
        const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 800;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#d8bbda'; ctx.fillRect(0, 0, 1200, 800);
        ctx.fillStyle = '#fff3df'; ctx.beginPath(); ctx.arc(820, 400, 220, 0, Math.PI * 2); ctx.fill();
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        await window.atelier.request('open', { name: '导出测试.png' }, new Uint8Array(await blob.arrayBuffer()));
        const { savePhotoCraftExport } = await import('/src/features/photocraft/exportFile.ts');
        window.__TAURI__ = {};
        window.__writes = []; window.__picks = []; window.__mode = 'save';
        window.__TAURI_INTERNALS__ = { invoke: async (command, args, options) => {
            if (command === 'plugin:dialog|save') {
                window.__picks.push(args);
                return window.__mode === 'cancel' ? null : 'D:\\自选文件夹\\改名.png';
            }
            if (command === 'plugin:fs|write_file') {
                if (window.__mode === 'error') throw new Error('磁盘写入失败');
                window.__writes.push({ path: decodeURIComponent(options.headers.path), bytes: Array.from(args) });
                return;
            }
            throw new Error('Unexpected IPC: ' + command);
        } };
        window.atelier.saveFile = async (...args) => {
            try { window.__result = await savePhotoCraftExport(...args); }
            catch (error) { window.__result = { error: error.message }; }
        };
    });
    const open = async () => {
        await page.evaluate(() => window.atelier.request('command', { id: 'file.export.exportAs' }));
        await page.waitForTimeout(600);
    };
    await open();
    await page.screenshot({ path: join(out, 'export-dark.png') });
    await page.locator('canvas').press('Enter');
    await page.waitForFunction(() => window.__result !== undefined);
    const saved = await page.evaluate(() => ({ writes: window.__writes, picks: window.__picks, result: window.__result }));
    assert.equal(saved.writes.length, 1);
    assert.equal(saved.writes[0].path, 'D:\\自选文件夹\\改名.png');
    assert.deepEqual(saved.writes[0].bytes.slice(0, 8), [137, 80, 78, 71, 13, 10, 26, 10]);
    assert(saved.result.includes(saved.writes[0].path));
    writeFileSync(join(out, 'export.png'), new Uint8Array(saved.writes[0].bytes));
    const dimensions = await page.evaluate(async bytes => {
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
        try {
            const image = new Image(); image.src = url; await image.decode();
            return [image.naturalWidth, image.naturalHeight];
        } finally { URL.revokeObjectURL(url); }
    }, saved.writes[0].bytes);
    assert.deepEqual(dimensions, [1200, 800]);
    for (const mode of ['cancel', 'error']) {
        await page.evaluate(mode => { window.__mode = mode; delete window.__result; }, mode);
        await open(); await page.locator('canvas').press('Enter');
        await page.waitForFunction(() => window.__result !== undefined);
        const result = await page.evaluate(() => ({ result: window.__result, count: window.__writes.length }));
        assert.equal(result.count, 1);
        if (mode === 'cancel') assert.equal(result.result, null);
        else assert.equal(result.result.error, '磁盘写入失败');
    }
    for (const [name, width, height, dark] of [['light', 1440, 1000, false], ['compact', 900, 650, true], ['narrow', 560, 700, true]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(dark => window.atelier.request('theme', { dark, language: 'zh-hans', tokens: { radius: 20 } }), dark);
        await open();
        await page.screenshot({ path: join(out, `export-${name}.png`) });
        if (name === 'narrow') {
            await page.mouse.move(310, 450); await page.mouse.wheel(0, 650);
            await page.waitForTimeout(300);
            await page.screenshot({ path: join(out, 'export-narrow-scrolled.png') });
            await page.evaluate(() => { window.__mode = 'cancel'; delete window.__result; });
            await page.mouse.click(width - 160, height - 35);
            await page.waitForFunction(() => window.__result !== undefined);
            assert.equal(await page.evaluate(() => window.__result), null);
        } else await page.locator('canvas').press('Escape');
    }
    assert.deepEqual(errors, []);
    writeFileSync(join(out, 'results.json'), JSON.stringify({ checks: ['real WASM Export As → host → Save As IPC', 'PNG signature and selected path', 'cancel writes nothing', 'write errors propagate', 'dark/light/compact/narrow screenshots'], errors }, null, 2));
    console.log('Export checks passed');
} finally { await browser.close(); }
