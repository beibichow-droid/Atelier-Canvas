import { useEffect, useRef } from 'react';
import { ChevronRight, Eye, EyeOff, Folder, Image as ImageIcon, LockKeyhole, MousePointerClick, Type } from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import { isShown, kindOf, type PsdUiIndex } from './psdUiModel';

const ICONS = { group: Folder, image: ImageIcon, text: Type, button: MousePointerClick };

type Props = {
    index: PsdUiIndex; open: Set<string>; keep: Set<string> | null; selected: string | null; hovered: string | null;
    onToggle: (id: string) => void; onSelect: (id: string) => void; onHover: (id: string | null) => void;
    onVisibility?: (id: string, visible: boolean) => void; visibilityDisabled?: boolean;
    onEyeIntent?: (id: number, visible: boolean) => void; onEyeLeave?: () => void;
    mcpLocks?: Readonly<Record<number, string>>;
    showUnityBadges?: boolean;
};

/** 方案图层树：顺序与 PS 图层面板一致（上层在前）。展开、选中、悬停状态都由父组件持有。 */
export default function PsdUiTree(props: Props) {
    const list = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (props.selected) list.current?.querySelector(`[data-id="${props.selected}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [props.selected]);
    return <div className='pu-tree' ref={list} role='tree' onMouseLeave={() => props.onHover(null)}>
        <Rows {...props} ids={props.index.roots} /></div>;
}

function Rows({ ids, ...p }: Props & { ids: string[] }) {
    return <>{[...ids].reverse().map(id => {
        if (p.keep && !p.keep.has(id)) return null;
        const item = p.index.items.get(id)!, node = item.node, kind = kindOf(node), Icon = ICONS[kind];
        const branch = item.children.length > 0, expanded = branch && (p.open.has(id) || !!p.keep);
        const note = node.type === 'image' ? node.file : node.type === 'text' && node.text?.content !== node.name ? node.text?.content : '';
        return <div key={id} role='treeitem' aria-expanded={branch ? expanded : undefined} aria-selected={p.selected === id}>
            <div data-id={id} className={'pu-row k-' + kind + (p.selected === id ? ' is-selected' : '') + (p.hovered === id ? ' is-hover' : '') + (isShown(p.index, id) ? '' : ' is-hidden')}
                style={{ paddingLeft: p.onVisibility ? 3 : 8 + item.depth * 14 }} onClick={() => p.onSelect(id)} onMouseEnter={() => p.onHover(id)}>
                {p.onVisibility && <button type="button" className="pw-eye" aria-label={tUi(node.visible === false ? '显示图层' : '隐藏图层') + ' · ' + node.name}
                    title={tUi(node.visible === false ? '显示图层' : '隐藏图层')} aria-pressed={node.visible !== false} disabled={p.visibilityDisabled}
                    onPointerEnter={() => { if (!p.visibilityDisabled && node.src != null) p.onEyeIntent?.(node.src, node.visible === false); }}
                    onPointerLeave={p.onEyeLeave}
                    onClick={event => { event.stopPropagation(); p.onVisibility?.(id, node.visible === false); }}>
                    {node.visible === false ? <EyeOff size={14} /> : <Eye size={14} />}</button>}
                <button className={'pu-caret' + (expanded ? ' is-open' : '')} tabIndex={-1} disabled={!branch}
                    style={p.onVisibility ? { marginLeft: item.depth * 14 } : undefined}
                    onClick={e => { e.stopPropagation(); p.onToggle(id); }}>{branch && <ChevronRight size={12} />}</button>
                <Icon size={13} strokeWidth={1.7} className='pu-kind' />
                <strong title={node.name}>{node.name}</strong>
                {node.src != null && p.mcpLocks?.[node.src] && <span title={tUi('MCP 只读')}><LockKeyhole size={12} aria-label={tUi('MCP 只读')} /></span>}
                {p.showUnityBadges && (
                    <span className='pu-badges'>
                        {node.artboardRoot && <i className='b-ab'>画板</i>}
                        {node.exportMode === 'solid' && <i className='b-solid'>纯色</i>}
                        {node.exportMode === 'slot' && <i className='b-slot'>占位</i>}
                        {node.nineSlice && node.exportMode !== 'solid' && <i className='b-9s'>9宫</i>}
                        {node.atlasGroup === 'big' && <i className='b-big'>大图</i>}
                        {node.overrideSource === 'ai' && <i className='b-ai'>AI</i>}
                    </span>
                )}
                {note && <small>{note}</small>}
                {!p.onVisibility && node.visible === false && <EyeOff size={11} className='pu-flag' />}
                {branch && <em>{item.children.length}</em>}
            </div>
            {expanded && <Rows {...p} ids={item.children} />}
        </div>;
    })}</>;
}
