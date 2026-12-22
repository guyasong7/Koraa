"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  Delete02Icon,
  Edit02Icon,
  Loading03Icon,
  PlusSignIcon,
  Tick02Icon,
  UserMultipleIcon,
} from "@hugeicons/core-free-icons";
import {
  domainApi,
  type DomainContact,
  type DomainContactPayload,
} from "@/lib/api";
import { toast } from "@/lib/toast";
import ContactForm from "./ContactForm";
import { apiError } from "./utils";

export default function ContactsPanel({
  contacts,
  loading,
  error,
  onChanged,
}: {
  contacts: DomainContact[];
  loading: boolean;
  error?: string;
  onChanged: () => Promise<unknown> | void;
}) {
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const reload = async () => {
    await Promise.resolve(onChanged());
  };

  const handleCreate = async (payload: DomainContactPayload) => {
    await domainApi.createContact(payload);
    await reload();
    setCreating(false);
    toast.success("Registrant contact saved.");
  };

  const handleUpdate = async (id: number, payload: DomainContactPayload) => {
    await domainApi.updateContact(id, payload);
    await reload();
    setEditingId(null);
    toast.success("Contact updated.");
  };

  const handleDelete = async (contact: DomainContact) => {
    if (
      !window.confirm(
        `Delete the contact "${contact.name}"? Domains using it will keep their registration but lose this saved contact.`
      )
    ) {
      return;
    }
    setBusyId(contact.id);
    try {
      await domainApi.deleteContact(contact.id);
      await reload();
      toast.success("Contact deleted.");
    } catch (err) {
      toast.error(apiError(err, "Could not delete this contact."));
    } finally {
      setBusyId(null);
    }
  };

  const handleMakeDefault = async (contact: DomainContact) => {
    setBusyId(contact.id);
    try {
      await domainApi.updateContact(contact.id, { is_default: true });
      await reload();
      toast.success(`${contact.name} is now your default contact.`);
    } catch (err) {
      toast.error(apiError(err, "Could not update the default contact."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 700 }}>
            Registrant contacts
          </h2>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.5 }}>
            The registrar requires a verified contact for every domain registration
            and transfer. Keep this information accurate.
          </p>
        </div>
        {!creating && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingId(null);
              setCreating(true);
            }}
          >
            <HugeiconsIcon icon={PlusSignIcon} size={16} />
            Add contact
          </button>
        )}
      </div>

      {creating && (
        <div
          style={{
            padding: 20,
            borderRadius: 14,
            border: "1px solid var(--border)",
            background: "var(--surface-900)",
          }}
        >
          <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 700 }}>
            New registrant contact
          </h3>
          <ContactForm
            submitLabel="Save contact"
            onSubmit={handleCreate}
            onCancel={() => setCreating(false)}
          />
        </div>
      )}

      {error && (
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
          }}
        >
          <HugeiconsIcon icon={AlertCircleIcon} size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            color: "var(--text-muted)",
            fontSize: 14,
            padding: "24px 0",
          }}
        >
          <HugeiconsIcon icon={Loading03Icon} size={17} className="spin" />
          Loading contacts…
        </div>
      ) : contacts.length === 0 && !creating ? (
        <div
          style={{
            padding: "40px 24px",
            borderRadius: 14,
            border: "1px dashed var(--border)",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
          }}
        >
          <HugeiconsIcon
            icon={UserMultipleIcon}
            size={34}
            strokeWidth={1.5}
            color="var(--text-muted)"
          />
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>No contacts yet</h3>
          <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)", maxWidth: 420 }}>
            Add a registrant contact before you register or transfer your first domain.
          </p>
          {!creating && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: 6 }}
              onClick={() => setCreating(true)}
            >
              <HugeiconsIcon icon={PlusSignIcon} size={16} />
              Add your first contact
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {contacts.map((contact) => {
            const editing = editingId === contact.id;
            const busy = busyId === contact.id;
            return (
              <div
                key={contact.id}
                style={{
                  padding: 18,
                  borderRadius: 14,
                  border: "1px solid var(--border)",
                  background: "var(--surface-900)",
                }}
              >
                {editing ? (
                  <>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        marginBottom: 16,
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                        Edit contact
                      </h3>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                    <ContactForm
                      initial={contact}
                      submitLabel="Save changes"
                      onSubmit={(payload) => handleUpdate(contact.id, payload)}
                      onCancel={() => setEditingId(null)}
                    />
                  </>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 16,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ minWidth: 0, flex: "1 1 260px" }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                          marginBottom: 4,
                        }}
                      >
                        <span style={{ fontSize: 16, fontWeight: 700 }}>
                          {contact.name}
                        </span>
                        {contact.is_default && (
                          <span className="badge badge-brand">Default</span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: 14,
                          color: "var(--text-secondary)",
                          lineHeight: 1.55,
                          overflowWrap: "anywhere",
                        }}
                      >
                        <div>{contact.email}</div>
                        <div>
                          {contact.address_1}
                          {contact.address_2 ? `, ${contact.address_2}` : ""}
                          {contact.address_3 ? `, ${contact.address_3}` : ""}
                        </div>
                        <div>
                          {contact.city}, {contact.state} {contact.zipcode},{" "}
                          {contact.ccode}
                        </div>
                        <div>
                          {contact.company && contact.company !== "N/A"
                            ? `${contact.company} · `
                            : ""}
                          +{contact.phone_cc} {contact.phone}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                      }}
                    >
                      {!contact.is_default && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleMakeDefault(contact)}
                          disabled={busy}
                        >
                          <HugeiconsIcon icon={Tick02Icon} size={14} />
                          Make default
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setCreating(false);
                          setEditingId(contact.id);
                        }}
                        disabled={busy}
                      >
                        <HugeiconsIcon icon={Edit02Icon} size={14} />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleDelete(contact)}
                        disabled={busy}
                        aria-label={`Delete contact ${contact.name}`}
                      >
                        {busy ? (
                          <HugeiconsIcon icon={Loading03Icon} size={14} className="spin" />
                        ) : (
                          <HugeiconsIcon icon={Delete02Icon} size={14} />
                        )}
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
