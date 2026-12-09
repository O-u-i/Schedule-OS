import Database from "@tauri-apps/plugin-sql";

export const DATABASE_URL = "sqlite:personal-schedule-os.sqlite3";

// Tauri preloads and migrates this pool. Restore swaps it under the native SQL lock.
export async function getDatabase(): Promise<Database> {
  return Database.get(DATABASE_URL);
}
