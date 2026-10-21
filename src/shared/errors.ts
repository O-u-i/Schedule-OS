export class AppError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function toErrorMessage(error: unknown): string {
  if (error instanceof AppError || error instanceof Error) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  return "发生了未知错误，请重试。";
}
