import type { CanvasNode, Connection } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import type { ScriptOutput } from '../../features/scriptWriter/scriptWriterTransfer';
import { storyboardImageUrl } from '../../features/scriptWriter/scriptWriterVideoPrompt';

const PAINT = new Set(['角色', '场景', '道具', '分镜图', '概念图']);

function paintLabel(output: ScriptOutput) {
    return output.category === '分镜图' || output.category === '概念图' ? output.title : `${output.category} · ${output.title}`;
}

function canvasNodeName(output: ScriptOutput) {
    if (PAINT.has(output.category)) return paintLabel(output);
    const episode = output.category === '剧本' ? output.title.match(/^Ep(\d+)\s+(.+)$/) : null;
    return episode ? `Ep${episode[1]} [${episode[2]}]` : output.title.trim();
}

function refKey(output: ScriptOutput) {
    return output.category === '分镜图' ? output.id.split(':').slice(0, 3).join(':') : output.title;
}

function findTagged(nodes: CanvasNode[], key: string) {
    return nodes.find(node => node.type === 'gen-image' && (node.settings?.scriptRef === key || node.nodeName === key || String(node.nodeName || '').endsWith(` · ${key}`)));
}

function storyboardReady(node: CanvasNode) {
    return Boolean(storyboardImageUrl(node));
}

function singleClipHeading(prompt: string) {
    const lines = prompt.split('\n');
    const first = lines[0]?.trim() || '';
    if (!/^Clip\s+\d+\s+场/.test(first)) return prompt;
    let index = 1;
    while (lines[index]?.trim() === first) index += 1;
    return [first, ...lines.slice(index)].join('\n');
}

function findReadyStoryboard(nodes: CanvasNode[], key: string) {
    return nodes.find(node => node.type === 'gen-image' && node.settings?.scriptRef === key && storyboardReady(node));
}

export function buildScriptCanvasNodes(outputs: ScriptOutput[], existing: CanvasNode[], id: () => string, origin = { x: 200, y: 200 }): { nodes: CanvasNode[]; connections: Connection[] } {
    const made = outputs.map((output, index) => {
        if (output.referenceImage) {
            const url = new URL(output.referenceImage);
            if (url.protocol !== 'https:' || url.username || url.password) throw new Error('参考图地址无效');
            const node = createNode(id(), 'input-image', origin.x + (index % 3) * 410, origin.y + Math.floor(index / 3) * 340, output.title, undefined, existing);
            const [rw, rh] = (output.ratio?.match(/^(\d+):(\d+)$/)?.slice(1) || []).map(Number);
            const ratio = rw && rh ? { value: output.ratio!, width: rw >= rh ? 400 : 225, height: rw >= rh ? 400 * rh / rw : 225 * rh / rw } : null;
            return { output, boards: [], node: { ...node, width: ratio ? ratio.width : 225, height: ratio ? ratio.height : 300, content: url.href, prompt: output.prompt,
                settings: { ...node.settings, mediaType: 'image', ...(ratio ? { ratio: ratio.value } : { imageSize: '900×1200' }), disableThumbnailCreationOnImport: true, _ossRemoteUrl: url.href, _ossUrlOnlyMode: true } } as CanvasNode };
        }
        const paint = PAINT.has(output.category);
        const video = output.category === '视频';
        const previous = video ? existing.find(node => node.type === 'gen-video' && node.settings?.scriptRef === output.id) : undefined;
        const boards = video ? (output.refs || []).map(key => findReadyStoryboard(existing, key)).filter((node): node is CanvasNode => Boolean(node)) : [];
        const x = previous?.x ?? (boards.length ? Math.max(...boards.map(node => node.x + node.width)) + 80 : origin.x + (index % 3) * 410);
        const y = previous?.y ?? (boards.length ? Math.min(...boards.map(node => node.y)) : origin.y + Math.floor(index / 3) * 340);
        const node = previous ?? createNode(id(), video ? 'gen-video' : paint ? 'gen-image' : 'text-node', x, y, canvasNodeName(output) || undefined, undefined, existing);
        const next: CanvasNode = video
            ? { ...node, x, y, prompt: singleClipHeading(output.prompt), settings: { ...node.settings, scriptRef: output.id, scriptKind: '视频', ratio: output.ratio || '16:9', duration: output.duration || '10s' } }
            : paint
            ? { ...node, width: 360, height: 250, prompt: output.prompt, settings: { ...node.settings, scriptRef: refKey(output), scriptKind: output.category, ratio: output.category === '道具' ? '1:1' : '16:9' } }
            : { ...node, width: 360, height: 290, prompt: output.prompt, settings: { ...node.settings, text: output.text } };
        return { output, node: next, boards };
    });
    const pool = [...existing, ...made.map(item => item.node)];
    const connections: Connection[] = [];
    for (const item of made) {
        for (const source of item.boards || []) connections.push({ id: id(), from: source.id, to: item.node.id });
        if (item.output.category !== '分镜图' || !item.output.refs?.length) continue;
        const seen = new Set<string>();
        const linked = item.output.refs
            .map(key => findTagged(pool, key))
            .filter((node): node is CanvasNode => !!node && node.id !== item.node.id && !seen.has(node.id) && !!seen.add(node.id));
        for (const source of linked) connections.push({ id: id(), from: source.id, to: item.node.id });
        if (linked.length) item.node.prompt = `沿用 ${linked.map((node, index) => `@${index + 1} ${node.nodeName}`).join('，')} 的外形。\n${item.output.prompt}`;
    }
    return { nodes: made.map(item => item.node), connections };
}
