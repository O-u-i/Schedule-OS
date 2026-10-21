import { DEFAULT_REFERENCE_TEMPLATE, type ReferenceTemplate } from "./weeklyReferenceDomain";

const KEY = "scheduleos.weekly-reference.v1";
function valid(value: unknown): value is ReferenceTemplate {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fields = value as Record<string, unknown>;
  return Object.keys(DEFAULT_REFERENCE_TEMPLATE).every(key => Number.isInteger(fields[key]) && Number(fields[key]) >= 0 && Number(fields[key]) < 1440) && Number(fields.wake) < Number(fields.bedtime);
}
// Local view preference only: no plan service, calendar generation, SQL or check-in writes.
export const weeklyReferenceService = {
  read(): { template: ReferenceTemplate; warning: string } {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw == null) return { template: { ...DEFAULT_REFERENCE_TEMPLATE }, warning: "" };
      const saved: unknown = JSON.parse(raw);
      if (!valid(saved)) throw new Error();
      return { template: saved, warning: "" };
    } catch { return { template: { ...DEFAULT_REFERENCE_TEMPLATE }, warning: "无法读取本机参考模板，暂用示例；原内容未被覆盖。" }; }
  },
  save(template: ReferenceTemplate): void {
    if (!valid(template)) throw new Error("请填写有效的参考时间。");
    try { localStorage.setItem(KEY, JSON.stringify(template)); }
    catch { throw new Error("参考模板未能保存；请保留当前页面后重试。"); }
  }
};
