interface ProgressBarProps {
  value: number;
  compact?: boolean;
}

export function ProgressBar({ value, compact = false }: ProgressBarProps) {
  const safeValue = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={`progress ${compact ? "progress--compact" : ""}`}>
      <div className="progress__meta">
        <span>{compact ? "进度" : "总体进度"}</span>
        <strong>{safeValue}%</strong>
      </div>
      <div
        className="progress__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={safeValue}
      >
        <span style={{ width: `${safeValue}%` }} />
      </div>
    </div>
  );
}

