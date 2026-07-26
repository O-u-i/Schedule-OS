import { useEffect, useState } from "react";
import {
  progressHistoryRepository,
  type ProgressHistoryEntry
} from "../../infrastructure/database/progressHistoryRepository";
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
  const [entries, setEntries] = useState<ProgressHistoryEntry[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    progressHistoryRepository
      .listForProject(project.id)
      .then(setEntries)
      .catch((cause) => setError(toErrorMessage(cause)));
  }, [project.id]);

  return (
    <Modal title={`${project.name} · 进度历史`} onClose={onClose}>
      <div className="history-list">
        {error && <div className="form-error">{error}</div>}
        {!error && entries.length === 0 && (
          <div className="empty-card">
            <strong>还没有实际进度记录</strong>
            <span>在安排当天提交实际进度后，记录会出现在这里。</span>
          </div>
        )}
        {entries.map((entry) => (
          <article key={entry.id} className="history-entry">
            <span>{formatChineseDate(entry.scheduledDate, true)}</span>
            <strong>{entry.progress}%</strong>
            <small>提交于 {formatDateTime(entry.recordedAt)}</small>
          </article>
        ))}
      </div>
    </Modal>
  );
}
