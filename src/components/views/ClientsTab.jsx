"use client";
import { useState } from "react";
import {
  CheckCircle2, Eye, KeyRound, Mail, MessageSquare, Plus, ShieldOff, Trash2, UserCheck, Users,
} from "lucide-react";
import {
  createClientAccount, deleteInquiry, sendPasswordSetup, setMember, updateInquiry, useAllClients, useInquiries,
} from "@/hooks/useFirestore";
import Dialog from "@/components/ui/Dialog";
import { BUTTON } from "@/components/ui/buttonStyles";
import { confirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import { LoadProblem, TabBar } from "@/components/views/tabs/shared";

const STATUS_STYLE = {
  active: { label: "Active", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  suspended: { label: "Suspended", cls: "bg-red-50 text-red-800 border-red-200" },
  none: { label: "Not approved", cls: "bg-amber-50 text-amber-800 border-amber-200" },
};

const INQUIRY_STYLE = {
  new: { label: "New", cls: "bg-[#e1ebf4] text-[#0b3860] border-[#0b3860]/20" },
  replied: { label: "Replied", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  archived: { label: "Archived", cls: "bg-zinc-100 text-zinc-600 border-zinc-200" },
};

const formatDateTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export default function ClientsTab({ adminUid, onViewAs }) {
  const clients = useAllClients(true).filter((c) => c.uid !== adminUid);
  const { inquiries, loading: inquiriesLoading, error: inquiriesError, retry: retryInquiries } = useInquiries(true);

  const [tab, setTab] = useState("clients");
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const newInquiriesCount = inquiries.filter((i) => i.status === "new").length;

  const openCreate = (prefill = {}) => {
    setName(prefill.name || "");
    setEmail(prefill.email || "");
    setCreateError("");
    setShowCreate(true);
  };

  const handleCreate = async () => {
    setCreating(true);
    setCreateError("");
    try {
      const { emailSent } = await createClientAccount({ name, email });
      setShowCreate(false);
      toast.success(
        emailSent
          ? `Account created for ${name.trim()}. Password setup link sent.`
          : `Account created for ${name.trim()}. Tap "Password link" to send their setup email.`
      );
    } catch (err) {
      setCreateError(err?.message || "The account couldn't be created. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  const handleApprove = async (client) => {
    setBusyId(client.uid);
    try {
      await setMember(client.uid, {
        status: "active",
        name: client.name || undefined,
        email: client.email || undefined,
      });
      toast.success(`${client.name || client.email || "Client"} is now active.`);
    } catch (err) {
      toast.error(err?.message || "Couldn't approve this client.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSuspend = async (client) => {
    const ok = await confirmDialog({
      title: "Suspend client access?",
      description: `${client.label} won't be able to view or edit their properties until you approve them again.`,
      confirmLabel: "Suspend",
      tone: "danger",
    });
    if (!ok) return;
    setBusyId(client.uid);
    try {
      await setMember(client.uid, { status: "suspended" });
      toast.success(`${client.name || client.email || "Client"} has been suspended.`);
    } catch (err) {
      toast.error(err?.message || "Couldn't suspend this client.");
    } finally {
      setBusyId(null);
    }
  };

  const handlePasswordLink = async (client) => {
    if (!client.email) return;
    setBusyId(client.uid);
    try {
      await sendPasswordSetup(client.email);
      toast.success(`Password setup link sent to ${client.email}.`);
    } catch (err) {
      toast.error(err?.message || "Couldn't send the password link.");
    } finally {
      setBusyId(null);
    }
  };

  const handleInquiryStatus = async (inquiry, status) => {
    setBusyId(inquiry.id);
    try {
      await updateInquiry(inquiry.id, { status });
      toast.success(status === "replied" ? "Marked as replied." : "Inquiry archived.");
    } catch (err) {
      toast.error(err?.message || "Couldn't update inquiry.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteInquiry = async (inquiry) => {
    const ok = await confirmDialog({
      title: "Delete inquiry?",
      description: `Remove the message from ${inquiry.name || "this visitor"} permanently?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!ok) return;
    setBusyId(inquiry.id);
    try {
      await deleteInquiry(inquiry.id);
      toast.success("Inquiry deleted.");
    } catch (err) {
      toast.error(err?.message || "Couldn't delete inquiry.");
    } finally {
      setBusyId(null);
    }
  };

  const tabs = [
    { key: "clients", label: "Clients", icon: <Users size={14} />, badge: clients.length },
    { key: "inquiries", label: "Inquiries", icon: <MessageSquare size={14} />, badge: newInquiriesCount },
  ];

  return (
    <div className="h-full overflow-y-auto bg-[#f4f4f5] font-sans">
      <div className="mx-auto max-w-[1100px] px-4 sm:px-8 pt-5 md:pt-8 pb-10 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[26px] sm:text-[32px] font-[800] text-[#0b3860] tracking-[-0.03em] font-['Sora'] leading-tight">
              Clients & Inquiries
            </h1>
            <p className="text-[14px] text-zinc-600 mt-1">Manage landlord access and messages from the landing page.</p>
          </div>
          <button type="button" onClick={() => openCreate()} className={`${BUTTON.primary} shrink-0`}>
            <Plus size={16} strokeWidth={3} aria-hidden="true" /> New client
          </button>
        </div>

        <TabBar id="admin-tab" tabs={tabs} active={tab} onChange={setTab} />

        {tab === "clients" && (
          <div className="rounded-2xl bg-white shadow-[var(--shadow-card)] border border-zinc-200/70 overflow-hidden">
            {clients.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-[15px] font-bold text-zinc-900 font-['Sora']">No clients yet</p>
                <p className="text-[13px] text-zinc-600 mt-1">Create a client account to set up their buildings and send them a login link.</p>
              </div>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {clients.map((c) => {
                  const st = STATUS_STYLE[c.status] || STATUS_STYLE.none;
                  const busy = busyId === c.uid;
                  return (
                    <li key={c.uid} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-bold text-zinc-900 font-['Sora'] break-words">
                            {c.name || "Unnamed client"}
                          </span>
                          <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${st.cls}`}>
                            {st.label}
                          </span>
                        </div>
                        <p className="text-[13px] text-zinc-600 mt-0.5 break-all">{c.email || c.uid}</p>
                        <p className="text-[12px] text-zinc-500 mt-1">
                          {c.buildings.length > 0
                            ? `${c.buildings.length} ${c.buildings.length === 1 ? "property" : "properties"}: ${c.buildings.join(", ")}`
                            : "No properties yet"}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button type="button" onClick={() => onViewAs(c.uid)} className={BUTTON.secondary}>
                          <Eye size={15} aria-hidden="true" /> View as
                        </button>
                        {c.status !== "active" ? (
                          <button type="button" disabled={busy} onClick={() => handleApprove(c)} className={BUTTON.primary}>
                            <UserCheck size={15} aria-hidden="true" /> Approve
                          </button>
                        ) : (
                          <button type="button" disabled={busy} onClick={() => handleSuspend(c)} className={BUTTON.secondary}>
                            <ShieldOff size={15} aria-hidden="true" /> Suspend
                          </button>
                        )}
                        {c.email && (
                          <button type="button" disabled={busy} onClick={() => handlePasswordLink(c)} className={BUTTON.secondary} title="Send password setup email">
                            <KeyRound size={15} aria-hidden="true" /> Password link
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {tab === "inquiries" && (
          inquiriesError ? (
            <LoadProblem error={inquiriesError} retry={retryInquiries} />
          ) : inquiriesLoading ? (
            <div className="rounded-2xl bg-white p-8 text-center text-[14px] text-zinc-500 border border-zinc-200/70">
              Loading inquiries…
            </div>
          ) : inquiries.length === 0 ? (
            <div className="rounded-2xl bg-white p-10 text-center border border-zinc-200/70">
              <p className="text-[15px] font-bold text-zinc-900 font-['Sora']">No inquiries yet</p>
              <p className="text-[13px] text-zinc-600 mt-1">Messages sent from the landing page contact form will appear here.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {inquiries.map((inq) => {
                const st = INQUIRY_STYLE[inq.status] || INQUIRY_STYLE.new;
                const busy = busyId === inq.id;
                const looksLikeEmail = inq.contact && inq.contact.includes("@");
                return (
                  <article key={inq.id} className="rounded-2xl bg-white shadow-[var(--shadow-card)] border border-zinc-200/70 p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[15px] font-bold text-zinc-900 font-['Sora']">{inq.name || "Visitor"}</h2>
                          <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${st.cls}`}>
                            {st.label}
                          </span>
                        </div>
                        <p className="text-[13px] text-zinc-700 font-medium mt-0.5 break-all">
                          {inq.contact}
                          {inq.buildings ? ` · ${inq.buildings}` : ""}
                        </p>
                      </div>
                      <span className="text-[12px] text-zinc-500 tabular-nums">{formatDateTime(inq.created_at)}</span>
                    </div>

                    {inq.message && (
                      <p className="text-[14px] text-zinc-700 whitespace-pre-wrap leading-relaxed bg-zinc-50 rounded-xl p-3 border border-zinc-100">
                        {inq.message}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {inq.status === "new" && (
                        <button type="button" disabled={busy} onClick={() => handleInquiryStatus(inq, "replied")} className={BUTTON.secondary}>
                          <CheckCircle2 size={15} aria-hidden="true" /> Mark replied
                        </button>
                      )}
                      {inq.status !== "archived" && (
                        <button type="button" disabled={busy} onClick={() => handleInquiryStatus(inq, "archived")} className={BUTTON.secondary}>
                          Archive
                        </button>
                      )}
                      {looksLikeEmail && (
                        <button
                          type="button"
                          onClick={() => openCreate({ name: inq.name, email: inq.contact })}
                          className={BUTTON.primary}
                        >
                          <Mail size={15} aria-hidden="true" /> Create account
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteInquiry(inq)}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold text-red-700 hover:bg-red-50 transition cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 size={15} aria-hidden="true" /> Delete
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}
      </div>

      <Dialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="New client account"
        description="Creates their login, approves access, and emails a link so they can choose a password."
        size="sm"
        busy={creating}
        onSubmit={handleCreate}
        footer={
          <>
            <button type="button" onClick={() => setShowCreate(false)} disabled={creating} className={BUTTON.secondary}>
              Cancel
            </button>
            <button type="submit" disabled={creating || !name.trim() || !email.trim()} className={BUTTON.primary}>
              {creating ? "Creating…" : "Create client"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="client-name" className="block text-[12px] font-bold uppercase tracking-wider text-zinc-600 mb-1.5">
              Client name
            </label>
            <input
              id="client-name"
              data-autofocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Maria Santos"
              required
              disabled={creating}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-[14px] text-zinc-900 outline-none focus:border-[#2270b8] focus:bg-white focus:ring-2 focus:ring-[#2270b8]/15"
            />
          </div>
          <div>
            <label htmlFor="client-email" className="block text-[12px] font-bold uppercase tracking-wider text-zinc-600 mb-1.5">
              Email address
            </label>
            <input
              id="client-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="client@example.com"
              required
              disabled={creating}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-[14px] text-zinc-900 outline-none focus:border-[#2270b8] focus:bg-white focus:ring-2 focus:ring-[#2270b8]/15"
            />
          </div>
          {createError && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-semibold text-red-700">
              {createError}
            </p>
          )}
        </div>
      </Dialog>
    </div>
  );
}
