import "server-only";

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number = 500,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiErrorResponse(error: unknown) {
  const safeError = error instanceof ApiError
    ? error
    : new ApiError("INTERNAL_ERROR", "Đã xảy ra lỗi. Vui lòng thử lại.");

  const headers = new Headers({ "Cache-Control": "no-store" });
  if (safeError.retryAfterSeconds && Number.isFinite(safeError.retryAfterSeconds)) {
    headers.set("Retry-After", String(Math.max(1, Math.ceil(safeError.retryAfterSeconds))));
  }

  return Response.json(
    { error: { code: safeError.code, message: safeError.message } },
    { status: safeError.status, headers },
  );
}
