import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { autostartService } from "../infrastructure/platform/autostartService";
import { toErrorMessage } from "../shared/errors";

const NAVIGATION = [
  { to: "/", label: "今日", icon: "●", end: true },
  { to: "/week", label: "本周", icon: "▦" },
  { to: "/projects", label: "项目", icon: "◇" },
  { to: "/settings", label: "设置", icon: "⚙" }
];

export function AppShell() {
  const [startupError, setStartupError] = useState("");

  useEffect(() => {
    autostartService
      .ensureDefault()
      .catch((cause) => setStartupError(toErrorMessage(cause)));
  }, []);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand__mark">S</span>
          <div>
            <strong>Schedule OS</strong>
            <span>Personal workspace</span>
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

        <div className="sidebar__footer">
          <span>数据仅保存在本机</span>
          <strong>v1.0.0</strong>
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

