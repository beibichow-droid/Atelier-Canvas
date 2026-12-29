import { captureSurfaceProject } from '../engine/terrain/surface/SurfaceLibrary.js';
import { normalizeProject } from '../project/ProjectStore.js';
import { encodePortableProject, decodePortableProject } from '../project/PortableProject.js';
import { applyAtelierAppearance } from './appearance.js';
import { setAtelierActive } from './activity.js';
import { setHostStatus } from './hostStatus.js';
import { PRESETS } from '../engine/presets.js';

export const ATELIER_EMBEDDED = typeof window !== 'undefined' && new URLSearchParams(location.search).get('embed') === 'atelier';
const CHANNEL = 'atelier-procedural-terrain-v1';
const parentOrigin = typeof location !== 'undefined' ? location.origin : '';
const downloads = new Map();
let captureFiles = null;
const send = data => window.parent.postMessage({ channel: CHANNEL, ...data }, parentOrigin);

if (ATELIER_EMBEDDED) {
  applyAtelierAppearance();
  globalThis.__terrainSaveBlob = (blob, filename, options) => {
    const artifact = { blob, filename, ...options };
    if (captureFiles) { captureFiles.push(artifact); return Promise.resolve({ canceled: false }); }
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { downloads.delete(id); reject(new Error('画布尚未完成文件保存，请重试。')); }, 180000);
      downloads.set(id, { resolve, reject, timer }); send({ type: 'download', id, artifact });
    });
  };
}

export function installAtelierBridge({ getEngine, getName, loadProject, isReady }) {
  let engine = null, unsubscribe = null, disposed = false, initialized = false, active = true, saving = false, capturing = false, timer = 0, changes = 0, captures = Promise.resolve();
  const changedEvents = new Set(['onParams', 'onPaintState', 'onTiles', 'onManualTerrainState', 'onSplineState', 'onTimeOfDayChange', 'onTerrainGraph', 'onMiniTerrain', 'onGraphState', 'onProjectMode', 'onExplodeState']);
  const project = async () => {
    const terrain = await captureSurfaceProject(await engine.createProjectPayload());
    const normalized = normalizeProject({ metadata: { name: getName() || 'Atelier Terrain' }, terrain });
    return new Blob([await encodePortableProject(normalized)], { type: 'application/octet-stream' });
  };
  const autosave = async () => {
    if (disposed || !initialized || !active || saving || capturing || !isReady()) return;
    saving = true; const revision = changes;
    try { const blob = await project(); if (!disposed) send({ type: 'autosave', blob, revision, worldMode: engine.worldMode, seed: engine.params.seed }); }
    catch (error) { if (!disposed) send({ type: 'save-error', error: error.message }); }
    finally { saving = false; if (!disposed && revision !== changes) scheduleSave(); }
  };
  const scheduleSave = () => { clearTimeout(timer); if (active && !disposed) timer = setTimeout(autosave, 2500); };
  const capture = async kind => {
    if (!isReady()) throw new Error('编辑器正在准备地形，请等待完成。');
    if (saving) throw new Error('正在保存工程，请稍后再试。');
    const files = []; captureFiles = files; capturing = true;
    try {
      const blob = await project();
      const preview = await engine.exportScreenshot();
      if (!(preview instanceof Blob) || !preview.size) throw new Error('无法截取地形视图。');
      let model = null;
      if (kind === 'model') {
        const done = await engine.export3DTerrain({ format: 'glb', includeMesh: true, meshRes: 256, texRes: 1024, bakeColor: true, bakeNormal: true, exportWater: true, exportTileMode: 'merged', exportPreset: true });
        if (!done) throw new Error('地形导出未完成。');
        model = files.find(file => file.blob.type === 'application/zip' || /\.zip$/i.test(file.filename))?.blob;
        if (!model) throw new Error('地形导出器没有返回模型包。');
      }
      return { project: blob, preview, model, seed: engine.params.seed, worldMode: engine.worldMode };
    } finally { captureFiles = null; capturing = false; scheduleSave(); }
  };
  const onMessage = async event => {
    if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.channel !== CHANNEL) return;
    const message = event.data;
    if (message.action === 'active') { document.documentElement.dataset.atelierActive = String(message.active !== false); setAtelierActive(message.active !== false); }
    if (message.action === 'resource-result') return;
    if (message.action === 'appearance') { applyAtelierAppearance(message); return; }
    if (message.action === 'status') { setHostStatus(message.text); return; }
    if (message.action === 'download-result') {
      const pending = downloads.get(message.id); if (!pending) return; downloads.delete(message.id); clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error)); else pending.resolve({ canceled: false }); return;
    }
    if (message.action === 'active' && !engine) { active = message.active !== false; return; }
    if (!engine) { send({ type: 'response', id: message.id, error: '地形编辑器尚未就绪。' }); return; }
    try {
      let result = null;
      if (message.action === 'active') {
        active = message.active !== false; clearTimeout(timer);
        document.documentElement.dataset.atelierActive = String(active);
        if (!active) document.exitPointerLock?.();
        await engine.setClientState({ atelierActive: active }); if (active) scheduleSave();
      } else if (message.action === 'init' || message.action === 'restore') {
        clearTimeout(timer); initialized = false;
        if (message.blob) await loadProject(await decodePortableProject(await message.blob.arrayBuffer()));
        initialized = true; scheduleSave();
      } else if (message.action === 'configure') {
        const settings = message.settings || {};
        const ranges = { seed: [0, 4294967295], heightScale: [20, 1000], seaLevel: [0, 250], noiseScale: [8, 160] };
        for (const [key, value] of Object.entries(settings)) {
          if (key === 'preset') { if (!Object.hasOwn(PRESETS, value)) throw new Error('Unknown terrain preset.'); }
          else if (!Object.hasOwn(ranges, key) || !Number.isFinite(value) || value < ranges[key][0] || value > ranges[key][1] || key === 'seed' && !Number.isInteger(value)) throw new Error(`Invalid terrain setting: ${key}`);
        }
        engine.setParam('autoUpdate', true);
        if (settings.preset) engine.applyPresetByKey(settings.preset);
        for (const [key, value] of Object.entries(settings)) if (key !== 'preset') engine.setParam(key, value);
        await engine.waitForTerrainReady();
        result = { seed: engine.params.seed, worldMode: engine.worldMode };
      } else if (message.action === 'project') result = { project: await project(), seed: engine.params.seed, worldMode: engine.worldMode };
      else if (message.action === 'capture') { captures = captures.catch(() => {}).then(() => capture(message.kind)); result = await captures; }
      else if (message.action === 'dispose') { disposed = true; clearTimeout(timer); await engine.dispose(); }
      else throw new Error('Unsupported Atelier terrain action.');
      if (!disposed) send({ type: 'response', id: message.id, result });
    } catch (error) { if (!disposed) send({ type: 'response', id: message.id, error: error?.message || String(error) }); }
  };
  window.addEventListener('message', onMessage);
  send({ type: 'mounted' });
  const connect = setInterval(() => {
    if (disposed) return;
    if (!engine && getEngine()) {
      engine = getEngine();
      void engine.setClientState({ atelierActive: active });
      unsubscribe = engine.subscribe(snapshot => {
        if (changedEvents.has(snapshot.lastEvent?.name)) { changes++; if (initialized) scheduleSave(); }
      });
    }
    if (!engine || !isReady()) return;
    clearInterval(connect); send({ type: 'ready', version: '2.0.1', worldMode: engine.worldMode });
  }, 100);
  const shutdown = () => { disposed = true; clearInterval(connect); clearTimeout(timer); unsubscribe?.(); getEngine()?.dispose(); };
  window.addEventListener('pagehide', shutdown, { once: true });
  return () => { shutdown(); window.removeEventListener('message', onMessage); window.removeEventListener('pagehide', shutdown); for (const pending of downloads.values()) { clearTimeout(pending.timer); pending.reject(new Error('Terrain editor closed.')); } downloads.clear(); };
}
