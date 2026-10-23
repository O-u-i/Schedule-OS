import { useEffect, useState } from "react";
import { projectService } from "../projects/projectService";
import type { Project } from "../projects/domain";
import { useI18n } from "../../shared/i18n";
import { toErrorMessage } from "../../shared/errors";

export function ArchivedProjectsPanel({ disabled = false }: { disabled?: boolean }) {
  const { t, locale } = useI18n();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const reload = async () => {
    setLoading(true);
    setError("");
    try { setProjects(await projectService.listArchived()); }
    catch (cause) { setError(toErrorMessage(cause)); }
    finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, []);

  const restore = async (project: Project) => {
    setBusyId(project.id);
    setError("");
    try {
      await projectService.restore(project.id);
      setProjects((current) => current.filter((item) => item.id !== project.id));
    } catch (cause) { setError(toErrorMessage(cause)); }
    finally { setBusyId(""); }
  };

  return <section className="settings-archive" aria-label={t("已归档项目")} aria-busy={loading || Boolean(busyId)}>
    <header><div><h2>{t("已归档项目")}</h2><p>{t("归档不会删除安排和历史。恢复后项目会重新出现在日历与文件夹中。")}</p></div><button className="button button--ghost" disabled={loading || disabled} onClick={() => void reload()}>{t(loading ? "正在读取…" : "重新读取")}</button></header>
    {error && <p className="state-card state-card--error" role="alert">{t(error)}</p>}
    {loading ? <p className="settings-archive__empty" role="status">{t("正在读取已归档项目…")}</p> : projects.length === 0 ? <p className="settings-archive__empty">{t("没有已归档项目")}</p> : <ul className="settings-archive__list">
      {projects.map((project) => <li key={project.id}>
        <div><strong>{project.name}</strong><small>{t("归档于 {date}", { date: new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(project.archivedAt ?? project.updatedAt)) })}</small></div>
        <button className="button button--soft" disabled={Boolean(busyId) || disabled} onClick={() => void restore(project)}>{busyId === project.id ? t("正在恢复…") : t("恢复项目")}</button>
      </li>)}
    </ul>}
  </section>;
}
