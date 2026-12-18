import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Lifecycle of a `useAsync` call:
 * - `idle`: before the first run starts (only on the very first render).
 * - `loading`: a run is in flight.
 * - `success`: the latest run resolved; `data` holds its result.
 * - `error`: the latest run rejected; `error` holds a message.
 */
export type AsyncStatus = "idle" | "loading" | "success" | "error";

/** Return value of {@link useAsync}. */
export interface AsyncState<T> {
  status: AsyncStatus;
  /**
   * Result of the last successful run, or `null` before any run succeeds.
   * It is kept while a later run is loading or after it fails, so a page can
   * keep showing stale data during a refresh. Check `status` to tell them apart.
   */
  data: T | null;
  /**
   * Message from the last failed run, or `null`. It is reset to `null` when a
   * new run starts. Non-`Error` rejections become a generic message.
   */
  error: string | null;
  /** Re-run the async function manually (e.g. on a retry button). */
  retry: () => void;
}

/**
 * Runs an async function and tracks its loading / success / error state.
 *
 * @param fn   Async function to execute. Receives an AbortSignal so it can
 *             cancel in-flight requests when the component unmounts or the
 *             dependency list changes.
 * @param deps Dependency array — same semantics as useEffect.
 *
 * Behaviour:
 * - Runs on mount and whenever `deps` change. The previous run's signal is
 *   aborted, and an aborted run never updates state, so a slow earlier
 *   response cannot overwrite a newer one.
 * - Rejections are caught and turned into `status: "error"`; the hook never
 *   throws. `retry()` starts a new run with the current `fn`.
 *
 * @example
 * const { status, data, error, retry } = useAsync(
 *   (signal) => fetchApiById(id, signal),
 *   [id],
 * );
 * if (status === "error") return <ErrorBanner message={error!} onRetry={retry} />;
 * if (!data) return <Spinner />;
 * return <ApiCard api={data} />;
 */
export function useAsync<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  deps: React.DependencyList,
): AsyncState<T> {
  const [status, setStatus] = useState<AsyncStatus>("idle");
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const retryCount = useRef(0);

  const run = useCallback(() => {
    const controller = new AbortController();
    setStatus("loading");
    setError(null);

    fn(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setStatus("success");
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          err instanceof Error ? err.message : "An unexpected error occurred. Please try again.";
        setError(message);
        setStatus("error");
      });

    return () => controller.abort();
  }, deps);

  useEffect(() => {
    return run();
  }, [run]);

  const retry = useCallback(() => {
    retryCount.current += 1;
    run();
  }, [run]);

  return { status, data, error, retry };
}
