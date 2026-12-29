import "server-only";

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number = 500,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiErrorResponse(error: unknown) {
  const safeError = error instanceof ApiError
    ? error
    : new ApiError("INTERNAL_ERROR", "Đã xảy ra lỗi. Vui lòng thử lại.");

  return Response.json(
    { error: { code: safeError.code, message: safeError.message } },
    { status: safeError.status, headers: { "Cache-Control": "no-store" } },
  );
}
