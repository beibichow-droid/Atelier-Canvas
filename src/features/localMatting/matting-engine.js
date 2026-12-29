/* eslint-disable */
/**
 * ormbg matting worker.
 * onnxruntime-web, 1024x1024 input scaled to 0~1 (no mean/std), output mask min-max normalized.
 * Independent from the depth worker: own session, own state.
 */

import * as ort from 'onnxruntime-web';

const INPUT_SIZE = 1024;

ort.env.wasm.wasmPaths = {
  mjs: new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs', import.meta.url).href,
  wasm: new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm', import.meta.url).href,
};
ort.env.wasm.numThreads = self.crossOriginIsolated ? 4 : 1;
ort.env.logLevel = 'fatal';
const isOrtNoise = (args) =>
  args.some(
    (item) =>
      typeof item === 'string' &&
      /\[W:onnxruntime|\[E:onnxruntime|VerifyEachNodeIsAssignedToAnEP|onnxruntime:,/i.test(item),
  );
for (const method of ['error', 'warn', 'info', 'debug', 'log']) {
  const native = console[method].bind(console);
  console[method] = (...args) => {
    if (isOrtNoise(args)) return;
    native(...args);
  };
}

let sessionPromise = null;
let activeBackend = 'wasm';
let providedModel = null;

// 只用 wasm：WebGPU 校验错误是异步抛出的，try/catch 接不住，不能靠失败后回退。
async function pickBackends() {
  return ['wasm'];
}

async function createSession(backends) {
  const bytes = providedModel?.bytes;
  if (!bytes?.byteLength) throw Error('抠图模型未加载，请重新抠图');
  let lastErr = null;
  for (const backend of backends) {
    try {
      const session = await ort.InferenceSession.create(bytes, {
        executionProviders: [backend],
        graphOptimizationLevel: 'all',
        logSeverityLevel: 4,
        logVerbosityLevel: 0,
      });
      activeBackend = backend;
      return session;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || Error('抠图模型初始化失败');
}

function ensureSession() {
  return (
    sessionPromise ||
    (sessionPromise = pickBackends()
      .then((backends) => createSession(backends))
      .catch((err) => {
        sessionPromise = null;
        throw err;
      }))
  );
}

function fallbackToWasm() {
  if (activeBackend === 'wasm') return null;
  sessionPromise = createSession(['wasm']).catch((err) => {
    sessionPromise = null;
    throw err;
  });
  return sessionPromise;
}

let procCanvas = null;
let procCtx = null;

function toInputTensor(source) {
  if (!procCanvas) {
    procCanvas = new OffscreenCanvas(INPUT_SIZE, INPUT_SIZE);
    procCtx = procCanvas.getContext('2d', { willReadFrequently: true });
  }
  procCtx.clearRect(0, 0, INPUT_SIZE, INPUT_SIZE);
  procCtx.drawImage(source, 0, 0, INPUT_SIZE, INPUT_SIZE);
  const { data } = procCtx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);
  const n = INPUT_SIZE * INPUT_SIZE;
  const f32 = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    f32[i] = data[i * 4] / 255;
    f32[n + i] = data[i * 4 + 1] / 255;
    f32[2 * n + i] = data[i * 4 + 2] / 255;
  }
  return new ort.Tensor('float32', f32, [1, 3, INPUT_SIZE, INPUT_SIZE]);
}

// 把模型输出的 1024x1024 单通道 mask 缩放到原图尺寸的 alpha。
function maskToAlpha(mask, mw, mh, outW, outH) {
  // 和官方推理脚本一致：按本张输出的最小/最大值拉伸到 0~1。
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < mw * mh; i++) {
    const v = mask[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const range = Math.max(hi - lo, 1e-6);
  const small = new Uint8ClampedArray(mw * mh * 4);
  for (let i = 0; i < mw * mh; i++) {
    const v = (mask[i] - lo) / range;
    const a = Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * 255);
    const p = i * 4;
    small[p] = 255;
    small[p + 1] = 255;
    small[p + 2] = 255;
    small[p + 3] = a;
  }
  const maskCanvas = new OffscreenCanvas(mw, mh);
  const maskCtx = maskCanvas.getContext('2d');
  maskCtx.putImageData(new ImageData(small, mw, mh), 0, 0);
  const outCanvas = new OffscreenCanvas(outW, outH);
  const outCtx = outCanvas.getContext('2d');
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(maskCanvas, 0, 0, outW, outH);
  return outCtx.getImageData(0, 0, outW, outH).data;
}

// 把 alpha 贴回原图像素，输出带透明通道的 RGBA。
function compose(srcRGBA, alphaRGBA, outW, outH) {
  const rgba = new Uint8ClampedArray(outW * outH * 4);
  for (let i = 0; i < outW * outH; i++) {
    const p = i * 4;
    rgba[p] = srcRGBA[p];
    rgba[p + 1] = srcRGBA[p + 1];
    rgba[p + 2] = srcRGBA[p + 2];
    rgba[p + 3] = alphaRGBA[p + 3];
  }
  return rgba;
}

async function runOnce(session, source, srcRGBA, outW, outH) {
  const tensor = toInputTensor(source);
  const feeds = { [session.inputNames[0]]: tensor };
  // ormbg 有 12 个输出（含中间层），只取最终 mask，并且只让模型算这一个。
  const outName = session.outputNames.includes('output') ? 'output' : session.outputNames[0];
  const out = (await session.run(feeds, [outName]))[outName];
  const dims = out.dims;
  const mh = dims[dims.length - 2];
  const mw = dims[dims.length - 1];
  const alpha = maskToAlpha(out.data, mw, mh, outW, outH);
  out.dispose?.();
  return compose(srcRGBA, alpha, outW, outH);
}

async function inferFrame(source, srcRGBA, outW, outH) {
  const session = await ensureSession();
  try {
    return await runOnce(session, source, srcRGBA, outW, outH);
  } catch (err) {
    if (await fallbackToWasm()) {
      return inferFrame(source, srcRGBA, outW, outH);
    }
    throw err;
  }
}

self.onmessage = async (e) => {
  const { type, id, image, modelBytes } = e.data;
  try {
    if (type === 'begin') {
      if (modelBytes && !sessionPromise) {
        providedModel = {
          bytes: modelBytes instanceof Uint8Array ? modelBytes : new Uint8Array(modelBytes),
        };
      }
      await ensureSession();
      self.postMessage({ type: 'begin_done', id, backend: activeBackend });
      return;
    }
    if (type === 'frame') {
      const w = image.width;
      const h = image.height;
      const src = image.data instanceof Uint8ClampedArray ? image.data : new Uint8ClampedArray(image.data);
      const srcCanvas = new OffscreenCanvas(w, h);
      const srcCtx = srcCanvas.getContext('2d');
      srcCtx.putImageData(new ImageData(src, w, h), 0, 0);
      const rgba = await inferFrame(srcCanvas, src, w, h);
      self.postMessage({ type: 'frame_done', id, rgba, width: w, height: h }, [rgba.buffer]);
      return;
    }
    if (type === 'end') {
      procCanvas = null;
      procCtx = null;
      self.postMessage({ type: 'end_done', id });
    }
  } catch (err) {
    // onnxruntime-web 的 WASM 内存耗尽时抛出的是裸数字（C++ 异常指针），转成可读提示。
    const message =
      typeof err === 'number'
        ? `本地推理内存不足（WASM 4GB 上限，异常码 ${err}）`
        : err?.message ?? String(err);
    console.error('[localMatting] worker error:', err);
    self.postMessage({ type: 'error', id, message });
  }
};
