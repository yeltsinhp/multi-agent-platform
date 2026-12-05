export type ServiceErrorCode =
  | "BAD_REQUEST"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INACTIVE";

export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export function toErrorResponse(error: unknown): Response {
  if (error instanceof ServiceError) {
    return Response.json(
      { error: error.message, code: error.code },
      { status: error.status },
    );
  }
  if (error instanceof Error && error.name === "ZodError") {
    return Response.json(
      { error: "Los datos enviados no son válidos", code: "BAD_REQUEST" },
      { status: 400 },
    );
  }
  return Response.json(
    { error: "No fue posible completar la operación", code: "INTERNAL_ERROR" },
    { status: 500 },
  );
}

export function isPrismaUniqueError(error: unknown): boolean {
  return typeof error === "object"
    && error !== null
    && "code" in error
    && error.code === "P2002";
}
