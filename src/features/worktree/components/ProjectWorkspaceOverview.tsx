import { useId, useMemo, useState, type CSSProperties } from "react";
import { useI18n } from "../../../shared/i18n";
import { GlideSelect } from "../../../shared/components/GlideSelect";
import type { Project } from "../../projects/domain";
import type { ProjectFolderCatalog } from "../types";
import { WorkspaceIcon } from "./WorkspaceIcon";

interface Props {
  projects: Project[];
  folders: ProjectFolderCatalog;
  loading: boolean;
  error?: string;
  onSelect: (id: string) => void;
  onSelectFolder: (id: string) => void;
  onCreate: () => void;
  onCreateFolder: () => void;
  onRetry?: () => void;
}

export function ProjectWorkspaceOverview({ projects, folders, loading, error, onSelect, onSelectFolder, onCreate, onCreateFolder, onRetry }: Props) {
  const { t } = useI18n();
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const folderById = useMemo(() => new Map(folders.folders.map((folder) => [folder.id, folder])), [folders.folders]);
  const membership = folders.projectFolderIds ?? {};
  const visible = projects.filter((project) => {
    const folder = folderById.get(membership[project.id]);
    return (status === "all" || project.status === status)
      && [project.name, project.description ?? "", folder?.name ?? ""].some((value) => value.toLowerCase().includes(query.trim().toLowerCase()));
  });
  const groups = [
    ...folders.folders.map((folder) => ({ id: folder.id, name: folder.name, projects: visible.filter((project) => membership[project.id] === folder.id) })),
    { id: "", name: t("未放入文件夹"), projects: visible.filter((project) => !folderById.has(membership[project.id])) }
  ].filter((group) => group.projects.length > 0);
  const filtered = Boolean(query.trim()) || status !== "all";
  const statusLabel = (value: Project["status"]) => t(value === "active" ? "进行中" : value === "paused" ? "已暂停" : "已完成");

  return (
    <section className="workspace-overview" aria-labelledby="project-workspace-heading" aria-busy={loading}>
      <header className="workspace-overview__header">
        <div>
          <h1 id="project-workspace-heading">{t("项目空间")}</h1>
          <p>{t("先选一个方向，再把下一步放到画布上。")}</p>
        </div>
        <div className="workspace-overview__actions">
          <button className="button button--soft" onClick={onCreateFolder}><WorkspaceIcon name="folder" />{t("新建文件夹")}</button>
          <button className="button button--primary" onClick={onCreate}><WorkspaceIcon name="plus" />{t("新建项目")}</button>
        </div>
      </header>
      {error && <div className="state-card state-card--error workspace-overview__error" role="alert"><span>{error}</span>{onRetry && <button className="button button--soft" onClick={onRetry}>{t("重新读取")}</button>}</div>}
      <div className="workspace-overview__toolbar">
        <div className="workspace-overview__search">
          <WorkspaceIcon name="search" />
          <label className="sr-only" htmlFor={searchId}>{t("搜索项目空间")}</label>
          <input id={searchId} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("搜索名称、说明或文件夹")} />
        </div>
        <label className="workspace-overview__filter"><span className="sr-only">{t("按状态筛选")}</span><GlideSelect value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">{t("全部状态")}</option><option value="active">{t("进行中")}</option><option value="paused">{t("已暂停")}</option><option value="completed">{t("已完成")}</option>
        </GlideSelect></label>
        <span className="workspace-overview__count" role="status">{t("{count} 个项目", { count: visible.length })}</span>
      </div>
      {loading && projects.length === 0 ? <div className="workspace-overview__empty" role="status">{t("正在读取项目…")}</div>
        : projects.length === 0 && !error ? <div className="workspace-overview__empty"><WorkspaceIcon name="grid" /><h2>{t("为想做的事留一个位置")}</h2><p>{t("创建项目后，可以拆分行动、连接步骤，也能在日历里安排。")}</p></div>
          : visible.length === 0 && filtered ? <div className="workspace-overview__empty"><h2>{t("没有找到匹配的项目")}</h2><p>{t("换一个关键词，或恢复全部状态。")}</p><button className="button button--soft" onClick={() => { setQuery(""); setStatus("all"); }}>{t("清除筛选")}</button></div>
            : <div className="workspace-overview__groups">{groups.map((group) => (
              <section className="workspace-project-group" key={group.id || "unclassified"}>
                <header className="workspace-project-group__header">
                  {group.id ? <button onClick={() => onSelectFolder(group.id)} aria-label={t("打开文件夹 {name}", { name: group.name })}><WorkspaceIcon name="folder" /><h2>{group.name}</h2><WorkspaceIcon name="arrow-up-right" /></button> : <h2>{group.name}</h2>}
                  <span>{t("{count} 项", { count: group.projects.length })}</span>
                </header>
                <div className="workspace-project-list">{group.projects.map((project) => (
                  <button className="workspace-project" key={project.id} onClick={() => onSelect(project.id)} aria-label={t("打开 {name}", { name: project.name })} style={{ "--project-color": project.customColor } as CSSProperties}>
                    <span className="workspace-project__marker" aria-hidden="true" />
                    <span className="workspace-project__copy"><strong>{project.name}</strong><span>{project.description || t("尚未添加项目说明")}</span><small>{t(project.recurrenceTrackingMode === "checkin" ? "周期打卡" : project.projectType === "recurring" ? "周期项目" : "长期项目")}</small></span>
                    <span className={`workspace-project__state is-${project.status}`}>{statusLabel(project.status)}</span>
                    <span className="workspace-project__progress"><span>{t("实际进度")} <strong>{project.currentProgress}%</strong></span><span className="workspace-project__track" role="progressbar" aria-label={t("{name} 的实际进度", { name: project.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={project.currentProgress}><i style={{ width: `${Math.max(0, Math.min(100, project.currentProgress))}%` }} /></span></span>
                    <span className="workspace-project__next">{project.nextScheduleDate ? <><span>{t("下次安排")}</span><time dateTime={project.nextScheduleDate}>{project.nextScheduleDate}</time></> : <span>{t("尚无下次安排")}</span>}</span>
                    <WorkspaceIcon name="arrow-up-right" />
                  </button>
                ))}</div>
              </section>
            ))}</div>}
    </section>
  );
}
