"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowLeft02Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Delete02Icon,
  Edit02Icon,
  GlobalIcon,
  Loading03Icon,
  PlusSignIcon,
  Refresh01Icon,
  Shield02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import {
  domainApi,
  type DomainActivity,
  type DomainContact,
  type DomainContactPayload,
  type DomainDnsRecordCreate,
  type DomainDnsState,
  type DomainDnssecState,
  type DomainOrder,
  type DomainPayResult,
  type RegisteredDomain,
  type Store,
} from "@/lib/api";
import { toast } from "@/lib/toast";
import ContactForm from "./ContactForm";
import OrderPayControl from "./OrderPayControl";
import {
  apiError,
  domainStatusMeta,
  fmtDate,
  fmtDateTime,
  fmtXaf,
  parseNameservers,
} from "./utils";

type DetailTab =
  | "overview"
  | "renew"
  | "nameservers"
  | "dns"
  | "dnssec"
  | "contact"
  | "activity";

const DETAIL_TABS: Array<{ id: DetailTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "renew", label: "Renew" },
  { id: "nameservers", label: "Nameservers" },
  { id: "dns", label: "DNS records" },
  { id: "dnssec", label: "DNSSEC" },
  { id: "contact", label: "Contact" },
  { id: "activity", label: "Activity" },
];

function Panel({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        padding: 20,
        borderRadius: 14,
        border: "1px solid var(--border)",
        background: "var(--surface-900)",
        display: "flex",
        flexDirection: "column",
        gap: 16,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function InlineError({ message }: { message: string }) {
  return (
    <div
      role="alert"
      style={{
        padding: "12px 14px",
        borderRadius: 10,
        border: "1px solid color-mix(in srgb, var(--danger) 40%, var(--border))",
        background: "color-mix(in srgb, var(--danger) 8%, var(--surface-900))",
        display: "flex",
        gap: 10,
        alignItems: "flex-start",
        fontSize: 14,
        lineHeight: 1.5,
      }}
    >
      <HugeiconsIcon
        icon={AlertCircleIcon}
        size={17}
        style={{ flexShrink: 0, marginTop: 2 }}
      />
      <span>{message}</span>
    </div>
  );
}

function DnsPanel({
  domain,
  onActivated,
}: {
  domain: RegisteredDomain;
  onActivated: (zoneId: string) => void;
}) {
  const [state, setState] = useState<DomainDnsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [recordType, setRecordType] = useState("A");
  const [host, setHost] = useState("@");
  const [value, setValue] = useState("");
  const [ttl, setTtl] = useState("14400");
  const [priority, setPriority] = useState("");
  const [weight, setWeight] = useState("");
  const [port, setPort] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await domainApi.dns(domain.id);
      setState(data);
    } catch (err) {
      setError(apiError(err, "Could not load DNS records."));
    } finally {
      setLoading(false);
    }
  }, [domain.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const activate = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await domainApi.activateDns(domain.id);
      onActivated(data.zone_id);
      toast.success("DNS zone activated.");
      await load();
    } catch (err) {
      setError(apiError(err, "Could not activate the DNS zone."));
    } finally {
      setBusy(false);
    }
  };

  const addRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const trimmedValue = value.trim();
    if (!trimmedValue) {
      setFormError("Enter the record value.");
      return;
    }
    const payload: DomainDnsRecordCreate = {
      type: recordType,
      host: host.trim() || "@",
      value: trimmedValue,
      ttl: Number(ttl) || 14400,
    };
    if (priority.trim() !== "") {
      const n = Number(priority);
      if (!Number.isFinite(n)) {
        setFormError("Priority must be a number.");
        return;
      }
      payload.priority = n;
    }
    if (weight.trim() !== "") {
      const n = Number(weight);
      if (!Number.isFinite(n)) {
        setFormError("Weight must be a number.");
        return;
      }
      payload.weight = n;
    }
    if (port.trim() !== "") {
      const n = Number(port);
      if (!Number.isFinite(n)) {
        setFormError("Port must be a number.");
        return;
      }
      payload.port = n;
    }
    setBusy(true);
    try {
      await domainApi.addDnsRecord(domain.id, payload);
      toast.success(`${recordType} record added.`);
      setValue("");
      setHost("@");
      setPriority("");
      setWeight("");
      setPort("");
      await load();
    } catch (err) {
      setFormError(apiError(err, "Could not add this DNS record."));
    } finally {
      setBusy(false);
    }
  };

  const deleteRecord = async (recordId: string, label: string) => {
    if (!window.confirm(`Delete the ${label} DNS record?`)) return;
    setBusy(true);
    setError("");
    try {
      await domainApi.deleteDnsRecord(domain.id, recordId);
      toast.success("DNS record deleted.");
      await load();
    } catch (err) {
      setError(apiError(err, "Could not delete this DNS record."));
    } finally {
      setBusy(false);
    }
  };

  const activated = state?.activated ?? domain.dns_activated;
  const zoneId = state?.zone_id ?? domain.dns_zone_id;
  const records = state?.records ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {error && <InlineError message={error} />}

      <Panel>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 700 }}>
              DNS zone
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              {activated
                ? "Your DNS zone is active at the registrar. Records you add here are pushed live."
                : "Activate a DNS zone to manage records through Koraa. Adding your first record activates it automatically."}
            </p>
          </div>
          {activated ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "3px 10px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                color: "#16a34a",
                background: "rgba(34,197,94,0.12)",
                whiteSpace: "nowrap",
              }}
            >
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} />
              Active
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={activate}
              disabled={busy}
            >
              {busy ? (
                <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
              ) : null}
              Activate DNS
            </button>
          )}
        </div>
        {zoneId && (
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
            Zone ID: <code style={{ color: "var(--text-secondary)" }}>{zoneId}</code>
          </div>
        )}
      </Panel>

      <Panel>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Add a record</h3>
        <form onSubmit={addRecord} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: 12,
            }}
          >
            <div>
              <label className="input-label" htmlFor="dns-type">
                Type
              </label>
              <select
                id="dns-type"
                className="input"
                value={recordType}
                onChange={(e) => setRecordType(e.target.value)}
              >
                {["A", "AAAA", "CNAME", "NS", "MX", "TXT", "SRV"].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="input-label" htmlFor="dns-host">
                Host / name
              </label>
              <input
                id="dns-host"
                className="input"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="@, www, _dmarc"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div>
              <label className="input-label" htmlFor="dns-ttl">
                TTL (seconds)
              </label>
              <input
                id="dns-ttl"
                className="input"
                value={ttl}
                onChange={(e) => setTtl(e.target.value)}
                inputMode="numeric"
                placeholder="14400"
              />
            </div>
            {(recordType === "MX" || recordType === "SRV") && (
              <div>
                <label className="input-label" htmlFor="dns-priority">
                  Priority
                </label>
                <input
                  id="dns-priority"
                  className="input"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  inputMode="numeric"
                  placeholder="10"
                />
              </div>
            )}
            {recordType === "SRV" && (
              <>
                <div>
                  <label className="input-label" htmlFor="dns-weight">
                    Weight
                  </label>
                  <input
                    id="dns-weight"
                    className="input"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    inputMode="numeric"
                    placeholder="5"
                  />
                </div>
                <div>
                  <label className="input-label" htmlFor="dns-port">
                    Port
                  </label>
                  <input
                    id="dns-port"
                    className="input"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    inputMode="numeric"
                    placeholder="443"
                  />
                </div>
              </>
            )}
          </div>
          <div>
            <label className="input-label" htmlFor="dns-value">
              Value / target
            </label>
            <input
              id="dns-value"
              className="input"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={
                recordType === "A"
                  ? "203.0.113.10"
                  : recordType === "CNAME"
                  ? "target.example.com"
                  : recordType === "TXT"
                  ? "v=spf1 include:_spf.example.com ~all"
                  : "Value"
              }
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          {formError && (
            <p role="alert" style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}>
              {formError}
            </p>
          )}
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? (
                <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
              ) : (
                <HugeiconsIcon icon={PlusSignIcon} size={16} />
              )}
              Add record
            </button>
          </div>
        </form>
      </Panel>

      <Panel>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
            Records ({records.length})
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => load()}
            disabled={loading || busy}
          >
            <HugeiconsIcon
              icon={loading ? Loading03Icon : Refresh01Icon}
              size={14}
              className={loading ? "spin" : undefined}
            />
            Refresh
          </button>
        </div>

        {loading ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: "var(--text-muted)" }}>
            <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
            Loading records…
          </div>
        ) : records.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-muted)" }}>
            No DNS records have been added through Koraa yet.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {records.map((record) => (
              <div
                key={record.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  background: "var(--surface-850)",
                }}
              >
                <div style={{ minWidth: 0, flex: "1 1 260px" }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="badge badge-neutral">{record.type}</span>
                    <span style={{ fontWeight: 600, fontSize: 14, overflowWrap: "anywhere" }}>
                      {record.host}
                    </span>
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      TTL {record.ttl}
                    </span>
                  </div>
                  <div
                    style={{
                      marginTop: 4,
                      fontSize: 13,
                      color: "var(--text-secondary)",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {record.value}
                  </div>
                  {(record.priority != null ||
                    record.weight != null ||
                    record.port != null) && (
                    <div style={{ marginTop: 2, fontSize: 12, color: "var(--text-muted)" }}>
                      {record.priority != null ? `Priority ${record.priority} ` : ""}
                      {record.weight != null ? `· Weight ${record.weight} ` : ""}
                      {record.port != null ? `· Port ${record.port}` : ""}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    deleteRecord(record.id, `${record.type} ${record.host}`)
                  }
                  disabled={busy}
                  aria-label={`Delete ${record.type} record for ${record.host}`}
                >
                  <HugeiconsIcon icon={Delete02Icon} size={14} />
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function DnssecPanel({ domainId }: { domainId: string }) {
  const [data, setData] = useState<DomainDnssecState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [keyTag, setKeyTag] = useState("");
  const [algorithm, setAlgorithm] = useState("13");
  const [digestType, setDigestType] = useState("2");
  const [digest, setDigest] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: res } = await domainApi.dnssec(domainId);
      setData(res);
    } catch (err) {
      setError(apiError(err, "Could not load DNSSEC information."));
    } finally {
      setLoading(false);
    }
  }, [domainId]);

  useEffect(() => {
    void load();
  }, [load]);

  const action = async (name: "generate" | "apply", label: string) => {
    setBusy(name);
    setError("");
    try {
      await domainApi.dnssecAction(domainId, { action: name });
      toast.success(`DNSSEC ${label} requested.`);
      await load();
    } catch (err) {
      setError(apiError(err, `Could not ${label} DNSSEC.`));
    } finally {
      setBusy(null);
    }
  };

  const addDs = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const tag = Number(keyTag);
    if (!Number.isInteger(tag) || tag < 1 || tag > 65535) {
      setFormError("Key tag must be a whole number between 1 and 65535.");
      return;
    }
    const cleanDigest = digest.replace(/\s+/g, "").toUpperCase();
    const expected = digestType === "2" ? 64 : 96;
    if (!/^[0-9A-F]+$/.test(cleanDigest) || cleanDigest.length !== expected) {
      setFormError(
        `Digest must be ${expected} hexadecimal characters for this digest type.`
      );
      return;
    }
    setBusy("add");
    try {
      await domainApi.dnssecAction(domainId, {
        action: "add",
        key_tag: tag,
        algorithm: Number(algorithm),
        digest_type: Number(digestType),
        digest: cleanDigest,
      });
      toast.success("DS record added.");
      setKeyTag("");
      setDigest("");
      await load();
    } catch (err) {
      setFormError(apiError(err, "Could not add this DS record."));
    } finally {
      setBusy(null);
    }
  };

  const deleteDs = async (record: Record<string, unknown>, index: number) => {
    const raw = record.ds_id ?? record.id;
    const dsId = Number(raw);
    if (raw === null || raw === undefined || raw === "" || !Number.isFinite(dsId)) {
      toast.error("This DS record has no numeric id to delete.");
      return;
    }
    if (!window.confirm(`Delete DS record ${dsId}?`)) return;
    setBusy(`delete-${index}`);
    setError("");
    try {
      await domainApi.dnssecAction(domainId, { action: "delete", ds_id: dsId });
      toast.success("DS record deleted.");
      await load();
    } catch (err) {
      setError(apiError(err, "Could not delete this DS record."));
    } finally {
      setBusy(null);
    }
  };

  const listing = (data?.list || {}) as Record<string, unknown>;
  const status = (data?.status || {}) as Record<string, unknown>;
  const records = Array.isArray(listing.records)
    ? (listing.records as Array<Record<string, unknown>>)
    : [];
  const statusEntries = Object.entries(status).filter(([, v]) =>
    ["string", "number", "boolean"].includes(typeof v)
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {error && <InlineError message={error} />}

      <Panel>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 700 }}>
              DNSSEC
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Generate keys or publish DS records for your domain.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => load()}
            disabled={loading || !!busy}
          >
            <HugeiconsIcon
              icon={loading ? Loading03Icon : Refresh01Icon}
              size={14}
              className={loading ? "spin" : undefined}
            />
            Refresh
          </button>
        </div>

        {loading ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: "var(--text-muted)" }}>
            <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
            Loading DNSSEC status…
          </div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {listing.nameserver_mode != null && (
                <span className="badge badge-neutral">
                  Nameservers: {String(listing.nameserver_mode)}
                </span>
              )}
              {listing.generation_state != null && (
                <span className="badge badge-neutral">
                  State: {String(listing.generation_state)}
                </span>
              )}
              {listing.has_unapplied_records === true && (
                <span className="badge badge-warning">Unapplied records</span>
              )}
              {status.enabled === true && (
                <span className="badge badge-success">DNSSEC enabled</span>
              )}
              {status.enabled === false && (
                <span className="badge badge-neutral">DNSSEC disabled</span>
              )}
            </div>

            {typeof status.error === "string" && (
              <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
                Status unavailable: {status.error}
              </p>
            )}

            {statusEntries.length > 0 && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: 8,
                  fontSize: 13,
                }}
              >
                {statusEntries.map(([key, value]) => (
                  <div
                    key={key}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 8,
                      background: "var(--surface-850)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                      {key.replace(/_/g, " ")}
                    </div>
                    <div style={{ fontWeight: 600, marginTop: 2, overflowWrap: "anywhere" }}>
                      {String(value)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => action("generate", "key generation")}
                disabled={!!busy || listing.can_generate === false}
              >
                {busy === "generate" ? (
                  <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
                ) : null}
                Generate keys
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => action("apply", "apply")}
                disabled={!!busy || listing.can_apply === false}
              >
                {busy === "apply" ? (
                  <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
                ) : null}
                Apply DNSSEC
              </button>
            </div>
          </>
        )}
      </Panel>

      <Panel>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
          DS records ({records.length})
        </h3>
        {loading ? (
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-muted)" }}>Loading…</p>
        ) : records.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-muted)" }}>
            No DS records are published for this domain.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {records.map((record, index) => (
              <div
                key={String(record.ds_id ?? record.id ?? index)}
                style={{
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  background: "var(--surface-850)",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                  alignItems: "flex-start",
                }}
              >
                <div style={{ minWidth: 0, flex: "1 1 260px", fontSize: 13, lineHeight: 1.6 }}>
                  {record.key_tag != null && (
                    <div>
                      <strong>Key tag:</strong> {String(record.key_tag)}
                    </div>
                  )}
                  {record.algorithm != null && (
                    <div>
                      <strong>Algorithm:</strong> {String(record.algorithm)}
                    </div>
                  )}
                  {record.digest_type != null && (
                    <div>
                      <strong>Digest type:</strong> {String(record.digest_type)}
                    </div>
                  )}
                  {record.digest != null && (
                    <div style={{ overflowWrap: "anywhere" }}>
                      <strong>Digest:</strong>{" "}
                      <code style={{ fontSize: 12 }}>{String(record.digest)}</code>
                    </div>
                  )}
                  {record.status != null && (
                    <div>
                      <strong>Status:</strong> {String(record.status)}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => deleteDs(record, index)}
                  disabled={!!busy}
                >
                  {busy === `delete-${index}` ? (
                    <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
                  ) : (
                    <HugeiconsIcon icon={Delete02Icon} size={14} />
                  )}
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Add a DS record</h3>
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
          Use this when your DNS is hosted externally and you have a DS record from
          your DNS provider.
        </p>
        <form onSubmit={addDs} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: 12,
            }}
          >
            <div>
              <label className="input-label" htmlFor="ds-key-tag">
                Key tag *
              </label>
              <input
                id="ds-key-tag"
                className="input"
                value={keyTag}
                onChange={(e) => setKeyTag(e.target.value)}
                inputMode="numeric"
                placeholder="12345"
                required
              />
            </div>
            <div>
              <label className="input-label" htmlFor="ds-algorithm">
                Algorithm *
              </label>
              <select
                id="ds-algorithm"
                className="input"
                value={algorithm}
                onChange={(e) => setAlgorithm(e.target.value)}
              >
                {[2, 3, 7, 8, 13, 14, 15, 16].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="input-label" htmlFor="ds-digest-type">
                Digest type *
              </label>
              <select
                id="ds-digest-type"
                className="input"
                value={digestType}
                onChange={(e) => setDigestType(e.target.value)}
              >
                <option value="2">2 — SHA-256</option>
                <option value="4">4 — SHA-384</option>
              </select>
            </div>
          </div>
          <div>
            <label className="input-label" htmlFor="ds-digest">
              Digest *
            </label>
            <textarea
              id="ds-digest"
              className="input"
              rows={3}
              value={digest}
              onChange={(e) => setDigest(e.target.value)}
              placeholder={
                digestType === "2"
                  ? "64 hexadecimal characters"
                  : "96 hexadecimal characters"
              }
              spellCheck={false}
              required
            />
          </div>
          {formError && (
            <p role="alert" style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}>
              {formError}
            </p>
          )}
          <div>
            <button type="submit" className="btn btn-primary" disabled={!!busy}>
              {busy === "add" ? (
                <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
              ) : (
                <HugeiconsIcon icon={PlusSignIcon} size={16} />
              )}
              Add DS record
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}

function ActivityPanel({ domainId }: { domainId: string }) {
  const [items, setItems] = useState<DomainActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await domainApi.activity(domainId);
      setItems(data);
    } catch (err) {
      setError(apiError(err, "Could not load activity."));
    } finally {
      setLoading(false);
    }
  }, [domainId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Panel>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Activity</h3>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => load()}
          disabled={loading}
        >
          <HugeiconsIcon
            icon={loading ? Loading03Icon : Refresh01Icon}
            size={14}
            className={loading ? "spin" : undefined}
          />
          Refresh
        </button>
      </div>
      {error && <InlineError message={error} />}
      {loading ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: "var(--text-muted)" }}>
          <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
          Loading activity…
        </div>
      ) : items.length === 0 ? (
        <p style={{ margin: 0, fontSize: 14, color: "var(--text-muted)" }}>
          No activity recorded for this domain yet.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {items.map((item) => (
            <div
              key={item.id}
              style={{
                display: "flex",
                gap: 12,
                alignItems: "flex-start",
                padding: "12px 14px",
                borderRadius: 10,
                border: "1px solid var(--border)",
                background: "var(--surface-850)",
              }}
            >
              <HugeiconsIcon
                icon={item.success ? CheckmarkCircle02Icon : AlertCircleIcon}
                size={17}
                style={{
                  flexShrink: 0,
                  marginTop: 2,
                  color: item.success ? "var(--success-text)" : "var(--danger-text)",
                }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14, lineHeight: 1.5 }}>{item.message}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 3 }}>
                  {item.action} · {fmtDateTime(item.created_at)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

export default function DomainDetail({
  domain,
  contacts,
  contactsLoading,
  reloadContacts,
  stores,
  defaultPhone,
  onChanged,
  onBack,
  onGoOrders,
}: {
  domain: RegisteredDomain;
  contacts: DomainContact[];
  contactsLoading: boolean;
  reloadContacts: () => Promise<unknown> | void;
  stores: Store[];
  defaultPhone: string;
  onChanged: () => Promise<unknown> | void;
  onBack: () => void;
  onGoOrders?: () => void;
}) {
  const [current, setCurrent] = useState<RegisteredDomain>(domain);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const [nsText, setNsText] = useState("");
  const [nsError, setNsError] = useState("");

  const [renewYears, setRenewYears] = useState(1);
  const [renewOrder, setRenewOrder] = useState<DomainOrder | null>(null);
  const [renewError, setRenewError] = useState("");

  const [assignContactId, setAssignContactId] = useState("");
  const [editingContact, setEditingContact] = useState(false);
  const [contactError, setContactError] = useState("");

  const [storeId, setStoreId] = useState(stores[0]?.id || "");
  const [storeError, setStoreError] = useState("");

  useEffect(() => {
    setCurrent(domain);
  }, [domain]);

  useEffect(() => {
    setCurrent(domain);
    setTab("overview");
    setError("");
    setRenewOrder(null);
    setEditingContact(false);
    setContactError("");
    setStoreError("");
    // Reset per-domain UI when the selected domain changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain.id]);

  const nameserversKey = (current.nameservers || []).join("\n");
  useEffect(() => {
    setNsText(nameserversKey);
  }, [current.id, nameserversKey]);

  useEffect(() => {
    if (stores.length && !stores.some((s) => s.id === storeId)) {
      setStoreId(stores[0].id);
    }
  }, [stores, storeId]);

  const currentContact = useMemo(
    () => contacts.find((c) => c.id === current.contact) || null,
    [contacts, current.contact]
  );

  useEffect(() => {
    if (currentContact) {
      setAssignContactId(String(currentContact.id));
    } else if (contacts.length) {
      setAssignContactId((prev) =>
        contacts.some((c) => String(c.id) === prev)
          ? prev
          : String((contacts.find((c) => c.is_default) || contacts[0]).id)
      );
    } else {
      setAssignContactId("");
    }
  }, [contacts, currentContact]);

  const applyDomain = async (
    data: RegisteredDomain,
    successMessage: string,
    refreshContacts = false
  ) => {
    setCurrent(data);
    if (refreshContacts) await Promise.resolve(reloadContacts());
    await Promise.resolve(onChanged());
    toast.success(successMessage);
  };

  const runDomainAction = async (
    key: string,
    fn: () => Promise<RegisteredDomain>,
    successMessage: string,
    refreshContacts = false
  ) => {
    setBusy(key);
    setError("");
    try {
      const updated = await fn();
      await applyDomain(updated, successMessage, refreshContacts);
    } catch (err) {
      const message = apiError(err, "The registrar request failed. Please try again.");
      setError(message);
      toast.error(message);
    } finally {
      setBusy(null);
    }
  };

  const refresh = async () => {
    setBusy("refresh");
    setError("");
    try {
      const { data } = await domainApi.refresh(current.id);
      setCurrent(data);
      await Promise.resolve(onChanged());
      toast.success("Domain status refreshed.");
    } catch (err) {
      const message = apiError(err, "Could not refresh this domain.");
      setError(message);
      toast.error(message);
    } finally {
      setBusy(null);
    }
  };

  const saveNameservers = async (e: React.FormEvent) => {
    e.preventDefault();
    setNsError("");
    const list = parseNameservers(nsText);
    if (list.length < 2) {
      setNsError("Enter at least two nameservers.");
      return;
    }
    setBusy("nameservers");
    try {
      const { data } = await domainApi.setNameservers(current.id, list);
      setCurrent(data);
      await Promise.resolve(onChanged());
      toast.success("Nameservers updated.");
    } catch (err) {
      setNsError(apiError(err, "Could not update nameservers."));
    } finally {
      setBusy(null);
    }
  };

  const createRenewal = async (e: React.FormEvent) => {
    e.preventDefault();
    setRenewError("");
    setBusy("renew");
    try {
      const { data } = await domainApi.renew(current.id, { years: renewYears });
      setRenewOrder(data);
      await Promise.resolve(onChanged());
    } catch (err) {
      setRenewError(apiError(err, "Could not create the renewal order."));
    } finally {
      setBusy(null);
    }
  };

  const handleRenewSuccess = async (data: DomainPayResult) => {
    toast.success(data.message || "Renewal completed.");
    await Promise.resolve(onChanged());
  };

  const assignContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactError("");
    if (!assignContactId) {
      setContactError("Choose a contact first.");
      return;
    }
    setBusy("assign-contact");
    try {
      const { data } = await domainApi.updateDomainContact(current.id, {
        contact_id: Number(assignContactId),
      });
      setCurrent(data);
      await Promise.resolve(onChanged());
      toast.success("Registrant contact updated.");
    } catch (err) {
      setContactError(apiError(err, "Could not update the registrant contact."));
    } finally {
      setBusy(null);
    }
  };

  const updateContactFields = async (payload: DomainContactPayload) => {
    setContactError("");
    const { is_default: _isDefault, ...fields } = payload;
    const { data } = await domainApi.updateDomainContact(current.id, fields);
    setCurrent(data);
    setEditingContact(false);
    await Promise.resolve(reloadContacts());
    await Promise.resolve(onChanged());
    toast.success("Registrant contact details updated.");
  };

  const connectStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setStoreError("");
    if (!storeId) {
      setStoreError("Choose a store first.");
      return;
    }
    setBusy("connect-store");
    try {
      const { data } = await domainApi.connectToStore(current.id, storeId);
      const store = stores.find((s) => s.id === storeId);
      setCurrent((prev) => ({
        ...prev,
        store: storeId,
        store_name: store?.name || prev.store_name,
      }));
      await Promise.resolve(onChanged());
      toast.success(data.detail || "Domain connected to store.");
    } catch (err) {
      setStoreError(apiError(err, "Could not connect this domain to the store."));
    } finally {
      setBusy(null);
    }
  };

  const statusMeta = domainStatusMeta(current.status);
  const isSuspended = current.status === "suspended";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 14,
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onBack}
            style={{ marginBottom: 8, paddingLeft: 0 }}
          >
            <HugeiconsIcon icon={ArrowLeft02Icon} size={15} />
            All domains
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 800,
                letterSpacing: "-0.02em",
                overflowWrap: "anywhere",
              }}
            >
              {current.domain}
            </h2>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "2px 9px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                color: statusMeta.color,
                background: statusMeta.bg,
                whiteSpace: "nowrap",
              }}
            >
              {statusMeta.label}
            </span>
          </div>
          <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>
            Expires {fmtDate(current.expires_at)}
            {current.last_synced_at
              ? ` · Last synced ${fmtDateTime(current.last_synced_at)}`
              : ""}
          </div>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={refresh}
          disabled={busy === "refresh"}
        >
          <HugeiconsIcon
            icon={busy === "refresh" ? Loading03Icon : Refresh01Icon}
            size={14}
            className={busy === "refresh" ? "spin" : undefined}
          />
          {busy === "refresh" ? "Refreshing…" : "Refresh from registrar"}
        </button>
      </div>

      {error && <InlineError message={error} />}

      <div
        role="tablist"
        aria-label="Domain management sections"
        style={{
          display: "flex",
          gap: 6,
          overflowX: "auto",
          paddingBottom: 2,
          borderBottom: "1px solid var(--border)",
        }}
      >
        {DETAIL_TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              style={{
                background: active ? "var(--brand-tint)" : "none",
                border: "none",
                borderBottom: `2px solid ${active ? "var(--brand-600)" : "transparent"}`,
                color: active ? "var(--brand-text)" : "var(--text-secondary)",
                padding: "9px 12px",
                fontSize: 13,
                fontWeight: active ? 700 : 500,
                cursor: "pointer",
                whiteSpace: "nowrap",
                borderRadius: "8px 8px 0 0",
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "overview" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <Panel>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Domain details</h3>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                gap: 12,
              }}
            >
              {[
                { label: "Extension", value: `.${current.tld}` },
                { label: "Status", value: statusMeta.label },
                { label: "Registered", value: fmtDate(current.registered_at) },
                { label: "Expires", value: fmtDate(current.expires_at) },
                {
                  label: "Auto-renew",
                  value: current.auto_renew ? "Enabled" : "Disabled",
                },
                {
                  label: "Transfer lock",
                  value: current.theft_protection ? "Enabled" : "Disabled",
                },
                {
                  label: "WHOIS privacy",
                  value: current.whois_privacy ? "Enabled" : "Disabled",
                },
                {
                  label: "Connected store",
                  value: current.store_name || "Not connected",
                },
              ].map((row) => (
                <div
                  key={row.label}
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    background: "var(--surface-850)",
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      color: "var(--text-muted)",
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                      fontWeight: 600,
                    }}
                  >
                    {row.label}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, marginTop: 3, overflowWrap: "anywhere" }}>
                    {row.value}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", overflowWrap: "anywhere" }}>
              <strong style={{ color: "var(--text-primary)" }}>Nameservers:</strong>{" "}
              {current.nameservers?.length
                ? current.nameservers.join(", ")
                : "Using Koraa defaults"}
            </div>
          </Panel>

          <Panel>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Protection & renewal</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[
                {
                  key: "auto-renew",
                  title: "Automatic renewal",
                  desc: "Keep this domain registered by renewing it automatically before expiry.",
                  enabled: current.auto_renew,
                  run: (next: boolean) =>
                    runDomainAction(
                      "auto-renew",
                      () => domainApi.setAutoRenew(current.id, next).then((r) => r.data),
                      `Automatic renewal ${next ? "enabled" : "disabled"}.`
                    ),
                },
                {
                  key: "theft-protection",
                  title: "Transfer lock (theft protection)",
                  desc: "Prevent unauthorized transfers to another registrar.",
                  enabled: current.theft_protection,
                  run: (next: boolean) =>
                    runDomainAction(
                      "theft-protection",
                      () =>
                        domainApi
                          .setTheftProtection(current.id, next)
                          .then((r) => r.data),
                      `Transfer lock ${next ? "enabled" : "disabled"}.`
                    ),
                },
                {
                  key: "whois-privacy",
                  title: "WHOIS privacy",
                  desc: "Hide your personal contact details from the public WHOIS record.",
                  enabled: current.whois_privacy,
                  run: (next: boolean) =>
                    runDomainAction(
                      "whois-privacy",
                      () => domainApi.setWhoisPrivacy(current.id, next).then((r) => r.data),
                      `WHOIS privacy ${next ? "enabled" : "disabled"}.`
                    ),
                },
              ].map((row) => (
                <div
                  key={row.key}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 14,
                    flexWrap: "wrap",
                    padding: "12px 14px",
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    background: "var(--surface-850)",
                  }}
                >
                  <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{row.title}</div>
                    <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 2, lineHeight: 1.45 }}>
                      {row.desc}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${row.enabled ? "btn-secondary" : "btn-primary"}`}
                    onClick={() => row.run(!row.enabled)}
                    disabled={busy === row.key}
                  >
                    {busy === row.key ? (
                      <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
                    ) : null}
                    {row.enabled ? "Disable" : "Enable"}
                  </button>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setTab("renew")}
              >
                <HugeiconsIcon icon={Clock01Icon} size={14} />
                Renew domain
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  runDomainAction(
                    "resend-verification",
                    async () => {
                      await domainApi.resendVerification(current.id);
                      return current;
                    },
                    "Verification email requested."
                  )
                }
                disabled={busy === "resend-verification"}
              >
                <HugeiconsIcon
                  icon={busy === "resend-verification" ? Loading03Icon : Edit02Icon}
                  size={14}
                  className={busy === "resend-verification" ? "spin" : undefined}
                />
                Resend verification email
              </button>
              {isSuspended ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    runDomainAction(
                      "unsuspend",
                      () => domainApi.unsuspend(current.id).then((r) => r.data),
                      "Domain unsuspended."
                    )
                  }
                  disabled={busy === "unsuspend"}
                >
                  <HugeiconsIcon
                    icon={busy === "unsuspend" ? Loading03Icon : Tick02Icon}
                    size={14}
                    className={busy === "unsuspend" ? "spin" : undefined}
                  />
                  Unsuspend domain
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Suspend ${current.domain}? Its website and email will stop resolving until it is unsuspended.`
                      )
                    ) {
                      return;
                    }
                    void runDomainAction(
                      "suspend",
                      () => domainApi.suspend(current.id).then((r) => r.data),
                      "Domain suspended."
                    );
                  }}
                  disabled={busy === "suspend"}
                >
                  <HugeiconsIcon
                    icon={busy === "suspend" ? Loading03Icon : Shield02Icon}
                    size={14}
                    className={busy === "suspend" ? "spin" : undefined}
                  />
                  Suspend domain
                </button>
              )}
            </div>
          </Panel>

          <Panel>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Connect to a store</h3>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Point this domain at one of your Koraa storefronts. Connecting replaces any
              other custom domain currently attached to that store.
            </p>
            {current.store_name && (
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                Currently connected to <strong>{current.store_name}</strong>.
              </div>
            )}
            <form onSubmit={connectStore} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <label className="input-label" htmlFor="connect-store-select">
                  Store
                </label>
                <select
                  id="connect-store-select"
                  className="input"
                  value={storeId}
                  onChange={(e) => setStoreId(e.target.value)}
                  disabled={!stores.length}
                >
                  {stores.length === 0 && <option value="">No stores available</option>}
                  {stores.map((store) => (
                    <option key={store.id} value={store.id}>
                      {store.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy === "connect-store" || !stores.length}
              >
                {busy === "connect-store" ? (
                  <HugeiconsIcon icon={Loading03Icon} size={15} className="spin" />
                ) : (
                  <HugeiconsIcon icon={GlobalIcon} size={15} />
                )}
                Connect domain
              </button>
            </form>
            {storeError && (
              <p role="alert" style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}>
                {storeError}
              </p>
            )}
          </Panel>
        </div>
      )}

      {tab === "renew" && (
        <Panel>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Renew {current.domain}</h3>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
            Current expiry: <strong>{fmtDate(current.expires_at)}</strong>. Renewal adds
            the selected term to your registration once payment is confirmed.
          </p>
          {renewOrder ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                  padding: "12px 14px",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  background: "var(--surface-850)",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{renewOrder.domain}</div>
                  <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
                    Renewal · {renewOrder.years} year
                    {renewOrder.years === 1 ? "" : "s"}
                  </div>
                </div>
                <div style={{ fontWeight: 700 }}>
                  {fmtXaf(renewOrder.amount, renewOrder.currency)}
                </div>
              </div>
              <OrderPayControl
                order={renewOrder}
                defaultPhone={defaultPhone}
                autoStart
                onUpdated={onChanged}
                onSuccess={handleRenewSuccess}
              />
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {onGoOrders && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={onGoOrders}
                  >
                    Pay later from Orders
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setRenewOrder(null)}
                >
                  Start another renewal
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={createRenewal} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ maxWidth: 240 }}>
                <label className="input-label" htmlFor="renew-years">
                  Renewal term
                </label>
                <select
                  id="renew-years"
                  className="input"
                  value={renewYears}
                  onChange={(e) => setRenewYears(Number(e.target.value))}
                >
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n} year{n === 1 ? "" : "s"}
                    </option>
                  ))}
                </select>
              </div>
              {renewError && (
                <p role="alert" style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}>
                  {renewError}
                </p>
              )}
              <div>
                <button type="submit" className="btn btn-primary" disabled={busy === "renew"}>
                  {busy === "renew" ? (
                    <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
                  ) : null}
                  Continue to payment
                </button>
              </div>
              <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45 }}>
                The final price is calculated from the live registrar quote when you
                continue.
              </p>
            </form>
          )}
        </Panel>
      )}

      {tab === "nameservers" && (
        <Panel>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Nameservers</h3>
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
            Enter two or more nameservers, one per line or comma separated. Changing
            nameservers takes effect at the registry and may take time to propagate.
          </p>
          <form onSubmit={saveNameservers} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <label className="input-label" htmlFor="nameserver-list">
                Nameservers
              </label>
              <textarea
                id="nameserver-list"
                className="input"
                rows={4}
                value={nsText}
                onChange={(e) => setNsText(e.target.value)}
                placeholder={"ns1.camoogroup.com\nns2.camoogroup.com"}
                spellCheck={false}
                autoComplete="off"
              />
            </div>
            {nsError && (
              <p role="alert" style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}>
                {nsError}
              </p>
            )}
            <div>
              <button type="submit" className="btn btn-primary" disabled={busy === "nameservers"}>
                {busy === "nameservers" ? (
                  <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
                ) : null}
                Save nameservers
              </button>
            </div>
          </form>
        </Panel>
      )}

      {tab === "dns" && (
        <DnsPanel
          domain={current}
          onActivated={(zoneId) => {
            setCurrent((prev) => ({
              ...prev,
              dns_activated: true,
              dns_zone_id: zoneId,
            }));
            void onChanged();
          }}
        />
      )}

      {tab === "dnssec" && <DnssecPanel domainId={current.id} />}

      {tab === "contact" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {contactError && <InlineError message={contactError} />}
          <Panel>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                Current registrant contact
              </h3>
              {currentContact && !editingContact && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditingContact(true)}
                >
                  <HugeiconsIcon icon={Edit02Icon} size={14} />
                  Edit details
                </button>
              )}
            </div>

            {contactsLoading && !currentContact ? (
              <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: "var(--text-muted)" }}>
                <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
                Loading contact…
              </div>
            ) : currentContact ? (
              editingContact ? (
                <ContactForm
                  initial={currentContact}
                  submitLabel="Save contact details"
                  onSubmit={updateContactFields}
                  onCancel={() => setEditingContact(false)}
                />
              ) : (
                <div style={{ fontSize: 14, lineHeight: 1.6, color: "var(--text-secondary)" }}>
                  <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                    {currentContact.name}
                    {currentContact.is_default && (
                      <span className="badge badge-brand" style={{ marginLeft: 8 }}>
                        Default
                      </span>
                    )}
                  </div>
                  <div>{currentContact.email}</div>
                  <div>
                    {currentContact.address_1}
                    {currentContact.address_2 ? `, ${currentContact.address_2}` : ""}
                    {currentContact.address_3 ? `, ${currentContact.address_3}` : ""}
                  </div>
                  <div>
                    {currentContact.city}, {currentContact.state}{" "}
                    {currentContact.zipcode}, {currentContact.ccode}
                  </div>
                  <div>
                    +{currentContact.phone_cc} {currentContact.phone}
                  </div>
                </div>
              )
            ) : (
              <p style={{ margin: 0, fontSize: 14, color: "var(--text-muted)", lineHeight: 1.5 }}>
                This domain has no saved contact. Choose an existing contact below or add
                one from the Contacts tab.
              </p>
            )}
          </Panel>

          <Panel>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
              Use another contact
            </h3>
            {contacts.length === 0 ? (
              <p style={{ margin: 0, fontSize: 14, color: "var(--text-muted)" }}>
                You have no saved contacts yet. Add one from the Contacts tab.
              </p>
            ) : (
              <form onSubmit={assignContact} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                  <label className="input-label" htmlFor="assign-contact">
                    Registrant contact
                  </label>
                  <select
                    id="assign-contact"
                    className="input"
                    value={assignContactId}
                    onChange={(e) => setAssignContactId(e.target.value)}
                  >
                    {contacts.map((contact) => (
                      <option key={contact.id} value={contact.id}>
                        {contact.name} — {contact.email}
                        {contact.is_default ? " (default)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy === "assign-contact" || !assignContactId}
                >
                  {busy === "assign-contact" ? (
                    <HugeiconsIcon icon={Loading03Icon} size={15} className="spin" />
                  ) : null}
                  Use this contact
                </button>
              </form>
            )}
          </Panel>
        </div>
      )}

      {tab === "activity" && <ActivityPanel domainId={current.id} />}
    </div>
  );
}
