import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SlidersHorizontal, Globe, Cloud, Image as ImageIcon, Plug, History, KeyRound, ShieldCheck } from 'lucide-react';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import { NodeParamDropdown, type NodeDropdownActive } from '../UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { ChatLocalSkillPermissionPopover } from './ChatLocalSkillPermissionPopover';
import type { ChatApiProtocol } from '../../utils/webSearchChat';
import type { LocalSkillPermissionMode } from '../../utils/localSkillPermission';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Option = { value: string; label: string };

type ChatComposerMorePopoverProps = {
    isDark: boolean;
    onOpenChange?: (open: boolean) => void;
    showWebSearch?: boolean;
    webSearchEnabled?: boolean;
    onSetWebSearch?: (enabled: boolean) => void;
    webSearchTitle?: string;
    showOss?: boolean;
    ossEnabled?: boolean;
    onSetOss?: (enabled: boolean) => void;
    ossLabel?: string;
    ossTitle?: string;
    showOssImageBase64?: boolean;
    ossImageBase64?: boolean;
    onSetOssImageBase64?: (enabled: boolean) => void;
    apiProtocol?: ChatApiProtocol;
    onSetApiProtocol?: (protocol: ChatApiProtocol) => void;
    protocolOptions?: Option[];
    showHistory?: boolean;
    historyCount?: number;
    onSetHistory?: (count: number) => void;
    historyOptions?: Option[];
    showPlatformGroup?: boolean;
    platformGroup?: string;
    onSetPlatformGroup?: (group: string) => void;
    platformNodeId?: string;
    platformModelName?: string;
    platformModelId?: string;
    persistPlatformSettings?: boolean;
    showPermission?: boolean;
    permission?: LocalSkillPermissionMode;
    onSetPermission?: (mode: LocalSkillPermissionMode) => void;
    permissionWorkspaceLabel?: string;
    permissionSkillId?: string;
};

function ComposerSwitch({
    checked,
    onChange,
    isDark,
}: {
    checked: boolean;
    onChange: (next: boolean) => void;
    isDark: boolean;
}) {
    useUiLanguage();
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            className={`sketch-chat-composer-more-switch ${checked ? 'is-on' : ''} ${isDark ? 'is-dark' : ''}`}
            onClick={() => onChange(!checked)}
        >
            <span />
        </button>
    );
}

export function ChatComposerMorePopover({
    isDark,
    onOpenChange,
    showWebSearch,
    webSearchEnabled,
    onSetWebSearch,
    webSearchTitle,
    showOss,
    ossEnabled,
    onSetOss,
    ossLabel,
    ossTitle,
    showOssImageBase64,
    ossImageBase64,
    onSetOssImageBase64,
    apiProtocol,
    onSetApiProtocol,
    protocolOptions,
    showHistory,
    historyCount,
    onSetHistory,
    historyOptions,
    showPlatformGroup,
    platformGroup,
    onSetPlatformGroup,
    platformNodeId,
    platformModelName,
    platformModelId,
    persistPlatformSettings,
    showPermission,
    permission,
    onSetPermission,
    permissionWorkspaceLabel,
    permissionSkillId,
}: ChatComposerMorePopoverProps) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const anchorRef = useRef<HTMLButtonElement>(null);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);

    const hasContent = Boolean(
        (showWebSearch && onSetWebSearch) ||
            (showOss && onSetOss) ||
            (showOssImageBase64 && onSetOssImageBase64) ||
            onSetApiProtocol ||
            (showHistory && onSetHistory) ||
            (showPlatformGroup && onSetPlatformGroup) ||
            (showPermission && onSetPermission),
    );
    const hasActiveExtra = Boolean(
        (showWebSearch && webSearchEnabled) || (showOss && ossEnabled) || (showOssImageBase64 && ossImageBase64),
    );

    useEffect(() => {
        onOpenChange?.(open);
    }, [open, onOpenChange]);

    useEffect(() => {
        if (!open) setActiveDropdown(null);
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const isInside = (target: Node | null) => {
            const el = target as Element | null;
            if (!el) return false;
            if (anchorRef.current?.contains(target)) return true;
            if (el.closest('[data-chat-composer-more-panel]')) return true;
            if (el.closest('.node-dropdown-menu')) return true;
            if (el.closest('[data-platform-group-picker-menu]')) return true;
            if (el.closest('[data-chat-platform-group-picker]')) return true;
            if (el.closest('[data-local-skill-permission-panel]')) return true;
            return false;
        };
        const onDoc = (e: MouseEvent) => {
            if (isInside(e.target as Node | null)) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', onDoc, true);
        return () => document.removeEventListener('mousedown', onDoc, true);
    }, [open]);

    const protocolValue = apiProtocol || 'chat';
    const historyValue = String(historyCount ?? 20);
    const activeHint = useMemo(() => {
        const bits: string[] = [];
        if (showWebSearch && webSearchEnabled) bits.push('联网');
        if (showOss && ossEnabled) bits.push(ossLabel || '云存储');
        if (showOssImageBase64 && ossImageBase64) bits.push('B64');
        return bits.length ? bits.join(' · ') : '对话设置';
    }, [ossEnabled, ossImageBase64, ossLabel, showOss, showOssImageBase64, showWebSearch, webSearchEnabled]);

    if (!hasContent) return null;

    return (
        <div className="relative overflow-visible shrink-0" data-chat-composer-more>
            <button
                ref={anchorRef}
                type="button"
                title={activeHint}
                aria-haspopup="dialog"
                aria-expanded={open}
                className={`sketch-chat-toolbar-icon-btn ${hasActiveExtra ? 'is-active' : ''} ${open ? 'is-open' : ''}`}
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen((v) => !v);
                }}
            >
                <SlidersHorizontal size={14} />
            </button>
            <FloatingPortalMenu
                open={open}
                anchorRef={anchorRef}
                isDark={isDark}
                placement="above"
                align="left"
                gap={8}
                unstyled
                zIndex={10200}
                dataPortalAttr="data-chat-composer-more-panel"
                className={`sketch-chat-composer-more-panel ${isDark ? 'is-dark' : ''}`}
            >
                <div className="sketch-chat-composer-more-head">{tUi("对话设置")}</div>
                {showWebSearch && onSetWebSearch ? (
                    <div className="sketch-chat-composer-more-row" title={webSearchTitle}>
                        <span><Globe size={14} className="sketch-chat-composer-more-ico" />{tUi("联网搜索")}</span>
                        <ComposerSwitch
                            checked={Boolean(webSearchEnabled)}
                            onChange={onSetWebSearch}
                            isDark={isDark}
                        />
                    </div>
                ) : null}
                {showOss && onSetOss ? (
                    <div className="sketch-chat-composer-more-row" title={ossTitle}>
                        <span><Cloud size={14} className="sketch-chat-composer-more-ico" />{ossLabel || tUi("云存储")}</span>
                        <ComposerSwitch
                            checked={Boolean(ossEnabled)}
                            onChange={onSetOss}
                            isDark={isDark}
                        />
                    </div>
                ) : null}
                {showOssImageBase64 && onSetOssImageBase64 ? (
                    <div className="sketch-chat-composer-more-row" title={tUi("图片改用 Base64 发送，视频仍走 OSS 链接")}>
                        <span><ImageIcon size={14} className="sketch-chat-composer-more-ico" />B64</span>
                        <ComposerSwitch
                            checked={Boolean(ossImageBase64)}
                            onChange={onSetOssImageBase64}
                            isDark={isDark}
                        />
                    </div>
                ) : null}
                {onSetApiProtocol && protocolOptions ? (
                    <div className="sketch-chat-composer-more-row">
                        <span><Plug size={14} className="sketch-chat-composer-more-ico" />{tUi("接口协议")}</span>
                        <NodeParamDropdown
                            scopeId="chat-composer-more"
                            dropdownType="chat-panel-api-protocol"
                            value={protocolValue}
                            options={protocolOptions}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(v) => onSetApiProtocol(v as ChatApiProtocol)}
                            menuPlacement="above"
                            menuZIndex={10300}
                            className="sketch-chat-composer-more-select"
                            menuClassName="sketch-chat-popover"
                            minMenuWidth={120}
                        />
                    </div>
                ) : null}
                {showHistory && onSetHistory && historyOptions ? (
                    <div className="sketch-chat-composer-more-row">
                        <span><History size={14} className="sketch-chat-composer-more-ico" />{tUi("回读轮数")}</span>
                        <NodeParamDropdown
                            scopeId="chat-composer-more"
                            dropdownType="chat-panel-history"
                            value={historyValue}
                            options={historyOptions}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(v) => onSetHistory(Number(v))}
                            menuPlacement="above"
                            menuZIndex={10300}
                            className="sketch-chat-composer-more-select"
                            menuClassName="sketch-chat-popover"
                            minMenuWidth={120}
                        />
                    </div>
                ) : null}
                {showPlatformGroup && onSetPlatformGroup ? (
                    <div className="sketch-chat-composer-more-row">
                        <span><KeyRound size={14} className="sketch-chat-composer-more-ico" />{tUi("Key 分组")}</span>
                        <PlatformGroupPicker
                            nodeId={platformNodeId || 'chat-panel'}
                            platformGroup={platformGroup || ''}
                            modelName={platformModelName}
                            modelId={platformModelId}
                            modelConfigId={platformModelId}
                            isDark={isDark}
                            onGroupChange={onSetPlatformGroup}
                            compact
                            plainTextButtonLabel
                            persistModelSettings={persistPlatformSettings}
                            className="sketch-chat-composer-more-select"
                            menuPlacement="above"
                            menuClassName="sketch-chat-popover"
                        />
                    </div>
                ) : null}
                {showPermission && onSetPermission && permission ? (
                    <div className="sketch-chat-composer-more-row">
                        <span><ShieldCheck size={14} className="sketch-chat-composer-more-ico" />{tUi("工作区权限")}</span>
                        <ChatLocalSkillPermissionPopover
                            value={permission}
                            onChange={onSetPermission}
                            isDark={isDark}
                            workspaceLabel={permissionWorkspaceLabel}
                            skillId={permissionSkillId}
                        />
                    </div>
                ) : null}
            </FloatingPortalMenu>
        </div>
    );
}
