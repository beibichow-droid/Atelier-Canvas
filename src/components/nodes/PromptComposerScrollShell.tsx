import React from 'react';
import { asElementRef } from '../../utils/asElementRef';
import {
    PROMPT_INNER_SCROLL_CLASS,
    PROMPT_WRAPPER_COLLAPSED_CLASS,
    PROMPT_WRAPPER_EXPANDED_CLASS,
} from '../../utils/promptScrollShellClasses';

export { PROMPT_INNER_SCROLL_CLASS, PROMPT_WRAPPER_COLLAPSED_CLASS, PROMPT_WRAPPER_EXPANDED_CLASS };

export interface PromptComposerScrollShellProps {
    wrapperClass: string;
    wrapperStyle?: React.CSSProperties;
    scrollContainerRef: React.RefObject<HTMLDivElement | null>;
    showExpandButton: boolean;
    expandButton: React.ReactNode;
    isOverflowing?: boolean;
    children: React.ReactNode;
    onWheel?: (e: React.WheelEvent) => void;
    onTransitionEnd?: (e: React.TransitionEvent<HTMLDivElement>) => void;
}

export const PromptComposerScrollShell: React.FC<PromptComposerScrollShellProps> = ({
    wrapperClass,
    wrapperStyle,
    scrollContainerRef,
    showExpandButton,
    expandButton,
    isOverflowing = false,
    children,
    onWheel,
    onTransitionEnd,
}) => (
    <div className={wrapperClass} style={wrapperStyle} onTransitionEnd={onTransitionEnd}>
        {showExpandButton ? (
            <div className="flex h-7 shrink-0 items-center justify-end pr-0.5">{expandButton}</div>
        ) : null}
        <div
            ref={asElementRef(scrollContainerRef)}
            data-scrollable="true"
            data-has-overflow={isOverflowing ? 'true' : 'false'}
            className={PROMPT_INNER_SCROLL_CLASS}
            style={{ overscrollBehavior: 'contain' }}
            onWheel={onWheel}
        >
            {children}
        </div>
    </div>
);
