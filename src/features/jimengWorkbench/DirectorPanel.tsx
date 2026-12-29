import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { useEffect, useState } from 'react';
import { directorCommands, mediaUrl, requireReply, sceneWorkspace, workbenchRequest, type WorkbenchRequest } from './jimengWorkbench';

type Vector = { x: number; y: number; z: number };
function VectorInput({ label, value, onChange }: { label: string; value: Vector; onChange: (v: Vector) => void }) {
    return <fieldset className="jm-vector"><legend>{label}</legend>{(['x', 'y', 'z'] as const).map(axis => <label key={axis}>{axis.toUpperCase()}<input aria-label={`${label} ${axis.toUpperCase()}`} type="number" step="0.1" value={value[axis]} onChange={e => onChange({ ...value, [axis]: Number(e.target.value) })} /></label>)}</fieldset>;
}
const zero = { x: 0, y: 0, z: 0 }, one = { x: 1, y: 1, z: 1 };
const primitiveNames: Record<string, string> = { cube: '方块', sphere: '球体', cuboid: '长方体', cylinder: '圆柱', cone: '圆锥', pyramid: '棱锥', torus: '圆环', plane: '平面', capsule: '胶囊', disc: '圆盘', 'semicircle-arc': '半圆弧', 'half-cylinder': '半圆柱', 'simple-human': '简易人体' };
type Pending = { request: WorkbenchRequest; operationRef?: string };
const pendingKey = (project: string) => `atelier.jimeng-director.pending.${project}`;
export function DirectorPanel({ projectId, nodes, busy, act, refresh, onMedia, canSend }: {
    projectId: string; nodes: any[]; busy: boolean; act: (label: string, f: () => Promise<void>) => Promise<void>; refresh: () => Promise<void>;
    onMedia: (url: string, kind: 'image' | 'video', id: string, label: string, send: boolean) => Promise<void>; canSend: boolean;
}) {
    const [nodeId, setNodeId] = useState(''), [saved, setSaved] = useState<any>(null), [catalog, setCatalog] = useState<any>(null);
    const [title, setTitle] = useState('我的导演台'), [workspace, setWorkspace] = useState('staging');
    const [primitive, setPrimitive] = useState('cube'), [preset, setPreset] = useState('');
    const [objectId, setObjectId] = useState(''), [position, setPosition] = useState(zero), [rotation, setRotation] = useState(zero), [scale, setScale] = useState(one);
    const [cameraId, setCameraId] = useState(''), [cameraPosition, setCameraPosition] = useState(zero), [target, setTarget] = useState(zero), [fov, setFov] = useState(50), [ratio, setRatio] = useState('16:9');
    const [longEdge, setLongEdge] = useState('1280');
    const [frame, setFrame] = useState(0), [duration, setDuration] = useState(90), [fps, setFps] = useState(30), [channel, setChannel] = useState('rotation.y'), [value, setValue] = useState(0);
    const [output, setOutput] = useState<{ url: string; kind: 'image' | 'video'; id: string } | null>(null);
    const [pending, setPending] = useState<Pending | null>(() => { try { return JSON.parse(localStorage.getItem(pendingKey(projectId)) || 'null'); } catch { return null; } });
    const document = saved?.document, scene = sceneWorkspace(document, workspace), objects = scene?.objects?.filter((o: any) => o.kind !== 'environment') || [], cameras = scene?.cameras?.cameras || [];
    const disabled = busy || !saved || !!pending;
    const remember = (p: Pending | null) => { if (p) localStorage.setItem(pendingKey(projectId), JSON.stringify(p)); else localStorage.removeItem(pendingKey(projectId)); setPending(p); };
    const read = async (id: string, expectedVersion?: string) => {
        const result = requireReply(await workbenchRequest({ action: 'director-show', projectId, nodeId: id }));
        if (result.projectId !== projectId || result.nodeId !== id || !result.versionId || !(result.savedDraftVersion > 0) || (expectedVersion && expectedVersion !== result.versionId)) throw new Error('导演台保存版本尚未核对，请刷新后检查');
        setSaved(result); setNodeId(id); setWorkspace(result.document.defaultWorkspace || 'staging'); setOutput(null);
    };
    const mutate = async (request: WorkbenchRequest) => {
        remember({ request });
        const reply = await workbenchRequest(request);
        if (!reply.ok) {
            const operationRef = reply.operationRef || reply.partialData?.operationRef || reply.error?.operationRef || request.operationRef;
            const rejected = ['validation', 'invalid_argument'].includes(reply.error?.class || '') || reply.error?.code === 'cli.director_version_conflict';
            remember(rejected && !operationRef ? null : { request, operationRef: typeof operationRef === 'string' ? operationRef : undefined });
            requireReply(reply);
        }
        const result = reply.data;
        remember({ request, operationRef: result.file });
        await read(result.nodeId || request.nodeId, result.versionId);
        remember(null); await refresh();
    };
    const apply = (commands: object[]) => mutate({ action: 'director-apply', projectId, nodeId, commands: directorCommands(workspace, commands) });
    useEffect(() => {
        let gone = false;
        workbenchRequest({ action: 'catalog' }).then(requireReply).then(data => { if (!gone) { setCatalog(data); setPreset(data.presets?.[0]?.presetId || ''); } }).catch(() => {});
        return () => { gone = true; };
    }, []);
    useEffect(() => {
        const obj = objects.find((o: any) => o.id === objectId);
        if (obj) { setPosition(obj.transform?.position || zero); setRotation(obj.transform?.rotation || zero); setScale(obj.transform?.scale || one); }
        else setObjectId(objects[0]?.id || '');
        const camera = cameras.find((c: any) => c.id === cameraId);
        if (camera) { setCameraPosition(camera.transform.position); setTarget(camera.target.position); setFov(camera.lens.fov); setRatio(camera.lens.aspectRatio); }
        else setCameraId(scene?.cameras?.outputCameraId || cameras[0]?.id || '');
        if (scene?.timeline) { setDuration(scene.timeline.durationFrames); setFps(scene.timeline.fps); }
    }, [saved, workspace, objectId, cameraId]);
    const render = async (kind: 'image' | 'video', preview: boolean) => {
        const result = requireReply(await workbenchRequest({ action: preview ? 'director-preview' : 'director-export', projectId, nodeId, workspace, kind, frame, longEdge }));
        if (!result.mediaUrl) throw new Error('没有收到导出文件');
        setOutput({ url: result.mediaUrl, kind, id: crypto.randomUUID() });
    };
    return <section className="jm-card"><h2>导演台</h2><p className="jm-note">场景和关键帧保存到所选即梦画布；预览、图片和视频可导出到本地，或发送到当前画布。</p>
        <div className="jm-row"><label>已有导演台<RoundedSelect aria-label="已有导演台" disabled={busy || !projectId} value={nodeId} onValueChange={selectedValue => { const id = selectedValue; setNodeId(id); setSaved(null); if (id) void act('正在读取导演台…', () => read(id)); }}><option value="">选择导演台</option>{nodes.filter(n => n.type === 'external').map(n => <option key={n.nodeId} value={n.nodeId}>{n.title} · {n.nodeId.slice(-6)}</option>)}</RoundedSelect></label><button disabled={busy || !projectId} onClick={() => void act('正在刷新导演台…', async () => { await refresh(); if (nodeId) await read(nodeId); })}>刷新</button><label>新导演台名称<input aria-label="新导演台名称" value={title} onChange={e => setTitle(e.target.value)} /></label><button disabled={busy || !projectId || !title.trim() || !!pending} onClick={() => void act('正在创建导演台…', () => mutate({ action: 'director-create', projectId, title: title.trim() }))}>创建导演台</button></div>
        {pending && <div className="jm-note"><p>上次保存结果需要核对。请先刷新查看云端内容，避免重复写入。</p>{pending.operationRef && <button disabled={busy} onClick={() => void act('正在恢复原保存…', () => mutate({ action: 'director-recover', projectId, operationRef: pending.operationRef }))}>恢复原保存</button>}<button disabled={busy} onClick={() => void act('核对保存结果', async () => { const { ask } = await import('@tauri-apps/plugin-dialog'); if (await ask('请确认已经刷新并核对云端导演台。清除此提示后，下一次操作将作为新的修改提交。', { title: '核对导演台', kind: 'warning' })) remember(null); })}>已核对云端内容</button></div>}
        {saved && <><p className="jm-note">已保存 · 版本 {saved.savedDraftVersion} · {document.title}</p><div className="jm-row"><label>工作区<RoundedSelect value={workspace} disabled={busy} onValueChange={selectedValue => { setWorkspace(selectedValue); setOutput(null); }}><option value="staging">摆拍</option>{document.performance && <option value="performance">演出</option>}</RoundedSelect></label>{!document.performance && <button disabled={disabled} onClick={() => void act('正在创建演出…', () => apply([{ type: 'workspace.performance', copyStaging: true }]))}>从摆拍创建演出</button>}<button disabled={busy} onClick={() => void act('正在打开即梦画布…', async () => { const { openUrl } = await import('@tauri-apps/plugin-opener'); await openUrl(saved.webUrl); })}>在即梦中打开</button></div>
        <div className="jm-director-grid"><div><h3>场景物体</h3><div className="jm-row"><RoundedSelect aria-label="基础物体" value={primitive} onValueChange={selectedValue => setPrimitive(selectedValue)}>{(catalog?.primitives || ['cube']).map((p: string) => <option key={p} value={p}>{primitiveNames[p] || p}</option>)}</RoundedSelect><button disabled={disabled} onClick={() => void act('正在添加物体…', () => apply([{ type: 'object.primitive', primitive, id: `prop-${crypto.randomUUID()}`, name: primitiveNames[primitive] || primitive }]))}>添加基础物体</button></div><div className="jm-row"><RoundedSelect aria-label="场景预设" value={preset} onValueChange={selectedValue => setPreset(selectedValue)}>{catalog?.presets?.map((p: any) => <option key={p.presetId} value={p.presetId}>{p.name}</option>)}</RoundedSelect><button disabled={disabled || !preset} onClick={() => void act('正在添加预设…', () => apply([{ type: 'object.preset', preset, id: `prop-${crypto.randomUUID()}` }]))}>添加预设</button></div>
        <label>编辑物体<RoundedSelect value={objectId} onValueChange={selectedValue => setObjectId(selectedValue)}>{objects.map((o: any) => <option key={o.id} value={o.id}>{o.name || o.id}</option>)}</RoundedSelect></label>{objectId && <><VectorInput label="位置（米）" value={position} onChange={setPosition} /><VectorInput label="旋转（度）" value={rotation} onChange={setRotation} /><VectorInput label="缩放" value={scale} onChange={setScale} /><div className="jm-row"><button disabled={disabled} onClick={() => void act('正在保存物体…', () => apply([{ type: 'object.set', id: objectId, patch: { transform: { position, rotation, scale } } }]))}>保存物体</button><button disabled={disabled} onClick={() => void act('正在放置到地面…', () => apply([{ type: 'object.ground', ids: [objectId] }]))}>落到地面</button></div></>}</div>
        <div><h3>输出相机</h3><label>相机<RoundedSelect value={cameraId} onValueChange={selectedValue => setCameraId(selectedValue)}>{cameras.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</RoundedSelect></label>{cameraId && <><VectorInput label="相机位置" value={cameraPosition} onChange={setCameraPosition} /><VectorInput label="拍摄目标" value={target} onChange={setTarget} /><div className="jm-row"><label>视角<input type="number" min="1" max="179" value={fov} onChange={e => setFov(Number(e.target.value))} /></label><label>画面比例<RoundedSelect value={ratio} onValueChange={selectedValue => setRatio(selectedValue)}>{['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].map(r => <option key={r}>{r}</option>)}</RoundedSelect></label></div><button disabled={disabled} onClick={() => void act('正在保存相机…', () => apply([{ type: 'camera.set', id: cameraId, patch: { position: cameraPosition, target, fov, aspectRatio: ratio } }, { type: 'camera.output', id: cameraId }]))}>保存并使用此相机</button></>}</div></div>
        {workspace === 'performance' && <div className="jm-animation"><h3>演出时间线</h3><div className="jm-row"><label>总帧数<input type="number" min="1" value={duration} onChange={e => setDuration(Number(e.target.value))} /></label><label>帧率<input type="number" min="1" max="60" value={fps} onChange={e => setFps(Number(e.target.value))} /></label><button disabled={disabled} onClick={() => void act('正在保存时间线…', () => apply([{ type: 'timeline.set', durationFrames: duration, fps }]))}>保存时间线</button></div><p className="jm-note">选中物体，分别在起始帧和结束帧保存不同数值，即可创建动画。</p><div className="jm-row"><label>物体动画属性<RoundedSelect value={channel} onValueChange={selectedValue => setChannel(selectedValue)}>{['position', 'rotation', 'scale'].flatMap((p, i) => ['x', 'y', 'z'].map(a => <option key={`${p}.${a}`} value={`${p}.${a}`}>{['位置', '旋转', '缩放'][i]} {a.toUpperCase()}</option>))}</RoundedSelect></label><label>数值<input type="number" step="0.1" value={value} onChange={e => setValue(Number(e.target.value))} /></label><button disabled={disabled || !objectId} onClick={() => void act('正在保存关键帧…', () => apply([{ type: 'keyframe.set', id: objectId, channel, frame, value, interpolation: 'linear' }]))}>保存当前帧关键帧</button></div><p className="jm-note">当前属性关键帧：{(scene.timeline.objectTracks?.[objectId]?.[channel] || []).map((k: any) => `${k.frame} 帧 → ${k.value}`).join('，') || '尚未设置'}</p></div>}
        <div className="jm-row"><label>输出长边<RoundedSelect value={longEdge} onValueChange={selectedValue => setLongEdge(selectedValue)}><option value="1280">1280 像素</option><option value="1920">1920 像素</option></RoundedSelect></label><label>当前帧<input aria-label="当前帧" type="number" min="0" max={workspace === 'performance' ? scene?.timeline?.durationFrames : 0} value={frame} onChange={e => setFrame(Number(e.target.value))} /></label><button disabled={disabled} onClick={() => void act('正在渲染预览…', () => render('image', true))}>预览当前帧</button><button disabled={disabled} onClick={() => void act('正在导出图片…', () => render('image', false))}>导出 PNG</button><button disabled={disabled || workspace !== 'performance'} onClick={() => void act('正在导出视频…', () => render('video', false))}>导出 MP4</button></div>
        {output && <div className="jm-result">{output.kind === 'image' ? <img src={mediaUrl(output.url)} alt="导演台当前帧" /> : <video src={mediaUrl(output.url)} controls />}<div className="jm-row"><button disabled={busy} onClick={() => void act('正在保存导出…', () => onMedia(output.url, output.kind, output.id, '导演台', false))}>下载文件</button><button disabled={busy || !canSend} onClick={() => void act('正在发送到画布…', () => onMedia(output.url, output.kind, output.id, '导演台', true))}>发送到画布</button></div></div>}</>}
    </section>;
}
