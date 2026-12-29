import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { DIRECTOR3D_SCENE_SETTING_KEY } from '../../features/director3d/director3dPersistence';
import { applyDirectorAgentOps, DIRECTOR_AGENT_ASPECTS, readDirectorScene, summarizeDirectorScene } from '../../features/director3d/directorAgentScene';
import { getDirectorAgentPort, waitForDirectorAgentPort } from '../../features/director3d/directorAgentPort';
import type { AspectRatio, CameraObject } from '../../features/director3d/types';
import type { CanvasAgentMutationRuntime, CanvasAgentPayload } from './canvasAgentActionRuntime';

export const DIRECTOR_AGENT_ACTIONS = ['director_create', 'director_get_scene', 'director_edit_scene', 'director_capture'] as const;
const MAX_CAPTURES = 8;
const OPEN_TIMEOUT_MS = 15000;

/** App-owned director hooks; the executor never reaches React state directly. */
export interface CanvasAgentDirectorRuntime {
    mutations: Pick<CanvasAgentMutationRuntime, 'commitNodes'>;
    nodes: () => CanvasNode[];
    generateId: () => string;
    getViewportCenter: () => { x: number; y: number };
    /** Node id currently loaded in the workbench, or null. */
    openNodeId: () => string | null;
    open: (nodeId: string) => void;
    /** Inserts one screenshot as an input-image node beside the director; resolves the new node id. */
    sendScreenshot: (dataUrl: string, cameraName: string) => Promise<string | undefined>;
    assertCurrent?: () => void;
}

const directorNode = (runtime: CanvasAgentDirectorRuntime, payload: CanvasAgentPayload) => {
    const id = String(payload.nodeId || payload.id || '').trim();
    const node = runtime.nodes().find((item) => item.id === id);
    if (!node) throw new Error(`node_not_found: ${id || '(missing nodeId)'}`);
    if (node.type !== 'director-3d') throw new Error(`not_director_node: ${id} is ${node.type}`);
    return node;
};

const sceneOf = (node: CanvasNode) => readDirectorScene(node.settings?.[DIRECTOR3D_SCENE_SETTING_KEY]);

export async function executeCanvasAgentDirectorAction(action: string, payload: CanvasAgentPayload,
    runtime: CanvasAgentDirectorRuntime): Promise<CanvasAgentExecuteResult> {
    try {
        switch (action) {
            case 'director_create': {
                const center = runtime.getViewportCenter();
                const id = runtime.generateId();
                const name = typeof payload.nodeName === 'string' && payload.nodeName.trim() ? payload.nodeName.trim().slice(0, 40) : undefined;
                let scene = readDirectorScene(null), createdIds: string[] = [];
                if (payload.ops !== undefined) ({ scene, createdIds } = applyDirectorAgentOps(scene, payload.ops));
                runtime.mutations.commitNodes((nodes) => {
                    const node = createNode(id, 'director-3d', typeof payload.x === 'number' ? payload.x : center.x,
                        typeof payload.y === 'number' ? payload.y : center.y, name, undefined, nodes);
                    return [...nodes, { ...node, settings: { ...node.settings, [DIRECTOR3D_SCENE_SETTING_KEY]: scene } }];
                });
                return { ok: true, nodeId: id, affectedNodeIds: [id], director: { createdIds, scene: summarizeDirectorScene(scene) } };
            }
            case 'director_get_scene': {
                const node = directorNode(runtime, payload);
                const port = runtime.openNodeId() === node.id ? getDirectorAgentPort() : null;
                return { ok: true, nodeId: node.id, director: { open: Boolean(port), scene: summarizeDirectorScene(port ? port.getScene() : sceneOf(node)) } };
            }
            case 'director_edit_scene': {
                const node = directorNode(runtime, payload);
                const port = runtime.openNodeId() === node.id ? getDirectorAgentPort() : null;
                const { scene, createdIds } = applyDirectorAgentOps(port ? port.getScene() : sceneOf(node), payload.ops);
                runtime.assertCurrent?.();
                // The open workbench owns the scene and persists it; writing the node too keeps state reads current.
                port?.replaceScene(scene);
                runtime.mutations.commitNodes((nodes) => nodes.map((item) => item.id === node.id
                    ? { ...item, settings: { ...item.settings, [DIRECTOR3D_SCENE_SETTING_KEY]: scene } } : item));
                return { ok: true, nodeId: node.id, affectedNodeIds: [node.id], director: { createdIds, scene: summarizeDirectorScene(scene) } };
            }
            case 'director_capture':
                return await captureDirector(payload, runtime);
            default:
                return { ok: false, error: `unsupported_action: ${action}` };
        }
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}

async function captureDirector(payload: CanvasAgentPayload, runtime: CanvasAgentDirectorRuntime): Promise<CanvasAgentExecuteResult> {
    const node = directorNode(runtime, payload);
    const aspectRatio = payload.aspectRatio === undefined ? undefined : String(payload.aspectRatio) as AspectRatio;
    if (aspectRatio && !DIRECTOR_AGENT_ASPECTS.includes(aspectRatio)) throw new Error(`aspectRatio must be one of ${DIRECTOR_AGENT_ASPECTS.join(', ')}`);
    const openId = runtime.openNodeId();
    if (openId && openId !== node.id) throw new Error('director_busy: 另一个 3D 导演台正在打开，请先关闭后再截图');
    const openedHere = !openId;
    if (openedHere) runtime.open(node.id);
    const port = await waitForDirectorAgentPort(OPEN_TIMEOUT_MS);
    try {
        if (!port || runtime.openNodeId() !== node.id) throw new Error('director_open_failed: 3D 导演台未能在 15 秒内就绪');
        runtime.assertCurrent?.();
        const cameras = port.getScene().objects.filter((object): object is CameraObject => object.kind === 'camera');
        const requested = Array.isArray(payload.cameraIds) ? payload.cameraIds.map(String) : null;
        const targets = requested ? requested.map((id) => {
            const camera = cameras.find((item) => item.id === id);
            if (!camera) throw new Error(`camera_not_found: ${id}`);
            return camera;
        }) : cameras.slice(0, 1);
        if (!targets.length) throw new Error('no_camera: 场景里没有机位，请先 add_camera');
        if (targets.length > MAX_CAPTURES) throw new Error(`at most ${MAX_CAPTURES} cameras per capture`);
        const shots: Array<{ cameraId: string; cameraName: string; nodeId: string }> = [];
        for (const camera of targets) {
            const dataUrl = await port.captureCamera(camera.id, aspectRatio);
            runtime.assertCurrent?.();
            if (!dataUrl) throw new Error(`capture_failed: ${camera.name}`);
            const nodeId = await runtime.sendScreenshot(dataUrl, camera.name);
            if (!nodeId) throw new Error('capture_not_inserted: 截图未能写入画布（画布已切换或导演台已删除）');
            shots.push({ cameraId: camera.id, cameraName: camera.name, nodeId });
        }
        const nodeIds = shots.map((shot) => shot.nodeId);
        return { ok: true, nodeId: node.id, nodeIds, affectedNodeIds: nodeIds, director: { shots } };
    } finally {
        if (openedHere && runtime.openNodeId() === node.id) getDirectorAgentPort()?.close();
    }
}
