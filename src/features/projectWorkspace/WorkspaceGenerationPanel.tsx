import { ArrowUp, Copy, RefreshCw, SquarePen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiConfigManager } from '../../config';
import { flowVideoModel } from '../../config/flowWebModels';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import { readLocalSkillText } from '../../utils/localSkillWorkspace';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { toastError, toastSuccess } from '../../utils/toastStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export type GenerationRecord = { prompt: string; model?: string; ratio?: string; resolution?: string; referencePaths?: string[] };

/** 记录里存的是模型 ID（如 gpt-image-2.5-flare），界面显示模型的展示名（如 GPT Image 2.5）。 */
export function modelDisplayName(modelId: string | undefined): string | undefined {
    if (!modelId) return undefined;
    const flow = flowVideoModel(modelId);
    if (flow) return flow.label;
    // 节点里可能存的是配置 ID，也可能是接口模型名；两种都去模型列表里找展示名。
    const config = apiConfigManager.getConfigById(modelId)
        || apiConfigManager.getConfigs().find(item => item.modelName === modelId || item.id.toLowerCase() === modelId.toLowerCase());
    return (config && (getModelProviderDisplayLabel(config.provider) || config.provider)) || modelId;
}

/** 读 Harness 保存的生成记录（`<id>.json`）。字段缺失时只显示有的部分。 */
export function useGenerationRecord(rootPath: string | null, metaRelPath: string | undefined) {
    const [record, setRecord] = useState<GenerationRecord | null>(null);
    useEffect(() => {
        setRecord(null);
        if (!rootPath || !metaRelPath) return;
        let cancelled = false;
        readLocalSkillText(rootPath, metaRelPath, { full: true, coding: true })
            .then(result => {
                if (cancelled) return;
                const raw = JSON.parse(result.content) as Record<string, unknown>;
                setRecord({
                    prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
                    model: typeof raw.model === 'string' ? raw.model : undefined,
                    ratio: typeof raw.ratio === 'string' ? raw.ratio : undefined,
                    resolution: typeof raw.resolution === 'string' ? raw.resolution : undefined,
                    referencePaths: Array.isArray(raw.referencePaths) ? raw.referencePaths.filter((item): item is string => typeof item === 'string') : undefined,
                });
            })
            .catch(() => { if (!cancelled) setRecord(null); });
        return () => { cancelled = true; };
    }, [rootPath, metaRelPath]);
    return record;
}

/** 改图指令：参考图 + 用户要求，交给工作台对话按画布改图的方式生成。 */
export function editInstruction(relPath: string, request: string, record?: GenerationRecord | null): string {
    const model = modelDisplayName(record?.model);
    const keep = [record?.ratio && `比例 ${record.ratio}`, record?.resolution && `分辨率 ${record.resolution}`].filter(Boolean).join('、');
    return `请基于工作区原图 ${relPath} 改图：把它作为参考图（reference_paths），保留原图的主体、构图和画风，只按下面的要求修改。${keep ? `沿用${keep}，` : ''}${model ? `优先使用 ${model}，` : ''}只生成 1 张。\n\n修改要求：${request.trim()}`;
}

/**
 * 预览底栏（Flova 预览页）：一排「修改要求输入框 / 提示词 / 重新生成」。
 * 输入框发给当前工作台对话改图；提示词与重新生成只对有生成记录的素材显示。
 */
export function WorkspaceGenerationBar({ rootPath, metaRelPath, resolveRelPath, fallbackRecord, busy, onSend }: {
    rootPath: string | null; metaRelPath?: string;
    /** 工作区文件直接给路径；画布节点先复制进工作区。 */
    resolveRelPath: () => Promise<string>;
    /** 没有生成记录文件时的提示词与参数（画布生成节点自带）。 */
    fallbackRecord?: GenerationRecord | null;
    /** 当前对话正在执行时不能再提交。 */
    busy: boolean;
    onSend: (instruction: string) => void;
}) {
    useUiLanguage();
    const stored = useGenerationRecord(rootPath, metaRelPath);
    const record = stored ?? fallbackRecord ?? null;
    const [open, setOpen] = useState(false);
    const [request, setRequest] = useState('');
    const [draft, setDraft] = useState('');
    useEffect(() => { setDraft(record?.prompt || ''); setOpen(false); }, [record?.prompt, metaRelPath]);
    const specs = [modelDisplayName(record?.model), record?.resolution, record?.ratio].filter(Boolean) as string[];
    const hasPrompt = !!record?.prompt;

    const withPath = async (build: (relPath: string) => string) => {
        try { onSend(build(await resolveRelPath())); return true; }
        catch (error) { toastError(error instanceof Error ? error.message : String(error)); return false; }
    };
    const regenerate = (prompt: string) => {
        if (!prompt.trim()) { toastError(tUi('提示词不能为空')); return; }
        const spec = specs.length ? `沿用原设置（${specs.join(' · ')}），` : '';
        void withPath(relPath => `请重新生成这张图片：${spec}以工作区原图 ${relPath} 作为参考图（reference_paths），使用下面的提示词，只生成 1 张。\n\n${prompt.trim()}`)
            .then(ok => { if (ok) setOpen(false); });
    };
    const submitEdit = () => {
        if (!request.trim() || busy) return;
        const text = request;
        void withPath(relPath => editInstruction(relPath, text, record)).then(ok => { if (ok) setRequest(''); });
    };

    return (
        <div className="pw-gen">
            {open && hasPrompt ? (
                <div className="pw-gen__panel">
                    <textarea value={draft} aria-label={tUi('提示词')} onChange={event => setDraft(event.target.value)} />
                    <div className="pw-gen__foot">
                        <span className="pw-gen__count">{tUi('{0} 个字符', draft.length)}</span>
                        {specs.map(spec => <span key={spec} className="pw-meta__pill">{spec}</span>)}
                        <span className="pw-pane-head__spacer" />
                        <button type="button" className="pw-icon-btn" aria-label={tUi('复制提示词')}
                            onClick={() => void copyTextToClipboard(draft).then(() => toastSuccess(tUi('已复制')), () => toastError(tUi('复制失败')))}><Copy size={14} /></button>
                        <button type="button" className="pw-gen__submit" disabled={busy || !draft.trim()} onClick={() => regenerate(draft)}>{tUi('生成')}</button>
                    </div>
                </div>
            ) : null}
            <div className="pw-gen__bar">
                <form className="pw-gen__input" onSubmit={event => { event.preventDefault(); submitEdit(); }}>
                    <input value={request} aria-label={tUi('修改要求')} placeholder={tUi('输入修改要求，基于这张图改图')} disabled={busy}
                        onChange={event => setRequest(event.target.value)} />
                    <button type="submit" className="pw-send-white is-small" aria-label={tUi('发送修改要求')} disabled={busy || !request.trim()}><ArrowUp size={13} /></button>
                </form>
                {hasPrompt ? (
                    <>
                        <button type="button" className={`pw-gen__btn${open ? ' is-active' : ''}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>
                            <SquarePen size={14} aria-hidden />{tUi('提示词')}
                        </button>
                        <button type="button" className="pw-gen__btn" disabled={busy} onClick={() => regenerate(record!.prompt)}>
                            <RefreshCw size={14} aria-hidden />{tUi('重新生成')}
                        </button>
                    </>
                ) : null}
            </div>
        </div>
    );
}
