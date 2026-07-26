import { AppError } from "../../shared/errors";
import { getDatabase } from "./client";

interface SettingRow {
  value: string;
}

export const settingsRepository = {
  async getBoolean(key: string, fallback: boolean): Promise<boolean> {
    try {
      const db = await getDatabase();
      const rows = await db.select<SettingRow[]>(
        "SELECT value FROM app_settings WHERE key = $1",
        [key]
      );
      if (!rows[0]) return fallback;
      return rows[0].value === "true";
    } catch (error) {
      throw new AppError("无法读取应用设置。", error);
    }
  },

  async setBoolean(key: string, value: boolean): Promise<void> {
    try {
      const db = await getDatabase();
      await db.execute(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value,
           updated_at = excluded.updated_at`,
        [key, String(value), new Date().toISOString()]
      );
    } catch (error) {
      throw new AppError("保存应用设置失败。", error);
    }
  }
};
