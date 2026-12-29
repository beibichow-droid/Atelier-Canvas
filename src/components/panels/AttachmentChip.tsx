import React from 'react';
import { X, FileText, FileSpreadsheet, FileArchive, FileAudio, FileVideo, FileCode, FileJson, Image as ImageIcon } from 'lucide-react';
import './attachmentChip.css';

export type AttachmentChipStatus = 'uploading' | 'ready' | 'error';

export interface AttachmentChipProps {
    name: string;
    src?: string;
    /** 0-100；缺省且 status 为 uploading 时按不定进度转动 */
    progress?: number;
    status?: AttachmentChipStatus;
    icon?: React.ReactNode;
    onRemove?: () => void;
    className?: string;
}

const GLYPHS: Record<string, React.ElementType> = {
    xlsx: FileSpreadsheet, xls: FileSpreadsheet, csv: FileSpreadsheet,
    zip: FileArchive, rar: FileArchive, tar: FileArchive, gz: FileArchive, '7z': FileArchive,
    mp3: FileAudio, wav: FileAudio, m4a: FileAudio, flac: FileAudio,
    mp4: FileVideo, mov: FileVideo, webm: FileVideo, m4v: FileVideo,
    ts: FileCode, tsx: FileCode, js: FileCode, jsx: FileCode, py: FileCode,
    json: FileJson,
    png: ImageIcon, jpg: ImageIcon, jpeg: ImageIcon, webp: ImageIcon, gif: ImageIcon,
};

const ARC_PATH = 'M50 1.5H85A13.5 13.5 0 0 1 98.5 15V85A13.5 13.5 0 0 1 85 98.5H15A13.5 13.5 0 0 1 1.5 85V15A13.5 13.5 0 0 1 15 1.5H50';

export function AttachmentChip({ name, src, progress, status, icon, onRemove, className }: AttachmentChipProps) {
    const pct = typeof progress === 'number' ? Math.min(100, Math.max(0, Math.round(progress))) : undefined;
    const state: AttachmentChipStatus = status ?? (pct !== undefined && pct < 100 ? 'uploading' : 'ready');
    const uploading = state === 'uploading';
    const error = state === 'error';
    const ext = (name.split('.').pop() || '').toLowerCase();
    const Glyph = GLYPHS[ext] || FileText;
    const arc = error ? 100 : pct ?? 28;

    return (
        <div className={`att-chip${uploading ? ' is-uploading' : ''}${error ? ' is-error' : ''}${src ? ' has-src' : ''}${className ? ` ${className}` : ''}`} title={name}>
            {src ? <img className="att-chip__img" src={src} alt="" draggable={false} /> : (
                <div className="att-chip__body">
                    <span className="att-chip__glyph">{icon ?? <Glyph size="100%" strokeWidth={1.6} aria-hidden />}</span>
                    <span className="att-chip__name">{name}</span>
                </div>
            )}
            {uploading || error ? (
                <svg className={`att-chip__arc${uploading && pct === undefined ? ' is-indeterminate' : ''}`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                    <path d={ARC_PATH} fill="none" strokeWidth="3" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - arc} />
                </svg>
            ) : null}
            {uploading && pct !== undefined ? <span className="att-chip__pct">{pct}%</span> : null}
            {onRemove && !uploading ? (
                <button type="button" className="att-chip__remove" aria-label={`移除 ${name}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onRemove(); }}>
                    <X size="100%" strokeWidth={2.5} />
                </button>
            ) : null}
        </div>
    );
}
