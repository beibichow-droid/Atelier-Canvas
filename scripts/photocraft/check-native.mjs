// Attach to an existing `QDM_WEBVIEW_DEBUG_PORT=9222 npm run tauri dev` window.
// node scripts/photocraft/check-native.mjs <CDP URL> <playwright-core> <output> <transform|brush|pixels> <before|after> <WASM path> [run]
// No browser is launched, no GPU flags are changed, and the desktop app is never closed.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)(process.argv[3]);
const out = resolve(process.argv[4]);
const [mode, version] = process.argv.slice(5, 7);
assert(['transform', 'brush', 'pixels'].includes(mode));
assert(['before', 'after'].includes(version));
const wasm = readFileSync(resolve(process.argv[7]));
const label = `${mode}-${version}-${process.argv[8] || '1'}`;
const brushSteps = Number(process.env.PHOTOCRAFT_BRUSH_STEPS || 30);
assert(Number.isInteger(brushSteps) && brushSteps >= 1 && brushSteps <= 34);
let brushSize = 1;
for (let i = 0; i < brushSteps; i++) brushSize = Math.min(5000, Math.max(Math.round(brushSize * 1.25), brushSize + 1));
mkdirSync(out, { recursive: true });
const save = (suffix, data) => writeFileSync(join(out, `${label}-${suffix}`), data);
const pause = ms => new Promise(r => setTimeout(r, ms));
const watchdog = setTimeout(() => { console.error('Native test timed out'); process.exit(1); }, 180000);
let page, route;
try {
    const browser = await chromium.connectOverCDP(process.argv[2], { timeout: 10000 });
    const candidates = browser.contexts().flatMap(c => c.pages()).filter(p => /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(p.url()));
    assert.equal(candidates.length, 1, 'exactly one Tauri main window');
    page = candidates[0];
    page.setDefaultTimeout(10000);
    assert(await page.evaluate(() => !!window.__TAURI_INTERNALS__), 'must be the desktop app');
    let frame = page.frames().find(f => f.url().includes('/photocraft/index.html'));
    assert(frame, 'embedded PS frame exists');
    const initial = await frame.evaluate(() => window.atelier.request('status'));
    assert(!initial.hasDocument || initial.name?.startsWith('native-ps-'), 'refuse to replace a user PS document');
    await page.locator('button[data-nav="photocraft"]').evaluate(el => el.click());
    let wasmRequests = 0;
    route = async r => { wasmRequests++; await r.fulfill({ contentType: 'application/wasm', body: wasm }); };
    await page.route('**/photocraft/engine/photocraft_web_bg.wasm', route);
    await frame.goto(new URL(`/photocraft/index.html?native-check=${Date.now()}`, page.url()).href);
    await frame.waitForFunction(() => window.atelier, undefined, { timeout: 60000, polling: 100 });
    await frame.evaluate(() => window.atelier.ready);
    await pause(1200);
    assert.equal(wasmRequests, 1, 'the selected WASM was actually loaded');
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const command = id => frame.evaluate(id => window.atelier.request('command', { id }), id);
    const status = () => frame.evaluate(() => window.atelier.request('status'));
    const key = k => frame.locator('canvas').press(k);
    const screenshot = name => page.screenshot({ path: join(out, `${label}-${name}.png`), timeout: 8000 });
    const environment = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        const ex = gl?.getExtension('WEBGL_debug_renderer_info');
        return { tauri: !!window.__TAURI_INTERNALS__, userAgent: navigator.userAgent, visibility: document.visibilityState,
            focus: document.hasFocus(), viewport: [innerWidth, innerHeight, devicePixelRatio],
            renderer: ex ? gl.getParameter(ex.UNMASKED_RENDERER_WEBGL) : null };
    });
    assert.equal(environment.visibility, 'visible');
    assert(!/swiftshader|software/i.test(environment.renderer || ''), 'native hardware acceleration');
    console.log(JSON.stringify({ label, environment }));
    const size = mode === 'brush' ? [6000, 4000] : [640, 480];
    await frame.evaluate(async ({ size, mode }) => {
        const c = document.createElement('canvas'); [c.width, c.height] = size;
        const ctx = c.getContext('2d');
        ctx.fillStyle = mode === 'brush' ? '#e0ddd5' : '#e54646';
        if (mode === 'brush') ctx.fillRect(0, 0, ...size); else ctx.fillRect(80, 120, 80, 80);
        if (mode === 'pixels') {
            ctx.fillStyle = 'rgba(39,183,221,0.37)'; ctx.fillRect(200, 80, 220, 280);
            ctx.fillStyle = '#826bd3'; ctx.fillRect(410, 260, 180, 190);
        }
        const blob = await new Promise(r => c.toBlob(r));
        await window.atelier.request('open', { name: `native-ps-${mode}.png` }, new Uint8Array(await blob.arrayBuffer()));
    }, { size, mode });
    await pause(600);
    await command('select.all');
    const { selection } = await status();
    const frameBox = await page.locator('iframe[src*="photocraft"]').boundingBox();
    assert(frameBox?.width > 0 && frameBox.height > 0, 'visible desktop PS');
    const p = (x, y) => [frameBox.x + selection.screen.x + x / size[0] * selection.screen.width,
        frameBox.y + selection.screen.y + y / size[1] * selection.screen.height];
    await command('select.deselect');
    const snapshot = () => frame.evaluate(async () => {
        const s = await window.atelier.request('snapshot');
        const img = await createImageBitmap(new Blob([s.image], { type: 'image/png' }));
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
        return { image: Array.from(s.image), project: Array.from(s.project),
            alpha: [100, 180, 300, 400].map(x => ctx.getImageData(x, 180, 1, 1).data[3]) };
    });
    let result;
    if (mode === 'transform') {
        await command('layer.new.layerViaCopy');
        await key('Control+t'); await pause(150);
        await page.mouse.move(...p(100, 140)); await page.mouse.down();
        await page.mouse.move(...p(300, 140), { steps: 6 }); await page.mouse.up();
        await key('Enter'); await pause(250);
        const original = await snapshot();
        assert.deepEqual(original.alpha, [255, 0, 255, 0], 'two independent layers');
        await command('select.allLayers');
        await key('Control+t'); await pause(150);
        await screenshot('box');
        await page.mouse.move(...p(360, 200)); await page.mouse.down();
        await page.keyboard.down('Shift');
        await page.mouse.move(...p(500, 240), { steps: 8 }); await page.mouse.up(); await page.keyboard.up('Shift');
        await screenshot('preview');
        await key('Enter'); await pause(250);
        const transformed = await snapshot();
        const bothTransformed = JSON.stringify(transformed.alpha) === JSON.stringify([255, 255, 0, 255]);
        assert.equal(bothTransformed, version === 'after', 'old defect reproduced / new joint scaling correct');
        await key('Control+z'); await pause(150);
        assert.deepEqual((await snapshot()).image, original.image, 'one undo restores both');
        await key('Control+Shift+z'); await pause(150);
        assert.deepEqual((await snapshot()).image, transformed.image, 'one redo reapplies both');
        await key('Control+t'); await pause(100); await key('ArrowRight'); await key('Escape');
        assert.deepEqual((await snapshot()).image, transformed.image, 'Escape cancels');
        await frame.evaluate(bytes => window.atelier.request('open', { name: 'native-ps-transform.pcraft' }, new Uint8Array(bytes)), transformed.project);
        assert.deepEqual((await snapshot()).image, transformed.image, 'native project round trip');
        assert.equal((await status()).layers, 2);
        // Exercise the real host workspace switch while the native editor stays mounted.
        await page.getByRole('button', { name: '返回画布', exact: true }).evaluate(el => el.click());
        await pause(150);
        await page.locator('button[data-nav="photocraft"]').evaluate(el => el.click());
        await pause(150);
        assert.deepEqual((await snapshot()).image, transformed.image, 'switch canvas/PS preserves edits');
        await screenshot('result');
        save('result.png', new Uint8Array(transformed.image)); save('result.pcraft', new Uint8Array(transformed.project));
        result = { bothTransformed, alpha: transformed.alpha, layers: 2, undoRedo: true, cancel: true, reopen: true, workspaceSwitch: true };
    } else if (mode === 'pixels') {
        await key('b');
        for (let i = 0; i < 40; i++) await key('[');
        for (let i = 0; i < 25; i++) await key(']');
        for (let i = 0; i < 4; i++) await key('Shift+[');
        await key('6'); // 60% opacity exercises blending over opaque and translucent pixels.
        for (const point of [[100, 150], [330, 210], [480, 290]]) {
            await page.mouse.click(...p(...point)); await pause(100);
        }
        const painted = await snapshot();
        save('pixels.png', new Uint8Array(painted.image));
        await key('Control+z'); await pause(100);
        assert.notDeepEqual((await snapshot()).image, painted.image, 'undo removes the final stamp');
        await key('Control+Shift+z'); await pause(100);
        assert.deepEqual((await snapshot()).image, painted.image, 'redo restores identical pixels');
        await screenshot('result');
        result = { imageSha256: createHash('sha256').update(new Uint8Array(painted.image)).digest('hex'), undoRedo: true, stamps: 3 };
    } else {
        await key('b');
        await key('0');
        for (let i = 0; i < 40; i++) await key('[');
        for (let i = 0; i < brushSteps; i++) await key(']');
        for (let i = 0; i < 4; i++) await key('Shift+[');
        await pause(350); await screenshot('settings');
        const profiler = process.env.PHOTOCRAFT_PROFILE ? await page.context().newCDPSession(page) : null;
        if (profiler) { await profiler.send('Profiler.enable'); await profiler.send('Profiler.start'); }
        await frame.evaluate(() => {
            window.nativeFrames = []; window.nativeMeasuring = true; let last;
            const tick = t => { if (last && window.nativeMeasuring) window.nativeFrames.push(t - last); last = t;
                if (window.nativeMeasuring) requestAnimationFrame(tick); };
            requestAnimationFrame(tick);
        });
        const start = Date.now();
        for (let pass = 0; pass < 3; pass++) {
            await page.mouse.move(...p(2000, 1700 + pass * 70)); await page.mouse.down();
            await page.mouse.move(...p(3730, 2160 + pass * 70), { steps: 18 }); await page.mouse.up();
        }
        await pause(200);
        const frames = await frame.evaluate(() => { window.nativeMeasuring = false; return window.nativeFrames.sort((a, b) => a - b); });
        const strokeMs = Date.now() - start;
        if (profiler) {
            const { profile } = await profiler.send('Profiler.stop');
            save('cpu.cpuprofile', JSON.stringify(profile));
        }
        const state = await status();
        assert(state.canUndo && state.dirty && state.revision >= 3, 'brush strokes committed in native engine');
        await screenshot('result');
        result = { strokeMs, frames: frames.length, p50: frames[Math.floor(frames.length * .5)], p95: frames[Math.floor(frames.length * .95)],
            p99: frames[Math.floor(frames.length * .99)], max: frames.at(-1),
            over16_7ms: frames.filter(t => t > 1000 / 60).length, over50ms: frames.filter(t => t > 50).length,
            revision: state.revision, size, brushSize, hardness: 0, smoothing: 0.1, strokes: 3 };
        await key('Control+z'); await pause(150); assert((await status()).canRedo, 'native brush undo');
        await key('Control+Shift+z'); await pause(150); assert((await status()).canUndo, 'native brush redo');
        result.undoRedo = true;
    }
    assert.deepEqual(errors, []);
    result = { label, ...result, environment, wasmSha256: createHash('sha256').update(wasm).digest('hex'), errors };
    save('results.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
} catch (error) { console.error(error); process.exitCode = 1; }
finally {
    if (page && route) await page.unroute('**/photocraft/engine/photocraft_web_bg.wasm', route).catch(() => {});
    clearTimeout(watchdog);
    // Disconnect only. Browser.close() must not be sent to the user's desktop process.
    process.exit(process.exitCode || 0);
}
