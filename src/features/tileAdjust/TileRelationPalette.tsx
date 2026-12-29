import { useEffect, useRef } from 'react';
import { tUi } from '../../i18n/uiLanguage';
import { TILE_NEIGHBORS, tileShapes, tileSourceAt, tileSourceRect, type TileDraft } from './tileAdjust';
import { drawTileAtlas, type TileImage } from './tileAdjustRender';
export function TileRelationPalette({ draft, terrain, image, selected, onSelect, disabled }: { draft: TileDraft; terrain: number; image: TileImage | null; selected: number; onSelect: (mask: number) => void; disabled: boolean }) {
    const canvas = useRef<HTMLCanvasElement>(null), shapes = tileShapes(draft.relation), columns = draft.relation === 'blob' ? 8 : 4;
    useEffect(() => { const element = canvas.current!; element.width = columns * 64; element.height = Math.ceil(shapes.length / columns) * 64; drawTileAtlas(element.getContext('2d')!, draft, terrain, image, 64); }, [draft, terrain, image, columns]);
    return <div className="ta-palette im-bg-checker" style={{ aspectRatio: `${columns} / ${Math.ceil(shapes.length / columns)}` }}><canvas ref={canvas} /><div className="ta-shape-buttons" style={{ gridTemplateColumns: `repeat(${columns},1fr)` }}>{shapes.map((mask, i) => <button key={mask} aria-label={tUi('选择图块形状 {0}', i)} aria-pressed={mask === selected} disabled={disabled} onClick={() => onSelect(mask)}><small>#{i}</small></button>)}</div></div>;
}
export function TileSourcePicker({ draft, terrain, image, cell, onSelect, disabled }: { draft: TileDraft; terrain: number; image: TileImage | null; cell: number; onSelect: (cell: number) => void; disabled: boolean }) {
    const canvas = useRef<HTMLCanvasElement>(null), source = draft.terrains[terrain];
    useEffect(() => {
        const element = canvas.current!, context = element.getContext('2d')!; element.width = image?.width || 1; element.height = image?.height || 1; if (!image || !source.source) return;
        context.imageSmoothingEnabled = false; context.drawImage(image, 0, 0); const rect = tileSourceRect(source, cell), sx = image.width / source.source.width, sy = image.height / source.source.height;
        if (rect) { context.strokeStyle = '#f4b75a'; context.lineWidth = 1; context.strokeRect(rect.x * sx + .5, rect.y * sy + .5, Math.max(1, rect.width * sx - 1), Math.max(1, rect.height * sy - 1)); }
    }, [source, image, cell]);
    return <button className="ta-source-picker im-bg-checker" disabled={disabled || !image} aria-label={tUi('点击图集选择源图格')} onClick={event => { if (!source.source) return; const rect = canvas.current!.getBoundingClientRect(), value = tileSourceAt(source, (event.clientX - rect.left) / rect.width * source.source.width, (event.clientY - rect.top) / rect.height * source.source.height); if (value != null) onSelect(value); }}><canvas ref={canvas} /></button>;
}
export function TileNeighbors({ mask }: { mask: number }) {
    return <div className="ta-neighbors" aria-label={tUi('选中形状的邻域规则')}>{[-1, 0, 1].flatMap(y => [-1, 0, 1].map(x => { const i = TILE_NEIGHBORS.findIndex(n => n.x === x && n.y === y); return <span key={`${x},${y}`} className={!x && !y ? 'is-center' : mask & 1 << i ? 'is-connected' : ''}>{!x && !y ? '●' : i >= 0 ? TILE_NEIGHBORS[i].name : ''}</span>; }))}</div>;
}
