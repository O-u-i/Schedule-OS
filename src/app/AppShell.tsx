import { useI18n } from "../shared/i18n";
import { Suspense, useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { autostartService } from "../infrastructure/platform/autostartService";
import { windowService } from "../infrastructure/platform/windowService";
import { toErrorMessage } from "../shared/errors";
import { GlideSelect } from "../shared/components/GlideSelect";

const NAVIGATION = [
  { to: "/calendar", label: "日历与打卡", icon: "M4 5h16v15H4z M8 3v4 M16 3v4 M4 10h16", end: false },
  { to: "/weekly", label: "每周作息参考", icon: "M3 5h18v15H3z M3 10h18 M8 10v10 M13 10v10 M18 10v10 M7 3v4 M17 3v4", end: false },
  { to: "/", label: "近期重点", icon: "M5 4h14v16H5z M8 2v4 M16 2v4 M8 10h8 M8 14h5", end: true },
  { to: "/timeline", label: "时间线", icon: "M5 3v18 M5 6h13 M5 12h9 M5 18h15", end: false },
  { to: "/plan", label: "目标大纲", icon: "M4 5h4 M11 5h9 M4 12h4 M11 12h9 M4 19h4 M11 19h9", end: false },
  { to: "/work-trees", label: "项目与画布", icon: "M4 4h6v6H4z M14 14h6v6h-6z M10 7h7v7", end: false },
  { to: "/settings", label: "设置", icon: "M5 4v16 M12 4v16 M19 4v16 M2 8h6 M9 16h6 M16 9h6", end: false }
];

export function AppShell() {
  const { t, locale, setLocale } = useI18n();
  const [startupError, setStartupError] = useState("");

  useEffect(() => {
    autostartService.getEnabled().catch((cause) => setStartupError(toErrorMessage(cause)));
  }, []);

  return (
    <div className="app-shell app-shell--maker">
      <a className="skip-link" href="#workspace-main">{t("跳到主要内容")}</a>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true"><img src="/logo-54.svg" srcSet="/logo-108.svg 2x" width="54" height="54" alt="" /></span>
          <div>
            <strong>Schedule OS</strong>
            <span>{t("让计划真正发生")}</span>
          </div>
        </div>
        <nav className="nav" aria-label={t("主导航")}>
          {NAVIGATION.map((item, index) => (
            <div key={item.to} className="nav__entry">
            {(index === 0 || index === 2 || index === 5) && <span className="nav__group-label">{t(index === 0 ? "日常安排" : index === 2 ? "参考模块" : "工作空间")}</span>}
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? "nav__item is-active" : "nav__item")}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={item.icon} /></svg>
              {t(item.label)}
            </NavLink>
            </div>
          ))}
        </nav>
        <button
          className="sidebar__widget-button"
          onClick={() => void windowService.showWidget().catch((cause) => setStartupError(toErrorMessage(cause)))}
        >
          {t("打开桌面缩略窗")}</button>
        <label className="language-picker"><span className="language-picker__label">{t("界面语言")}</span><GlideSelect ariaLabel={t("界面语言")} value={locale} onChange={(event) => setLocale(event.target.value === "en" ? "en" : "zh-CN")}><option value="zh-CN">{t("简体中文")}</option><option value="en">{t("英语")}</option></GlideSelect></label>
        <div className="sidebar__footer">
          <span><i aria-hidden="true" />{t("本地优先 · 数据留在本机")}</span>
        </div>
      </aside>
      <main id="workspace-main" className="main-content" tabIndex={-1}>
        {startupError && (
          <div className="startup-warning" role="alert">
            {t(startupError)} {t("可稍后在设置中重试。")}</div>
        )}
        <Suspense fallback={<div className="state-card" role="status">{t("正在加载…")}</div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
