import { lazy, Suspense } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { SchedulePage } from "../features/schedule/SchedulePage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { AppShell } from "./AppShell";
import { ErrorBoundary } from "./ErrorBoundary";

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

export function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<SchedulePage />} />
            <Route path="work-trees" element={<Suspense fallback={<div className="state-card">正在加载工作树编辑器…</div>}><WorkTreePage /></Suspense>} />
            <Route path="work-trees/:projectId" element={<Suspense fallback={<div className="state-card">正在加载工作树编辑器…</div>}><WorkTreePage /></Suspense>} />
            <Route path="work-trees/folders/:folderId" element={<Suspense fallback={<div className="state-card">正在加载文件夹工作树…</div>}><FolderWorkTreePage /></Suspense>} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </ErrorBoundary>
  );
}
