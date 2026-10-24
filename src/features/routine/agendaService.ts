import { parseLocalDate, todayKey } from "../../shared/dates";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";
import { agendaRepository } from "./agendaRepository";

export interface RoutineEvent { id: string; title: string; scheduledDate: string | null; startMinute: number | null; endMinute: number | null; durationMinutes?: number | null; status: "pending" | "scheduled" | "cancelled"; updatedAt: string }
export interface EventTime { date: string; startMinute: number | null; endMinute: number | null; durationMinutes?: number | null }
const CALENDAR_DEFAULT_START = 9 * 60;
export class AgendaSavedError extends Error {
  constructor() { super("临时日程已保存，但跨窗口通知失败；请重新读取，勿重复添加。"); this.name = "AgendaSavedError"; }
}
async function notifySaved(): Promise<void> {
  try { await publishDataChanged("schedule"); } catch { throw new AgendaSavedError(); }
}
function title(value: string): string { const result = value.trim(); if (!result || result.length > 500) throw new Error("请输入临时事项名称。"); return result; }
function validateTime(input: EventTime): EventTime {
  parseLocalDate(input.date);
  if (input.startMinute !== null && (!Number.isInteger(input.startMinute) || input.startMinute < 0 || input.startMinute >= 1440)) throw new Error("请输入有效的开始时间。");
  if (input.durationMinutes != null && (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 30 || input.durationMinutes > 1440 || input.durationMinutes % 30 !== 0)) throw new Error("时长须按半小时递增。");
  const endMinute = input.startMinute !== null && input.durationMinutes != null ? input.startMinute + input.durationMinutes : input.endMinute;
  if (endMinute !== null && (input.startMinute === null || !Number.isInteger(endMinute) || endMinute <= input.startMinute || endMinute > 1440)) throw new Error("结束时间须晚于开始时间。");
  return { ...input, endMinute };
}
function stamp(previous?: string): string { return new Date(Math.max(Date.now(), (Date.parse(previous ?? "") || 0) + 1)).toISOString(); }
async function changed(rows: number): Promise<void> { if (rows !== 1) throw new Error("事项已变更，请刷新后重试。"); await notifySaved(); }
export const agendaService = {
  listPending: agendaRepository.listPending,
  async listRange(start: string, end: string) { parseLocalDate(start); parseLocalDate(end); return agendaRepository.listRange(start, end); },
  async createPending(value: string): Promise<string> {
    const name = title(value); const id = crypto.randomUUID();
    await agendaRepository.create(id, name, null, null, null, stamp()); await notifySaved(); return id;
  },
  async createScheduled(input: EventTime & { title: string }): Promise<string> {
    const name = title(input.title); const time = validateTime(input); const id = crypto.randomUUID();
    await agendaRepository.create(id, name, time.date, time.startMinute, time.endMinute, stamp(), time.durationMinutes ?? null); await notifySaved(); return id;
  },
  async schedule(id: string, input: EventTime & { expectedUpdatedAt: string }) {
    const time = validateTime(input);
    await changed(await agendaRepository.schedule(id, time.date, time.startMinute, time.endMinute, stamp(input.expectedUpdatedAt), input.expectedUpdatedAt, time.durationMinutes ?? null));
  },
  async placeOnCalendarDate(item: RoutineEvent, date: string) {
    if (item.status === "pending") {
      await agendaService.schedule(item.id, { date, startMinute: CALENDAR_DEFAULT_START, endMinute: null, expectedUpdatedAt: item.updatedAt });
      return;
    }
    if (item.status !== "scheduled") throw new Error("临时事项已变化，请刷新后重试。");
    await agendaService.updateScheduled(item.id, {
      title: item.title,
      date,
      startMinute: item.startMinute,
      endMinute: item.endMinute,
      durationMinutes: item.durationMinutes,
      expectedUpdatedAt: item.updatedAt
    });
  },
  async updateScheduled(id: string, input: EventTime & { title: string; expectedUpdatedAt: string }) {
    const name = title(input.title); const time = validateTime(input);
    await changed(await agendaRepository.update(id, name, time.date, time.startMinute, time.endMinute, stamp(input.expectedUpdatedAt), input.expectedUpdatedAt, time.durationMinutes ?? null));
  },
  async cancel(id: string, expectedUpdatedAt: string) { await changed(await agendaRepository.cancel(id, stamp(expectedUpdatedAt), expectedUpdatedAt)); },
  async checkIn(date: string) {
    parseLocalDate(date); if (date !== todayKey()) throw new Error("只可完成今天的作息打卡。");
    await agendaRepository.checkIn(date, stamp()); await notifySaved();
  },
  getCheckin: agendaRepository.getCheckin
};
