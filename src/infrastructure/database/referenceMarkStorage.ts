export type ReviewState = "unseen" | "reviewed" | "revisit";
export type Mark = { review: ReviewState; rating: number };
export type Marks = Record<string, Mark>;

const PREFIX = "scheduleos.reference-marks.v1.";
const validSource = (id: string) => /^[a-f0-9]{64}$/.test(id);
export const isReferenceMarksKey = (key: string) =>
  key.startsWith(PREFIX) && validSource(key.slice(PREFIX.length));

// Reference IDs follow reference.rs::valid_id. Only the two UI fields travel in a backup.
export function parseMarks(data: unknown, strict = false): Marks {
  const marks: Marks = {};
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    if (strict) throw new Error("参考审阅标记无效。");
    return marks;
  }
  for (const [key, value] of Object.entries(data)) {
    const { review, rating } = (value ?? {}) as Partial<Mark>;
    if (/^(theme|project|stage):[A-Za-z0-9_-]{1,80}$/.test(key) &&
        (review === "unseen" || review === "reviewed" || review === "revisit") &&
        typeof rating === "number" && Number.isInteger(rating) && rating >= 0 && rating <= 5) {
      marks[key] = { review, rating };
    } else if (strict) throw new Error("参考审阅标记无效。");
  }
  return marks;
}

export function readMarks(sourceId: string | null): Marks {
  if (!sourceId || !validSource(sourceId)) return {};
  try { return parseMarks(JSON.parse(localStorage.getItem(PREFIX + sourceId) ?? "{}")); }
  catch { return {}; }
}

export function saveMarks(sourceId: string, marks: Marks) {
  if (!validSource(sourceId)) throw new Error("参考快照标识无效。");
  localStorage.setItem(PREFIX + sourceId, JSON.stringify(marks));
}
