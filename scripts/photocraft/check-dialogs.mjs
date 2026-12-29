// node scripts/photocraft/check-dialogs.mjs <Vite URL> <playwright-core> <output> [before.wasm]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.argv[3] || 'playwright-core');
const sharp = createRequire(import.meta.url)('sharp');
async function footerButton(png) {
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let y = Math.floor(info.height * 0.6); y < info.height; y++) {
        let start = 0;
        for (let x = 0; x < info.width; x++) {
            const i = (y * info.width + x) * 3;
            if (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240) start = x + 1;
            else if (x - start >= 45) return { x: start + 23, y: y + 12 };
        }
    }
    return null;
}
const out = resolve(process.argv[4]);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
    const errors = [], checks = [];
    page.on('pageerror', error => errors.push(error.message));
    if (process.argv[5]) await page.route('**/photocraft/engine/photocraft_web_bg.wasm', route => route.fulfill({ contentType: 'application/wasm', body: readFileSync(process.argv[5]) }));
    await page.goto(new URL('/photocraft/index.html', process.argv[2]).href);
    await page.waitForFunction(() => window.atelier, undefined, { timeout: 60000 });
    const setTheme = dark => page.evaluate(async dark => {
        const { studioContentTheme } = await import('/src/app/studioShell/studioContentTheme.ts');
        const { vars } = studioContentTheme({ mode: dark ? 'dark' : 'light', customColor: '#2f3a4a' });
        const colors = Object.fromEntries(Object.entries({ chrome: 'surface', dock: 'surface', card: 'surface', canvas: 'bg', field: 'raised', card_border: 'border', text: 'text-1', text_dim: 'text-2', text_faint: 'text-3', icon: 'text-2', separator: 'border', hover: 'hover', accent: 'text-1' }).map(([key, value]) => [key, vars['--studio-content-' + value]]));
        await window.atelier.request('theme', { dark, language: 'zh-hans', tokens: { ...colors, radius: 20 } });
    }, dark);
    await setTheme(true);
    await page.evaluate(async () => {
        await window.atelier.ready;
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#b9a2bf'; ctx.fillRect(0, 0, 640, 480);
        ctx.fillStyle = '#fceaca'; ctx.fillRect(120, 100, 280, 200);
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        await window.atelier.request('open', { name: '弹窗间距验收.png' }, new Uint8Array(await blob.arrayBuffer()));
    });
    const command = id => page.evaluate(id => window.atelier.request('command', { id }), id);
    const status = () => page.evaluate(() => window.atelier.request('status'));
    const key = async value => { await page.locator('canvas').press(value); await page.waitForTimeout(250); };
    const shot = async name => { await page.waitForTimeout(500); return page.screenshot({ path: join(out, name + '.png') }); };
    const snapshot = () => page.evaluate(async () => Array.from((await window.atelier.request('snapshot')).image));
    const before = await snapshot();
    for (const [name, id] of [
        ['about', 'help.about'], ['system-info', 'help.systemInfo'], ['new-layer', 'layer.new.layer'],
        ['image-size', 'image.imageSize'], ['brightness', 'image.adjustments.brightnessContrast'],
        ['preferences', 'edit.preferences.interface'], ['export', 'file.export.exportAs'],
    ]) {
        await command(id); await shot(name);
        if (name === 'about') await page.screenshot({ path: join(out, 'about-detail.png'), clip: { x: 200, y: 220, width: 800, height: 420 } });
        await key('Escape');
        assert.deepEqual(await snapshot(), before, name + ': cancel preserves pixels');
        checks.push(name + ': renders and cancels without changing pixels');
    }
    const layers = (await status()).layers;
    await command('layer.new.layer'); await page.waitForTimeout(500); await key('Enter');
    assert.equal((await status()).layers, layers + 1);
    await command('edit.undo'); assert.equal((await status()).layers, layers);
    checks.push('new-layer Enter and undo retain their behavior');
    for (const [name, width, height, dark] of [['compact', 900, 650, true], ['narrow', 560, 700, true], ['light', 1200, 850, false]]) {
        await page.setViewportSize({ width, height });
        await setTheme(dark);
        for (const [dialog, id] of [['about', 'help.about'], ['new-layer', 'layer.new.layer'], ['export', 'file.export.exportAs'], ['preferences', 'edit.preferences.interface']]) {
            await command(id);
            const png = await shot(name + '-' + dialog);
            if (name === 'compact' && dialog === 'preferences') {
                const button = await footerButton(png);
                assert(button, 'Preferences footer must remain visible at 900 × 650');
                // Windows: Cancel follows the 84 px OK button with a 10 px gap.
                await page.mouse.click(button.x + 94, button.y);
                await page.waitForTimeout(350);
                assert.equal(await footerButton(await page.screenshot()), null, 'the visible Cancel button closes Preferences');
                checks.push('900 × 650 Preferences footer remains visible and Cancel is clickable');
            }
            await key('Escape');
        }
        checks.push(name + ': About, New Layer, Export and Preferences screenshots');
    }
    assert.deepEqual(errors, []);
    writeFileSync(join(out, 'results.json'), JSON.stringify({ checks, errors }, null, 2));
    console.log('Dialog checks passed: ' + checks.length);
} finally { await browser.close(); }
