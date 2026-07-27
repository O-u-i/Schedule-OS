import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { autostartService } from "../infrastructure/platform/autostartService";
import { windowService } from "../infrastructure/platform/windowService";
import { toErrorMessage } from "../shared/errors";

const NAVIGATION = [
  { to: "/", label: "安排", icon: "▦", end: true },
  { to: "/work-trees", label: "工作树", icon: "⌘", end: false },
  { to: "/settings", label: "设置", icon: "⚙", end: false }
];

export function AppShell() {
  const [startupError, setStartupError] = useState("");

  useEffect(() => {
    autostartService.ensureDefault().catch((cause) => setStartupError(toErrorMessage(cause)));
  }, []);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand__mark">S</span>
          <div>
            <strong>Schedule OS</strong>
            <span>Project rhythm</span>
          </div>
        </div>
        <nav className="nav" aria-label="主导航">
          {NAVIGATION.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? "nav__item is-active" : "nav__item")}
            >
              <span>{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <button
          className="sidebar__widget-button"
          onClick={() => void windowService.showWidget()}
        >
          ◈ 打开桌面缩略窗
        </button>
        <div className="sidebar__footer">
          <span>数据仅保存在本机</span>
          <strong>v2.0.0-alpha.1</strong>
        </div>
      </aside>
      <main className="main-content">
        {startupError && (
          <div className="startup-warning" role="alert">
            {startupError} 可稍后在设置中重试。
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}
