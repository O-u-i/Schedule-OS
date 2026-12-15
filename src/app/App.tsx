import { useI18n } from "../shared/i18n";
import { lazy, Suspense, useState } from "react";
import { createHashRouter, createRoutesFromElements, Navigate, Route, RouterProvider } from "react-router-dom";
import { ReferencePage } from "../features/reference/ReferencePage";
import { AppShell } from "./AppShell";
import { FatalError } from "./ErrorBoundary";

const SchedulePage = lazy(() => import("../features/schedule/SchedulePage").then(m => ({ default: m.SchedulePage })));
const SettingsPage = lazy(() => import("../features/settings/SettingsPage").then(m => ({ default: m.SettingsPage })));
const PlanningPage = lazy(() => import("../features/planning/PlanningPage").then(m => ({ default: m.PlanningPage })));

const WorkTreePage = lazy(() =>
  import("../features/worktree/WorkTreePage").then((module) => ({
    default: module.WorkTreePage
  }))
);
const FolderWorkTreePage = lazy(() =>
  import("../features/worktree/FolderWorkTreePage").then((module) => ({
    default: module.FolderWorkTreePage
  }))
);

function EditorLoading({ folder = false }: { folder?: boolean }) {
  const { t } = useI18n();
  return <div className="state-card">{t(folder ? "正在加载文件夹工作树…" : "正在加载工作树编辑器…")}</div>;
}

export function App() {
  const [router] = useState(() => createHashRouter(createRoutesFromElements(
          <Route element={<AppShell />} errorElement={<FatalError />}>
            <Route index element={<ReferencePage view="focus" />} />
            <Route path="plan" element={<ReferencePage view="outline" />} />
            <Route path="plan/:themeId" element={<ReferencePage view="outline" />} />
            <Route path="timeline" element={<ReferencePage view="timeline" />} />
            <Route path="master-timeline" element={<PlanningPage view="timeline" liveMaster />} />
            <Route path="weekly" element={<PlanningPage view="weekly" />} />
            <Route path="calendar" element={<SchedulePage />} />
            <Route path="work-trees" element={<Suspense fallback={<EditorLoading />}><WorkTreePage /></Suspense>} />
            <Route path="work-trees/:projectId" element={<Suspense fallback={<EditorLoading />}><WorkTreePage /></Suspense>} />
            <Route path="work-trees/folders/:folderId" element={<Suspense fallback={<EditorLoading folder />}><FolderWorkTreePage /></Suspense>} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
  )));
  return <RouterProvider router={router} />;
}
