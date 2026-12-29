import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileAudio, MoreHorizontal, Pause, Play } from 'lucide-react';
import { readLocalSkillAudioFile } from '../../utils/localSkillWorkspace';
import type { BotResource } from './studioBotPresentation';

function formatAudioClock(sec: number): string {
    if (!Number.isFinite(sec) || sec <= 0) return '0:00';
    const total = Math.floor(sec);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function buildBars(seedText: string, count = 28): number[] {
    let seed = 2166136261;
    for (let i = 0; i < seedText.length; i += 1) {
        seed = Math.imul(seed ^ seedText.charCodeAt(i), 16777619);
    }
    return Array.from({ length: count }, (_, idx) => {
        seed = Math.imul(seed ^ (idx + 17), 16777619);
        const raw = ((seed >>> 0) % 100) / 100;
        const envelope = 0.45 + 0.55 * Math.sin(((idx + 0.5) / count) * Math.PI);
        return Math.round(22 + raw * envelope * 78);
    });
}

function BotAudioFile({ resource, onOpen }: { resource: BotResource; onOpen?: (resource: BotResource) => void }) {
    const [media, setMedia] = useState<{ url?: string; error?: string }>({});
    const [playing, setPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [menuOpen, setMenuOpen] = useState(false);
    const audioRef = useRef<HTMLAudioElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const name = resource.path?.split(/[\\/]/).pop() || '音频文件';
    const bars = useMemo(() => buildBars(resource.path || name), [resource.path, name]);

    useEffect(() => {
        let active = true;
        let url = '';
        setMedia({});
        setPlaying(false);
        setCurrentTime(0);
        setDuration(0);
        void readLocalSkillAudioFile(resource.rootPath!, resource.path!).then(file => {
            if (!active) return;
            url = URL.createObjectURL(file);
            setMedia({ url });
        }).catch(error => {
            if (active) setMedia({ error: String(error) });
        });
        return () => { active = false; if (url) URL.revokeObjectURL(url); };
    }, [resource.rootPath, resource.path]);

    useEffect(() => {
        if (!menuOpen) return;
        const close = (event: PointerEvent) => {
            if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
        };
        document.addEventListener('pointerdown', close, true);
        return () => document.removeEventListener('pointerdown', close, true);
    }, [menuOpen]);

    const togglePlay = () => {
        const audio = audioRef.current;
        if (!audio || !media.url) return;
        if (audio.paused) void audio.play().catch(() => setPlaying(false));
        else audio.pause();
    };

    const seek = (ratio: number) => {
        const audio = audioRef.current;
        if (!audio || !duration) return;
        audio.currentTime = Math.max(0, Math.min(duration, duration * ratio));
        setCurrentTime(audio.currentTime);
    };

    const download = () => {
        if (!media.url) return;
        const anchor = document.createElement('a');
        anchor.href = media.url;
        anchor.download = name;
        anchor.click();
        setMenuOpen(false);
    };

    if (media.error) {
        return <button type="button" className="studio-bot-resource" onClick={() => onOpen?.(resource)}>
            <span className="studio-bot-resource-icon is-file"><FileAudio size={15} /></span>
            <span className="studio-bot-resource-meta"><strong>{name}</strong><small>读取失败 · 查看文件</small></span>
        </button>;
    }

    const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

    return <div className="studio-bot-voice-pill" title={name}>
        <button type="button" className="studio-bot-voice-play" aria-label={playing ? '暂停音频' : '播放音频'} disabled={!media.url} onClick={togglePlay}>
            {playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" style={{ marginLeft: 1.5 }} />}
        </button>
        <div
            className="studio-bot-voice-wave"
            role="slider"
            tabIndex={media.url ? 0 : -1}
            aria-label="音频播放进度"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={event => {
                const rect = event.currentTarget.getBoundingClientRect();
                seek((event.clientX - rect.left) / Math.max(rect.width, 1));
            }}
            onKeyDown={event => {
                if (event.key === 'ArrowRight') seek(progress + 0.08);
                if (event.key === 'ArrowLeft') seek(progress - 0.08);
            }}
        >
            {bars.map((height, idx) => {
                const filled = idx / bars.length <= progress && progress > 0;
                return <i key={idx} className={filled ? 'is-active' : undefined} style={{ height: `${height}%` }} />;
            })}
        </div>
        <span className="studio-bot-voice-time">{media.url ? formatAudioClock(playing || currentTime > 0 ? currentTime : duration) : '…'}</span>
        <div className="studio-bot-voice-more" ref={menuRef}>
            <button type="button" aria-label="音频更多操作" aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)}>
                <MoreHorizontal size={14} />
            </button>
            {menuOpen && <div className="studio-bot-voice-menu" role="menu">
                <button type="button" role="menuitem" disabled={!media.url} onClick={download}><Download size={13} />下载音频</button>
                {onOpen && <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onOpen(resource); }}><FileAudio size={13} />查看文件</button>}
            </div>}
        </div>
        {media.url && <audio
            ref={audioRef}
            src={media.url}
            preload="metadata"
            aria-label="生成的配音或音乐"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => { setPlaying(false); setCurrentTime(0); }}
            onLoadedMetadata={event => setDuration(event.currentTarget.duration || 0)}
            onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime || 0)}
        />}
    </div>;
}

export function StudioBotRunAudio({ files, onOpen }: { files: BotResource[]; onOpen?: (resource: BotResource) => void }) {
    return <>{files.map(resource => <BotAudioFile key={`${resource.rootPath}:${resource.path}`} resource={resource} onOpen={onOpen} />)}</>;
}
