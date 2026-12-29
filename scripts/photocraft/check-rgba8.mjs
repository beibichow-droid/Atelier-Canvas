// Compile the actual SIMD row and compare it with the scalar byte compositor inside Tauri.
// node check-rgba8.mjs <patched upstream> <CDP URL> <playwright-core> <output>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const [upstream, url, playwright, output] = process.argv.slice(2);
const out = resolve(output);
mkdirSync(out, { recursive: true });
const source = join(out, 'rgba8-oracle.rs');
const wasm = join(out, 'rgba8-oracle.wasm');
const modulePath = name => JSON.stringify(join(resolve(upstream), 'crates/paint/src', name).replaceAll('\\', '/'));
writeFileSync(source, `
#![allow(dead_code)]
#[path = ${modulePath('rng.rs')}] mod rng;
use rng::hash2;
const DITHER_SALT: u64 = 0x0000_6469_7468_6572;
#[path = ${modulePath('render/rgba8.rs')}] mod rgba8;
#[derive(Clone, Copy)]
struct RoundTip { cx: f32, cy: f32, ro: f32, rm: f32, reach2: f32, core: f32, shoulder: f32, alpha: f32, aliased: bool, x0: i32, y0: i32 }
#[path = ${modulePath('render/round_simd.rs')}] mod round_simd;

#[unsafe(no_mangle)]
pub extern "C" fn check_round() -> u64 {
    let mut count = 0;
    for case in 0..8192u64 {
        let radius = [0.5, 3.0, 31.5, 868.0, 2500.0][case as usize / 2 % 5];
        let x0 = [0, -256, 255, 16_777_216][case as usize / 10 % 4];
        let tip = RoundTip { cx: x0 as f32 + rng::rand01(case, 1, 0) * 65.0, cy: rng::rand01(case, 2, 0) * radius,
            ro: [0.1, 0.375, 1.0][case as usize / 40 % 3], rm: radius, reach2: (radius * 1.73) * (radius * 1.73),
            core: if case % 3 == 0 { 0.0 } else { radius * 0.4 }, shoulder: radius * 0.664,
            alpha: [0.0, -0.0, -0.5, 0.37, 1.0][case as usize / 120 % 5], aliased: case % 2 == 0, x0, y0: -32 };
        let yy = case as usize % 129;
        let mut actual = vec![0.75; case as usize % 257];
        let mut expected = actual.clone();
        let done = round_simd::row(tip, yy, &mut actual);
        let dy = (tip.y0 + yy as i32) as f32 + 0.5 - tip.cy;
        for (xx, dst) in expected.iter_mut().enumerate().take(done) {
            let dx = (tip.x0 + xx as i32) as f32 + 0.5 - tip.cx;
            let d2 = (dx * tip.ro).powi(2) + dy * dy;
            *dst = if tip.aliased {
                if d2 < tip.reach2 && d2.sqrt() <= tip.rm { tip.alpha } else { 0.0 }
            } else {
                let distance = d2.sqrt();
                let val = if d2 >= tip.reach2 { 0.0 } else if distance <= tip.core { 1.0 } else {
                    let x = (distance - tip.core) / tip.shoulder;
                    let mut g = (1.0 - (x * x) / 64.0).clamp(0.0, 1.0);
                    for _ in 0..6 { g *= g; }
                    g
                };
                if val <= 0.0 { 0.0 } else { val * tip.alpha }
            };
        }
        assert!(actual.iter().zip(&expected).all(|(a,b)| a.to_bits() == b.to_bits()), "round case {case}");
        count += done as u64;
    }
    count
}

#[unsafe(no_mangle)]
pub extern "C" fn check() -> u64 {
    let mut pixels_checked = 0;
    for case in 0..12288u64 {
        let width = (case % 129) as usize;
        let alpha = [0.0, 0.37, 1.0][case as usize / 2 % 3];
        let src = [rng::rand01(case, 1, 1), rng::rand01(case, 2, 1), rng::rand01(case, 3, 1), alpha];
        let opacity = [0.0, 0.01, 0.63, 1.0][case as usize / 6 % 4];
        let aliased = case % 2 == 0;
        let (x, y) = (case as i32 - 2048, 257 - case as i32);
        let mut actual: Vec<u8> = (0..width * 4).map(|i| (rng::rand01(case, i as u64, 2) * 256.0) as u8).collect();
        if case / 4096 > 0 {
            for px in actual.chunks_exact_mut(4) { px[3] = if case / 4096 == 1 { 255 } else { 0 }; }
        }
        let mut expected = actual.clone();
        let coverage: Vec<f32> = (0..width).map(|i| if i % 7 == 0 { 0.0 } else { rng::rand01(case, i as u64, 3) }).collect();
        let stride = if case % 5 == 0 { 4 } else { 1 };
        let selection: Vec<f32> = (0..width * stride).map(|i| rng::rand01(case, i as u64, 4)).collect();
        let selected = (case / 24 % 3 == 0).then_some((stride, selection.as_slice()));
        let done = rgba8::row(&mut actual, &coverage, selected, src, opacity, aliased, (x, y));
        for (i, px) in expected.chunks_exact_mut(4).take(done).enumerate() {
            let c = coverage[i];
            if c <= 0.0 { continue; }
            let s = selected.map_or(1.0, |(sc, v)| v[i * sc]);
            let k = (c * opacity * s).min(1.0);
            if k <= 0.0 { continue; }
            let mut dst = [px[0], px[1], px[2], px[3]].map(|v| v as f32 / 255.0);
            let (da, sa) = (dst[3], src[3] * k);
            let oa = sa + da * (1.0 - sa);
            if oa > 0.0 {
                for ch in 0..3 { dst[ch] = (src[ch] * sa + dst[ch] * da * (1.0 - sa)) / oa; }
            }
            dst[3] = oa;
            if !aliased {
                let d = (hash2(x + i as i32, y, DITHER_SALT) - 0.5) / 255.0;
                for v in &mut dst { *v += d; }
            }
            px.copy_from_slice(&dst.map(|v| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8));
        }
        assert_eq!(actual, expected, "case {case}");
        pixels_checked += done as u64;
    }
    pixels_checked
}
`);
execFileSync('rustc', [source, '--edition=2024', '--crate-type=cdylib', '--target=wasm32-unknown-unknown', '-C', 'opt-level=3', '-C', 'target-feature=+simd128', '-o', wasm], { stdio: 'inherit' });
try {
    const { chromium } = createRequire(import.meta.url)(playwright);
    const browser = await chromium.connectOverCDP(url);
    const page = browser.contexts().flatMap(c => c.pages()).find(p => /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(p.url()));
    assert(page && await page.evaluate(() => !!window.__TAURI_INTERNALS__));
    const counts = await page.evaluate(async bytes => {
        const { instance } = await WebAssembly.instantiate(new Uint8Array(bytes));
        return { pixels: Number(instance.exports.check()), coverage: Number(instance.exports.check_round()) };
    }, Array.from(readFileSync(wasm)));
    assert(counts.pixels > 750000 && counts.coverage > 1000000);
    const result = { tauri: true, blendCases: 12288, coverageCases: 8192, ...counts, exact: true };
    writeFileSync(join(out, 'rgba8-oracle.json'), JSON.stringify(result, null, 2));
    console.log(result);
    process.exit(0); // Disconnect only; leave the desktop app running.
} catch (error) { console.error(error); process.exit(1); }
