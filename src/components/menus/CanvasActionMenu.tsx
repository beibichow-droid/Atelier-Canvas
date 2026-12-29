import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { clampCommandMenuToViewport } from '../../utils/commandMenuPlacement';

type CanvasActionMenuProps = React.HTMLAttributes<HTMLDivElement> & {
    x: number;
    y: number;
    isDark: boolean;
};

/** 媒体右键菜单复用双击创建菜单的外观、动画和屏幕边缘定位。 */
export const CanvasActionMenu = forwardRef<HTMLDivElement, CanvasActionMenuProps>(function CanvasActionMenu(
    { x, y, isDark, className = '', children, ...props }, ref,
) {
    const menuRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => menuRef.current!);

    useLayoutEffect(() => {
        const menu = menuRef.current;
        if (!menu) return;
        const updatePlacement = () => {
            const placement = clampCommandMenuToViewport({
                anchorX: x,
                anchorY: y,
                menuWidth: menu.offsetWidth,
                menuHeight: menu.scrollHeight + menu.offsetHeight - menu.clientHeight,
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
            });
            menu.style.left = `${placement.left}px`;
            menu.style.top = `${placement.top}px`;
            menu.style.maxHeight = `${placement.maxHeight}px`;
            menu.style.transformOrigin = placement.transformOrigin;
        };
        updatePlacement();
        const observer = new ResizeObserver(updatePlacement);
        observer.observe(menu);
        window.addEventListener('resize', updatePlacement);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', updatePlacement);
        };
    }, [x, y]);

    return (
        <div
            {...props}
            ref={menuRef}
            className={`sketch-menu canvas-node-menu canvas-command-menu canvas-action-menu sketch-menu--portal-fixed sketch-menu-enter ${isDark ? 'sketch-menu-dark' : ''} ${className}`}
            style={{ left: x, top: y, width: 232 }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onWheelCapture={(e) => e.stopPropagation()}
        >
            <div className="sketch-menu-inner">{children}</div>
        </div>
    );
});

type CanvasActionMenuItemProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
    icon: LucideIcon;
    label: string;
    description: string;
};

export const CanvasActionMenuItem: React.FC<CanvasActionMenuItemProps> = ({ icon: Icon, label, description, ...props }) => (
    <button {...props} type="button" className="sketch-menu-item sketch-menu-item--node w-full text-left">
        <span className="sketch-menu-item-icon-box">
            <Icon size={18} strokeWidth={1.75} className="sketch-menu-icon" />
        </span>
        <span className="sketch-menu-item-copy">
            <span className="sketch-menu-item-label">{label}</span>
            <span className="sketch-menu-item-description">{description}</span>
        </span>
    </button>
);
