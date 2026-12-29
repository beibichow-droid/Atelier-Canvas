import { useEffect, useRef, useState, type Dispatch, type SetStateAction, type PointerEvent } from 'react';
import { BufferGeometry, BufferGeometryLoader, Float32BufferAttribute, Material, Mesh, Texture } from 'three';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { bakeUvTexture, pixelateTexture, type UvReport, type UvTransform } from './hd2dUv';
import { runUvTask } from './hd2dGeometryRuntime';
import type { UvCandidate, UvCommand } from './hd2dGeometry.worker';

export interface Hd2dUvPanelProps {
    isDark: boolean;
    activeDropdown: NodeDropdownActive;
    setActiveDropdown: Dispatch<SetStateAction<NodeDropdownActive>>;
    mesh: Mesh | null;
    selectedFaces: number[];
    disabled: boolean;
    mutate: (label: string, edit: (mesh: Mesh, signal?: AbortSignal) => void | Promise<void>) => void;
    onSelectFaces: (faces: number[]) => void;
}
const materialsOf = (mesh: Mesh) => Array.isArray(mesh.material) ? mesh.material : [mesh.material];
const colorTexture = (mesh: Mesh | null) => mesh ? materialsOf(mesh).map(material => (material as Material & { map?: Texture }).map).find(Boolean) : undefined;
const uvTextures = (material: Material) => Object.entries(material).filter(([key, value]) => key !== 'envMap' && value instanceof Texture && value.channel === 0) as [string, Texture][];
const cornerAt = (geometry: BufferGeometry, corner: number) => geometry.index ? geometry.index.getX(corner) : corner;

export async function applyUvEdit(target: Mesh, operation: (geometry: BufferGeometry, signal: AbortSignal) => BufferGeometry | Promise<BufferGeometry>, size: number, signal: AbortSignal) {
    const before = new BufferGeometry().copy(target.geometry), copies = materialsOf(target).map(material => material.clone());
    if (before.getAttribute('uv') && before.getAttribute('normal') && !before.getAttribute('tangent') && copies.some(material => uvTextures(material).some(([key]) => key.toLowerCase().endsWith('normalmap')))) {
        const hadIndex = !!before.index; if (!hadIndex) before.setIndex(Array.from({ length: before.getAttribute('position').count }, (_, i) => i)); before.computeTangents(); if (!hadIndex) before.setIndex(null);
    }
    let after: BufferGeometry | undefined; const baked = new Map<Texture, Texture>();
    try {
        after = await operation(before, signal);
        const oldTangent = before.getAttribute('tangent');
        if (oldTangent && !after.getAttribute('tangent')) {
            const tangent = new Float32BufferAttribute(after.getAttribute('position').count * 4, 4), count = before.index?.count ?? before.getAttribute('position').count;
            for (let corner = 0; corner < count; corner++) { const old = cornerAt(before, corner), next = cornerAt(after, corner); tangent.setXYZW(next, oldTangent.getX(old), oldTangent.getY(old), oldTangent.getZ(old), oldTangent.getW(old)); } after.setAttribute('tangent', tangent);
        }
        if (before.getAttribute('uv')) for (const material of copies) for (const [key, map] of uvTextures(material)) {
            if (!baked.has(map)) baked.set(map, await bakeUvTexture(before, after, map, size, signal));
            (material as unknown as Record<string, unknown>)[key] = baked.get(map); material.needsUpdate = true;
        }
        signal.throwIfAborted(); target.geometry = after; target.material = Array.isArray(target.material) ? copies : copies[0];
    } catch (error) { after?.dispose(); for (const map of baked.values()) map.dispose(); copies.forEach(material => material.dispose()); throw error; }
    finally { before.dispose(); }
}

function UvCandidatePreview({ candidate, texture }: { candidate: UvCandidate; texture?: Texture }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = ref.current, context = canvas?.getContext('2d'); if (!canvas || !context) return;
        context.clearRect(0, 0, canvas.width, canvas.height); const style = getComputedStyle(canvas); context.strokeStyle = style.getPropertyValue('--studio-text-2').trim() || style.color;
        if (texture?.image) try { context.globalAlpha = .65; context.drawImage(texture.image as CanvasImageSource, 0, 0, canvas.width, canvas.height); } catch { /* GPU-only maps are not canvas images. */ }
        context.globalAlpha = 1;
        const geometry = new BufferGeometryLoader().parse(candidate.geometry), uv = geometry.getAttribute('uv'), step = Math.max(1, Math.ceil(candidate.report.faceCount / 3000));
        for (let face = 0; face < candidate.report.faceCount; face += step) { context.beginPath(); for (let i = 0; i < 3; i++) { const vertex = cornerAt(geometry, face * 3 + i), x = (uv.getX(vertex) * .9 + .05) * canvas.width, y = (1 - uv.getY(vertex) * .9 - .05) * canvas.height; if (i) context.lineTo(x, y); else context.moveTo(x, y); } context.closePath(); context.stroke(); }
        geometry.dispose();
    }, [candidate, texture]);
    return <canvas ref={ref} width={192} height={128} aria-label={`${candidate.label}方案预览`} style={{ width: '100%', maxWidth: 192, border: '1px solid var(--studio-border)', borderRadius: 6 }} />;
}

/** Geometry and its textures are committed together, so closing the editor never leaves a pending UV bake. */
export function Hd2dUvPanel({ isDark, activeDropdown, setActiveDropdown, mesh, selectedFaces, disabled, mutate, onSelectFaces }: Hd2dUvPanelProps) {
    const [report, setReport] = useState<UvReport | null>(null), [message, setMessage] = useState(''), [islandId, setIslandId] = useState(-1);
    const [size, setSize] = useState(1024), [offsetU, setOffsetU] = useState(0), [offsetV, setOffsetV] = useState(0), [scaleU, setScaleU] = useState(1), [scaleV, setScaleV] = useState(1);
    const [opacity, setOpacity] = useState(.55), [showGrid, setShowGrid] = useState(true), [showTexture, setShowTexture] = useState(true), [zoom, setZoom] = useState(1), [pan, setPan] = useState<[number, number]>([0, 0]);
    const [pixelSize, setPixelSize] = useState(4), [levels, setLevels] = useState(32), [revision, setRevision] = useState(0);
    const [candidates, setCandidates] = useState<UvCandidate[]>([]), [candidateTexture, setCandidateTexture] = useState<Texture>(), [suggesting, setSuggesting] = useState(false);
    const canvas = useRef<HTMLCanvasElement>(null), gesture = useRef<{ x: number; y: number; pan: [number, number]; moved: boolean } | null>(null), controller = useRef<AbortController | null>(null);
    const texture = colorTexture(mesh), hasUv = !!mesh?.geometry.getAttribute('uv');
    useEffect(() => () => controller.current?.abort(), []);
    useEffect(() => {
        const abort = new AbortController(); setReport(null); setCandidates([]); setCandidateTexture(undefined); setSuggesting(false); controller.current?.abort();
        if (mesh?.geometry.getAttribute('uv')) void runUvTask(mesh.geometry, { type: 'analyze' }, abort.signal).then(next => { if (!abort.signal.aborted) setReport(next.report ?? null); }).catch(error => { if (!abort.signal.aborted) setMessage(error instanceof Error ? error.message : 'UV 分析失败。'); });
        return () => abort.abort();
    }, [mesh, revision]);
    useEffect(() => () => candidateTexture?.dispose(), [candidateTexture]);
    useEffect(() => {
        const target = canvas.current; if (!target) return;
        const wheel = (event: WheelEvent) => { event.preventDefault(); event.stopPropagation(); setZoom(value => Math.max(.2, Math.min(12, value * (event.deltaY > 0 ? .9 : 1.1)))); };
        target.addEventListener('wheel', wheel, { passive: false }); return () => target.removeEventListener('wheel', wheel);
    }, [mesh]);
    useEffect(() => {
        const selected = selectedFaces[0]; setIslandId(selected === undefined ? -1 : report?.islands.find(island => island.faces.includes(selected))?.id ?? -1);
    }, [selectedFaces, report]);
    useEffect(() => {
        const target = canvas.current, geometry = mesh?.geometry; if (!target) return;
        const context = target.getContext('2d'); if (!context) return;
        const style = getComputedStyle(target), ink = style.getPropertyValue('--studio-text-2').trim() || style.color, faint = style.getPropertyValue('--studio-text-3').trim() || style.color, accent = style.getPropertyValue('--studio-accent').trim() || ink;
        context.clearRect(0, 0, target.width, target.height);
        const extent = target.width * .8 * zoom, left = target.width * .1 + pan[0] * target.width, top = target.height * .1 + pan[1] * target.height;
        context.save(); context.translate(left, top); context.scale(extent, extent);
        if (texture?.image && showTexture) {
            try { context.save(); context.globalAlpha = opacity; if (!texture.flipY) { context.translate(0, 1); context.scale(1, -1); } context.imageSmoothingEnabled = false; context.drawImage(texture.image as CanvasImageSource, 0, 0, 1, 1); context.restore(); } catch { /* Compressed/GPU-only maps remain visible in the 3D viewport. */ }
        }
        if (showGrid) {
            const divisions = Math.min(size, Math.max(8, 2 ** Math.floor(Math.log2(extent / 12))));
            context.strokeStyle = faint; context.lineWidth = .5 / extent; context.globalAlpha = .22; context.beginPath();
            for (let i = 0; i <= divisions; i++) { context.moveTo(i / divisions, 0); context.lineTo(i / divisions, 1); context.moveTo(0, i / divisions); context.lineTo(1, i / divisions); } context.stroke(); context.globalAlpha = 1;
        }
        context.strokeStyle = ink; context.lineWidth = 1 / extent; context.strokeRect(0, 0, 1, 1);
        if (geometry && report) {
            const uv = geometry.getAttribute('uv'), selected = new Set(report.islands.find(island => island.id === islandId)?.faces || []), issues = new Set([...report.outsideFaces, ...report.overlapFaces, ...report.degenerateFaces]);
            const step = Math.max(1, Math.ceil(report.faceCount / 20_000));
            for (let face = 0; face < report.faceCount; face += step) {
                context.beginPath();
                for (let i = 0; i < 3; i++) { const vertex = cornerAt(geometry, face * 3 + i), x = uv.getX(vertex), y = 1 - uv.getY(vertex); if (i) context.lineTo(x, y); else context.moveTo(x, y); }
                context.closePath(); context.strokeStyle = selected.has(face) ? accent : ink; context.lineWidth = (selected.has(face) ? 2.4 : 1) / extent; context.globalAlpha = selected.has(face) ? 1 : .45;
                if (issues.has(face)) { context.save(); context.globalAlpha = .17; context.fillStyle = accent; context.fill(); context.restore(); context.setLineDash([3 / extent, 2 / extent]); } else context.setLineDash([]);
                context.stroke();
            }
        }
        context.restore();
    }, [mesh, report, islandId, texture, opacity, showGrid, showTexture, zoom, pan, size]);
    const selectIsland = (id: number) => { setIslandId(id); onSelectFaces(report?.islands.find(island => island.id === id)?.faces ?? []); };
    const finishPointer = (event: PointerEvent<HTMLCanvasElement>) => {
        const start = gesture.current; gesture.current = null; if (!start || start.moved || !mesh || !report) return;
        const rect = event.currentTarget.getBoundingClientRect(), u = ((event.clientX - rect.left) / rect.width - .1 - pan[0]) / (.8 * zoom), v = 1 - ((event.clientY - rect.top) / rect.height - .1 - pan[1]) / (.8 * zoom), uv = mesh.geometry.getAttribute('uv');
        for (const island of report.islands) {
            if (u < island.bounds.min[0] || u > island.bounds.max[0] || v < island.bounds.min[1] || v > island.bounds.max[1]) continue;
            for (const face of island.faces) {
                const points = [0, 1, 2].map(i => { const vertex = cornerAt(mesh.geometry, face * 3 + i); return [uv.getX(vertex), uv.getY(vertex)]; });
                const signs = points.map((p, i) => { const q = points[(i + 1) % 3]; return (q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0]); });
                if (signs.every(n => n >= -1e-7) || signs.every(n => n <= 1e-7)) { selectIsland(island.id); return; }
            }
        }
        selectIsland(-1);
    };
    const run = (label: string, edit: (target: Mesh, signal: AbortSignal) => Promise<void> | void) => {
        setMessage(''); controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
        mutate(label, async (target, parentSignal) => {
            const cancel = () => abort.abort(); parentSignal?.addEventListener('abort', cancel, { once: true }); if (parentSignal?.aborted) abort.abort();
            try { await edit(target, abort.signal); abort.signal.throwIfAborted(); } catch (error) { if (!abort.signal.aborted) setMessage(error instanceof Error ? error.message : 'UV 操作失败。'); throw error; }
            finally { parentSignal?.removeEventListener('abort', cancel); }
        });
    };
    const changeUv = (label: string, operation: (geometry: BufferGeometry, signal: AbortSignal) => BufferGeometry | Promise<BufferGeometry>) => run(label, (target, signal) => applyUvEdit(target, operation, size, signal));
    const command = (label: string, command: UvCommand) => changeUv(label, async (geometry, signal) => {
        const result = await runUvTask(geometry, command, signal);
        if (result.steps) setMessage(result.steps.map(step => `${step.name}：${step.applied ? '已完成' : step.reason}`).join('；'));
        if (!result.geometry) throw new Error('UV 处理没有产生几何结果。'); return new BufferGeometryLoader().parse(result.geometry);
    });
    const transform = (options: UvTransform) => command('变换 UV 岛', { type: 'transform', options: { ...options, islandIds: islandId < 0 ? undefined : [islandId] } });
    const pixelate = () => run('颜色贴图像素化', async (target, signal) => {
        const copies = materialsOf(target).map(material => material.clone()), output = new Map<Texture, Texture>();
        try {
            for (const material of copies) for (const key of ['map', 'emissiveMap']) { const map = (material as unknown as Record<string, unknown>)[key]; if (!(map instanceof Texture)) continue; if (!output.has(map)) output.set(map, await pixelateTexture(map, pixelSize, levels, signal)); (material as unknown as Record<string, unknown>)[key] = output.get(map); material.needsUpdate = true; }
            signal.throwIfAborted(); target.material = Array.isArray(target.material) ? copies : copies[0];
        } catch (error) { copies.forEach(material => material.dispose()); for (const map of output.values()) map.dispose(); throw error; }
    });
    const suggest = async () => {
        if (!mesh) return; controller.current?.abort(); const abort = new AbortController(); controller.current = abort; setSuggesting(true); setMessage('正在本地比较布局和缺陷…');
        try {
            const result = await runUvTask(mesh.geometry, { type: 'suggest', textureSize: size }, abort.signal);
            const preview = texture ? await pixelateTexture(texture, pixelSize, levels, abort.signal) : undefined;
            if (abort.signal.aborted) { preview?.dispose(); return; }
            setCandidateTexture(preview); setCandidates(result.candidates ?? []); setMessage('按退化、重叠、越界和斜边数量排序；选择方案后才会应用。');
        } catch (error) { if (!abort.signal.aborted) setMessage(error instanceof Error ? error.message : '方案比较失败。'); }
        finally { if (!abort.signal.aborted) setSuggesting(false); }
    };
    const busy = disabled || suggesting;
    const field = (label: string, value: number, change: (value: number) => void, min: number, max: number, step = 1) => <label className="hd-editor-field"><span>{label}</span><input type="number" value={value} min={min} max={max} step={step} onChange={event => { const next = Number(event.target.value); if (Number.isFinite(next)) change(Math.max(min, Math.min(max, next))); }} /></label>;
    return <div className="hd-editor-section">
        {!mesh ? <p>选择一个网格，查看并整理它的 UV。</p> : <>
            <canvas ref={canvas} width={640} height={640} aria-label="UV 岛视图，单击选择，拖动平移，滚轮缩放" style={{ width: '100%', aspectRatio: '1', touchAction: 'none', cursor: 'crosshair', border: '1px solid var(--studio-border)', borderRadius: 8 }}
                onPointerDown={event => { gesture.current = { x: event.clientX, y: event.clientY, pan, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); }}
                onPointerMove={event => { const start = gesture.current; if (!start) return; const rect = event.currentTarget.getBoundingClientRect(), dx = event.clientX - start.x, dy = event.clientY - start.y; if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true; if (start.moved) setPan([start.pan[0] + dx / rect.width, start.pan[1] + dy / rect.height]); }}
                onPointerUp={finishPointer} onPointerCancel={() => { gesture.current = null; }} />
            <div className="hd-editor-row"><label><input type="checkbox" checked={showGrid} onChange={event => setShowGrid(event.target.checked)} />网格</label><label><input type="checkbox" checked={showTexture} onChange={event => setShowTexture(event.target.checked)} />贴图</label><button onClick={() => { setZoom(1); setPan([0, 0]); }}>复位视图</button></div>
            <label className="hd-editor-field"><span>贴图显隐</span><input type="range" min={0} max={1} step={.05} value={opacity} onChange={event => setOpacity(Number(event.target.value))} /></label>
            {!hasUv && <p>这个网格没有 UV。先生成投影，再调整贴图。</p>}
            {report && <>
                <div className="hd-editor-row"><span>{report.faceCount.toLocaleString()} 面</span><span>{report.islands.length.toLocaleString()} 个岛</span><span>{report.vertexCount.toLocaleString()} 点</span></div>
                <small>范围 {report.bounds.width.toFixed(4)} × {report.bounds.height.toFixed(4)} · 越界 {report.outsideFaces.length} · 重叠 {report.overlapFaces.length} · 退化 {report.degenerateFaces.length} · 斜边 {report.skewFaces.length}</small>
                {!report.overlapComplete && <p role="status">网格过于复杂，重叠检查达到预算；结果不能视为无缺陷。可先拆分网格再整理。</p>}
                {report.faceCount > 20_000 && <small>视图抽样绘制最多 2 万面，诊断仍针对完整网格。</small>}
            </>}
            <div className="hd-editor-row"><button onClick={() => setRevision(value => value + 1)} disabled={busy || !hasUv}>重新诊断</button><button disabled={!report?.problemIslands.length} onClick={() => { const list = report?.problemIslands || []; selectIsland(list.find(id => id > islandId) ?? list[0]); }}>下个问题岛</button></div>
            <div className="hd-editor-row"><span>{islandId < 0 ? '作用于全部 UV 岛' : `已选 UV 岛 ${islandId + 1}`}</span><button onClick={() => selectIsland(-1)}>全部</button><button disabled={!report?.islands.length} onClick={() => selectIsland((islandId + 1) % (report?.islands.length || 1))}>下一个岛</button></div>
            <div className="hd-editor-field"><span>贴图尺寸</span><NodeParamDropdown scopeId="hd2d-editor" dropdownType="uv-texture-size" ariaLabel="UV 贴图尺寸" value={String(size)} options={[128, 256, 512, 1024, 2048, 4096].map(value => ({ value: String(value), label: `${value} × ${value}` }))} onSelect={value => setSize(Number(value))} isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} disabled={disabled} menuPlacement="auto" menuAlign="end" trackAnchorAnimation={false} /></div>
            <small>UV 更改会同步重烘焙 UV0 贴图，并保留原来的切线法线方向；需要撤销时使用编辑器的撤销操作。</small>
            <div className="hd-editor-row"><button disabled={busy || !hasUv} onClick={() => command('像素安全整理', { type: 'cleanup', textureSize: size })}>像素安全整理</button><button disabled={busy || !hasUv} onClick={() => command('排布 UV 岛', { type: 'pack', textureSize: size })}>留边排布</button></div>
            <div className="hd-editor-row">{(['box', 'xy', 'xz', 'yz'] as const).map((mode, index) => <button key={mode} disabled={busy} onClick={() => command('生成 UV 投影', { type: 'project', projection: mode })}>{['盒式投影', '正面', '地面', '侧面'][index]}</button>)}</div>
            <div className="hd-editor-row">{field('移动 U', offsetU, setOffsetU, -10, 10, .01)}{field('移动 V', offsetV, setOffsetV, -10, 10, .01)}</div>
            <div className="hd-editor-row">{field('缩放 U', scaleU, setScaleU, .01, 10, .01)}{field('缩放 V', scaleV, setScaleV, .01, 10, .01)}</div>
            <div className="hd-editor-row"><button disabled={busy || !hasUv} onClick={() => transform({ offset: [offsetU, offsetV], scale: [scaleU, scaleV] })}>应用变换</button><button disabled={busy || !hasUv} onClick={() => transform({ rotation: 90 })}>旋转 90°</button><button disabled={busy || !hasUv} onClick={() => transform({ snap: size })}>像素吸附</button></div>
            <div className="hd-editor-row"><button disabled={busy || !hasUv || !texture} onClick={() => changeUv('重采样 UV 贴图', geometry => geometry.clone())}>按当前 UV 重烘焙</button></div>
            <div className="hd-editor-row">{field('像素块', pixelSize, setPixelSize, 1, 64)}{field('色阶', levels, setLevels, 2, 256)}</div>
            <button disabled={busy || !texture} onClick={pixelate}>颜色贴图像素化</button>
            <div className="hd-editor-row"><button disabled={busy || !hasUv} onClick={() => void suggest()}>本地方案对比</button>{suggesting && <button onClick={() => { controller.current?.abort(); setSuggesting(false); setMessage('已停止方案比较。'); }}>停止比较</button>}</div>
            {candidates.map((candidate, i) => <div className="hd-editor-section" key={candidate.id}>
                <strong>{i === 0 ? '建议 · ' : ''}{candidate.label}</strong><UvCandidatePreview candidate={candidate} texture={candidate.id === 'pixel' ? candidateTexture : undefined} />
                <small>越界 {candidate.report.outsideFaces.length} · 重叠 {candidate.report.overlapFaces.length} · 退化 {candidate.report.degenerateFaces.length} · 斜边 {candidate.report.skewFaces.length}{!candidate.report.overlapComplete ? ' · 检查未完成' : ''}</small>
                {candidate.note && <small>{candidate.note}</small>}<button disabled={busy || (candidate.id === 'pixel' && !texture)} onClick={() => candidate.id === 'pixel' ? pixelate() : changeUv('应用 UV 整理方案', () => new BufferGeometryLoader().parse(candidate.geometry))}>应用此方案</button>
            </div>)}
            {message && <p role="status">{message}</p>}
        </>}
    </div>;
}
