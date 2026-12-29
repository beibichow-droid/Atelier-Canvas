import React, { memo, useEffect, useMemo, useState } from 'react';
import { Box, Camera, Copy, Eye, EyeOff, FolderPlus, Lightbulb, Lock, Scan, Search, Trash2, Unlock, UserRound, Users } from 'lucide-react';
import { isObjectMarkedVisible } from '../sceneVisibility';
import type { SceneObject } from '../types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface SceneTreeProps {
    objects: SceneObject[];
    selectedId: string | null;
    onSelect: (id: string | null) => void;
    onRename: (id: string, name: string) => void;
    onToggleVisible: (id: string) => void;
    onToggleLocked: (id: string) => void;
    onDuplicate: (id: string) => void;
    onDelete: (id: string) => void;
    onIsolate?: (id: string) => void;
}

const ObjectIcon = ({ object }: { object: SceneObject }) => {
    useUiLanguage();
    if (object.kind === 'camera') return <Camera size={13} />;
    if (object.kind === 'crowd') return <Users size={13} />;
    if (object.kind === 'geometry') return <Box size={13} />;
    if (object.kind === 'light') return <Lightbulb size={13} />;
    return <UserRound size={13} />;
};

export const SceneTree = memo<SceneTreeProps>(({ objects, selectedId, onSelect, onRename, onToggleVisible, onToggleLocked, onDuplicate, onDelete, onIsolate }) => {
    useUiLanguage();
    const [query, setQuery] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draftName, setDraftName] = useState('');
    const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
    useEffect(() => {
        if (!menu) return;
        const close = () => setMenu(null);
        window.addEventListener('pointerdown', close);
        window.addEventListener('blur', close);
        return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('blur', close); };
    }, [menu]);
    const visibleObjects = useMemo(() => {
        const search = query.trim().toLocaleLowerCase();
        return search ? objects.filter((object) => `${object.name} ${object.kind}`.toLocaleLowerCase().includes(search)) : objects;
    }, [objects, query]);

    const commitRename = (id: string) => {
        const nextName = draftName.trim();
        if (nextName) onRename(id, nextName);
        setEditingId(null);
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="px-3 pb-2 pt-3 text-[12px] font-semibold text-zinc-100">{tUi("场景")}</div>
            <label className="mx-3 flex h-8 items-center gap-2 rounded-md bg-[#292929] px-2.5 text-zinc-500 ring-1 ring-inset ring-white/[0.04] focus-within:ring-cyan-500/30">
                <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={tUi("请输入搜索内容")}
                    className="min-w-0 flex-1 bg-transparent text-[11px] text-zinc-200 outline-none placeholder:text-zinc-500"
                />
                <Search size={13} />
            </label>
            <div className="mt-2 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3 [scrollbar-color:#454545_transparent] [scrollbar-width:thin]">
                {visibleObjects.map((object) => {
                    const selected = object.id === selectedId;
                    const visible = isObjectMarkedVisible(object);
                    return (
                        <div
                            key={object.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => onSelect(object.id)}
                            onContextMenu={(event) => {
                                event.preventDefault();
                                onSelect(object.id);
                                setMenu({ id: object.id, x: event.clientX, y: event.clientY });
                            }}
                            onKeyDown={(event) => event.key === 'Enter' && onSelect(object.id)}
                            className={`group flex h-8 items-center gap-2 rounded-md px-2 text-[11px] transition-colors ${
                                selected ? 'bg-[#303236] text-white' : 'text-zinc-300 hover:bg-white/[0.045]'
                            } ${visible ? '' : 'opacity-45'}`}
                        >
                            <span className={selected ? 'text-cyan-300' : 'text-zinc-500'}><ObjectIcon object={object} /></span>
                            {editingId === object.id ? (
                                <input
                                    autoFocus
                                    value={draftName}
                                    onChange={(event) => setDraftName(event.target.value)}
                                    onClick={(event) => event.stopPropagation()}
                                    onBlur={() => commitRename(object.id)}
                                    onKeyDown={(event) => {
                                        event.stopPropagation();
                                        if (event.key === 'Enter') commitRename(object.id);
                                        if (event.key === 'Escape') setEditingId(null);
                                    }}
                                    className="min-w-0 flex-1 rounded bg-[#171717] px-1.5 py-0.5 text-zinc-100 outline-none ring-1 ring-cyan-500/50"
                                />
                            ) : (
                                <button
                                    className="min-w-0 flex-1 truncate text-left"
                                    onDoubleClick={(event) => {
                                        event.stopPropagation();
                                        setEditingId(object.id);
                                        setDraftName(object.name);
                                    }}
                                    title={tUi("双击重命名")}
                                >
                                    {object.name}
                                </button>
                            )}
                            <button
                                className={`rounded p-1 transition hover:bg-white/10 ${visible ? 'text-zinc-500 opacity-0 group-hover:opacity-100' : 'text-zinc-300'}`}
                                onClick={(event) => { event.stopPropagation(); onToggleVisible(object.id); }}
                                title={visible ? tUi("隐藏") : tUi("显示")}
                            >
                                {visible ? <Eye size={12} /> : <EyeOff size={12} />}
                            </button>
                            <button
                                className={`rounded p-1 transition hover:bg-white/10 ${object.locked ? 'text-zinc-200' : 'text-zinc-500 opacity-0 group-hover:opacity-100'}`}
                                onClick={(event) => { event.stopPropagation(); onToggleLocked(object.id); }}
                                title={object.locked ? tUi("解锁") : tUi("锁定")}
                            >
                                {object.locked ? <Lock size={12} /> : <Unlock size={12} />}
                            </button>
                        </div>
                    );
                })}
                {visibleObjects.length === 0 && <div className="px-3 py-8 text-center text-[11px] text-zinc-600">{tUi("没有匹配的场景对象")}</div>}
            </div>
            {menu && (() => {
                const object = objects.find((item) => item.id === menu.id);
                if (!object) return null;
                const visible = isObjectMarkedVisible(object);
                const itemClass = 'flex h-9 w-full items-center gap-2.5 px-3 text-left text-[11px] text-zinc-200 hover:bg-white/[0.07]';
                return (
                    <div
                        className="fixed z-[10050] w-36 overflow-hidden rounded-xl border border-white/10 bg-[#252525] py-1.5 shadow-2xl"
                        style={{ left: Math.min(menu.x, window.innerWidth - 150), top: Math.min(menu.y, window.innerHeight - 220) }}
                        onPointerDown={(event) => event.stopPropagation()}
                    >
                        <button className={`${itemClass} cursor-not-allowed text-zinc-600`} disabled><FolderPlus size={13} />{tUi("打组")}</button>
                        <button className={itemClass} onClick={() => { onIsolate?.(object.id); setMenu(null); }}><Scan size={13} />{tUi("隔离显示")}</button>
                        <button className={itemClass} onClick={() => { onToggleVisible(object.id); setMenu(null); }}>{visible ? <Eye size={13} /> : <EyeOff size={13} />}{visible ? tUi("显示/隐藏") : tUi("恢复显示")}</button>
                        <button className={itemClass} onClick={() => { onToggleLocked(object.id); setMenu(null); }}>{object.locked ? <Unlock size={13} /> : <Lock size={13} />}{object.locked ? tUi("锁定/解锁") : tUi("锁定/解锁")}</button>
                        <button className={itemClass} onClick={() => { onDuplicate(object.id); setMenu(null); }}><Copy size={13} />{tUi("创建副本")}</button>
                        <button className={`${itemClass} text-red-300`} onClick={() => { onDelete(object.id); setMenu(null); }}><Trash2 size={13} />{tUi("删除")}</button>
                    </div>
                );
            })()}
        </div>
    );
});

SceneTree.displayName = 'SceneTree';
