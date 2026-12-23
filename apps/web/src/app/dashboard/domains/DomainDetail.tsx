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
  EmptyState,
  FieldError,
  InlineAlert,
  LoadingRow,
  ToneBadge,
} from "./DomainUi";
import { isSafeServerMessage } from "@/lib/apiErrors";
import {
  apiError,
  domainStatusMeta,
  fmtDate,
  fmtDateTime,
  fmtXaf,
  parseApiError,
  parseNameservers,
} from "./utils";

type DetailTab = "overview" | "renewal" | "dns" | "contact" | "activity";
type DnsTab = "nameservers" | "dns-records" | "dnssec";

const DETAIL_TABS: Array<{ id: DetailTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "renewal", label: "Renewal" },
  { id: "dns", label: "DNS" },
  { id: "contact", label: "Contact" },
  { id: "activity", label: "Activity" },
];

const DNS_TABS: Array<{ id: DnsTab; label: string }> = [
  { id: "nameservers", label: "Nameservers" },
  { id: "dns-records", label: "DNS records" },
  { id: "dnssec", label: "DNSSEC" },
];

const DNS_FIELD_IDS: Record<string, string> = {
  type: "dns-type",
  host: "dns-host",
  value: "dns-value",
  ttl: "dns-ttl",
  priority: "dns-priority",
  weight: "dns-weight",
  port: "dns-port",
};

const DS_FIELD_IDS: Record<string, string> = {
  key_tag: "ds-key-tag",
  algorithm: "ds-algorithm",
  digest_type: "ds-digest-type",
  digest: "ds-digest",
};

function focusById(id: string) {
  const el = document.getElementById(id);
  if (el instanceof HTMLElement) el.focus();
}

function focusFirstField(
  errors: Record<string, string>,
  idMap: Record<string, string>
) {
  const first = Object.keys(errors).find((key) => idMap[key]);
  if (first) focusById(idMap[first]);
}

function inferDnsFieldErrors(message: string): Record<string, string> {
  const errors: Record<string, string> = {};
  const lower = message.toLowerCase();
  if (lower.includes("srv records need a priority, weight and port")) {
    return { priority: message, weight: message, port: message };
  }
  if (lower.includes("record type")) errors.type = message;
  if (/\bhost\b/.test(lower) || lower.includes("wildcard")) {
    errors.host = message;
  }
  if (
    lower.includes("record value") ||
    lower.includes("a record value") ||
    lower.includes("aaaa record") ||
    lower.includes("cname") ||
    lower.includes("mx record") ||
    lower.includes("txt record") ||
    /^enter the .*value/.test(lower)
  ) {
    errors.value = message;
  }
  if (/\bttl\b/.test(lower)) errors.ttl = message;
  if (/\bpriority\b/.test(lower) && !errors.priority) {
    errors.priority = message;
  }
  if (/\bweight\b/.test(lower) && !errors.weight) {
    errors.weight = message;
  }
  if (/\bport\b/.test(lower) && !errors.port) {
    errors.port = message;
  }
  return errors;
}

function inferDsFieldErrors(message: string): Record<string, string> {
  const errors: Record<string, string> = {};
  const lower = message.toLowerCase();
  if (/\bkey tag\b/.test(lower)) errors.key_tag = message;
  if (/\balgorithm\b/.test(lower)) errors.algorithm = message;
  if (lower.includes("digest type")) {
    errors.digest_type = message;
  } else if (/\bdigest\b/.test(lower)) {
    errors.digest = message;
  }
  return errors;
}

function DnsRecordsPanel({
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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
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

  const clearFieldError = (key: string) => {
    if (!fieldErrors[key]) return;
    const next = { ...fieldErrors };
    delete next[key];
    setFieldErrors(next);
    if (!Object.keys(next).length) setFormError("");
  };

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
    setFieldErrors({});
    setFormError("");
    const nextErrors: Record<string, string> = {};
    const trimmedHost = host.trim() || "@";
    const trimmedValue = value.trim();
    if (trimmedHost.includes(" ")) {
      nextErrors.host = "Enter a DNS host without spaces, such as @ or www.";
    }
    if (!trimmedValue) {
      nextErrors.value = "Enter the record value.";
    }
    let ttlNumber = 14400;
    if (ttl.trim() !== "") {
      ttlNumber = Number(ttl);
      if (!Number.isInteger(ttlNumber)) {
        nextErrors.ttl =
          "Enter TTL as a whole number of seconds, such as 14400.";
      } else if (ttlNumber < 60 || ttlNumber > 86400) {
        nextErrors.ttl = "TTL must be between 60 and 86400 seconds.";
      }
    }
    let priorityNumber: number | null = null;
    if (priority.trim() !== "") {
      priorityNumber = Number(priority);
      if (
        !Number.isInteger(priorityNumber) ||
        priorityNumber < 0 ||
        priorityNumber > 65535
      ) {
        nextErrors.priority =
          "Enter priority as a whole number between 0 and 65535.";
      }
    }
    let weightNumber: number | null = null;
    if (weight.trim() !== "") {
      weightNumber = Number(weight);
      if (
        !Number.isInteger(weightNumber) ||
        weightNumber < 0 ||
        weightNumber > 65535
      ) {
        nextErrors.weight =
          "Enter weight as a whole number between 0 and 65535.";
      }
    }
    let portNumber: number | null = null;
    if (port.trim() !== "") {
      portNumber = Number(port);
      if (
        !Number.isInteger(portNumber) ||
        portNumber < 0 ||
        portNumber > 65535
      ) {
        nextErrors.port = "Enter port as a whole number between 0 and 65535.";
      }
    }
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      setFormError(Object.values(nextErrors).join(" "));
      focusFirstField(nextErrors, DNS_FIELD_IDS);
      return;
    }

    const payload: DomainDnsRecordCreate = {
      type: recordType,
      host: trimmedHost,
      value: trimmedValue,
      ttl: ttlNumber,
    };
    if (priorityNumber !== null) payload.priority = priorityNumber;
    if (weightNumber !== null) payload.weight = weightNumber;
    if (portNumber !== null) payload.port = portNumber;

    setBusy(true);
    try {
      await domainApi.addDnsRecord(domain.id, payload);
      toast.success(`${recordType} record added.`);
      setValue("");
      setHost("@");
      setPriority("");
      setWeight("");
      setPort("");
      setFieldErrors({});
      setFormError("");
      await load();
    } catch (err) {
      const parsed = parseApiError(err, "Could not add this DNS record.");
      setFormError(parsed.message);
      const nextFieldErrors = Object.keys(parsed.fieldErrors).length
        ? parsed.fieldErrors
        : inferDnsFieldErrors(parsed.message);
      setFieldErrors(nextFieldErrors);
      focusFirstField(nextFieldErrors, DNS_FIELD_IDS);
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

  const fieldClass = (key: string) =>
    `input${fieldErrors[key] ? " input-error" : ""}`;
  const fieldAria = (key: string) => ({
    "aria-invalid": fieldErrors[key] ? (true as const) : undefined,
    "aria-describedby": fieldErrors[key] ? `dns-${key}-error` : undefined,
  });

  return (
    <div className="dom-stack">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <section className="dom-panel">
        <div className="dom-panel__head">
          <div>
            <h3 className="dom-panel__title">DNS zone</h3>
            <p className="dom-panel__desc">
              {activated
                ? "Your DNS zone is active at the registrar. Records you add here are pushed live."
                : "Activate a DNS zone to manage records through Koraa. Adding your first record activates it automatically."}
            </p>
          </div>
          {activated ? (
            <ToneBadge tone="success">
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} />
              Active
            </ToneBadge>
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
          <div className="dom-zone-meta">
            Zone ID: <code className="dom-code">{zoneId}</code>
          </div>
        )}
      </section>

      <section className="dom-panel">
        <div>
          <h3 className="dom-panel__title">Add a record</h3>
          <p className="dom-panel__desc">
            New records are sent to the registrar and go live once the zone is
            active.
          </p>
        </div>
        <form onSubmit={addRecord} className="dom-form" noValidate>
          <div className="dom-form-grid dom-form-grid--compact">
            <div className="dom-field">
              <label className="input-label" htmlFor="dns-type">
                Type
              </label>
              <select
                id="dns-type"
                className={fieldClass("type")}
                value={recordType}
                onChange={(e) => {
                  setRecordType(e.target.value);
                  clearFieldError("type");
                }}
                {...fieldAria("type")}
              >
                {["A", "AAAA", "CNAME", "NS", "MX", "TXT", "SRV"].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <FieldError id="dns-type-error" message={fieldErrors.type} />
            </div>
            <div className="dom-field">
              <label className="input-label" htmlFor="dns-host">
                Host / name
              </label>
              <input
                id="dns-host"
                className={fieldClass("host")}
                value={host}
                onChange={(e) => {
                  setHost(e.target.value);
                  clearFieldError("host");
                }}
                placeholder="@, www, _dmarc"
                autoComplete="off"
                spellCheck={false}
                {...fieldAria("host")}
              />
              <FieldError id="dns-host-error" message={fieldErrors.host} />
            </div>
            <div className="dom-field">
              <label className="input-label" htmlFor="dns-ttl">
                TTL (seconds)
              </label>
              <input
                id="dns-ttl"
                className={fieldClass("ttl")}
                value={ttl}
                onChange={(e) => {
                  setTtl(e.target.value);
                  clearFieldError("ttl");
                }}
                inputMode="numeric"
                placeholder="14400"
                {...fieldAria("ttl")}
              />
              <FieldError id="dns-ttl-error" message={fieldErrors.ttl} />
            </div>
            {(recordType === "MX" || recordType === "SRV") && (
              <div className="dom-field">
                <label className="input-label" htmlFor="dns-priority">
                  Priority
                </label>
                <input
                  id="dns-priority"
                  className={fieldClass("priority")}
                  value={priority}
                  onChange={(e) => {
                    setPriority(e.target.value);
                    clearFieldError("priority");
                  }}
                  inputMode="numeric"
                  placeholder="10"
                  {...fieldAria("priority")}
                />
                <FieldError
                  id="dns-priority-error"
                  message={fieldErrors.priority}
                />
              </div>
            )}
            {recordType === "SRV" && (
              <>
                <div className="dom-field">
                  <label className="input-label" htmlFor="dns-weight">
                    Weight
                  </label>
                  <input
                    id="dns-weight"
                    className={fieldClass("weight")}
                    value={weight}
                    onChange={(e) => {
                      setWeight(e.target.value);
                      clearFieldError("weight");
                    }}
                    inputMode="numeric"
                    placeholder="5"
                    {...fieldAria("weight")}
                  />
                  <FieldError
                    id="dns-weight-error"
                    message={fieldErrors.weight}
                  />
                </div>
                <div className="dom-field">
                  <label className="input-label" htmlFor="dns-port">
                    Port
                  </label>
                  <input
                    id="dns-port"
                    className={fieldClass("port")}
                    value={port}
                    onChange={(e) => {
                      setPort(e.target.value);
                      clearFieldError("port");
                    }}
                    inputMode="numeric"
                    placeholder="443"
                    {...fieldAria("port")}
                  />
                  <FieldError id="dns-port-error" message={fieldErrors.port} />
                </div>
              </>
            )}
            <div className="dom-field dom-span-full">
              <label className="input-label" htmlFor="dns-value">
                Value / target
              </label>
              <input
                id="dns-value"
                className={fieldClass("value")}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  clearFieldError("value");
                }}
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
                {...fieldAria("value")}
              />
              <FieldError id="dns-value-error" message={fieldErrors.value} />
            </div>
          </div>
          {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
          <div className="dom-form-actions">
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
      </section>

      <section className="dom-panel">
        <div className="dom-panel__head">
          <div>
            <h3 className="dom-panel__title">Records ({records.length})</h3>
            <p className="dom-panel__desc">
              DNS records managed through Koraa for this domain.
            </p>
          </div>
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
          <LoadingRow>Loading records…</LoadingRow>
        ) : records.length === 0 ? (
          <EmptyState
            compact
            description="No DNS records have been added through Koraa yet."
          />
        ) : (
          <div className="dom-dns-list">
            {records.map((record) => {
              const params = [
                record.priority != null ? `Priority ${record.priority}` : "",
                record.weight != null ? `Weight ${record.weight}` : "",
                record.port != null ? `Port ${record.port}` : "",
              ].filter(Boolean);
              return (
                <div key={record.id} className="dom-dns-record">
                  <div className="dom-dns-record__main">
                    <div className="dom-dns-record__head">
                      <ToneBadge tone="neutral">{record.type}</ToneBadge>
                      <span className="dom-dns-record__host">{record.host}</span>
                      <span className="dom-dns-record__ttl">
                        TTL {record.ttl}
                      </span>
                    </div>
                    <div className="dom-dns-record__value">{record.value}</div>
                    {params.length > 0 && (
                      <div className="dom-dns-record__params">
                        {params.join(" · ")}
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
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function DnssecPanel({ domainId }: { domainId: string }) {
  const [data, setData] = useState<DomainDnssecState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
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

  const clearFieldError = (key: string) => {
    if (!fieldErrors[key]) return;
    const next = { ...fieldErrors };
    delete next[key];
    setFieldErrors(next);
    if (!Object.keys(next).length) setFormError("");
  };

  const action = async (name: "generate" | "apply", label: string) => {
    setBusy(name);
    setError("");
    try {
      await domainApi.dnssecAction(domainId, { action: name });
      toast.success(`DNSSEC ${label} requested.`);
      await load();
    } catch (err) {
      setError(
        parseApiError(err, `Could not ${label} DNSSEC.`).message
      );
    } finally {
      setBusy(null);
    }
  };

  const addDs = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setFieldErrors({});
    const nextErrors: Record<string, string> = {};
    const tag = Number(keyTag);
    if (
      !keyTag.trim() ||
      !Number.isInteger(tag) ||
      tag < 1 ||
      tag > 65535
    ) {
      nextErrors.key_tag =
        "Enter a key tag as a whole number between 1 and 65535.";
    }
    const algorithmNumber = Number(algorithm);
    if (![2, 3, 7, 8, 13, 14, 15, 16].includes(algorithmNumber)) {
      nextErrors.algorithm = "Choose a valid DNSSEC algorithm.";
    }
    const digestTypeNumber = Number(digestType);
    if (![2, 4].includes(digestTypeNumber)) {
      nextErrors.digest_type =
        "Choose digest type 2 (SHA-256) or 4 (SHA-384).";
    }
    const cleanDigest = digest.replace(/\s+/g, "").toUpperCase();
    const expected = digestTypeNumber === 4 ? 96 : 64;
    if (!cleanDigest) {
      nextErrors.digest = "Enter the DS digest from your DNS provider.";
    } else if (!/^[0-9A-F]+$/.test(cleanDigest) || cleanDigest.length !== expected) {
      nextErrors.digest = `Digest must be ${expected} hexadecimal characters for this digest type.`;
    }
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      setFormError(Object.values(nextErrors).join(" "));
      focusFirstField(nextErrors, DS_FIELD_IDS);
      return;
    }

    setBusy("add");
    try {
      await domainApi.dnssecAction(domainId, {
        action: "add",
        key_tag: tag,
        algorithm: algorithmNumber,
        digest_type: digestTypeNumber,
        digest: cleanDigest,
      });
      toast.success("DS record added.");
      setKeyTag("");
      setDigest("");
      setFieldErrors({});
      setFormError("");
      await load();
    } catch (err) {
      const parsed = parseApiError(err, "Could not add this DS record.");
      setFormError(parsed.message);
      const nextFieldErrors = Object.keys(parsed.fieldErrors).length
        ? parsed.fieldErrors
        : inferDsFieldErrors(parsed.message);
      setFieldErrors(nextFieldErrors);
      focusFirstField(nextFieldErrors, DS_FIELD_IDS);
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

  const fieldClass = (key: string) =>
    `input${fieldErrors[key] ? " input-error" : ""}`;
  const fieldAria = (key: string) => ({
    "aria-invalid": fieldErrors[key] ? (true as const) : undefined,
    "aria-describedby": fieldErrors[key] ? `ds-${key}-error` : undefined,
  });

  return (
    <div className="dom-stack">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <section className="dom-panel">
        <div className="dom-panel__head">
          <div>
            <h3 className="dom-panel__title">DNSSEC</h3>
            <p className="dom-panel__desc">
              Generate keys or publish DS records for your domain. Status is
              reported by the registry.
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
          <LoadingRow>Loading DNSSEC status…</LoadingRow>
        ) : (
          <div className="dom-panel__body">
            <div className="dom-badge-row">
              {listing.nameserver_mode != null && (
                <ToneBadge tone="neutral">
                  Nameservers: {String(listing.nameserver_mode)}
                </ToneBadge>
              )}
              {listing.generation_state != null && (
                <ToneBadge tone="neutral">
                  State: {String(listing.generation_state)}
                </ToneBadge>
              )}
              {listing.has_unapplied_records === true && (
                <ToneBadge tone="warning">Unapplied records</ToneBadge>
              )}
              {status.enabled === true && (
                <ToneBadge tone="success">DNSSEC enabled</ToneBadge>
              )}
              {status.enabled === false && (
                <ToneBadge tone="neutral">DNSSEC disabled</ToneBadge>
              )}
            </div>
            {typeof status.error === "string" && isSafeServerMessage(status.error) && (
              <p className="dom-section-desc" style={{ margin: 0 }}>
                Status unavailable: {status.error}
              </p>
            )}
            {typeof status.error === "string" && !isSafeServerMessage(status.error) && (
              <p className="dom-section-desc" style={{ margin: 0 }}>
                Status unavailable right now. Please try again later.
              </p>
            )}

            {statusEntries.length > 0 && (
              <div className="dom-status-grid">
                {statusEntries.map(([key, val]) => (
                  <div key={key} className="dom-status-item">
                    <div className="dom-status-item__label">
                      {key.replace(/_/g, " ")}
                    </div>
                    <div className="dom-status-item__value">
                      {String(val)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="dom-actions">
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
          </div>
        )}
      </section>

      <section className="dom-panel">
        <h3 className="dom-panel__title">DS records ({records.length})</h3>
        {loading ? (
          <LoadingRow>Loading DS records…</LoadingRow>
        ) : records.length === 0 ? (
          <EmptyState
            compact
            description="No DS records are published for this domain."
          />
        ) : (
          <div className="dom-ds-list">
            {records.map((record, index) => (
              <div
                key={String(record.ds_id ?? record.id ?? index)}
                className="dom-ds-card"
              >
                <div className="dom-ds-grid">
                  {record.key_tag != null && (
                    <div>
                      <div className="dom-ds-item__label">Key tag</div>
                      <div className="dom-ds-item__value">
                        {String(record.key_tag)}
                      </div>
                    </div>
                  )}
                  {record.algorithm != null && (
                    <div>
                      <div className="dom-ds-item__label">Algorithm</div>
                      <div className="dom-ds-item__value">
                        {String(record.algorithm)}
                      </div>
                    </div>
                  )}
                  {record.digest_type != null && (
                    <div>
                      <div className="dom-ds-item__label">Digest type</div>
                      <div className="dom-ds-item__value">
                        {String(record.digest_type)}
                      </div>
                    </div>
                  )}
                  {record.status != null && (
                    <div>
                      <div className="dom-ds-item__label">Status</div>
                      <div className="dom-ds-item__value">
                        {String(record.status)}
                      </div>
                    </div>
                  )}
                  {record.digest != null && (
                    <div style={{ gridColumn: "1 / -1" }}>
                      <div className="dom-ds-item__label">Digest</div>
                      <div className="dom-ds-item__value dom-ds-item__value--code">
                        {String(record.digest)}
                      </div>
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
      </section>

      <section className="dom-panel">
        <div>
          <h3 className="dom-panel__title">Add a DS record</h3>
          <p className="dom-panel__desc">
            Use this when your DNS is hosted externally and you have a DS record
            from your DNS provider.
          </p>
        </div>
        <form onSubmit={addDs} className="dom-form" noValidate>
          <div className="dom-form-grid dom-form-grid--compact">
            <div className="dom-field">
              <label className="input-label" htmlFor="ds-key-tag">
                Key tag *
              </label>
              <input
                id="ds-key-tag"
                className={fieldClass("key_tag")}
                value={keyTag}
                onChange={(e) => {
                  setKeyTag(e.target.value);
                  clearFieldError("key_tag");
                }}
                inputMode="numeric"
                placeholder="12345"
                {...fieldAria("key_tag")}
              />
              <FieldError id="ds-key_tag-error" message={fieldErrors.key_tag} />
            </div>
            <div className="dom-field">
              <label className="input-label" htmlFor="ds-algorithm">
                Algorithm *
              </label>
              <select
                id="ds-algorithm"
                className={fieldClass("algorithm")}
                value={algorithm}
                onChange={(e) => {
                  setAlgorithm(e.target.value);
                  clearFieldError("algorithm");
                }}
                {...fieldAria("algorithm")}
              >
                {[2, 3, 7, 8, 13, 14, 15, 16].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <FieldError id="ds-algorithm-error" message={fieldErrors.algorithm} />
            </div>
            <div className="dom-field">
              <label className="input-label" htmlFor="ds-digest-type">
                Digest type *
              </label>
              <select
                id="ds-digest-type"
                className={fieldClass("digest_type")}
                value={digestType}
                onChange={(e) => {
                  setDigestType(e.target.value);
                  clearFieldError("digest_type");
                }}
                {...fieldAria("digest_type")}
              >
                <option value="2">2 — SHA-256</option>
                <option value="4">4 — SHA-384</option>
              </select>
              <FieldError
                id="ds-digest_type-error"
                message={fieldErrors.digest_type}
              />
            </div>
          </div>
          <div className="dom-field">
            <label className="input-label" htmlFor="ds-digest">
              Digest *
            </label>
            <textarea
              id="ds-digest"
              className={fieldClass("digest")}
              rows={3}
              value={digest}
              onChange={(e) => {
                setDigest(e.target.value);
                clearFieldError("digest");
              }}
              placeholder={
                digestType === "2"
                  ? "64 hexadecimal characters"
                  : "96 hexadecimal characters"
              }
              spellCheck={false}
              {...fieldAria("digest")}
            />
            <FieldError id="ds-digest-error" message={fieldErrors.digest} />
          </div>
          {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
          <div className="dom-form-actions">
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
      </section>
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
    <section className="dom-panel">
      <div className="dom-panel__head">
        <div>
          <h3 className="dom-panel__title">Activity</h3>
          <p className="dom-panel__desc">
            Recent changes and registrar actions recorded for this domain.
          </p>
        </div>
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
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {loading ? (
        <LoadingRow>Loading activity…</LoadingRow>
      ) : items.length === 0 ? (
        <EmptyState
          compact
          description="No activity recorded for this domain yet."
        />
      ) : (
        <div className="dom-activity-list">
          {items.map((item) => (
            <div key={item.id} className="dom-activity-item">
              <HugeiconsIcon
                icon={item.success ? CheckmarkCircle02Icon : AlertCircleIcon}
                size={17}
                className={`dom-activity-item__icon ${
                  item.success
                    ? "dom-activity-item__icon--success"
                    : "dom-activity-item__icon--danger"
                }`}
              />
              <div className="dom-activity-item__body">
                <div className="dom-activity-item__message">{item.message}</div>
                <div className="dom-activity-item__meta">
                  <span>{item.action}</span>
                  <span aria-hidden="true">·</span>
                  <span>{fmtDateTime(item.created_at)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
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
  const [dnsTab, setDnsTab] = useState<DnsTab>("nameservers");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const [nsText, setNsText] = useState("");
  const [nsError, setNsError] = useState("");
  const [nsFieldError, setNsFieldError] = useState("");

  const [renewYears, setRenewYears] = useState(1);
  const [renewOrder, setRenewOrder] = useState<DomainOrder | null>(null);
  const [renewError, setRenewError] = useState("");
  const [renewFieldErrors, setRenewFieldErrors] = useState<Record<string, string>>({});

  const [assignContactId, setAssignContactId] = useState("");
  const [editingContact, setEditingContact] = useState(false);
  const [contactError, setContactError] = useState("");
  const [assignFieldError, setAssignFieldError] = useState("");

  const [storeId, setStoreId] = useState(stores[0]?.id || "");
  const [storeError, setStoreError] = useState("");
  const [storeFieldError, setStoreFieldError] = useState("");

  useEffect(() => {
    setCurrent(domain);
  }, [domain]);

  useEffect(() => {
    setCurrent(domain);
    setTab("overview");
    setDnsTab("nameservers");
    setError("");
    setNsError("");
    setNsFieldError("");
    setRenewOrder(null);
    setRenewError("");
    setRenewFieldErrors({});
    setEditingContact(false);
    setContactError("");
    setAssignFieldError("");
    setStoreError("");
    setStoreFieldError("");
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
      const message = apiError(
        err,
        "The registrar request failed. Please try again."
      );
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
    setNsFieldError("");
    const list = parseNameservers(nsText);
    if (list.length < 2) {
      const message =
        "Enter at least two nameservers, such as ns1.example.com and ns2.example.com.";
      setNsError(message);
      setNsFieldError(message);
      focusById("nameserver-list");
      return;
    }
    setBusy("nameservers");
    try {
      const { data } = await domainApi.setNameservers(current.id, list);
      setCurrent(data);
      await Promise.resolve(onChanged());
      toast.success("Nameservers updated.");
    } catch (err) {
      const parsed = parseApiError(err, "Could not update nameservers.");
      setNsError(parsed.message);
      setNsFieldError(parsed.fieldErrors.nameservers || parsed.message);
      focusById("nameserver-list");
    } finally {
      setBusy(null);
    }
  };

  const createRenewal = async (e: React.FormEvent) => {
    e.preventDefault();
    setRenewError("");
    setRenewFieldErrors({});
    if (!Number.isInteger(renewYears) || renewYears < 1 || renewYears > 10) {
      const message = "Choose a renewal term between 1 and 10 years.";
      setRenewError(message);
      setRenewFieldErrors({ years: message });
      focusById("renew-years");
      return;
    }
    setBusy("renew");
    try {
      const { data } = await domainApi.renew(current.id, { years: renewYears });
      setRenewOrder(data);
      await Promise.resolve(onChanged());
    } catch (err) {
      const parsed = parseApiError(err, "Could not create the renewal order.");
      setRenewError(parsed.message);
      const nextErrors = { ...parsed.fieldErrors };
      if (!Object.keys(parsed.fieldErrors).length && /year|term/i.test(parsed.message)) {
        nextErrors.years = parsed.message;
      }
      setRenewFieldErrors(nextErrors);
      if (nextErrors.years) focusById("renew-years");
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
    setAssignFieldError("");
    if (!assignContactId) {
      const message = "Choose a registrant contact from the list.";
      setContactError(message);
      setAssignFieldError(message);
      focusById("assign-contact");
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
      const parsed = parseApiError(
        err,
        "Could not update the registrant contact."
      );
      setContactError(parsed.message);
      const inline =
        parsed.fieldErrors.contact_id ||
        (/contact/i.test(parsed.message) ? parsed.message : "");
      setAssignFieldError(inline);
      if (inline) focusById("assign-contact");
    } finally {
      setBusy(null);
    }
  };

  const updateContactFields = async (payload: DomainContactPayload) => {
    setContactError("");
    setAssignFieldError("");
    const fields = {
      name: payload.name,
      company: payload.company,
      email: payload.email,
      address_1: payload.address_1,
      address_2: payload.address_2,
      address_3: payload.address_3,
      city: payload.city,
      state: payload.state,
      ccode: payload.ccode,
      zipcode: payload.zipcode,
      phone_cc: payload.phone_cc,
      phone: payload.phone,
      fax_cc: payload.fax_cc,
      fax: payload.fax,
    };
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
    setStoreFieldError("");
    if (!storeId) {
      const message = "Choose a store to connect this domain to.";
      setStoreError(message);
      setStoreFieldError(message);
      focusById("connect-store-select");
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
      toast.success("Domain connected to store.");
    } catch (err) {
      const parsed = parseApiError(
        err,
        "Could not connect this domain to the store."
      );
      setStoreError(parsed.message);
      const inline =
        parsed.fieldErrors.store_id ||
        (/store/i.test(parsed.message) ? parsed.message : "");
      setStoreFieldError(inline);
      if (inline) focusById("connect-store-select");
    } finally {
      setBusy(null);
    }
  };

  const statusMeta = domainStatusMeta(current.status);
  const isSuspended = current.status === "suspended";

  const detailInfo = [
    { label: "Extension", value: `.${current.tld}` },
    { label: "Status", value: statusMeta.label },
    { label: "Registered", value: fmtDate(current.registered_at) },
    { label: "Expiry", value: fmtDate(current.expires_at) },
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
  ];

  return (
    <div className="dom-stack">
      <div className="dom-detail-head">
        <div className="dom-detail-head__main">
          <button
            type="button"
            className="btn btn-ghost btn-sm dom-back-btn"
            onClick={onBack}
          >
            <HugeiconsIcon icon={ArrowLeft02Icon} size={15} />
            All domains
          </button>
          <div className="dom-detail-title-row">
            <h2>{current.domain}</h2>
            <ToneBadge tone={statusMeta.tone}>{statusMeta.label}</ToneBadge>
          </div>
          <div className="dom-detail-sub">
            Expires {fmtDate(current.expires_at)}
            {current.last_synced_at
              ? ` · Last synced ${fmtDateTime(current.last_synced_at)}`
              : ""}
          </div>
        </div>

        <div className="dom-actions">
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
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div
        role="tablist"
        aria-label="Domain management sections"
        className="dom-tabs"
      >
        {DETAIL_TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              className="dom-tab"
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "overview" && (
        <div className="dom-overview-grid">
          <div className="dom-overview-main">
            <section className="dom-panel">
              <div className="dom-panel__head">
                <div>
                  <h3 className="dom-panel__title">Domain details</h3>
                  <p className="dom-panel__desc">
                    Registration status and key settings at a glance.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setTab("renewal")}
                >
                  <HugeiconsIcon icon={Clock01Icon} size={14} />
                  Renew domain
                </button>
              </div>
              <div className="dom-info-grid">
                {detailInfo.map((row) => (
                  <div key={row.label} className="dom-info-item">
                    <div className="dom-info-item__label">{row.label}</div>
                    <div className="dom-info-item__value">{row.value}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="dom-panel">
              <div>
                <h3 className="dom-panel__title">Protection & renewal</h3>
                <p className="dom-panel__desc">
                  Control automatic renewal, transfer locking and WHOIS privacy
                  for this domain.
                </p>
              </div>
              <div className="dom-toggle-list">
                {[
                  {
                    key: "auto-renew",
                    title: "Automatic renewal",
                    desc: "Keep this domain registered by renewing it automatically before expiry.",
                    enabled: current.auto_renew,
                    run: (next: boolean) =>
                      runDomainAction(
                        "auto-renew",
                        () =>
                          domainApi
                            .setAutoRenew(current.id, next)
                            .then((r) => r.data),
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
                        () =>
                          domainApi
                            .setWhoisPrivacy(current.id, next)
                            .then((r) => r.data),
                        `WHOIS privacy ${next ? "enabled" : "disabled"}.`
                      ),
                  },
                ].map((row) => (
                  <div key={row.key} className="dom-toggle-row">
                    <div className="dom-toggle-row__text">
                      <div className="dom-toggle-row__title">{row.title}</div>
                      <div className="dom-toggle-row__desc">{row.desc}</div>
                    </div>
                    <div className="dom-toggle-row__actions">
                      <ToneBadge tone={row.enabled ? "success" : "neutral"}>
                        {row.enabled ? "On" : "Off"}
                      </ToneBadge>
                      <button
                        type="button"
                        className={`btn btn-sm ${row.enabled ? "btn-secondary" : "btn-primary"}`}
                        onClick={() => row.run(!row.enabled)}
                        disabled={busy === row.key}
                      >
                        {busy === row.key ? (
                          <HugeiconsIcon
                            icon={Loading03Icon}
                            size={14}
                            className="spin"
                          />
                        ) : null}
                        {row.enabled ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <hr className="dom-divider" />
              <div className="dom-actions">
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
                    icon={
                      busy === "resend-verification" ? Loading03Icon : Edit02Icon
                    }
                    size={14}
                    className={
                      busy === "resend-verification" ? "spin" : undefined
                    }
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
            </section>
          </div>

          <div className="dom-overview-side">
            <section className="dom-panel">
              <div className="dom-panel__head">
                <div>
                  <h3 className="dom-panel__title">Nameservers</h3>
                  <p className="dom-panel__desc">
                    The DNS servers currently handling this domain.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setDnsTab("nameservers");
                    setTab("dns");
                  }}
                >
                  Manage
                </button>
              </div>
              {current.nameservers?.length ? (
                <div className="dom-ns-chips">
                  {current.nameservers.map((ns) => (
                    <code key={ns} className="dom-chip">
                      {ns}
                    </code>
                  ))}
                </div>
              ) : (
                <p className="dom-section-desc" style={{ margin: 0 }}>
                  Using Koraa default nameservers.
                </p>
              )}
            </section>

            <section className="dom-panel">
              <div>
                <h3 className="dom-panel__title">Connected store</h3>
                <p className="dom-panel__desc">
                  Point this domain at one of your Koraa storefronts. Connecting
                  replaces any other custom domain currently attached to that
                  store.
                </p>
              </div>
              {current.store_name && (
                <div className="dom-key-value">
                  <span className="dom-key-value__label">Currently connected</span>
                  <span>{current.store_name}</span>
                </div>
              )}
              <form onSubmit={connectStore} className="dom-form" noValidate>
                <div className="dom-field">
                  <label className="input-label" htmlFor="connect-store-select">
                    Store
                  </label>
                  <select
                    id="connect-store-select"
                    className={`input${storeFieldError ? " input-error" : ""}`}
                    value={storeId}
                    onChange={(e) => {
                      setStoreId(e.target.value);
                      if (storeFieldError || storeError) {
                        setStoreFieldError("");
                        setStoreError("");
                      }
                    }}
                    disabled={!stores.length}
                    aria-invalid={storeFieldError ? true : undefined}
                    aria-describedby={
                      storeFieldError ? "connect-store-error" : undefined
                    }
                  >
                    {stores.length === 0 && (
                      <option value="">No stores available</option>
                    )}
                    {stores.map((store) => (
                      <option key={store.id} value={store.id}>
                        {store.name}
                      </option>
                    ))}
                  </select>
                  <FieldError
                    id="connect-store-error"
                    message={storeFieldError}
                  />
                </div>
                {storeError && (
                  <InlineAlert tone="danger">{storeError}</InlineAlert>
                )}
                <div className="dom-form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busy === "connect-store" || !stores.length}
                  >
                    {busy === "connect-store" ? (
                      <HugeiconsIcon
                        icon={Loading03Icon}
                        size={15}
                        className="spin"
                      />
                    ) : (
                      <HugeiconsIcon icon={GlobalIcon} size={15} />
                    )}
                    Connect domain
                  </button>
                </div>
              </form>
              {!stores.length && (
                <p className="dom-form-footnote">
                  You do not have a store you can manage yet.
                </p>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === "renewal" && (
        <section className="dom-panel">
          <div className="dom-panel__head">
            <div>
              <h3 className="dom-panel__title">Renew {current.domain}</h3>
              <p className="dom-panel__desc">
                Current expiry: <strong>{fmtDate(current.expires_at)}</strong>.
                Renewal adds the selected term to your registration once payment
                is confirmed.
              </p>
            </div>
            <ToneBadge tone={statusMeta.tone}>{statusMeta.label}</ToneBadge>
          </div>
          {renewOrder ? (
            <div className="dom-panel__body">
              <div className="dom-order-preview">
                <div>
                  <div className="dom-order-preview__domain">
                    {renewOrder.domain}
                  </div>
                  <div className="dom-order-preview__meta">
                    Renewal · {renewOrder.years} year
                    {renewOrder.years === 1 ? "" : "s"}
                  </div>
                </div>
                <div>
                  <div className="dom-order-preview__label">Amount due</div>
                  <div className="dom-order-preview__amount">
                    {fmtXaf(renewOrder.amount, renewOrder.currency)}
                  </div>
                </div>
              </div>
              <OrderPayControl
                order={renewOrder}
                defaultPhone={defaultPhone}
                autoStart
                onUpdated={onChanged}
                onSuccess={handleRenewSuccess}
              />
              <div className="dom-actions">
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
            <form onSubmit={createRenewal} className="dom-form" noValidate>
              <div className="dom-form-grid dom-form-grid--compact">
                <div className="dom-field">
                  <label className="input-label" htmlFor="renew-years">
                    Renewal term
                  </label>
                  <select
                    id="renew-years"
                    className={`input${renewFieldErrors.years ? " input-error" : ""}`}
                    value={renewYears}
                    onChange={(e) => {
                      setRenewYears(Number(e.target.value));
                      if (renewFieldErrors.years) {
                        setRenewFieldErrors({});
                        setRenewError("");
                      }
                    }}
                    aria-invalid={renewFieldErrors.years ? true : undefined}
                    aria-describedby={
                      renewFieldErrors.years ? "renew-years-error" : undefined
                    }
                  >
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n} year{n === 1 ? "" : "s"}
                      </option>
                    ))}
                  </select>
                  <FieldError
                    id="renew-years-error"
                    message={renewFieldErrors.years}
                  />
                </div>
              </div>
              {renewError && <InlineAlert tone="danger">{renewError}</InlineAlert>}
              <div className="dom-form-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy === "renew"}
                >
                  {busy === "renew" ? (
                    <HugeiconsIcon
                      icon={Loading03Icon}
                      size={16}
                      className="spin"
                    />
                  ) : null}
                  Continue to payment
                </button>
              </div>
              <p className="dom-form-footnote">
                The final price is calculated from the live registrar quote when
                you continue.
              </p>
            </form>
          )}
        </section>
      )}

      {tab === "dns" && (
        <div className="dom-stack">
          <div
            role="tablist"
            aria-label="DNS settings"
            className="dom-subtabs"
          >
            {DNS_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={dnsTab === t.id}
                className="dom-subtab"
                onClick={() => setDnsTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {dnsTab === "nameservers" && (
            <section className="dom-panel">
              <div>
                <h3 className="dom-panel__title">Nameservers</h3>
                <p className="dom-panel__desc">
                  Enter two or more nameservers, one per line or comma separated.
                  Changing nameservers takes effect at the registry and may take
                  time to propagate.
                </p>
              </div>
              <form onSubmit={saveNameservers} className="dom-form" noValidate>
                <div className="dom-field">
                  <label className="input-label" htmlFor="nameserver-list">
                    Nameservers
                  </label>
                  <textarea
                    id="nameserver-list"
                    className={`input${nsFieldError ? " input-error" : ""}`}
                    rows={4}
                    value={nsText}
                    onChange={(e) => {
                      setNsText(e.target.value);
                      if (nsFieldError || nsError) {
                        setNsFieldError("");
                        setNsError("");
                      }
                    }}
                    placeholder={"ns1.camoogroup.com\nns2.camoogroup.com"}
                    spellCheck={false}
                    autoComplete="off"
                    aria-invalid={nsFieldError ? true : undefined}
                    aria-describedby={
                      nsFieldError ? "nameservers-error" : undefined
                    }
                  />
                  <FieldError id="nameservers-error" message={nsFieldError} />
                  <p className="input-hint" style={{ marginTop: 6 }}>
                    One hostname per line, or separate them with commas. Use at
                    least two and no more than five nameservers.
                  </p>
                </div>
                {nsError && <InlineAlert tone="danger">{nsError}</InlineAlert>}
                <div className="dom-form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busy === "nameservers"}
                  >
                    {busy === "nameservers" ? (
                      <HugeiconsIcon
                        icon={Loading03Icon}
                        size={16}
                        className="spin"
                      />
                    ) : null}
                    Save nameservers
                  </button>
                </div>
              </form>
            </section>
          )}

          {dnsTab === "dns-records" && (
            <DnsRecordsPanel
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

          {dnsTab === "dnssec" && <DnssecPanel domainId={current.id} />}
        </div>
      )}

      {tab === "contact" && (
        <div className="dom-stack">
          {contactError && <InlineAlert tone="danger">{contactError}</InlineAlert>}
          <section className="dom-panel">
            <div className="dom-panel__head">
              <div>
                <h3 className="dom-panel__title">Current registrant contact</h3>
                <p className="dom-panel__desc">
                  The registrar uses these details for ownership verification
                  and official notices.
                </p>
              </div>
              {currentContact && !editingContact && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setContactError("");
                    setAssignFieldError("");
                    setEditingContact(true);
                  }}
                >
                  <HugeiconsIcon icon={Edit02Icon} size={14} />
                  Edit details
                </button>
              )}
            </div>

            {contactsLoading && !currentContact ? (
              <LoadingRow>Loading contact…</LoadingRow>
            ) : currentContact ? (
              editingContact ? (
                <ContactForm
                  initial={currentContact}
                  submitLabel="Save contact details"
                  onSubmit={updateContactFields}
                  onCancel={() => setEditingContact(false)}
                />
              ) : (
                <div className="dom-contact-summary">
                  <div className="dom-contact-summary__main">
                    <div className="dom-contact-name">
                      {currentContact.name}
                      {currentContact.is_default && (
                        <ToneBadge tone="brand">Default</ToneBadge>
                      )}
                    </div>
                    <div className="dom-contact-lines">
                      <div>{currentContact.email}</div>
                      <div>
                        {currentContact.address_1}
                        {currentContact.address_2
                          ? `, ${currentContact.address_2}`
                          : ""}
                        {currentContact.address_3
                          ? `, ${currentContact.address_3}`
                          : ""}
                      </div>
                      <div>
                        {currentContact.city}, {currentContact.state}{" "}
                        {currentContact.zipcode}, {currentContact.ccode}
                      </div>
                      <div>
                        +{currentContact.phone_cc} {currentContact.phone}
                      </div>
                    </div>
                  </div>
                </div>
              )
            ) : (
              <EmptyState
                compact
                description="This domain has no saved contact. Choose an existing contact below or add one from the Contacts tab."
              />
            )}
          </section>

          <section className="dom-panel">
            <div>
              <h3 className="dom-panel__title">Use another contact</h3>
              <p className="dom-panel__desc">
                Switch the registrant contact for this domain to another saved
                contact.
              </p>
            </div>
            {contacts.length === 0 ? (
              <EmptyState
                compact
                description="You have no saved contacts yet. Add one from the Contacts tab."
              />
            ) : (
              <form onSubmit={assignContact} className="dom-form" noValidate>
                <div className="dom-field" style={{ maxWidth: 520 }}>
                  <label className="input-label" htmlFor="assign-contact">
                    Registrant contact
                  </label>
                  <select
                    id="assign-contact"
                    className={`input${assignFieldError ? " input-error" : ""}`}
                    value={assignContactId}
                    onChange={(e) => {
                      setAssignContactId(e.target.value);
                      if (assignFieldError || contactError) {
                        setAssignFieldError("");
                        setContactError("");
                      }
                    }}
                    aria-invalid={assignFieldError ? true : undefined}
                    aria-describedby={
                      assignFieldError ? "assign-contact-error" : undefined
                    }
                  >
                    {contacts.map((contact) => (
                      <option key={contact.id} value={contact.id}>
                        {contact.name} — {contact.email}
                        {contact.is_default ? " (default)" : ""}
                      </option>
                    ))}
                  </select>
                  <FieldError
                    id="assign-contact-error"
                    message={assignFieldError}
                  />
                </div>
                <div className="dom-form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busy === "assign-contact" || !assignContactId}
                  >
                    {busy === "assign-contact" ? (
                      <HugeiconsIcon
                        icon={Loading03Icon}
                        size={15}
                        className="spin"
                      />
                    ) : null}
                    Use this contact
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}

      {tab === "activity" && <ActivityPanel domainId={current.id} />}
    </div>
  );
}
