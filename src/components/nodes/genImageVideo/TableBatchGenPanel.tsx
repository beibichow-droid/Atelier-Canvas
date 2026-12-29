import type { CanvasNode } from '../../../types';
import type { TableBatchRow, TableImageChannel } from '../../../utils/tableGenerateList';
import { isTableBatchRowRunnable, tableChannelPreviewUrl } from '../../../utils/tableGenerateList';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


/** 每行一个字符：i 待分发 / b 生成中 / d 完成 / f 失败 */
export function buildTableBatchSnapshot(sourceId: string, rows: TableBatchRow[], nodes: CanvasNode[]): string {
  const cardByRow = new Map(
    nodes
      .filter((node) => node.settings?._tableBatchSourceId === sourceId)
      .map((card) => [String(card.settings?._tableBatchRowId), card]),
  );
  return rows
    .map((row) => {
      const card = cardByRow.get(row.id);
      if (!card) return 'i';
      if (card.isGenerating || card.settings?.isGenerating) return 'b';
      return card.settings?.error ? 'f' : 'd';
    })
    .join('');
}

export function TableBatchPreview({
  sourceId,
  rows,
  nodes,
  isDark,
}: {
  sourceId: string;
  rows: TableBatchRow[];
  nodes: CanvasNode[];
  isDark: boolean;
}) {
    useUiLanguage();
  return <TableBatchFan snapshot={buildTableBatchSnapshot(sourceId, rows, nodes)} isDark={isDark} />;
}

export function TableBatchFan({ snapshot, isDark }: { snapshot: string; isDark: boolean }) {
    useUiLanguage();
  const states = snapshot.split('');
  const sent = states.filter((s) => s !== 'i').length;
  const running = states.filter((s) => s === 'b').length;
  const failed = states.filter((s) => s === 'f').length;
  const done = states.filter((s) => s === 'd').length;
  const muted = isDark ? 'text-zinc-500' : 'text-zinc-400';
  const strong = isDark ? 'text-zinc-100' : 'text-zinc-800';
  const line = isDark ? 'stroke-white/25' : 'stroke-black/20';
  const status = sent === 0 ? '待分发' : running ? '并发生成中' : failed ? `${failed} 个失败` : '全部完成';
  const n = Math.max(states.length, 1);
  const outs = states.slice(0, 8);

  return (
    <div className={`pointer-events-none absolute inset-[1px] z-[5] flex flex-col items-center justify-center gap-5 overflow-hidden rounded-2xl ${isDark ? 'bg-[#1c1c1c]' : 'bg-white'}`}>
      <svg viewBox="0 0 100 60" className="w-[62%] max-w-[180px]" fill="none">
        <circle cx="12" cy="30" r="3" className={isDark ? 'fill-zinc-200' : 'fill-zinc-800'} />
        {outs.map((s, i) => {
          const y = outs.length === 1 ? 30 : 6 + (48 / (outs.length - 1)) * i;
          const dot = s === 'i'
            ? isDark ? 'fill-white/15' : 'fill-black/15'
            : s === 'f' ? 'fill-red-400/80' : s === 'b' ? `${isDark ? 'fill-zinc-300' : 'fill-zinc-600'} animate-pulse` : isDark ? 'fill-zinc-100' : 'fill-zinc-800';
          return (
            <g key={i}>
              <path d={`M15 30 C 50 30, 50 ${y}, 86 ${y}`} strokeWidth="0.6" className={line} />
              <circle cx="88" cy={y} r="2.2" className={dot} />
            </g>
          );
        })}
      </svg>
      <div className="text-center">
        <div className={`text-[22px] font-extralight tabular-nums leading-none ${strong}`}>
          {sent ? `${done}/${n}` : n}
        </div>
        <div className={`mt-2 text-[10px] tracking-[0.2em] ${muted}`}>
          {sent ? status : tUi("行 · {0}", status)}
        </div>
      </div>
    </div>
  );
}

export function TableBatchGenPanel({
  rows,
  channels,
  nodes,
  selectedIds,
  isDark,
  onToggleRow,
}: {
  rows: TableBatchRow[];
  channels: TableImageChannel[];
  nodes: CanvasNode[];
  selectedIds: string[] | null;
  isDark: boolean;
  onToggleRow: (rowId: string) => void;
}) {
    useUiLanguage();
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const runnable = rows.filter(isTableBatchRowRunnable);
  const selectedCount = selectedIds
    ? runnable.filter((row) => selectedIds.includes(row.id)).length
    : runnable.length;
  const muted = isDark ? 'text-zinc-500' : 'text-zinc-400';
  const text = isDark ? 'text-zinc-200' : 'text-zinc-700';
  const mediaKey = (row: TableBatchRow) => row.mediaNodeIds.join('|');
  const sharedMedia =
    rows.length > 1 && rows.every((row) => mediaKey(row) === mediaKey(rows[0]))
      ? rows[0].mediaNodeIds
      : null;

  const thumbs = (ids: string[], size: string) =>
    ids.slice(0, 4).map((id) => {
      const url = tableChannelPreviewUrl(byId.get(id));
      return url ? (
        <img key={id} src={url} alt="" className={`${size} rounded-[4px] object-cover`} draggable={false} />
      ) : (
        <span key={id} className={`${size} rounded-[4px] ${isDark ? 'bg-white/10' : 'bg-zinc-200'}`} />
      );
    });

  return (
    <div
      className="flex flex-col min-h-0 gap-1.5"
      onMouseDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <div className={`flex items-center gap-2 px-1 text-[10px] tracking-wide ${muted}`}>
        <span>{tUi("批量生成")}</span>
        <span className={text}>{selectedCount}</span>
        <span>/ {rows.length}</span>
        {sharedMedia?.length ? (
          <span className="ml-auto flex items-center gap-1">
            {tUi("共用参考")}<span className="flex gap-0.5 opacity-80">{thumbs(sharedMedia, 'h-4 w-4')}</span>
          </span>
        ) : null}
      </div>
      <div className="max-h-[168px] overflow-y-auto minimal-scrollbar flex flex-col">
        {rows.map((row) => {
          const runnableRow = isTableBatchRowRunnable(row);
          const checked = runnableRow && (selectedIds ? selectedIds.includes(row.id) : true);
          return (
            <button
              key={row.id}
              type="button"
              disabled={!runnableRow}
              title={row.missingMedia ? tUi("缺少对应素材图，请在表格中绑定后生成") : row.prompt}
              onClick={() => onToggleRow(row.id)}
              className={`group flex items-center gap-2 rounded-md px-1.5 py-[5px] text-left text-[11px] transition-colors ${
                isDark ? 'hover:bg-white/[0.04]' : 'hover:bg-black/[0.03]'
              } ${runnableRow ? '' : 'opacity-35'}`}
            >
              <span
                className={`flex h-3 w-3 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  checked
                    ? isDark ? 'border-zinc-100 bg-zinc-100' : 'border-zinc-800 bg-zinc-800'
                    : isDark ? 'border-white/20' : 'border-zinc-300'
                }`}
              >
                {checked ? (
                  <span className={`h-1 w-1 rounded-full ${isDark ? 'bg-zinc-900' : 'bg-white'}`} />
                ) : null}
              </span>
              <span className={`w-3 shrink-0 text-[10px] tabular-nums ${muted}`}>{row.rowNumber}</span>
              {!sharedMedia && row.mediaNodeIds.length ? (
                <span className="flex shrink-0 gap-0.5 opacity-70 group-hover:opacity-100">
                  {thumbs(row.mediaNodeIds, 'h-4 w-4')}
                </span>
              ) : null}
              <span className={`min-w-0 flex-1 truncate ${checked ? text : muted}`}>
                {row.missingMedia ? `${tUi("未绑定素材")} · ` : ''}{row.prompt || (row.mediaNodeIds.length ? tUi("仅参考图") : tUi("空行"))}
              </span>
            </button>
          );
        })}
      </div>
      {channels.length > 1 ? (
        <div className={`px-1 text-[10px] ${muted}`}>
          {channels.map((channel, index) => `输入${index + 1} ${channel.label}`).join(' · ')}
        </div>
      ) : null}
    </div>
  );
}
