import { useSyncExternalStore } from 'react';
import { Loader2 } from 'lucide-react';
import type { EditImageTaskChannel } from '../../../app/generation/editImage/editImageTaskStore';

/** Only this badge rerenders on task progress; the workspace and node own lifecycle changes. */
export function EditImageTaskProgress({ channel, modeLabel, isDark }: {
    channel: Pick<EditImageTaskChannel, 'subscribe' | 'readProgress'>;
    modeLabel: string;
    isDark: boolean;
}) {
    const progress = useSyncExternalStore(channel.subscribe, channel.readProgress, channel.readProgress);
    return <div data-edit-image-task-progress
        className={`pointer-events-none absolute left-1/2 top-3 z-[20] flex -translate-x-1/2 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] ${
            isDark ? 'bg-black/70 text-zinc-100' : 'bg-white/90 text-zinc-700'
        }`}>
        <Loader2 size={12} className="animate-spin" />
        {modeLabel} {Math.max(0, Math.min(100, Math.round(progress)))}%
    </div>;
}
