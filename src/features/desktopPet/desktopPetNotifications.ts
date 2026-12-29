import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { useAgentRuntimeApproval } from '../../stores/agentRuntimeApprovalStore';
import { useToasts } from '../../utils/toastStore';
import { clampChimeInterval, getDesktopPetSettings, useDesktopPetSettings, type DesktopPetSettings } from './desktopPetStore';
import { speakDesktopPet, stopDesktopPetSpeech } from './desktopPetSpeech';

export type PetNotice = { text: string; kind: 'success' | 'error' | 'busy' | 'info'; silent?: boolean };

let overlayMounted = false;
const overlayListeners = new Set<() => void>();

export function setDesktopPetOverlayMounted(mounted: boolean) {
    if (overlayMounted === mounted) return;
    overlayMounted = mounted;
    overlayListeners.forEach((listener) => listener());
}

export function shouldHideCanvasToastsForPet(settings: DesktopPetSettings = getDesktopPetSettings()): boolean {
    return overlayMounted && settings.enabled && settings.notifyCanvas && settings.linkMode === 'all';
}

export function useShouldHideCanvasToastsForPet(): boolean {
    const settings = useDesktopPetSettings();
    const mounted = useSyncExternalStore(
        (listener) => {
            overlayListeners.add(listener);
            return () => overlayListeners.delete(listener);
        },
        () => overlayMounted,
        () => false,
    );
    return mounted && settings.enabled && settings.notifyCanvas && settings.linkMode === 'all';
}
export function announceDesktopPet(notice: PetNotice) {
    window.dispatchEvent(new CustomEvent('desktopPetNotice', { detail: notice }));
}

export const CARE_REMINDERS = [
    '起来走动一下吧，坐太久肩膀会酸哦。',
    '喝口水歇一歇，创作也要滋润一下。',
    '抬头看看远处，眼睛也需要休息呀。',
    '伸个懒腰吧，身子放松一下会更有灵感。',
    '站起来活动活动腿，待会儿回来更专注。',
    '记得眨眨眼，屏幕盯久了眼睛会累。',
    '去接杯温水吧，麻衣在这儿帮你看着。',
    '深呼吸三次，把肩膀放下来。',
    '创作辛苦啦，起来走两步再继续。',
    '腰背挺直一点，坐姿舒服才画得久。',
    '揉揉眼睛、转转脖子，休息十秒就好。',
    '起来倒杯水，顺便看看窗外吧。',
];

export function hourlyPetText(): string {
    return CARE_REMINDERS[Math.floor(Math.random() * CARE_REMINDERS.length)]!;
}

export function chimeDue(elapsedMs: number, intervalMinutes: number): boolean {
    return elapsedMs >= clampChimeInterval(intervalMinutes) * 60_000;
}

const CHIME_LAST_KEY = 'qiaodoumayi_pet_chime_last';

function readChimeLast(): number {
    try { return Number(sessionStorage.getItem(CHIME_LAST_KEY) || 0); } catch { return 0; }
}

function writeChimeLast(at: number): void {
    try { sessionStorage.setItem(CHIME_LAST_KEY, String(at)); } catch { /* ignore */ }
}

export function announceCareReminder() {
    const text = hourlyPetText();
    writeChimeLast(Date.now());
    announceDesktopPet({ text, kind: 'info', silent: true });
    speakDesktopPet(text);
}

export function useDesktopPetNotifications(settings: DesktopPetSettings, hidden: boolean) {
    const [notice, setNotice] = useState<PetNotice | null>(null);
    const approval = useAgentRuntimeApproval();
    const toasts = useToasts();
    const seenToasts = useRef(new Set(toasts.map((toast) => `${toast.id}:${toast.type}`)));
    const active = settings.enabled && !hidden;

    useEffect(() => {
        if (!active) { setNotice(null); stopDesktopPetSpeech(); return; }
        let expires: ReturnType<typeof setTimeout>;
        const receive = (event: Event) => {
            const next = (event as CustomEvent<PetNotice>).detail;
            setNotice(next);
            clearTimeout(expires);
            expires = setTimeout(() => setNotice(null), 6500);
            if (getDesktopPetSettings().speakNotifications && !next.silent) speakDesktopPet(next.text);
        };
        window.addEventListener('desktopPetNotice', receive);
        return () => { window.removeEventListener('desktopPetNotice', receive); clearTimeout(expires); };
    }, [active]);

    useEffect(() => {
        if (!active || !settings.notifyGeneration || settings.linkMode === 'off') return;
        let completed = 0;
        let failed = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const unsubscribe = taskRuntimeStore.subscribeTerminal((task) => {
            if (task.status === 'completed') completed += 1;
            else failed += 1;
            if (timer) return;
            timer = setTimeout(() => {
                announceDesktopPet({
                    text: [completed ? `${completed} 个生成任务完成啦` : '', failed ? `${failed} 个生成任务失败，请查看生成历史` : ''].filter(Boolean).join('；'),
                    kind: failed ? 'error' : 'success',
                });
                completed = failed = 0;
                timer = undefined;
            }, 350);
        });
        return () => { unsubscribe(); clearTimeout(timer); };
    }, [active, settings.notifyGeneration, settings.linkMode]);

    useEffect(() => {
        if (active && settings.notifyAgent && settings.linkMode === 'all' && approval) {
            announceDesktopPet({ text: `需要你确认：${approval.title}`, kind: 'busy' });
        }
    }, [active, settings.notifyAgent, settings.linkMode, approval?.id]);

    useEffect(() => {
        const fresh = toasts.filter((toast) => !seenToasts.current.has(`${toast.id}:${toast.type}`));
        seenToasts.current = new Set(toasts.map((toast) => `${toast.id}:${toast.type}`));
        if (!active || !settings.notifyCanvas || settings.linkMode !== 'all') return;
        const latest = fresh.filter((toast) => toast.type === 'success' || toast.type === 'error').slice(-1)[0];
        if (latest) announceDesktopPet({ text: latest.message, kind: latest.type === 'error' ? 'error' : 'success' });
    }, [toasts, active, settings.notifyCanvas, settings.linkMode]);

    useEffect(() => {
        if (!active || !settings.hourlyChime) return;
        let lastAt = readChimeLast();
        const intervalMs = clampChimeInterval(settings.chimeIntervalMinutes) * 60_000;
        const timer = setInterval(() => {
            if (document.hidden || !chimeDue(Date.now() - lastAt, settings.chimeIntervalMinutes)) return;
            lastAt = Date.now();
            announceCareReminder();
        }, Math.min(15_000, intervalMs));
        return () => clearInterval(timer);
    }, [active, settings.hourlyChime, settings.chimeIntervalMinutes]);

    useEffect(() => { if (!settings.speakNotifications && !settings.speakReplies) stopDesktopPetSpeech(); }, [settings.speakNotifications, settings.speakReplies]);
    return notice;
}
