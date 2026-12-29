import React, { useEffect, useRef, useState } from 'react';
import { PLATFORM_AUTH_CHANGED_EVENT } from '../../utils/platformEndpointState';

type Props = Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & {
    children: (open: boolean, setOpen: React.Dispatch<React.SetStateAction<boolean>>) => React.ReactNode;
};

/** 菜单开关只更新当前字段，避免重新渲染整页模型并重复读取凭据。 */
export function SettingsFieldDropdown({ children, className = '', ...props }: Props) {
    const [open, setOpen] = useState(false);
    const holder = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const close = () => setOpen(false);
        const onOutside = (event: Event) => {
            if (!holder.current?.contains(event.target as Node)) close();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            close();
        };
        document.addEventListener('mousedown', onOutside, true);
        document.addEventListener('focusin', onOutside);
        document.addEventListener('keydown', onKeyDown, true);
        window.addEventListener(PLATFORM_AUTH_CHANGED_EVENT, close);
        return () => {
            document.removeEventListener('mousedown', onOutside, true);
            document.removeEventListener('focusin', onOutside);
            document.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener(PLATFORM_AUTH_CHANGED_EVENT, close);
        };
    }, [open]);

    return (
        <div {...props} ref={holder} className={`${className}${open ? ' settings-field-dropdown-open' : ''}`}>
            {children(open, setOpen)}
        </div>
    );
}
