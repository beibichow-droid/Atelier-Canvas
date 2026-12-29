import type { LucideIcon } from 'lucide-react';

/**
 * 动作胶囊里的 22px 图标按钮。「不支持」由调用方不渲染；「暂不可用」渲染但禁用，并在 title 里说明原因。
 */
export function WorkspaceToolbarButton({ icon: Icon, label, onClick, disabled, disabledReason, pressed, busy }: {
    icon: LucideIcon;
    label: string;
    onClick: () => void;
    disabled?: boolean;
    disabledReason?: string;
    pressed?: boolean;
    busy?: boolean;
}) {
    return (
        <button type="button" className={`pw-action${pressed ? ' is-active' : ''}`} aria-label={label}
            aria-pressed={pressed} title={disabled && disabledReason ? disabledReason : label}
            disabled={disabled || busy} aria-busy={busy || undefined} onClick={onClick}>
            <Icon size={14} aria-hidden className={busy ? 'pw-spin' : undefined} />
        </button>
    );
}
