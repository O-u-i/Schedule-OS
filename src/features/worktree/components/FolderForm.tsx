import { useI18n } from "../../../shared/i18n";
import { useState, type FormEvent } from "react";
import { Modal } from "../../../shared/components/Modal";
import { toErrorMessage } from "../../../shared/errors";
import type { ProjectFolder } from "../types";
import { folderService } from "../folderService";

interface Props {
  folder?: ProjectFolder;
  onClose: () => void;
  onSaved: (folderId: string) => Promise<void> | void;
}

export function FolderForm({ folder, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState(folder?.name ?? "");
  const [description, setDescription] = useState(folder?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const id = folder?.id ?? await folderService.create(name, description);
      if (folder) await folderService.update(folder.id, name, description);
      await onSaved(id);
      onClose();
    } catch (cause) {
      setError(toErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={folder ? t("编辑文件夹") : t("创建项目文件夹")} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field field--full">
          <span>{t("文件夹名称 *")}</span>
          <input autoFocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field field--full">
          <span>{t("说明")}</span>
          <textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        {error && <div className="form-error" role="alert">{t(error)}</div>}
        <footer className="form__actions">
          <button type="button" className="button button--ghost" onClick={onClose}>{t("取消")}</button>
          <button type="submit" className="button button--primary" disabled={saving}>
            {saving ? t("正在保存…") : t("保存文件夹")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
