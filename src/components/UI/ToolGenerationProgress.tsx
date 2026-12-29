import './toolGenerationProgress.css';

export function ToolGenerationProgress({ label, progress }: { label: string; progress: number }) {
    const value = Math.min(100, Math.max(0, Math.round(Number.isFinite(progress) ? progress : 0)));
    return <div className="tool-generation-progress">
        <div><span role="status">{label}</span><output>{value}%</output></div>
        <progress aria-label={label} value={value} max={100} />
    </div>;
}
