import { useMemo, useState, type CSSProperties } from "react";
import type { Project } from "../../projects/domain";

interface Props {
  projects: Project[];
  selectedId?: string;
  favoriteProjectId?: string;
  loading: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

export function WorkTreeSidebar({
  projects,
  selectedId,
  favoriteProjectId,
  loading,
  onSelect,
  onCreate
}: Props) {
  const [query, setQuery] = useState("");
  const [showArchivedHint, setShowArchivedHint] = useState(false);
  const visible = useMemo(
    () => projects.filter((project) => project.name.toLowerCase().includes(query.toLowerCase())),
    [projects, query]
  );
  const recent = [...projects]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 3);
  const favorites = projects.filter((project) => project.id === favoriteProjectId);

  return (
    <aside className="worktree-sidebar" aria-label="工作树项目">
      <div className="worktree-sidebar__title">
        <div>
          <span className="eyebrow">工作树</span>
          <h2>项目</h2>
        </div>
        <button className="button button--primary button--small" onClick={onCreate}>
          ＋ 新建
        </button>
      </div>
      <label className="field">
        <span>搜索项目</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="输入项目名称"
        />
      </label>
      {recent.length > 0 && !query && (
        <section>
          <h3>最近打开</h3>
          {recent.map((project) => (
            <button
              className="worktree-project-link"
              key={`recent-${project.id}`}
              onClick={() => onSelect(project.id)}
            >
              {project.name}
            </button>
          ))}
        </section>
      )}
      {favorites.length > 0 && (
        <section>
          <h3>收藏</h3>
          {favorites.map((project) => (
            <button className="worktree-project-link" key={`favorite-${project.id}`} onClick={() => onSelect(project.id)}>
              ★ {project.name}
            </button>
          ))}
        </section>
      )}
      <section className="worktree-projects">
        <h3>全部项目</h3>
        {loading && <span>正在读取…</span>}
        {!loading && visible.length === 0 && <span>没有匹配的项目</span>}
        {visible.map((project) => (
          <button
            key={project.id}
            className={`worktree-project-link ${project.id === selectedId ? "is-active" : ""}`}
            onClick={() => onSelect(project.id)}
          >
            <span
              className={`project-dot project-dot--${project.color}`}
              style={{ "--project-color": project.customColor } as CSSProperties}
            />
            <span>{project.name}<em>{project.projectType === "recurring" ? "周期" : "长期"}</em></span>
            <small>{project.currentProgress}%</small>
          </button>
        ))}
      </section>
      <button
        className="button button--ghost worktree-archive-link"
        onClick={() => setShowArchivedHint((value) => !value)}
      >
        归档项目
      </button>
      {showArchivedHint && <p className="rail-hint">归档项目可在设置中的数据管理恢复（恢复入口后续版本提供）。</p>}
    </aside>
  );
}
