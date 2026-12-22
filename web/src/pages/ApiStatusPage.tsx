import React from "react";
import { useParams, Link } from "react-router-dom";
import { fetchApiById, type PublicApi } from "../api/apis.js";
import { useAsync } from "../hooks/useAsync.js";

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
          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
            <h1 className="mb-1 text-2xl font-bold text-gray-900 dark:text-gray-100">{api.name}</h1>

            {api.description && (
              <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">{api.description}</p>
            )}

            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
                  Health status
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

              <div className="text-sm text-gray-600 dark:text-gray-400">
                {api.healthy ? (
                  <p>No recent failures detected. The upstream API is responding normally.</p>
                ) : (
                  <p>
                    The upstream API is currently degraded. This API has had consecutive health
                    check failures and may not respond correctly.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
