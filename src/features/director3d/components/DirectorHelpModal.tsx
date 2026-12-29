import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


const Keycap = ({ children }: { children: React.ReactNode }) => { useUiLanguage(); return ((
    <span className="inline-flex min-w-[22px] items-center justify-center rounded-[5px] border border-white/10 bg-[#323232] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase leading-none text-zinc-100 shadow-[inset_0_-1px_0_rgba(0,0,0,0.35)]">
        {children}
    </span>
)); };

const Row = ({ keys, label }: { keys: React.ReactNode; label: string }) => { useUiLanguage(); return ((
    <div className="flex min-h-[28px] items-center justify-between gap-3">
        <span className="flex flex-wrap items-center gap-1">{keys}</span>
        <span className="shrink-0 text-[11px] text-zinc-400">{label}</span>
    </div>
)); };

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => { useUiLanguage(); return ((
    <section className="min-w-0">
        <h3 className="mb-2.5 text-[13px] font-semibold tracking-wide text-zinc-100">{title}</h3>
        <div className="space-y-1">{children}</div>
    </section>
)); };

interface DirectorHelpModalProps {
    open: boolean;
    onClose: () => void;
}

export const DirectorHelpModal: React.FC<DirectorHelpModalProps> = ({ open, onClose }) => {
    useUiLanguage();
    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onClose();
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-[12000] flex items-center justify-center bg-black/55 p-4" onPointerDown={onClose}>
            <div
                className="relative w-full max-w-[720px] rounded-2xl border border-white/10 bg-[#1a1a1a] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.55)]"
                onPointerDown={(event) => event.stopPropagation()}
            >
                <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-[15px] font-semibold text-zinc-50">{tUi("操作方式")}</h2>
                    <button
                        type="button"
                        onClick={onClose}
                        className="grid h-7 w-7 place-items-center rounded-md text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-100"
                        title={tUi("关闭")}
                    >
                        <X size={15} />
                    </button>
                </div>
                <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
                    <div className="space-y-6">
                        <Section title={tUi("移动与视角")}>
                            <Row keys={<><Keycap>W</Keycap><Keycap>A</Keycap><Keycap>S</Keycap><Keycap>D</Keycap></>} label={tUi("水平移动视角")} />
                            <Row keys={<><Keycap>Q</Keycap><Keycap>E</Keycap></>} label={tUi("上升 / 下降视角")} />
                            <Row keys={<Keycap>F</Keycap>} label={tUi("聚焦选中物体")} />
                            <Row keys={<Keycap>Home</Keycap>} label={tUi("框住全部")} />
                            <Row keys={<><Keycap>Alt</Keycap><span className="text-[9px] text-zinc-500">+</span><span className="text-[10px] text-zinc-300">{tUi("点击")}</span></>} label={tUi("设旋转中心")} />
                        </Section>
                        <Section title={tUi("角色操控")}>
                            <Row keys={<Keycap>C</Keycap>} label={tUi("开关操控（或点底栏手柄图标）")} />
                            <Row keys={<><Keycap>W</Keycap><Keycap>A</Keycap><Keycap>S</Keycap><Keycap>D</Keycap></>} label={tUi("地面行走")} />
                            <Row keys={<><Keycap>Shift</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>W</Keycap><Keycap>A</Keycap><Keycap>S</Keycap><Keycap>D</Keycap></>} label={tUi("奔跑")} />
                            <Row keys={<Keycap>Ctrl</Keycap>} label={tUi("蹲下 / 蹲走")} />
                            <Row keys={<Keycap>Space</Keycap>} label={tUi("跳跃（操控中；带方向为跳远）")} />
                            <Row keys={<><Keycap>Q</Keycap><Keycap>E</Keycap></>} label={tUi("上升 / 下降")} />
                            <Row keys={<span className="text-[10px] text-zinc-300">{tUi("开自动K")}</span>} label={tUi("走 / 跑 / 蹲记入姿势通道，时间轴随操控前进")} />
                        </Section>
                        <Section title={tUi("对象操作")}>
                            <Row keys={<span className="text-[10px] text-zinc-300">{tUi("单击物体")}</span>} label={tUi("选中并显示坐标轴")} />
                            <Row keys={<span className="text-[10px] text-zinc-300">{tUi("拖拽坐标轴")}</span>} label={tUi("移动 / 旋转 / 缩放")} />
                            <Row keys={<Keycap>H</Keycap>} label={tUi("隐藏选中")} />
                            <Row keys={<><Keycap>Shift</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>H</Keycap></>} label={tUi("隔离选中")} />
                            <Row keys={<><Keycap>Alt</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>H</Keycap></>} label={tUi("退出隔离")} />
                            <Row keys={<><Keycap>Delete</Keycap><span className="text-[9px] text-zinc-600">{tUi("或")}</span><Keycap>Backspace</Keycap></>} label={tUi("删除选中")} />
                            <Row keys={<><Keycap>Ctrl</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>Shift</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>D</Keycap></>} label={tUi("分割图层；选中或压在动画片段上时只剪切该动画")} />
                        </Section>
                    </div>
                    <div className="space-y-6">
                        <Section title={tUi("视角导航")}>
                            <Row keys={<span className="text-[10px] text-zinc-300">{tUi("左键拖拽")}</span>} label={tUi("旋转视角")} />
                            <Row keys={<span className="text-[10px] text-zinc-300">{tUi("右键拖拽")}</span>} label={tUi("平移视角")} />
                            <Row keys={<span className="text-[10px] text-zinc-300">{tUi("滚轮")}</span>} label={tUi("缩放距离")} />
                        </Section>
                        <Section title={tUi("编辑与时间轴")}>
                            <Row keys={<Keycap>Space</Keycap>} label={tUi("播放 / 暂停（操控时为跳跃）")} />
                            <Row keys={<Keycap>K</Keycap>} label={tUi("打关键帧")} />
                            <Row keys={<><Keycap>,</Keycap><span className="text-[9px] text-zinc-600">/</span><Keycap>.</Keycap></>} label={tUi("上一 / 下一关键帧")} />
                            <Row keys={<Keycap>V</Keycap>} label={tUi("选择工具")} />
                            <Row keys={<Keycap>B</Keycap>} label={tUi("摆姿工具")} />
                            <Row keys={<><Keycap>Shift</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>V</Keycap></>} label={tUi("隐藏界面边框")} />
                            <Row keys={<><Keycap>Ctrl</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>Z</Keycap></>} label={tUi("撤销")} />
                            <Row keys={<><Keycap>Ctrl</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>Shift</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>Z</Keycap></>} label={tUi("重做")} />
                            <Row keys={<><Keycap>Ctrl</Keycap><span className="text-[9px] text-zinc-500">+</span><Keycap>C</Keycap><span className="text-[9px] text-zinc-600">/</span><Keycap>V</Keycap></>} label={tUi("复制 / 粘贴关键帧")} />
                            <Row keys={<Keycap>Esc</Keycap>} label={tUi("关闭本面板")} />
                        </Section>
                    </div>
                </div>
            </div>
        </div>
    );
};
