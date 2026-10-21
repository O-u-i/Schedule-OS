import { useI18n } from "../i18n";
interface ProgressBarProps {
  value: number;
  compact?: boolean;
  animated?: boolean;
}

export function ProgressBar({
  value,
  compact = false,
  animated = true
}: ProgressBarProps) {
  const { t } = useI18n();
  const safeValue = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={`progress ${compact ? "progress--compact" : ""} ${animated ? "is-animated" : ""}`}>
      <div className="progress__meta">
        <span>{compact ? t("当前实际进度") : t("项目进度")}</span>
        <strong>{safeValue}%</strong>
      </div>
      <div
        className="progress__track"
        role="progressbar"
        aria-label={compact ? t("当前实际进度") : t("项目进度")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={safeValue}
      >
        <span style={{ width: `${safeValue}%` }} />
      </div>
    </div>
  );
}
