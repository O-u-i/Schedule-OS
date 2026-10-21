import { useI18n } from "../../../shared/i18n";
import { useState, type FormEvent } from "react";
import type { Project } from "../../projects/domain";
import { Modal } from "../../../shared/components/Modal";

interface ArrangeDateDialogProps {
  project: Project;
  initialDate: string;
  onClose: () => void;
  onChoose: (date: string) => void;
}

export function ArrangeDateDialog({
  project,
  initialDate,
  onClose,
  onChoose
}: ArrangeDateDialogProps) {
  const { t } = useI18n();
  const [date, setDate] = useState(initialDate);
  return (
    <Modal title={t("安排「{value0}」", { value0: String(project.name) })} onClose={onClose}>
      <form
        className="form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (date) onChoose(date);
        }}
      >
        <label className="field field--full">
          <span>{t("安排日期")}</span>
          <input autoFocus type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <footer className="form__actions">
          <button type="button" className="button button--ghost" onClick={onClose}>{t("取消")}</button>
          <button type="submit" className="button button--primary">{t("继续设置目标")}</button>
        </footer>
      </form>
    </Modal>
  );
}
