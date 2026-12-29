import {
    PIN_COLORS,
    PIN_DOT_PITCH,
    orderedPinIds,
    pinDotsWidth,
    pinTriggerWidth,
    type PinColorId,
} from '../../../utils/canvasColorPins';

export { pinDotsWidth, pinTriggerWidth };

export const PIN_PRESENCE = {
    ENTERING: 'entering',
    PRESENT: 'present',
    EXITING: 'exiting',
} as const;

export type PinPresence = (typeof PIN_PRESENCE)[keyof typeof PIN_PRESENCE];

export type PinDotItem = {
    id: PinColorId;
    hex: string;
    offset: number;
    presence: PinPresence;
    enterFromStartingStyle: boolean;
};

function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined'
        && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function offsetOf(index: number, count: number): number {
    return (count - index - 1) * PIN_DOT_PITCH;
}

export function buildPinDotItems(pinIds: readonly string[]): PinDotItem[] {
    const ids = orderedPinIds(pinIds);
    return ids.map((id, index) => {
        const color = PIN_COLORS.find((item) => item.id === id);
        return {
            id,
            hex: color?.hex ?? `#${id}`,
            offset: offsetOf(index, ids.length),
            presence: PIN_PRESENCE.PRESENT,
            enterFromStartingStyle: false,
        };
    });
}

export function diffPinDotItems(
    prevItems: readonly PinDotItem[],
    pinIds: readonly string[],
    options?: { reduceMotion?: boolean },
): PinDotItem[] {
    const reduceMotion = options?.reduceMotion ?? prefersReducedMotion();
    const ids = orderedPinIds(pinIds);
    const prevById = new Map(prevItems.map((item) => [item.id, item]));
    const offsetById = new Map(ids.map((id, index) => [id, offsetOf(index, ids.length)]));

    const next = PIN_COLORS.flatMap((color) => {
        const prev = prevById.get(color.id);
        const offset = offsetById.get(color.id);

        if (offset === undefined) {
            if (!prev || reduceMotion) return [];
            return (prev.presence !== PIN_PRESENCE.EXITING || prev.enterFromStartingStyle)
                ? [{ ...prev, enterFromStartingStyle: false, presence: PIN_PRESENCE.EXITING }]
                : [prev];
        }

        if (!prev) {
            return [{
                id: color.id,
                hex: color.hex,
                offset,
                presence: reduceMotion ? PIN_PRESENCE.PRESENT : PIN_PRESENCE.ENTERING,
                enterFromStartingStyle: !reduceMotion,
            }];
        }

        let presence = prev.presence;
        let enterFromStartingStyle = prev.enterFromStartingStyle;
        if (reduceMotion) {
            presence = PIN_PRESENCE.PRESENT;
            enterFromStartingStyle = false;
        } else if (prev.presence === PIN_PRESENCE.EXITING) {
            presence = PIN_PRESENCE.ENTERING;
        }

        if (
            prev.offset === offset
            && prev.presence === presence
            && prev.enterFromStartingStyle === enterFromStartingStyle
        ) {
            return [prev];
        }
        return [{ ...prev, offset, presence, enterFromStartingStyle }];
    });

    return next.length === prevItems.length && next.every((item, index) => item === prevItems[index])
        ? prevItems as PinDotItem[]
        : next;
}

export function settlePinDotPresence(items: readonly PinDotItem[], pinId: string): PinDotItem[] {
    const item = items.find((entry) => entry.id === pinId);
    if (!item || item.presence === PIN_PRESENCE.PRESENT) return [...items];
    if (item.presence === PIN_PRESENCE.EXITING) {
        return items.filter((entry) => entry.id !== pinId);
    }
    return items.map((entry) => (
        entry.id !== pinId
            ? entry
            : { ...entry, enterFromStartingStyle: false, presence: PIN_PRESENCE.PRESENT }
    ));
}
