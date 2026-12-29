/**
 * 空画布时鼠标移动随机弹出祝福语（好运+1、幸福+1 等），Q 弹动画；双击画布后不再显示。
 */

import React, { useEffect } from 'react';

export interface BlessingPopupItem {
  id: string;
  x: number;
  y: number;
  text: string;
}

interface CanvasBlessingPopupsProps {
  popups: BlessingPopupItem[];
  onRemove: (id: string) => void;
  durationMs?: number;
}

const BLESSING_TEXTS = ['好运+1', '幸福+1', '功德+1', '来财+1', '平安+1', '健康+1'];

export function pickRandomBlessing(): string {
  return BLESSING_TEXTS[Math.floor(Math.random() * BLESSING_TEXTS.length)];
}

export const CanvasBlessingPopups: React.FC<CanvasBlessingPopupsProps> = ({
  popups,
  onRemove,
  durationMs = 1200,
}) => {
  return (
    <>
      <style>{`
        @keyframes blessing-pop {
          0% { transform: translate(-50%, -100%) scale(0); opacity: 0; }
          35% { transform: translate(-50%, -100%) scale(1.35); opacity: 1; }
          50% { transform: translate(-50%, -100%) scale(0.9); opacity: 1; }
          65% { transform: translate(-50%, -100%) scale(1); opacity: 1; }
          100% { transform: translate(-50%, -220%) scale(1); opacity: 0; }
        }
        .blessing-popup-item {
          animation: blessing-pop 1.2s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        }
      `}</style>
      <div className="pointer-events-none fixed inset-0 z-[100]" aria-hidden="true">
        {popups.map((p) => (
          <BlessingPopup
            key={p.id}
            id={p.id}
            x={p.x}
            y={p.y}
            text={p.text}
            onRemove={onRemove}
            durationMs={durationMs}
          />
        ))}
      </div>
    </>
  );
};

const BlessingPopup: React.FC<{
  id: string;
  x: number;
  y: number;
  text: string;
  onRemove: (id: string) => void;
  durationMs: number;
}> = ({ id, x, y, text, onRemove, durationMs }) => {
  useEffect(() => {
    const t = setTimeout(() => onRemove(id), durationMs);
    return () => clearTimeout(t);
  }, [id, durationMs, onRemove]);

  return (
    <div
      className="blessing-popup-item absolute text-sm font-semibold whitespace-nowrap px-2.5 py-1 rounded-full shadow-lg bg-amber-400/95 text-amber-950 border border-amber-500/60"
      style={{
        left: x,
        top: y,
        transform: 'translate(-50%, -100%)',
      }}
    >
      {text}
    </div>
  );
};

export default CanvasBlessingPopups;
