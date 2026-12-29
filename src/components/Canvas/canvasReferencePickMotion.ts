/** Picker motion writes only the existing inner surface; node/world coordinates stay untouched. */
export function attachCanvasReferencePickMotion(root: HTMLElement, surface: HTMLElement): () => void {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    // Keep picker feedback in 2D to avoid nested perspective layers while the canvas pans.
    const rest = [0, 0, 1, 0];
    const current = [...rest];
    let target = [...rest], frame = 0, bounds: DOMRect | null = null;
    const reset = () => {
        cancelAnimationFrame(frame);
        frame = 0;
        target = [...rest];
        current.splice(0, current.length, ...rest);
        surface.style.removeProperty('transform');
        surface.style.removeProperty('box-shadow');
        surface.style.removeProperty('will-change');
        delete surface.dataset.referencePickMotion;
    };
    const tick = () => {
        frame = 0;
        let settled = true;
        for (let i = 0; i < current.length; i++) {
            current[i] += (target[i] - current[i]) * 0.18;
            if (Math.abs(target[i] - current[i]) > (i === 2 ? 0.002 : i === 3 ? 0.01 : 0.08)) settled = false;
        }
        if (settled) current.splice(0, current.length, ...target);
        const [x, y, scale, strength] = current;
        surface.dataset.referencePickMotion = 'true';
        surface.style.transform = `translate(${x.toFixed(3)}px, ${y.toFixed(3)}px) scale(${scale.toFixed(4)})`;
        surface.style.boxShadow = `0 10px 22px rgba(0,0,0,${(0.24 * strength).toFixed(3)})`;
        if (!settled) frame = requestAnimationFrame(tick);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(tick); };
    const move = (event: PointerEvent) => {
        if (event.buttons) { reset(); return; }
        if (event.pointerType === 'touch' || reduced.matches || !bounds?.width || !bounds.height) return;
        const clamp = (value: number) => Math.max(-1, Math.min(1, value));
        const nx = clamp((event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2));
        const ny = clamp((event.clientY - bounds.top - bounds.height / 2) / (bounds.height / 2));
        target = [7 * nx * 0.32, 6 * ny * 0.32, 1 + 0.024 * 0.32, 1];
        schedule();
    };
    const enter = (event: PointerEvent) => { bounds = root.getBoundingClientRect(); move(event); };
    const leave = () => { bounds = null; reset(); };
    const down = () => reset();
    const up = (event: PointerEvent) => { if (bounds) move(event); };
    const changeMotion = () => { if (reduced.matches) reset(); };
    root.addEventListener('pointerenter', enter);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerleave', leave);
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointercancel', leave);
    root.addEventListener('pointerup', up);
    window.addEventListener('blur', leave);
    reduced.addEventListener('change', changeMotion);
    return () => {
        root.removeEventListener('pointerenter', enter);
        root.removeEventListener('pointermove', move);
        root.removeEventListener('pointerleave', leave);
        root.removeEventListener('pointerdown', down);
        root.removeEventListener('pointercancel', leave);
        root.removeEventListener('pointerup', up);
        window.removeEventListener('blur', leave);
        reduced.removeEventListener('change', changeMotion);
        reset();
    };
}
