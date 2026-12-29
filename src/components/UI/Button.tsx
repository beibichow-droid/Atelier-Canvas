import React, { memo } from 'react';
import type { LucideIcon } from 'lucide-react';

interface ButtonProps {
    children?: React.ReactNode;
    onClick?: () => void;
    className?: string;
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    icon?: LucideIcon;
    disabled?: boolean;
    title?: string;
}

export const Button = memo<ButtonProps>(({ 
    children, 
    onClick, 
    className = '', 
    variant = 'primary', 
    icon: Icon, 
    disabled = false, 
    title = '' 
}) => {
    const baseStyle = 'flex items-center justify-center px-3 py-1.5 rounded-lg transition-all duration-200 font-medium text-xs select-none disabled:opacity-50 disabled:cursor-not-allowed';
    
    const variants = {
        primary: 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-900/20 active:scale-95',
        secondary: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 active:scale-95',
        ghost: 'bg-transparent hover:bg-zinc-800 text-zinc-400 hover:text-white',
        danger: 'bg-red-900/30 hover:bg-red-800 text-red-200 border border-red-800 active:scale-95',
    };
    
    return (
        <button 
            onClick={onClick} 
            disabled={disabled} 
            className={`${baseStyle} ${variants[variant]} ${className}`} 
            title={title}
        >
            {Icon && <Icon size={14} className={children ? 'mr-1.5' : ''} />}
            {children}
        </button>
    );
});

Button.displayName = 'Button';
