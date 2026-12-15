import { windowLabel } from "../infrastructure/platform/runtime";
import { lazy, Suspense } from "react";
import { useI18n } from "../shared/i18n";
import { ErrorBoundary } from "./ErrorBoundary";

const Main = lazy(() => import("./App").then(({ App }) => ({ default: App })));
const Widget = lazy(() => import("../features/widget/WidgetPage").then(({ WidgetPage }) => ({ default: WidgetPage })));

export function WindowRoot() {
  const { t } = useI18n();
  return <ErrorBoundary>
    <Suspense fallback={<div role="status">{t("正在加载…")}</div>}>
      {windowLabel() === "widget" ? <Widget /> : <Main />}
    </Suspense>
  </ErrorBoundary>;
}
