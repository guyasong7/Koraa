"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import type { DomainContactPayload } from "@/lib/api";
import { apiError } from "./utils";

export const EMPTY_CONTACT: DomainContactPayload = {
  is_default: true,
  name: "",
  company: "",
  email: "",
  address_1: "",
  address_2: "",
  address_3: "",
  city: "",
  state: "",
  ccode: "CM",
  zipcode: "0000",
  phone_cc: "237",
  phone: "",
  fax_cc: "",
  fax: "",
};

type FormState = Required<DomainContactPayload>;

function toFormState(initial?: Partial<DomainContactPayload>): FormState {
  const merged = { ...EMPTY_CONTACT, ...(initial || {}) };
  return {
    is_default: merged.is_default ?? true,
    name: merged.name ?? "",
    company: merged.company ?? "",
    email: merged.email ?? "",
    address_1: merged.address_1 ?? "",
    address_2: merged.address_2 ?? "",
    address_3: merged.address_3 ?? "",
    city: merged.city ?? "",
    state: merged.state ?? "",
    ccode: merged.ccode || "CM",
    zipcode: merged.zipcode || "0000",
    phone_cc: merged.phone_cc || "237",
    phone: merged.phone ?? "",
    fax_cc: merged.fax_cc ?? "",
    fax: merged.fax ?? "",
  };
}

export default function ContactForm({
  initial,
  submitLabel = "Save contact",
  onSubmit,
  onCancel,
  embedded = false,
}: {
  initial?: Partial<DomainContactPayload>;
  submitLabel?: string;
  onSubmit: (payload: DomainContactPayload) => Promise<void>;
  onCancel?: () => void;
  /**
   * Render as a plain section instead of a <form>. Used when the contact
   * form sits inside the checkout form, where nested forms are invalid HTML
   * and would cause submissions to bypass React and reload the page.
   */
  embedded?: boolean;
}) {
  const [form, setForm] = useState<FormState>(() => toFormState(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (key: keyof FormState, value: string | boolean) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError("");
    const missing: string[] = [];
    if (form.name.trim().length < 2) missing.push("full name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) missing.push("a valid email");
    if (form.address_1.trim().length < 3) missing.push("street address");
    if (form.city.trim().length < 2) missing.push("city");
    if (form.state.trim().length < 2) missing.push("state / region");
    if (form.phone.replace(/\D/g, "").length < 4) missing.push("phone number");
    if (missing.length) {
      setError(`Please provide ${missing.join(", ")}.`);
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        is_default: form.is_default,
        name: form.name.trim(),
        company: form.company.trim() || "N/A",
        email: form.email.trim(),
        address_1: form.address_1.trim(),
        address_2: form.address_2.trim(),
        address_3: form.address_3.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        ccode: (form.ccode || "CM").trim().toUpperCase(),
        zipcode: form.zipcode.trim() || "0000",
        phone_cc: form.phone_cc.replace(/\D/g, "") || "237",
        phone: form.phone.replace(/\D/g, ""),
        fax_cc: form.fax_cc.replace(/\D/g, ""),
        fax: form.fax.replace(/\D/g, ""),
      });
    } catch (err) {
      setError(apiError(err, "Could not save this contact."));
    } finally {
      setSaving(false);
    }
  };

  const field = (
    key: keyof FormState,
    label: string,
    opts: {
      required?: boolean;
      type?: string;
      placeholder?: string;
      autoComplete?: string;
      inputMode?: "text" | "tel" | "email" | "numeric";
      full?: boolean;
    } = {}
  ) => (
    <div style={{ gridColumn: opts.full ? "1 / -1" : undefined }}>
      <label className="input-label" htmlFor={`contact-${key}`}>
        {label}
        {opts.required ? " *" : ""}
      </label>
      <input
        id={`contact-${key}`}
        className="input"
        type={opts.type || "text"}
        value={String(form[key] ?? "")}
        onChange={(e) => set(key, e.target.value)}
        placeholder={opts.placeholder}
        autoComplete={opts.autoComplete || "off"}
        inputMode={opts.inputMode}
        required={opts.required}
      />
    </div>
  );

  const handleEmbeddedKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter") return;
    const target = e.target as HTMLElement;
    if (
      target instanceof HTMLInputElement &&
      target.type !== "checkbox"
    ) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const content = (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 14,
        }}
      >
        {field("name", "Full name", { required: true, autoComplete: "name" })}
        {field("email", "Email", { required: true, type: "email", autoComplete: "email" })}
        {field("company", "Company (optional)", { full: true })}
        {field("address_1", "Street address", { required: true, full: true, autoComplete: "address-line1" })}
        {field("address_2", "Address line 2 (optional)")}
        {field("address_3", "Address line 3 (optional)")}
        {field("city", "City", { required: true, autoComplete: "address-level2" })}
        {field("state", "State / region", { required: true, autoComplete: "address-level1" })}
        {field("ccode", "Country code", { required: true, placeholder: "CM" })}
        {field("zipcode", "Postal code", { required: true, placeholder: "0000" })}
        {field("phone_cc", "Phone country code", { required: true, placeholder: "237", inputMode: "numeric" })}
        {field("phone", "Phone number", { required: true, placeholder: "6 70 00 00 00", inputMode: "tel", autoComplete: "tel-national" })}
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
        <input
          type="checkbox"
          checked={form.is_default}
          onChange={(e) => set("is_default", e.target.checked)}
        />
        Use as my default registrant contact
      </label>

      {error && (
        <p role="alert" style={{ margin: 0, color: "var(--danger-text)", fontSize: 14 }}>
          {error}
        </p>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button
          type={embedded ? "button" : "submit"}
          className="btn btn-primary"
          disabled={saving}
          onClick={embedded ? () => void handleSubmit() : undefined}
        >
          {saving ? (
            <>
              <HugeiconsIcon icon={Loading03Icon} size={16} className="spin" />
              Saving…
            </>
          ) : (
            submitLabel
          )}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );

  if (embedded) {
    return <div onKeyDown={handleEmbeddedKeyDown}>{content}</div>;
  }

  return <form onSubmit={handleSubmit}>{content}</form>;
}
