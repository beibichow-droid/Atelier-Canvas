import { EXTENSION_BRIDGE_ORIGIN } from '../../config/extensionBridge';
import { getLocalBridgeInfo } from '../../utils/localBridge';

export type SketchMcpTarget = {
    projectId: string; documentSessionId: string; title: string; styleSkill: string;
    workdir?: string; model?: string; channel?: string; brief?: string; sourcePath?: string; width: number; height: number;
};

export async function probeSketchCanvas(projectId: string, documentSessionId: string, signal: AbortSignal) {
    const { token, bridgeRunning } = await getLocalBridgeInfo();
    if (!bridgeRunning || !token) throw new Error('本机连接服务未就绪。');
    const res = await fetch(`${EXTENSION_BRIDGE_ORIGIN}/canvas/v1/request`, {
        method: 'POST', redirect: 'error', signal,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'state', projectId, documentSessionId }),
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || '读取目标画布失败。');
    if (data.projectId !== projectId || data.documentSessionId !== documentSessionId) throw new Error('目标画布或会话不匹配。');
    return String(data.projectName || projectId);
}

export function sketchMcpInstructions(t: SketchMcpTarget) {
    return [
        `当前工具为「UI 草图精绘」。界面名称 ${JSON.stringify(t.title)}，风格技能 ${JSON.stringify(t.styleSkill)}。`,
        t.workdir ? `已打开的分层任务目录为 ${JSON.stringify(t.workdir)}。先读此目录的 job.json，核对目标、风格、图层和修订，再按需继续。` :
            [`尚未保存任务，设计尺寸为 ${t.width} × ${t.height} px。`, t.sourcePath && `本地策划草图位于 ${JSON.stringify(t.sourcePath)}。`,
                t.brief && `以下是策划提供的设计输入：${JSON.stringify(t.brief)}`].filter(Boolean).join('\n'),
        t.model ? `指定画布模型 ${JSON.stringify(t.model)}，渠道 ${JSON.stringify(t.channel || '')}。` : '从目标画布的 visibleModels 中核对可用绘画模型和渠道。',
        '先读取 canvas_capabilities 和画布参考图。每个绘画层单独调用 sketch_ui_draw_layer，传入已核对的画布标识、title、layerName 和包含 prompt、模型、渠道及风格参考的 payload。旧客户端也可调用 canvas_execute 的 gen_image，为 payload 填写稳定的 taskKey、references 数组和 sketchUi: {title:界面名称,layerName:图层名称}。每次原图会归入全局 SQL 历史。重试同一次请求沿用 requestId，重画新版用新的 requestId。',
        '用 canvas_get_task 核对实际完成，调用 canvas_read_image 看原图并结合整屏试拼审图。文字和数值独立分层，仅重画不合格的图层。',
        t.workdir && '需要回写分层任务时，用 canvas_save_image 将节点原图保存到该目录的唯一 PNG 路径。用 Atelier 随附的 sketch-ui/sketch_ui.exe <操作> --workdir <该目录> 接收标准输入 JSON。submit 传 layerId、sourcePath、nodeId、taskId、requestId；preview 试拼，review 传 layerId、version、decision、reason、requestId。所有绘画层通过后执行 export。用返回的 psdPath 核对交付。',
    ].filter(Boolean).join('\n');
}
