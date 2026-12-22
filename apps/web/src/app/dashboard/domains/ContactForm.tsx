"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import type { DomainContactPayload } from "@/lib/api";
import { FieldError, InlineAlert } from "./DomainUi";
import { parseApiError } from "./utils";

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

const FIELD_LABELS: Record<string, string> = {
  name: "Full name",
  email: "Email",
  company: "Company",
  address_1: "Street address",
  address_2: "Address line 2",
  address_3: "Address line 3",
  city: "City",
  state: "State / region",
  ccode: "Country code",
  zipcode: "Postal code",
  phone_cc: "Phone country code",
  phone: "Phone number",
  fax_cc: "Fax country code",
  fax: "Fax number",
};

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

function validateContact(form: FormState): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.name.trim().length < 2) {
    errors.name = "Full name must be at least 2 characters.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = "Enter a valid email address, such as name@example.com.";
  }
  if (form.address_1.trim().length < 3) {
    errors.address_1 = "Street address must be at least 3 characters.";
  }
  if (form.city.trim().length < 2) {
    errors.city = "City must be at least 2 characters.";
  }
  if (form.state.trim().length < 2) {
    errors.state = "State or region must be at least 2 characters.";
  }
  if (!/^[A-Za-z]{2}$/.test(form.ccode.trim())) {
    errors.ccode = "Use a two-letter country code, such as CM.";
  }
  if (!form.zipcode.trim()) {
    errors.zipcode = "Enter the postal code, such as 0000.";
  }
  const phoneCc = form.phone_cc.replace(/\D/g, "");
  if (phoneCc.length < 1 || phoneCc.length > 3) {
    errors.phone_cc = "Phone country code must be 1–3 digits, such as 237.";
  }
  const phone = form.phone.replace(/\D/g, "");
  if (phone.length < 4 || phone.length > 12) {
    errors.phone =
      "Phone number must be 4–12 digits, such as 670 00 00 00.";
  }
  if (form.fax_cc.replace(/\D/g, "").length > 3) {
    errors.fax_cc = "Fax country code must be at most 3 digits.";
  }
  const fax = form.fax.replace(/\D/g, "");
  if (fax && (fax.length < 4 || fax.length > 12)) {
    errors.fax = "Fax number must be 4–12 digits.";
  }
  return errors;
}

function summarizeErrors(errors: Record<string, string>): string {
  const keys = Object.keys(errors);
  if (!keys.length) return "";
  if (keys.length === 1) return errors[keys[0]];
  const labels = keys.map((key) => FIELD_LABELS[key] || key);
  return `Please fix the highlighted fields: ${labels.join(", ")}.`;
}

function focusFirstError(errors: Record<string, string>) {
  const first = Object.keys(errors)[0];
  if (!first) return;
  const el = document.getElementById(`contact-${first}`);
  if (el instanceof HTMLElement) el.focus();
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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const set = (key: keyof FormState, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      const next = { ...fieldErrors };
      delete next[key];
      setFieldErrors(next);
      if (!Object.keys(next).length) setError("");
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError("");
    const validation = validateContact(form);
    if (Object.keys(validation).length) {
      setFieldErrors(validation);
      setError(summarizeErrors(validation));
      focusFirstError(validation);
      return;
    }
    setFieldErrors({});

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
      const parsed = parseApiError(err, "Could not save this contact.");
      setError(parsed.message);
      setFieldErrors(parsed.fieldErrors);
      focusFirstError(parsed.fieldErrors);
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
  ) => {
    const keyStr = String(key);
    const hasError = Boolean(fieldErrors[keyStr]);
    const errorId = `contact-${keyStr}-error`;
    return (
      <div className={`dom-field${opts.full ? " dom-span-full" : ""}`}>
        <label className="input-label" htmlFor={`contact-${keyStr}`}>
          {label}
          {opts.required ? " *" : ""}
        </label>
        <input
          id={`contact-${keyStr}`}
          className={`input${hasError ? " input-error" : ""}`}
          type={opts.type || "text"}
          value={String(form[key] ?? "")}
          onChange={(e) => set(key, e.target.value)}
          placeholder={opts.placeholder}
          autoComplete={opts.autoComplete || "off"}
          inputMode={opts.inputMode}
          required={opts.required}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? errorId : undefined}
        />
        <FieldError id={errorId} message={fieldErrors[keyStr]} />
      </div>
    );
  };

  const handleEmbeddedKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter") return;
    const target = e.target as HTMLElement;
    if (target instanceof HTMLInputElement && target.type !== "checkbox") {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const content = (
    <div className="dom-form">
      <div className="dom-form-section">
        <div>
          <h4 className="dom-section-title">Contact details</h4>
          <p className="dom-section-desc">
            The registrar uses these details for domain verification and
            ownership records.
          </p>
        </div>
        <div className="dom-form-grid">
          {field("name", "Full name", { required: true, autoComplete: "name" })}
          {field("email", "Email", {
            required: true,
            type: "email",
            autoComplete: "email",
          })}
          {field("company", "Company (optional)", { full: true })}
        </div>
      </div>

      <div className="dom-form-section">
        <div>
          <h4 className="dom-section-title">Postal address</h4>
          <p className="dom-section-desc">
            Use the address where the domain owner can receive official
            registrar notices.
          </p>
        </div>
        <div className="dom-form-grid">
          {field("address_1", "Street address", {
            required: true,
            full: true,
            autoComplete: "address-line1",
          })}
          {field("address_2", "Address line 2 (optional)")}
          {field("address_3", "Address line 3 (optional)")}
          {field("city", "City", {
            required: true,
            autoComplete: "address-level2",
          })}
          {field("state", "State / region", {
            required: true,
            autoComplete: "address-level1",
          })}
          {field("ccode", "Country code", { required: true, placeholder: "CM" })}
          {field("zipcode", "Postal code", { required: true, placeholder: "0000" })}
        </div>
      </div>

      <div className="dom-form-section">
        <div>
          <h4 className="dom-section-title">Phone</h4>
          <p className="dom-section-desc">
            Enter a reachable mobile or landline number, including the country
            calling code.
          </p>
        </div>
        <div className="dom-form-grid">
          {field("phone_cc", "Phone country code", {
            required: true,
            placeholder: "237",
            inputMode: "numeric",
          })}
          {field("phone", "Phone number", {
            required: true,
            placeholder: "6 70 00 00 00",
            inputMode: "tel",
            autoComplete: "tel-national",
          })}
        </div>
      </div>

      <label className="dom-check">
        <input
          type="checkbox"
          checked={form.is_default}
          onChange={(e) => set("is_default", e.target.checked)}
        />
        Use as my default registrant contact
      </label>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div className="dom-form-actions">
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
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );

  if (embedded) {
    return <div onKeyDown={handleEmbeddedKeyDown}>{content}</div>;
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      {content}
    </form>
  );
}
