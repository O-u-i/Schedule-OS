import { useI18n } from "../../shared/i18n";
import { useEffect, useState } from "react";
import { projectService, type ProgressHistoryEntry } from "./projectService";
import { Modal } from "../../shared/components/Modal";
import { formatChineseDate, formatDateTime } from "../../shared/dates";
import { toErrorMessage } from "../../shared/errors";
import type { Project } from "./domain";

export function ProjectHistory({
  project,
  onClose
}: {
  project: Project;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [entries, setEntries] = useState<ProgressHistoryEntry[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setEntries([]);
    setError("");
    void projectService.listHistory(project.id)
      .then(history => { if (active) setEntries(history); })
      .catch(cause => { if (active) setError(toErrorMessage(cause)); });
    return () => { active = false; };
  }, [project.id]);

  return (
    <Modal title={t("{value0} · 进度历史", { value0: String(project.name) })} onClose={onClose}>
      <div className="history-list">
        {error && <div className="form-error">{t(error)}</div>}
        {!error && entries.length === 0 && (
          <div className="empty-card">
            <strong>{t("还没有实际进度记录")}</strong>
            <span>{t("在安排当天提交实际进度后，记录会出现在这里。")}</span>
          </div>
        )}
        {entries.map((entry) => (
          <article key={entry.id} className="history-entry">
            <span>{formatChineseDate(entry.scheduledDate, true, locale)}</span>
            <strong>{entry.progress}%</strong>
            <small>{t("提交于 ")}{formatDateTime(entry.recordedAt, locale)}</small>
          </article>
        ))}
      </div>
    </Modal>
  );
}
