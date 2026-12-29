import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { PendingGroup } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface GroupCreationDialogProps {
    pendingGroup: PendingGroup | null;
    isDark: boolean;
    onConfirm: (color: string, label: string) => void;
    onCancel: () => void;
}

const GROUP_COLORS = [
    { value: '#3b82f6', label: '蓝色' },
    { value: '#10b981', label: '绿色' },
    { value: '#f59e0b', label: '橙色' },
    { value: '#ef4444', label: '红色' },
    { value: '#8b5cf6', label: '紫色' },
    { value: '#ec4899', label: '粉色' },
];

export const GroupCreationDialog: React.FC<GroupCreationDialogProps> = ({
    pendingGroup,
    isDark,
    onConfirm,
    onCancel,
}) => {
    useUiLanguage();
    const [selectedColor, setSelectedColor] = useState(pendingGroup?.color || '#3b82f6');
    const [label, setLabel] = useState('新组件');

    if (!pendingGroup) return null;

    const handleConfirm = () => {
        onConfirm(selectedColor, label);
    };

    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 animate-in fade-in duration-200">
            <div
                className={`w-96 rounded-lg shadow-2xl p-6 animate-in zoom-in-95 duration-200 ${
                    isDark ? 'bg-zinc-900 border border-zinc-700' : 'bg-white border border-zinc-200'
                }`}
            >
                {/* 标题 */}
                <div className="flex items-center justify-between mb-4">
                    <h3 className={`text-lg font-semibold ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                        {tUi("创建节点组")}</h3>
                    <button
                        onClick={onCancel}
                        className={`p-1 rounded hover:bg-opacity-10 transition-colors ${
                            isDark ? 'hover:bg-white text-zinc-400' : 'hover:bg-zinc-900 text-zinc-600'
                        }`}
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* 节点数量 */}
                <div className={`mb-4 text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tUi("将 ")}{pendingGroup.nodeIds.length}{tUi(" 个节点组合为一组")}</div>

                {/* 组名称 */}
                <div className="mb-4">
                    <label className={`block text-sm font-medium mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {tUi("组名称")}</label>
                    <input
                        type="text"
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        className={`w-full px-3 py-2 rounded-lg border transition-colors ${
                            isDark
                                ? 'bg-zinc-800 border-zinc-700 text-white focus:border-blue-500'
                                : 'bg-white border-zinc-300 text-zinc-900 focus:border-blue-500'
                        } focus:outline-none focus:ring-2 focus:ring-blue-500/20`}
                        placeholder={tUi("输入组名称")}
                        autoFocus
                    />
                </div>

                {/* 颜色选择 */}
                <div className="mb-6">
                    <label className={`block text-sm font-medium mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {tUi("组颜色")}</label>
                    <div className="flex gap-3">
                        {GROUP_COLORS.map((color) => (
                            <button
                                key={color.value}
                                onClick={() => setSelectedColor(color.value)}
                                className={`w-10 h-10 rounded-lg border-2 transition-all ${
                                    selectedColor === color.value
                                        ? 'border-white scale-110 shadow-lg'
                                        : 'border-transparent opacity-60 hover:opacity-100 hover:scale-105'
                                }`}
                                style={{ backgroundColor: color.value }}
                                title={tUi(color.label)}
                            />
                        ))}
                    </div>
                </div>

                {/* 按钮 */}
                <div className="flex gap-3">
                    <button
                        onClick={onCancel}
                        className={`flex-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                            isDark
                                ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                                : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                        }`}
                    >
                        {tUi("取消")}</button>
                    <button
                        onClick={handleConfirm}
                        className="flex-1 px-4 py-2 rounded-lg font-medium bg-blue-500 text-white hover:bg-blue-600 transition-colors"
                    >
                        {tUi("创建")}</button>
                </div>
            </div>
        </div>
    );
};
