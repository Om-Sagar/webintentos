import { ApiError } from '../errors'

/** One initial attempt plus exactly one automatic retry. */
export const MAX_ATTEMPTS = 2
const RETRY_DELAY_MS = 120

export interface AttemptFailure {
  code: string
  message: string
}

export type RetryOutcome<T> =
  | { ok: true; value: T; attempts: number; recovered: boolean; firstError: AttemptFailure | null }
  | { ok: false; error: unknown; attempts: number; recovered: false; firstError: AttemptFailure | null }

/**
 * A failure is transient when the action itself marked it retryable and it came
 * from upstream (5xx-class) rather than from the request or the permission matrix.
 * That keeps the retry away from failures a retry cannot fix.
 */
export function isTransient(error: unknown): error is ApiError {
  return error instanceof ApiError && error.retryable && error.status >= 500
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs the task, retrying it at most once when the first attempt fails for a
 * transient reason. Never turns a failure into a success: if the retry also
 * fails, the original error is returned for the caller to report honestly.
 */
export async function withOneRetry<T>(task: () => Promise<T>): Promise<RetryOutcome<T>> {
  let firstError: AttemptFailure | null = null

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const value = await task()
      return { ok: true, value, attempts: attempt, recovered: attempt > 1, firstError }
    } catch (error) {
      if (!isTransient(error)) {
        return { ok: false, error, attempts: attempt, recovered: false, firstError }
      }
      if (attempt === MAX_ATTEMPTS) {
        return { ok: false, error, attempts: attempt, recovered: false, firstError }
      }
      firstError = { code: error.code, message: error.message }
      await delay(RETRY_DELAY_MS)
    }
  }

  return { ok: false, error: new Error('Retry loop ended unexpectedly.'), attempts: MAX_ATTEMPTS, recovered: false, firstError }
}
