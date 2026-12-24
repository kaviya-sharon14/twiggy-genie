import { NextResponse } from "next/server";
import { isDomainError } from "@/domain/errors";

export function errorResponse(err: unknown) {
  if (isDomainError(err)) {
    return NextResponse.json(err.toJSON(), { status: err.status });
  }
  const message = err instanceof Error ? err.message : "Unexpected server error";
  return NextResponse.json({ error: "INTERNAL_ERROR", message }, { status: 500 });
}

export async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}
