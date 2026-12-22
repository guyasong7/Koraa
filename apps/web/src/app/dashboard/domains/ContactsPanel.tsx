"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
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
import {
  EmptyState,
  InlineAlert,
  LoadingRow,
  ToneBadge,
} from "./DomainUi";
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
    <div className="dom-stack">
      <div className="dom-section-head">
        <div>
          <h2>Registrant contacts</h2>
          <p>
            The registrar requires a verified contact for every domain
            registration and transfer. Keep this information accurate.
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
        <section className="dom-panel">
          <div className="dom-panel__head">
            <div>
              <h3 className="dom-panel__title">New registrant contact</h3>
              <p className="dom-panel__desc">
                Fields marked with * are required by the domain registrar.
              </p>
            </div>
          </div>
          <div className="dom-panel__body">
            <ContactForm
              submitLabel="Save contact"
              onSubmit={handleCreate}
              onCancel={() => setCreating(false)}
            />
          </div>
        </section>
      )}

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {loading ? (
        <LoadingRow>Loading contacts…</LoadingRow>
      ) : contacts.length === 0 && !creating ? (
        <EmptyState
          icon={UserMultipleIcon}
          title="No contacts yet"
          description="Add a registrant contact before you register or transfer your first domain."
          action={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setCreating(true)}
            >
              <HugeiconsIcon icon={PlusSignIcon} size={16} />
              Add your first contact
            </button>
          }
        />
      ) : (
        <div className="dom-stack--sm">
          {contacts.map((contact) => {
            const editing = editingId === contact.id;
            const busy = busyId === contact.id;
            return (
              <section
                key={contact.id}
                className="dom-panel dom-panel--plain"
              >
                {editing ? (
                  <>
                    <div className="dom-panel__head">
                      <div>
                        <h3 className="dom-panel__title">Edit contact</h3>
                        <p className="dom-panel__desc">
                          Update the saved details for {contact.name}.
                        </p>
                      </div>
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
                  <div className="dom-contact-summary">
                    <div className="dom-contact-summary__main">
                      <div className="dom-contact-name">
                        <span>{contact.name}</span>
                        {contact.is_default && (
                          <ToneBadge tone="brand">Default</ToneBadge>
                        )}
                      </div>
                      <div className="dom-contact-lines">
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

                    <div className="dom-contact-summary__actions">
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
                          <HugeiconsIcon
                            icon={Loading03Icon}
                            size={14}
                            className="spin"
                          />
                        ) : (
                          <HugeiconsIcon icon={Delete02Icon} size={14} />
                        )}
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
