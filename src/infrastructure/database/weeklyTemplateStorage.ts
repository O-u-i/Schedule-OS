import { getDatabase } from "./client";

const KEY = "scheduleos.weekly-reference";
const LEGACY_KEY = `${KEY}.v1`;
const BLOCKS_KEY = `${KEY}.v2`;

export function readLegacyTemplateStorage() {
  return {
    legacy: localStorage.getItem(LEGACY_KEY),
    blocks: localStorage.getItem(BLOCKS_KEY)
  };
}

export function saveLocalTemplateBlocks(value: string, previous: string | null): boolean {
  if (localStorage.getItem(BLOCKS_KEY) !== previous) return false;
  localStorage.setItem(BLOCKS_KEY, value);
  return true;
}

export async function loadWeeklyTemplateRecord(): Promise<string> {
  const db = await getDatabase();
  const read = () => db.select<{ value: string }[]>("SELECT value FROM app_settings WHERE key = $1", [KEY]);
  const [existing] = await read();
  if (existing) return existing.value;

  await db.execute(
    "INSERT INTO app_settings(key,value,updated_at) VALUES ($1,$2,$3) ON CONFLICT(key) DO NOTHING",
    [KEY, JSON.stringify(readLegacyTemplateStorage()), new Date().toISOString()]
  );
  const [migrated] = await read();
  if (!migrated) throw new Error("无法读取每周参考模板。");
  return migrated.value;
}

export async function updateWeeklyTemplateRecord(value: string, previous: string): Promise<boolean> {
  const db = await getDatabase();
  const result = await db.execute(
    "UPDATE app_settings SET value = $1, updated_at = $2 WHERE key = $3 AND value = $4",
    [value, new Date().toISOString(), KEY, previous]
  );
  return result.rowsAffected === 1;
}
