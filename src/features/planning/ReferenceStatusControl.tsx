import { useI18n } from "../../shared/i18n";
import type { ReactNode } from "react";
import { GlideSelect } from "../../shared/components/GlideSelect";

export type ReferenceStatus = "unseen" | "referenced" | "completed";
export type ReferenceEntity = "goal" | "project" | "node";
export type RenderReferenceStatus = (entity: ReferenceEntity, id: string, name: string) => ReactNode;

export function ReferenceStatusControl({ name, value, onChange }: { name: string; value: ReferenceStatus; onChange: (value: ReferenceStatus) => void }) {
  const { t } = useI18n();
  return <GlideSelect className={`plan-review-select is-${value}`} ariaLabel={t("{name}审查状态", { name })} value={value} onChange={(event) => onChange(event.target.value as ReferenceStatus)} options={[{ value: "unseen", label: t("未审查") }, { value: "referenced", label: t("已审查") }, { value: "completed", label: t("已完成") }]} />;
}
