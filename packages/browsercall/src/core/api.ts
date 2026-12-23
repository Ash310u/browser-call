import type { ApiErrorCode } from "../types";

export class ApiError extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code);
  }
}

export async function post<T = object>(endpoint: string, action: string, body: object): Promise<T> {
  const response = await fetch(`${endpoint}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!response) throw new ApiError("network");
  const result = await response.json().catch(() => null);
  // No JSON means the route is missing, or something else answered.
  if (!result) throw new ApiError(response.status === 404 ? "not-configured" : "network");
  if (!response.ok) throw new ApiError(result.error ?? "network");
  return result as T;
}

export type CallRequest = {
  name?: string;
  email?: string;
  reason?: string;
  turnstileToken?: string;
  /** The hidden bot trap. Real visitors leave it empty. */
  website?: string;
};

/** Asks the site owner for a call. Rejects with an error that has a `code`. */
export async function requestCall(endpoint: string, request: CallRequest): Promise<void> {
  await post(endpoint, "request", request);
}

export const errorCode = (error: unknown): ApiErrorCode =>
  error instanceof ApiError ? error.code : "network";
