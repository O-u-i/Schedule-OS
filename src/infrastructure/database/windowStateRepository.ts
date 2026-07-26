import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";

export interface WindowState {
  label: string;
  x: number | null;
  y: number | null;
  width: number;
  height: number;
  alwaysOnTop: boolean;
}

interface WindowStateRow {
  label: string;
  x: number | null;
  y: number | null;
  width: number;
  height: number;
  always_on_top: number;
}

export const windowStateRepository = {
  async get(label: string): Promise<WindowState | null> {
    try {
      const db = await getDatabase();
      const rows = await db.select<WindowStateRow[]>(
        `SELECT label, x, y, width, height, always_on_top
         FROM window_states WHERE label = $1`,
        [label]
      );
      const row = rows[0];
      return row
        ? {
            label: row.label,
            x: row.x,
            y: row.y,
            width: Number(row.width),
            height: Number(row.height),
            alwaysOnTop: Boolean(row.always_on_top)
          }
        : null;
    } catch (error) {
      throw new AppError("无法读取窗口位置。", error);
    }
  },

  async save(state: WindowState): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `INSERT INTO window_states
           (label, x, y, width, height, always_on_top, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT(label) DO UPDATE SET
           x = excluded.x, y = excluded.y, width = excluded.width,
           height = excluded.height, always_on_top = excluded.always_on_top,
           updated_at = excluded.updated_at`,
        [
          state.label,
          state.x,
          state.y,
          state.width,
          state.height,
          state.alwaysOnTop ? 1 : 0,
          new Date().toISOString()
        ]
      );
    } catch (error) {
      throw new AppError("无法保存窗口位置。", error);
    }
  }
};
