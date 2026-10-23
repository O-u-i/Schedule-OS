import { parseLocalDate, todayKey } from "../../shared/dates";
import { publishDataChanged } from "../../infrastructure/events/dataChangeBus";
import { agendaRepository } from "./agendaRepository";

export interface RoutineEvent { id: string; title: string; scheduledDate: string | null; startMinute: number | null; endMinute: number | null; status: "pending" | "scheduled" | "cancelled"; updatedAt: string }
export interface EventTime { date: string; startMinute: number; endMinute: number | null }
const CALENDAR_DEFAULT_START = 9 * 60;
function title(value: string): string { const result = value.trim(); if (!result || result.length > 500) throw new Error("请输入临时事项名称。"); return result; }
function validateTime(input: EventTime): void {
  parseLocalDate(input.date);
  if (!Number.isInteger(input.startMinute) || input.startMinute < 0 || input.startMinute >= 1440) throw new Error("请输入有效的开始时间。");
  if (input.endMinute !== null && (!Number.isInteger(input.endMinute) || input.endMinute <= input.startMinute || input.endMinute > 1440)) throw new Error("结束时间须晚于开始时间。");
}
function stamp(previous?: string): string { return new Date(Math.max(Date.now(), (Date.parse(previous ?? "") || 0) + 1)).toISOString(); }
async function changed(rows: number): Promise<void> { if (rows !== 1) throw new Error("事项已变更，请刷新后重试。"); await publishDataChanged("schedule"); }
export const agendaService = {
  listPending: agendaRepository.listPending,
  async listRange(start: string, end: string) { parseLocalDate(start); parseLocalDate(end); return agendaRepository.listRange(start, end); },
  async createPending(value: string): Promise<string> {
    const name = title(value); const id = crypto.randomUUID();
    await agendaRepository.create(id, name, null, null, null, stamp()); await publishDataChanged("schedule"); return id;
  },
  async createScheduled(input: EventTime & { title: string }): Promise<string> {
    const name = title(input.title); validateTime(input); const id = crypto.randomUUID();
    await agendaRepository.create(id, name, input.date, input.startMinute, input.endMinute, stamp()); await publishDataChanged("schedule"); return id;
  },
  async schedule(id: string, input: EventTime & { expectedUpdatedAt: string }) {
    validateTime(input);
    await changed(await agendaRepository.schedule(id, input.date, input.startMinute, input.endMinute, stamp(input.expectedUpdatedAt), input.expectedUpdatedAt));
  },
  async placeOnCalendarDate(item: RoutineEvent, date: string) {
    if (item.status === "pending") {
      await agendaService.schedule(item.id, { date, startMinute: CALENDAR_DEFAULT_START, endMinute: null, expectedUpdatedAt: item.updatedAt });
      return;
    }
    if (item.status !== "scheduled" || item.startMinute === null) throw new Error("临时事项已变化，请刷新后重试。");
    const duration = item.endMinute === null ? null : item.endMinute - item.startMinute;
    await agendaService.updateScheduled(item.id, {
      title: item.title,
      date,
      startMinute: item.startMinute,
      endMinute: duration === null ? null : item.startMinute + duration,
      expectedUpdatedAt: item.updatedAt
    });
  },
  async updateScheduled(id: string, input: EventTime & { title: string; expectedUpdatedAt: string }) {
    const name = title(input.title); validateTime(input);
    await changed(await agendaRepository.update(id, name, input.date, input.startMinute, input.endMinute, stamp(input.expectedUpdatedAt), input.expectedUpdatedAt));
  },
  async cancel(id: string, expectedUpdatedAt: string) { await changed(await agendaRepository.cancel(id, stamp(expectedUpdatedAt), expectedUpdatedAt)); },
  async checkIn(date: string) {
    parseLocalDate(date); if (date !== todayKey()) throw new Error("只可完成今天的作息打卡。");
    await agendaRepository.checkIn(date, stamp()); await publishDataChanged("schedule");
  },
  getCheckin: agendaRepository.getCheckin
};
