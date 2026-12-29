// node scripts/photocraft/check-interaction.mjs <URL> <playwright-core> <output> [before|after]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.argv[3] || 'playwright-core');
const out = resolve(process.argv[4]); mkdirSync(out, { recursive: true });
const label = process.argv[5] || 'after';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
page.on('pageerror', e => { errors.push(e.message); console.log('pageerror', e.message); });
page.on('console', m => { if (m.type() === 'error') console.log('console', m.text()); });
const watchdog = setTimeout(async () => { console.log('timeout', await page.title()); await page.screenshot({ path: join(out, `${label}-timeout.png`) }).catch(() => {}); await browser.close(); }, 180000);
try {
    // The baseline uses exactly the same shell, browser and fixture with the saved old WASM.
    if (label === 'before') await page.route('**/engine/photocraft_web_bg.wasm', r => r.fulfill({ contentType: 'application/wasm', body: readFileSync(join(out, 'before.wasm')) }));
    await page.goto(new URL('/photocraft/index.html', process.argv[2]).href);
    console.log('loaded');
    await page.waitForFunction(() => window.atelier, undefined, { timeout: 180000 });
    await page.evaluate(() => window.atelier.ready);
    console.log('ready');
    await page.waitForTimeout(1200);
    const fixture = await page.evaluate(async () => {
        const c = document.createElement('canvas'); c.width = 6000; c.height = 4000;
        const ctx = c.getContext('2d'); ctx.fillStyle = '#e0ddd5'; ctx.fillRect(0, 0, c.width, c.height);
        const blob = await new Promise(r => c.toBlob(r));
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    await page.evaluate(bytes => window.atelier.request('open', { name: 'brush-24mp.png' }, new Uint8Array(bytes)), fixture);
    console.log('opened');
    await page.locator('canvas').press('b');
    // Known brush-key increments: first reduce to 1 px, then grow to 1736 px; hardness to 0.
    for (let i = 0; i < 40; i++) await page.keyboard.press('[');
    for (let i = 0; i < 30; i++) await page.keyboard.press(']');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+[');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(out, `${label}-brush-settings.png`) });
    const profiler = process.env.PHOTOCRAFT_PROFILE ? await page.context().newCDPSession(page) : null;
    if (profiler) { await profiler.send('Profiler.enable'); await profiler.send('Profiler.start'); }
    await page.evaluate(() => {
        window.frameTimes = []; window.measuring = true; let last;
        const frame = t => { if (last && window.measuring) window.frameTimes.push(t - last); last = t; if (window.measuring) requestAnimationFrame(frame); };
        requestAnimationFrame(frame);
    });
    const start = Date.now();
    for (let pass = 0; pass < 3; pass++) {
        await page.mouse.move(400, 400 + pass * 12); await page.mouse.down();
        await page.mouse.move(700, 480 + pass * 12, { steps: 18 }); await page.mouse.up();
    }
    await page.waitForTimeout(200);
    const samples = await page.evaluate(() => { window.measuring = false; return window.frameTimes; });
    const strokeMs = Date.now() - start;
    if (profiler) {
        const { profile } = await profiler.send('Profiler.stop');
        writeFileSync(join(out, `${label}.cpuprofile`), JSON.stringify(profile));
        console.log(JSON.stringify(profile.nodes.sort((a, b) => (b.hitCount || 0) - (a.hitCount || 0)).slice(0, 25).map(n => ({ function: n.callFrame.functionName, url: n.callFrame.url, samples: n.hitCount }))));
    }
    const snapshot = await page.evaluate(async () => Array.from((await window.atelier.request('snapshot')).image));
    const frames = samples.sort((a, b) => a - b);
    const result = { label, strokeMs, elapsedMs: Date.now() - start, frames: frames.length, p50: frames[Math.floor(frames.length * .5)], p95: frames[Math.floor(frames.length * .95)], max: frames.at(-1), imageSha256: createHash('sha256').update(new Uint8Array(snapshot)).digest('hex'), errors };
    writeFileSync(join(out, `${label}-brush.png`), new Uint8Array(snapshot));
    writeFileSync(join(out, `${label}-browser.json`), JSON.stringify(result, null, 2));
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(JSON.stringify(result));
} finally { clearTimeout(watchdog); await browser.close(); }
