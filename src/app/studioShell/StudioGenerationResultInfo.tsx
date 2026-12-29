import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import { studioGenerationMeta } from './studioGeneration';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioGenerationResultInfo({ node, entry, history, modelName, groupLabel, nodes, onClose }: {
    node: CanvasNode; entry: CompactGenResultEntry; history?: HistoryItem; modelName: string; groupLabel: string;
    nodes: CanvasNode[]; onClose: () => void;
}) {
    useUiLanguage();
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => { dialog.current?.showModal(); }, []);
    const meta = studioGenerationMeta(node);
    const settings = node.settings || {};
    const draft = meta?.draft;
    const fields = [
        ['模型', modelName], ['模型标识', draft?.model || settings.model],
        ['比例', draft?.ratio || settings.ratio], ['分辨率档位', draft?.resolution || settings.resolution],
        ['实际尺寸', entry.previewActualSize],
        ['时长', draft?.duration || settings.duration], ['本轮数量', draft?.count],
        ['平台分组', groupLabel], ['生成时间', meta ? new Date(meta.createdAt).toLocaleString(getUiLocale()) : ''],
        ['任务编号', history?.remoteTaskId || history?.id],
    ].filter(([, value]) => (typeof value === 'string' && value.length > 0) || typeof value === 'number');
    return createPortal(<dialog ref={dialog} className="sg-result-info" aria-labelledby="sg-result-info-title"
        onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        <div className="sg-result-info-body">
            <header><strong id="sg-result-info-title">{tUi("生成信息")}</strong><button type="button" aria-label={tUi("关闭生成信息")} onClick={onClose}><X size={17} /></button></header>
            <dl>{fields.map(([label, value]) => <div key={String(label)}><dt>{tUi(label)}</dt><dd>{String(value)}</dd></div>)}</dl>
            <h4>{tUi("提示词")}</h4><p>{meta?.prompt || node.prompt || tUi("未填写提示词")}</p>
            {!!meta?.references.length && <><h4>{tUi("参考素材")}</h4><ul>{meta.references.map(ref => <li key={ref.nodeId}>{nodes.find(item => item.id === ref.nodeId)?.nodeName || tUi("参考素材")}{ref.port === 'veo_start' ? tUi(" · 首帧") : ref.port === 'veo_end' ? tUi(" · 尾帧") : ''}</li>)}</ul></>}
        </div>
    </dialog>, document.body);
}
