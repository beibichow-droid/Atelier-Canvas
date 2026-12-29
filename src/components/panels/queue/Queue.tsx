import React from 'react';
import { CornerDownRight, X } from 'lucide-react';
import { tUi } from '../../../i18n/uiLanguage';
import './queue.css';

const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');
const hasChildren = (children: React.ReactNode) => React.Children.toArray(children).length > 0;

export function Queue({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
    if (!hasChildren(children)) return null;
    return <div className={cx('mq', className)} {...rest}>{children}</div>;
}

export function QueueHeader({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
    if (!hasChildren(children)) return null;
    return <div className={cx('mq-header', className)} {...rest}>{children}</div>;
}

export function QueueList({ className, ...rest }: React.OlHTMLAttributes<HTMLOListElement>) {
    return <ol className={cx('mq-list', className)} {...rest} />;
}

export function QueueItem({ className, ...rest }: React.LiHTMLAttributes<HTMLLIElement>) {
    return <li className={cx('mq-item', className)} {...rest} />;
}

export function QueueItemMarker({ className, ...rest }: React.HTMLAttributes<HTMLSpanElement>) {
    return <span aria-hidden='true' className={cx('mq-marker', className)} {...rest}><CornerDownRight size={13} /></span>;
}

export function QueueItemText({ className, children, ...rest }: React.HTMLAttributes<HTMLSpanElement>) {
    if (children === '' || children == null) return null;
    return <span className={cx('mq-text', className)} {...rest}>{children}</span>;
}

export function QueueItemSendNow({ className, children, onClick, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
    if (!onClick) return null;
    return <button type='button' className={cx('mq-action mq-send', className)} onClick={onClick} {...rest}>{children ?? tUi('立即发送')}</button>;
}

export function QueueItemRemove({ className, onClick, 'aria-label': ariaLabel, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
    if (!onClick) return null;
    return <button type='button' className={cx('mq-action mq-remove', className)} aria-label={ariaLabel ?? tUi('从队列移除')} onClick={onClick} {...rest}><X size={13} /></button>;
}
