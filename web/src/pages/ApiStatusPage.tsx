import React from "react";
import { useParams, Link } from "react-router-dom";
import { fetchApiById, type PublicApi } from "../api/apis.js";
import { useAsync } from "../hooks/useAsync.js";

function formatDateTime(iso: string | null): string {
  if (!iso) return "Never";
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

/** Simple display estimate: healthy with no failures → ~100%; otherwise degraded. */
function uptimeLabel(api: PublicApi): string {
  if (api.healthFailures === 0) return "~100%";
  if (!api.healthy) return "Degraded";
  return "~100%";
}

function LastIncidentSection({ api }: { api: PublicApi }) {
  if (!api.healthy) {
    return (
      <div className="rounded-lg bg-red-50 px-4 py-3 dark:bg-red-900/20">
        <p className="text-sm font-medium text-red-700 dark:text-red-300">Currently degraded</p>
        <p className="mt-0.5 text-xs text-red-600 dark:text-red-400">
          Last checked: {formatDateTime(api.lastHealthCheckAt)}
        </p>
      </div>
    );
  }
  if (api.healthFailures > 0) {
    return (
      <div className="rounded-lg bg-yellow-50 px-4 py-3 dark:bg-yellow-900/20">
        <p className="text-sm font-medium text-yellow-700 dark:text-yellow-300">Recovered</p>
        <p className="mt-0.5 text-xs text-yellow-600 dark:text-yellow-400">
          Last checked: {formatDateTime(api.lastHealthCheckAt)}
        </p>
      </div>
    );
  }
  return (
    <div className="rounded-lg bg-gray-50 px-4 py-3 dark:bg-gray-700/40">
      <p className="text-sm text-gray-600 dark:text-gray-400">No incidents recorded</p>
    </div>
  );
}

export function ApiStatusPage() {
  const { apiId } = useParams<{ apiId: string }>();

  const {
    status,
    data: api,
    error,
  } = useAsync<PublicApi>((signal) => fetchApiById(apiId ?? "", signal), [apiId]);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-8">
        <Link
          to="/"
          className="mb-6 inline-block text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
        >
          ← Back to catalog
        </Link>

        {(status === "loading" || status === "idle") && !api && (
          <div aria-busy="true" aria-label="Loading API status" className="space-y-4">
            <div className="h-8 w-64 animate-pulse rounded bg-gray-200 dark:bg-gray-800" />
            <div className="h-4 w-full animate-pulse rounded bg-gray-200 dark:bg-gray-800" />
          </div>
        )}

        {status === "error" && (
          <div className="rounded-xl border border-dashed border-gray-300 p-12 text-center dark:border-gray-700">
            <h2 className="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">
              API not found
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {error ?? "This API does not exist or is no longer listed."}
            </p>
          </div>
        )}

        {api && (
          <div className="space-y-6">
            <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {api.name}
                  </h1>
                  {api.description && (
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      {api.description}
                    </p>
                  )}
                </div>
                <Link
                  to={`/apis/${api.id}`}
                  className="shrink-0 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  View API →
                </Link>
              </div>

              {/* Current status */}
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
                  Current status
                </span>
                {api.healthy ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                    <span
                      aria-hidden="true"
                      className="inline-block h-2 w-2 rounded-full bg-emerald-500"
                    />
                    Healthy
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-sm font-medium text-red-700 dark:bg-red-900/30 dark:text-red-300">
                    <span
                      aria-hidden="true"
                      className="inline-block h-2 w-2 rounded-full bg-red-500"
                    />
                    Unhealthy
                  </span>
                )}
              </div>
            </div>

            {/* Uptime estimates */}
            <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
              <h2 className="mb-4 text-base font-semibold text-gray-900 dark:text-gray-100">
                Uptime
              </h2>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    7-day
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {uptimeLabel(api)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    30-day
                  </p>
                  <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100">
                    {uptimeLabel(api)}
                  </p>
                </div>
              </div>
              <p className="mt-3 text-xs text-gray-400 dark:text-gray-500">
                Based on health check results.{" "}
                {api.healthFailures > 0
                  ? `${api.healthFailures} failure${api.healthFailures === 1 ? "" : "s"} recorded.`
                  : "No failures recorded."}
              </p>
            </div>

            {/* Last health check */}
            <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
              <h2 className="mb-3 text-base font-semibold text-gray-900 dark:text-gray-100">
                Last health check
              </h2>
              <p className="text-sm text-gray-700 dark:text-gray-300">
                {formatDateTime(api.lastHealthCheckAt)}
              </p>
            </div>

            {/* Last incident */}
            <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
              <h2 className="mb-3 text-base font-semibold text-gray-900 dark:text-gray-100">
                Last incident
              </h2>
              <LastIncidentSection api={api} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
