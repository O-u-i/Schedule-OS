import { Component, type ErrorInfo, type ReactNode } from "react";
import { useI18n } from "../shared/i18n";

interface State {
  failed: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Uncaught application error", error, info);
  }

  render() {
    if (this.state.failed) {
      return <FatalError />;
    }
    return this.props.children;
  }
}

export function FatalError() {
  const { t } = useI18n();
  return <main className="fatal-error"><span className="eyebrow">{t("应用遇到问题")}</span><h1>{t("这个页面暂时无法显示")}</h1><p>{t("你的本地数据没有被删除。请重新加载；若问题持续，请从设置恢复最近备份。")}</p><button className="button button--primary" onClick={() => window.location.reload()}>{t("重新加载")}</button></main>;
}
