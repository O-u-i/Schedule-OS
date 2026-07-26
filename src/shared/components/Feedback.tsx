export function LoadingState({ label = "正在加载…" }: { label?: string }) {
  return <div className="state-card state-card--quiet">{label}</div>;
}

export function ErrorState({
  message,
  onRetry
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="state-card state-card--error" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button className="button button--small" onClick={onRetry}>
          重试
        </button>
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

