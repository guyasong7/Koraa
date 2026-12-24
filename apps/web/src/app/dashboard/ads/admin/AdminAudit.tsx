"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  File01Icon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { adsApi } from "@/lib/adsApi";
import { apiErrorMessage } from "@/lib/apiErrors";
import {
  EmptyState,
  InlineAlert,
  LoadingBlock,
  Pagination,
  Panel,
  SpinIcon,
  formatDateTime,
} from "../AdsUi";
import {
  AUDIT_ENTITY_TYPES,
  useDebouncedValue,
} from "../helpers";

const PAGE_SIZE = 10;

function hasMetadata(value: Record<string, unknown> | null | undefined): boolean {
  return Boolean(value && Object.keys(value).length > 0);
}

export default function AdminAudit() {
  const [actionInput, setActionInput] = useState("");
  const action = useDebouncedValue(actionInput.trim(), 350);
  const [entityType, setEntityType] = useState("");
  const [entityIdInput, setEntityIdInput] = useState("");
  const entityId = useDebouncedValue(entityIdInput.trim(), 350);
  const [page, setPage] = useState(1);

  const auditQuery = useQuery({
    queryKey: ["ads-admin", "audit-logs", { action, entity_type: entityType, entity_id: entityId, page }],
    queryFn: () =>
      adsApi.admin
        .auditLogs({
          action: action || undefined,
          entity_type: entityType || undefined,
          entity_id: entityId || undefined,
          page,
          page_size: PAGE_SIZE,
        })
        .then((r) => r.data),
  });

  const logs = auditQuery.data?.results ?? [];
  const count = auditQuery.data?.count ?? 0;
  const hasFilters = Boolean(action || entityType || entityId);

  function clearFilters() {
    setActionInput("");
    setEntityType("");
    setEntityIdInput("");
    setPage(1);
  }

  return (
    <div className="ads-stack">
      <div className="ads-section-head">
        <div>
          <h2>Audit logs</h2>
          <p>
            Operator and system actions on ad requests, campaigns, Meta configuration,
            wallets, top-ups and refunds. Entries are append-only and never include Meta
            tokens or secrets.
          </p>
        </div>
        <div className="ads-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void auditQuery.refetch()}
            disabled={auditQuery.isFetching}
          >
            {auditQuery.isFetching ? (
              <SpinIcon />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} size={14} />
            )}
            Refresh
          </button>
        </div>
      </div>

      <Panel>
        <div className="ads-toolbar">
          <label className="ads-field">
            <span className="ads-label">Action</span>
            <input
              type="search"
              className="ads-input"
              placeholder="e.g. campaign.paused, wallet.refunded"
              value={actionInput}
              onChange={(event) => {
                setActionInput(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="ads-field ads-field--narrow">
            <span className="ads-label">Entity type</span>
            <select
              className="ads-select"
              value={entityType}
              onChange={(event) => {
                setEntityType(event.target.value);
                setPage(1);
              }}
            >
              {AUDIT_ENTITY_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="ads-field">
            <span className="ads-label">Entity ID</span>
            <input
              type="search"
              className="ads-input"
              placeholder="Request, campaign, refund or config ID"
              value={entityIdInput}
              onChange={(event) => {
                setEntityIdInput(event.target.value);
                setPage(1);
              }}
            />
          </label>
          {hasFilters && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}
        </div>

        {auditQuery.isLoading && !auditQuery.data ? (
          <LoadingBlock label="Loading audit logs…" />
        ) : auditQuery.isError && !auditQuery.data ? (
          <InlineAlert
            tone="danger"
            action={
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void auditQuery.refetch()}
              >
                Try again
              </button>
            }
          >
            {apiErrorMessage(auditQuery.error, "Could not load audit logs.")}
          </InlineAlert>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={File01Icon}
            title={hasFilters ? "No audit entries match these filters" : "No audit entries yet"}
            description={
              hasFilters
                ? "Try a different action, entity type or entity ID."
                : "Actions taken on ad requests, campaigns, Meta configuration, wallets and refunds will be recorded here."
            }
          />
        ) : (
          <>
            <div className="ads-table-wrap">
              <table className="ads-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Summary</th>
                    <th>Metadata</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td>{formatDateTime(log.created_at)}</td>
                      <td>
                        {log.actor_email ? (
                          <strong>{log.actor_email}</strong>
                        ) : (
                          <span className="ads-hint">System</span>
                        )}
                      </td>
                      <td>
                        <span className="ads-code">{log.action}</span>
                      </td>
                      <td>
                        <strong>{log.entity_type.replace(/_/g, " ")}</strong>
                        <span
                          className="ads-hint"
                          style={{
                            display: "block",
                            maxWidth: 240,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {log.entity_id || "—"}
                        </span>
                      </td>
                      <td style={{ minWidth: 200 }}>{log.summary || "—"}</td>
                      <td>
                        {hasMetadata(log.metadata) ? (
                          <details>
                            <summary className="ads-hint" style={{ cursor: "pointer" }}>
                              View metadata
                            </summary>
                            <pre
                              className="ads-code"
                              style={{
                                margin: "6px 0 0",
                                maxWidth: 340,
                                whiteSpace: "pre-wrap",
                                overflowWrap: "anywhere",
                                fontSize: 11.5,
                              }}
                            >
                              {JSON.stringify(log.metadata, null, 2)}
                            </pre>
                          </details>
                        ) : (
                          <span className="ads-hint">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              count={count}
              pageSize={PAGE_SIZE}
              onPage={setPage}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
