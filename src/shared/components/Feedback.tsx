import { useI18n } from "../i18n";
export function LoadingState({ label = "正在加载…" }: { label?: string }) {
  const { t } = useI18n();
  return <div className="state-card state-card--quiet">{t(label)}</div>;
}

export function ErrorState({
  message,
  onRetry
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="state-card state-card--error" role="alert">
      <span>{t(message)}</span>
      {onRetry && (
        <button className="button button--small" onClick={onRetry}>{t("重试")}</button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description
}: {
  title: string;
  description: string;
}) {

  return (
    <div className="empty-state">
      <div className="empty-state__mark">✓</div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}
