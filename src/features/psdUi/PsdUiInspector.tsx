import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronDown, RotateCcw, Sparkles } from 'lucide-react';
import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { tUi } from '../../i18n/uiLanguage';
import type { PsdUiAssets, PsdUiOverrideEntry, PsdUiOverrides, PsdUiSprites } from './psdUi';
import { isShown, kindOf, type PsdUiIndex } from './psdUiModel';

const KIND_LABEL = { image: '图片', text: '文字', group: '组', button: '按钮' };

const ANCHOR_OPTIONS: [string, string][] = [
    ['center', '居中 · Center'],
    ['stretch', '全屏拉伸 · Stretch'],
    ['top-stretch', '顶部拉伸 · Top-Stretch'],
    ['bottom-stretch', '底部拉伸 · Bottom-Stretch'],
    ['top-left', '左上 · Top-Left'],
    ['top-center', '顶居中 · Top-Center'],
    ['top-right', '右上 · Top-Right'],
    ['middle-left', '左中 · Middle-Left'],
    ['middle-right', '右中 · Middle-Right'],
    ['bottom-left', '左下 · Bottom-Left'],
    ['bottom-center', '底居中 · Bottom-Center'],
    ['bottom-right', '右下 · Bottom-Right'],
];

const ROLE_OPTIONS: [string, string][] = [
    ['', '自动识别'],
    ['Panel', '面板底框 · Panel'],
    ['Dialog', '弹窗主框 · Dialog'],
    ['Frame', '边框/槽位 · Frame'],
    ['Button', '交互按钮 · Button'],
    ['ButtonBg', '按钮底图 · ButtonBg'],
    ['CloseBtn', '关闭/返回 · CloseBtn'],
    ['ProgressBg', '进度条底 · ProgressBg'],
    ['ProgressFill', '进度条填充 · ProgressFill'],
    ['Bar', '信息条 · Bar'],
    ['Tab', '分页标签 · Tab'],
    ['Icon', '图标 · Icon'],
    ['Bg', '背景图 · Bg'],
    ['ModalMask', '弹窗遮罩 · ModalMask'],
    ['SolidColor', '纯色块 · SolidColor'],
    ['Decoration', '装饰 · Decoration'],
    ['Artwork', '立绘/插画 · Artwork'],
    ['Text', '文本 · Text'],
];

type NineSliceMode = 'off' | 'auto' | 'custom';

function readEntry(overrides: PsdUiOverrides | undefined, src: number | undefined): PsdUiOverrideEntry {
    if (!overrides || src == null) return {};
    const raw = overrides[String(src)];
    if (!raw) return {};
    return typeof raw === 'string' ? { tags: raw } : raw;
}

/** 选中节点检查器：顶部返回概览，核心 3 项直改即生效，锚点与角色采用画布同款 RoundedSelect 列表菜单。 */
export default function PsdUiInspector({ index, id, assets, sprites, overrides, busy, onSelect, onBack, onSaveOverride, onResetOverride }: {
    index: PsdUiIndex;
    id: string;
    assets: PsdUiAssets | null;
    sprites: PsdUiSprites | null;
    overrides?: PsdUiOverrides;
    busy?: boolean;
    onSelect: (id: string) => void;
    onBack?: () => void;
    onSaveOverride?: (src: number, entry: PsdUiOverrideEntry) => void;
    onResetOverride?: (src: number) => void;
}) {
    const item = index.items.get(id);
    const node = item?.node;
    const src = node?.src;
    const existing = readEntry(overrides, src);

    const [name, setName] = useState('');
    const [file, setFile] = useState('');
    const [exportMode, setExportMode] = useState<NonNullable<PsdUiOverrideEntry['exportMode']>>('auto');
    const [button, setButton] = useState(false);
    const [nsMode, setNsMode] = useState<NineSliceMode>('off');
    const [nsL, setNsL] = useState(20);
    const [nsT, setNsT] = useState(20);
    const [nsR, setNsR] = useState(20);
    const [nsB, setNsB] = useState(20);
    const [anchor, setAnchor] = useState('center');
    const [role, setRole] = useState('');

    useEffect(() => {
        if (!node) return;
        setName(existing.name || node.name || '');
        setFile(existing.file || node.file || '');
        setExportMode(existing.exportMode || (node.exportMode === 'solid' ? 'solid' : 'auto'));
        setButton(Boolean(existing.button ?? node.button));
        const ns = existing.nineSlice !== undefined ? existing.nineSlice : node.nineSlice;
        if (ns === 'auto') {
            setNsMode('auto');
        } else if (Array.isArray(ns) && ns.length >= 4) {
            setNsMode('custom');
            setNsL(ns[0]); setNsT(ns[1]); setNsR(ns[2]); setNsB(ns[3]);
        } else {
            setNsMode('off');
            if (node.nineSliceHint?.length === 4) {
                setNsL(node.nineSliceHint[0]); setNsT(node.nineSliceHint[1]);
                setNsR(node.nineSliceHint[2]); setNsB(node.nineSliceHint[3]);
            }
        }
        setAnchor(existing.anchor || node.anchor?.preset || 'center');
        setRole(existing.role || node.role || '');
    }, [id, node, existing.name, existing.file, existing.exportMode, existing.button, existing.nineSlice, existing.anchor, existing.role]);

    if (!item || !node) return null;
    const box = item.box;
    const sprite = node.file ? sprites?.[node.file] : undefined;
    const isSolid = node.exportMode === 'solid';
    const hasOverride = src != null && overrides && Object.prototype.hasOwnProperty.call(overrides, String(src));
    const canEdit = Boolean(onSaveOverride && src != null && !node.artboardRoot);

    const bw = box ? Math.round(box[2] - box[0]) : 0;
    const bh = box ? Math.round(box[3] - box[1]) : 0;

    const submitEdit = (patch?: Partial<PsdUiOverrideEntry>) => {
        if (!onSaveOverride || src == null) return;
        const nextMode = patch?.exportMode ?? exportMode;
        const nextNs = patch && 'nineSlice' in patch
            ? patch.nineSlice
            : nsMode === 'auto'
                ? 'auto'
                : nsMode === 'custom'
                    ? [Math.max(0, nsL), Math.max(0, nsT), Math.max(0, nsR), Math.max(0, nsB)]
                    : false;
        const entry: PsdUiOverrideEntry = {
            ...existing,
            source: 'manual',
            name: (patch?.name ?? name).trim() || undefined,
            file: node.type === 'image' && nextMode !== 'solid'
                ? ((patch?.file ?? file).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || undefined)
                : undefined,
            exportMode: nextMode === 'auto' ? undefined : nextMode,
            button: patch?.button ?? button,
            nineSlice: nextMode === 'solid' || nextMode === 'skip' ? undefined : nextNs,
            anchor: patch?.anchor ?? anchor,
            role: (patch?.role ?? role) || undefined,
        };
        onSaveOverride(src, entry);
    };

    const t = node.text;
    const previewNs = nsMode === 'custom' && bw > 0 && bh > 0
        ? { l: (nsL / bw) * 100, t: (nsT / bh) * 100, r: (nsR / bw) * 100, b: (nsB / bh) * 100 }
        : sprite?.border?.length === 4 && sprite.finalSize
            ? {
                l: (sprite.border[0] / sprite.finalSize[0]) * 100,
                b: (sprite.border[1] / sprite.finalSize[1]) * 100,
                r: (sprite.border[2] / sprite.finalSize[0]) * 100,
                t: (sprite.border[3] / sprite.finalSize[1]) * 100,
            }
            : null;

    const modeOptions = node.type === 'group'
        ? [['auto', '自动'], ['merge', '合图'], ['group', '拆组'], ['slot', '占位'], ['skip', '忽略']]
        : node.type === 'text'
            ? [['auto', '文字'], ['img', '转图片'], ['skip', '忽略']]
            : [['auto', '切图'], ['solid', '纯色'], ['slot', '占位'], ['skip', '忽略']];

    return <section className='pu-inspector'>
        <div className='pu-insp-nav'>
            {onBack && (
                <button type='button' className='pu-link' onClick={onBack}>
                    <ArrowLeft size={12} />{tUi('概览')}
                </button>
            )}
            <div className='pu-insp-nav-right'>
                {item.parent && <button type='button' className='pu-link' onClick={() => onSelect(item.parent!)}>{tUi('选父级')}</button>}
                {hasOverride && onResetOverride && (
                    <button type='button' className='pu-link' disabled={busy} title={tUi('恢复默认识别')} onClick={() => onResetOverride(src!)}>
                        <RotateCcw size={11} />{tUi('重置')}
                    </button>
                )}
            </div>
        </div>

        <div className='pu-insp-head'>
            <h2 title={node.name}>{node.name}</h2>
            <p className='pu-insp-meta'>
                <span>{tUi(isSolid ? '纯色免图' : KIND_LABEL[kindOf(node)])}</span>
                {box && <><i>·</i><span>{bw} × {bh}</span></>}
                {node.gameSize && (node.gameSize[0] !== bw || node.gameSize[1] !== bh) && (
                    <><i>→</i><span>游戏 {node.gameSize[0]}×{node.gameSize[1]}</span></>
                )}
                {item.children.length > 0 && <><i>·</i><span>{item.children.length} 项</span></>}
                {!isShown(index, id) && <><i>·</i><span>{tUi('已隐藏')}</span></>}
            </p>
        </div>

        {node.aiReason && (
            <div className='pu-ai-note'>
                <Sparkles size={12} />
                <span>{node.aiReason}</span>
            </div>
        )}

        {node.type === 'image' && (isSolid || sprite) && (
            <div className='pu-thumb'>
                {isSolid ? (
                    <div className='pu-solid-preview' style={{ background: node.solidColor || '#000000cc' }}>
                        <span>{node.solidColor || 'Solid'}</span>
                    </div>
                ) : sprite && assets ? (
                    <div className='pu-thumb-frame'>
                        <img src={assets.sprite(sprite.file)} alt='' />
                        {previewNs && (
                            <div className='pu-thumb-9s'>
                                {previewNs.l > 0 && <i className='v' style={{ left: `${Math.min(48, previewNs.l)}%` }} />}
                                {previewNs.r > 0 && <i className='v' style={{ right: `${Math.min(48, previewNs.r)}%` }} />}
                                {previewNs.t > 0 && <i className='h' style={{ top: `${Math.min(48, previewNs.t)}%` }} />}
                                {previewNs.b > 0 && <i className='h' style={{ bottom: `${Math.min(48, previewNs.b)}%` }} />}
                            </div>
                        )}
                    </div>
                ) : null}
            </div>
        )}

        {t && (
            <div className='pu-text-sample' style={{
                color: t.color,
                fontSize: Math.min(24, t.size || 18),
                WebkitTextStroke: t.outline?.size ? `${Math.min(2.5, t.outline.size)}px ${t.outline.color || '#000'}` : undefined,
            }}>{t.content}</div>
        )}

        {canEdit && (
            <div className='pu-card-stack'>
                <div className='pu-card'>
                    <div className='pu-field'>
                        <span>{tUi('导出方式')}</span>
                        <div className={'pu-seg cols-' + modeOptions.length}>
                            {modeOptions.map(([val, label]) => (
                                <button
                                    key={val}
                                    type='button'
                                    aria-pressed={exportMode === val}
                                    disabled={busy}
                                    onClick={() => {
                                        const next = val as NonNullable<PsdUiOverrideEntry['exportMode']>;
                                        setExportMode(next);
                                        submitEdit({ exportMode: next });
                                    }}
                                >{tUi(label)}</button>
                            ))}
                        </div>
                    </div>

                    {node.type !== 'text' && exportMode !== 'solid' && exportMode !== 'skip' && (
                        <div className='pu-field'>
                            <div className='pu-field-row'>
                                <span>{tUi('九宫格拉伸')}</span>
                                {node.nineSliceHint && (
                                    <button
                                        type='button'
                                        className='pu-link'
                                        disabled={busy}
                                        onClick={() => {
                                            const [l, top, r, b] = node.nineSliceHint!;
                                            setNsMode('custom'); setNsL(l); setNsT(top); setNsR(r); setNsB(b);
                                            submitEdit({ nineSlice: [l, top, r, b] });
                                        }}
                                    >{tUi('套用圆角')}</button>
                                )}
                            </div>
                            <div className='pu-seg cols-3'>
                                {([['off', '关闭'], ['auto', '自动'], ['custom', '手动']] as const).map(([m, label]) => (
                                    <button
                                        key={m}
                                        type='button'
                                        aria-pressed={nsMode === m}
                                        disabled={busy}
                                        onClick={() => {
                                            setNsMode(m);
                                            if (m === 'off') submitEdit({ nineSlice: false });
                                            else if (m === 'auto') submitEdit({ nineSlice: 'auto' });
                                            else submitEdit({ nineSlice: [nsL, nsT, nsR, nsB] });
                                        }}
                                    >{tUi(label)}</button>
                                ))}
                            </div>
                            {nsMode === 'custom' && (
                                <div className='pu-9s-row'>
                                    <div className='pu-9s-inputs'>
                                        <label><span>左</span><input type='number' min={0} value={nsL} onChange={e => setNsL(Math.max(0, Number(e.target.value) || 0))} /></label>
                                        <label><span>上</span><input type='number' min={0} value={nsT} onChange={e => setNsT(Math.max(0, Number(e.target.value) || 0))} /></label>
                                        <label><span>右</span><input type='number' min={0} value={nsR} onChange={e => setNsR(Math.max(0, Number(e.target.value) || 0))} /></label>
                                        <label><span>下</span><input type='number' min={0} value={nsB} onChange={e => setNsB(Math.max(0, Number(e.target.value) || 0))} /></label>
                                    </div>
                                    <button type='button' className='pu-mini-apply' disabled={busy} onClick={() => submitEdit({ nineSlice: [nsL, nsT, nsR, nsB] })}>
                                        {tUi('应用边距')}
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    <label className='pu-switch-row'>
                        <div>
                            <strong>{tUi('作为交互按钮')}</strong>
                            <small>{tUi('自动挂 Button 与点击缩放')}</small>
                        </div>
                        <input
                            type='checkbox'
                            className='pu-switch'
                            checked={button}
                            disabled={busy}
                            onChange={e => {
                                setButton(e.target.checked);
                                submitEdit({ button: e.target.checked });
                            }}
                        />
                    </label>
                </div>

                <div className='pu-card'>
                    <div className='pu-field'>
                        <span>{tUi('Unity 适配锚点')}</span>
                        <RoundedSelect
                            className='pu-select'
                            value={anchor}
                            disabled={busy}
                            aria-label={tUi('Unity 适配锚点')}
                            onValueChange={val => { setAnchor(val); submitEdit({ anchor: val }); }}
                        >
                            {ANCHOR_OPTIONS.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                        </RoundedSelect>
                    </div>

                    <div className='pu-field'>
                        <span>{tUi('控件角色')}</span>
                        <RoundedSelect
                            className='pu-select'
                            value={role}
                            disabled={busy}
                            aria-label={tUi('控件角色')}
                            onValueChange={val => { setRole(val); submitEdit({ role: val }); }}
                        >
                            {ROLE_OPTIONS.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                        </RoundedSelect>
                    </div>
                </div>

                <details className='pu-fold'>
                    <summary><span>{tUi('命名与图层详情')}</span><ChevronDown size={13} /></summary>
                    <div className='pu-fold-body'>
                        <label className='pu-field'>
                            <span>{tUi('Unity 节点名')}</span>
                            <input
                                value={name}
                                disabled={busy}
                                onChange={e => setName(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') submitEdit(); }}
                            />
                        </label>
                        {node.type === 'image' && exportMode !== 'solid' && (
                            <label className='pu-field'>
                                <span>{tUi('切图文件名 (英文/数字)')}</span>
                                <input
                                    value={file}
                                    disabled={busy}
                                    placeholder='btn_upgrade'
                                    onChange={e => setFile(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') submitEdit(); }}
                                />
                            </label>
                        )}
                        <button type='button' className='pu-mini-apply' disabled={busy} onClick={() => submitEdit()}>
                            {tUi('保存名称')}
                        </button>

                        <dl className='pu-props pu-props-compact'>
                            {box && <div><dt>{tUi('位置')}</dt><dd>{Math.round(box[0])}, {Math.round(box[1])}</dd></div>}
                            {sprite?.finalSize && (
                                <div><dt>{tUi('导出贴图')}</dt><dd>{sprite.finalSize[0]}×{sprite.finalSize[1]}{sprite.savedPct ? ` (省 ${sprite.savedPct}%)` : ''}</dd></div>
                            )}
                            {sprite?.border?.length === 4 && (
                                <div><dt>{tUi('九宫边距')}</dt><dd>{sprite.border.join(', ')}</dd></div>
                            )}
                            {node.layers?.length ? <div><dt>{tUi('来源图层')}</dt><dd>{node.layers.join(', ')}</dd></div> : null}
                            {t && <div><dt>{tUi('字号 / 颜色')}</dt><dd><i className='pu-swatch' style={{ background: t.color }} />{t.size ?? '-'}px {t.color}</dd></div>}
                        </dl>
                    </div>
                </details>
            </div>
        )}
    </section>;
}
