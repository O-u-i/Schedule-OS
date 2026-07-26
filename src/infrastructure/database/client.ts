import Database from "@tauri-apps/plugin-sql";
import { AppError } from "../../shared/errors";

export const DATABASE_URL = "sqlite:personal-schedule-os.sqlite3";
export const RESTORE_DATABASE_URL = "sqlite:restore-staging.sqlite3";
export const SUPPORTED_SCHEMA_VERSION = 1;

let database: Database | null = null;

export async function getDatabase(): Promise<Database> {
  if (!database) {
    try {
      database = await Database.load(DATABASE_URL);
      await database.execute("PRAGMA foreign_keys = ON");
    } catch (error) {
      database = null;
      throw new AppError("无法打开本地数据库。", error);
    }
  }
  return database;
}

export async function closeDatabase(): Promise<void> {
  if (database) {
    await database.close();
    database = null;
  }
}

