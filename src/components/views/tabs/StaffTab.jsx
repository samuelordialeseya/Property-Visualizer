"use client";
import { useId, useState } from "react";
import {
  Users, Plus, ChevronRight, X, Check, Trash2,
  Receipt, ArrowDownCircle, ClipboardList, Banknote, User, Edit2, Wrench,
  Building2, ArrowLeft
} from "lucide-react";
import {
  useStaff, useStaffErrands,
  addStaffDoc, deleteStaffDoc, updateStaffDoc,
  addErrandDoc, updateErrandDoc, deleteErrandDoc, giveCashAdvance, settleStaffLedger,
  useMaintenanceTickets
} from "@/hooks/useFirestore";
import { formatPeso, fromCentavos, parseLocalDate, toCentavos, todayLocalISO } from "@/lib/finance";
import Dialog from "@/components/ui/Dialog";
import { BUTTON, ICON_BUTTON } from "@/components/ui/buttonStyles";
import { confirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import { CARD_BUTTON, EmptyNote, FormError, FormField, MoneyField, PhotoInput, UploadProgress, useSave, LABEL } from "@/components/unit/parts";
import { Choices, FileThumb, LoadProblem, TabBar, safeFileName, useUploads } from "@/components/views/tabs/shared";
import { isAdvance, ledgerSummary } from "@/components/views/tabs/staffLedger";

const ROLES = ["Caretaker", "Maintenance Tech", "Cleaner", "Security", "Admin", "Other"];
const ROLE_COLORS = {
  "Caretaker": "bg-blue-100 text-blue-800",
  "Maintenance Tech": "bg-amber-100 text-amber-900",
  "Cleaner": "bg-green-100 text-green-800",
  "Security": "bg-red-100 text-red-800",
  "Admin": "bg-purple-100 text-purple-800",
  "Other": "bg-zinc-100 text-zinc-700",
};

const PAY_TYPES = [
  { key: "monthly_salary", label: "Monthly salary" },
  { key: "per_errand", label: "Paid per task" },
];

const ENTRY_TYPES = {
  cash_advance: { icon: <ArrowDownCircle size={16} className="text-green-700" />, label: "Cash advance", color: "text-green-800" },
  material_expense: { icon: <Receipt size={16} className="text-amber-700" />, label: "Materials", color: "text-amber-900" },
  errand_fee: { icon: <ClipboardList size={16} className="text-[#2270b8]" />, label: "Labor or errand", color: "text-[#0b3860]" },
};

const pesos = (value) => fromCentavos(toCentavos(value));
const firstName = (person) => (person.name || "").trim().split(/\s+/)[0] || "them";
const isPerTask = (person) => person.pay_type === "per_errand";
const formatDate = (value) =>
  parseLocalDate(value)?.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) || "No date";

// The balance shown is always worked out from the entries. This keeps the copy on the staff
// record right too, and a failure here must not look like the entry itself wasn't saved.
const syncBalance = (staffId, entries) =>
  updateStaffDoc(staffId, { petty_cash_balance: ledgerSummary(entries).given })
    .catch((err) => console.warn("Staff balance copy not updated:", err?.code));

function RoleBadge({ role }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${ROLE_COLORS[role] || ROLE_COLORS.Other}`}>{role || "Staff"}</span>;
}

function AvatarInitials({ name }) {
  const colors = ["bg-[#0b3860]", "bg-[#1d4f7c]", "bg-[#2270b8]", "bg-[#183b5e]", "bg-[#1a5f7a]"];
  const letters = (name || "").trim().split(/\s+/).map((w) => w[0]).join("").toUpperCase().slice(0, 2);
  return (
    <div aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-[12px] font-bold text-white font-['Sora'] ${colors[(name || "").length % colors.length]}`}>
      {letters || "?"}
    </div>
  );
}

function FormButtons({ saving, onClose, label }) {
  return (
    <>
      <button type="button" className={BUTTON.secondary} disabled={saving} onClick={onClose}>Cancel</button>
      <button type="submit" className={BUTTON.primary} disabled={saving}>{saving ? "Saving…" : label}</button>
    </>
  );
}

// ─── Dialogs ──────────────────────────────────────────────────────────────────

/** Adds someone, or edits `staff` when given. */
function StaffForm({ staff, userId, buildingId, buildings = [], onClose }) {
  const id = useId();
  const [name, setName] = useState(staff?.name || "");
  const [role, setRole] = useState(staff?.role || "Caretaker");
  const [phone, setPhone] = useState(staff?.phone || "");
  const [payType, setPayType] = useState(staff && isPerTask(staff) ? "per_errand" : "monthly_salary");
  const [salary, setSalary] = useState(staff?.monthly_salary || "");
  const [assigned, setAssigned] = useState(staff ? staff.assigned_properties || [] : buildingId ? [buildingId] : []);
  const { saving, error, run, setError } = useSave();

  const toggle = (bId) => setAssigned((p) => (p.includes(bId) ? p.filter((x) => x !== bId) : [...p, bId]));

  const save = async () => {
    if (!name.trim()) return setError("Enter a name.");
    const data = {
      name: name.trim(),
      role,
      phone: phone.trim(),
      pay_type: payType,
      monthly_salary: payType === "monthly_salary" ? pesos(salary) : 0,
      assigned_properties: assigned,
    };
    const saved = await run(() => (staff ? updateStaffDoc(staff.id, data) : addStaffDoc({ ...data, user_id: userId })));
    if (!saved) return;
    toast(staff ? `${data.name} saved` : `${data.name} added`);
    onClose();
  };

  return (
    <Dialog
      open
      title={staff ? "Edit staff member" : "Add staff member"}
      onClose={onClose}
      onSubmit={save}
      busy={saving}
      footer={<FormButtons saving={saving} onClose={onClose} label={staff ? "Save changes" : "Add staff member"} />}
    >
      <div className="space-y-4">
        <FormField id={`${id}-name`} label="Full name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Juan dela Cruz" data-autofocus="" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField as="select" id={`${id}-role`} label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
            {[...new Set([...ROLES, role])].map((r) => <option key={r}>{r}</option>)}
          </FormField>
          <FormField id={`${id}-phone`} label="Phone number" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0917 123 4567" />
        </div>
        <Choices legend="How they are paid" name={`${id}-pay`} value={payType} onChange={setPayType} options={PAY_TYPES} />
        {payType === "monthly_salary" && (
          <MoneyField id={`${id}-salary`} label="Monthly salary (₱)" value={salary} onChange={(e) => setSalary(e.target.value)} />
        )}
        {buildings.length > 1 && (
          <fieldset>
            <legend className={LABEL}>Works at</legend>
            <div className="max-h-48 overflow-y-auto rounded-xl border border-zinc-200 p-1">
              {buildings.map((b) => (
                <label key={b.id} className="flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-lg px-2.5 hover:bg-zinc-50">
                  <input type="checkbox" checked={assigned.includes(b.id)} onChange={() => toggle(b.id)} className="h-4 w-4 accent-[#2270b8]" />
                  <span className="min-w-0 break-words text-[13px] text-zinc-800">{b.name || "Untitled property"}</span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-[12px] text-zinc-600">With nothing ticked, they are listed at every property.</p>
          </fieldset>
        )}
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}

function ExpenseForm({ staff, userId, buildingId, onClose }) {
  const id = useId();
  const [type, setType] = useState("material_expense");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => todayLocalISO());
  const [receipt, setReceipt] = useState(null);
  const { saving, error, progress, run, setError } = useSave();
  const { upload, keep } = useUploads();

  const save = async () => {
    if (!title.trim()) return setError("Say what it was for.");
    if (pesos(amount) <= 0) return setError("Enter an amount above ₱0.");
    const saved = await run(async (setProgress) => {
      let receiptUrl = null;
      if (receipt) {
        setProgress(0);
        receiptUrl = await upload(`buildings/${buildingId}/staff/${staff.id}/${Date.now()}_${safeFileName(receipt.file)}`, receipt.file, { buildingId, onProgress: setProgress });
      }
      await addErrandDoc({ staff_id: staff.id, user_id: userId, type, title: title.trim(), date, amount: pesos(amount), is_paid: false, receipt_url: receiptUrl });
      keep();
    });
    if (!saved) return;
    toast(`${formatPeso(amount)} expense saved`);
    onClose();
  };

  return (
    <Dialog open title="Log an expense" description={`Something ${firstName(staff)} paid for or did for you.`} onClose={onClose} onSubmit={save} busy={saving} footer={<FormButtons saving={saving} onClose={onClose} label="Save expense" />}>
      <div className="space-y-4">
        <Choices
          legend="Kind of expense"
          name={`${id}-type`}
          value={type}
          onChange={setType}
          options={[{ key: "material_expense", label: "Materials or items" }, { key: "errand_fee", label: "Labor or errand" }]}
        />
        <FormField id={`${id}-title`} label="What was it for?" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Faucet and light bulbs" data-autofocus="" />
        <div className="grid grid-cols-2 gap-3">
          <MoneyField id={`${id}-amount`} label="Amount (₱)" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          <FormField id={`${id}-date`} label="Date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <PhotoInput id={`${id}-receipt`} label="Receipt photo (optional)" value={receipt} onChange={setReceipt} disabled={saving} />
        <UploadProgress progress={progress} label="Uploading receipt…" />
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}

function EditEntryForm({ entry, entries, staff, onClose }) {
  const id = useId();
  const [title, setTitle] = useState(entry.title || "");
  const [amount, setAmount] = useState(entry.amount ?? "");
  const [date, setDate] = useState(entry.date || "");
  const { saving, error, run, setError } = useSave();

  const save = async () => {
    if (!title.trim()) return setError("Say what it was for.");
    if (pesos(amount) <= 0) return setError("Enter an amount above ₱0.");
    const patch = { title: title.trim(), amount: pesos(amount), date };
    const saved = await run(async () => {
      await updateErrandDoc(entry.id, patch);
      await syncBalance(staff.id, entries.map((e) => (e.id === entry.id ? { ...e, ...patch } : e)));
    });
    if (!saved) return;
    toast("Entry saved");
    onClose();
  };

  return (
    <Dialog open title={isAdvance(entry) ? "Edit cash advance" : "Edit expense"} onClose={onClose} onSubmit={save} busy={saving} footer={<FormButtons saving={saving} onClose={onClose} label="Save changes" />}>
      <div className="space-y-4">
        <FormField id={`${id}-title`} label="What was it for?" required value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <MoneyField id={`${id}-amount`} label="Amount (₱)" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          <FormField id={`${id}-date`} label="Date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}

function CashAdvanceForm({ staff, userId, entries, onClose }) {
  const id = useId();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const { saving, error, run, setError } = useSave();
  const { net } = ledgerSummary(entries);

  const save = async () => {
    const given = pesos(amount);
    if (given <= 0) return setError("Enter an amount above ₱0.");
    const saved = await run(async () => {
      await giveCashAdvance(staff.id, given, note.trim() || `Cash advance to ${staff.name}`, userId);
      await syncBalance(staff.id, [...entries, { type: "cash_advance", amount: given }]);
    });
    if (!saved) return;
    toast(`${formatPeso(given)} cash advance recorded for ${staff.name}`);
    onClose();
  };

  return (
    <Dialog
      open
      title={`Cash advance for ${staff.name}`}
      description={net > 0 ? `${firstName(staff)} still has ${formatPeso(net)} of your cash.` : "Cash you hand over now, for purchases or errands."}
      onClose={onClose}
      onSubmit={save}
      busy={saving}
      size="sm"
      footer={<FormButtons saving={saving} onClose={onClose} label="Record advance" />}
    >
      <div className="space-y-4">
        <MoneyField id={`${id}-amount`} label="Amount given (₱)" required value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus="" />
        <FormField id={`${id}-note`} label="What is it for? (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Paint for the hallway" />
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}

// ─── One staff member ─────────────────────────────────────────────────────────

function LedgerView({ staff, userId, buildingId, errands, loading, error, retry }) {
  const [form, setForm] = useState(null); // "advance" | "expense" | the entry being edited
  const { saving: working, run } = useSave(undefined, { errorToast: true });
  const { open, given, spent, net } = ledgerSummary(errands);
  const who = firstName(staff);
  const close = () => setForm(null);

  // Showing ₱0 while nothing is known would invite recording the same advance twice
  if (error) return <LoadProblem error={error} retry={retry} />;
  if (loading) return <div className="py-10 text-center text-[13px] text-zinc-600">Loading entries…</div>;

  const settle = async () => {
    const outcome = net > 0 ? `${who} gives back ${formatPeso(net)}.` : net < 0 ? `You pay ${who} ${formatPeso(-net)}.` : "Nobody owes anything.";
    const ok = await confirmDialog({
      title: `Settle with ${staff.name}?`,
      message: `${outcome} ${open.length === 1 ? "1 entry is" : `${open.length} entries are`} marked as settled and the balance goes back to ₱0.`,
      confirmLabel: "Mark as settled",
    });
    if (!ok) return;
    if (await run(() => settleStaffLedger(staff.id, open.map((e) => e.id)))) toast(`Settled with ${staff.name}`);
  };

  const remove = async (entry) => {
    const ok = await confirmDialog({
      title: "Delete this entry?",
      message: `${entry.title}, ${formatPeso(entry.amount)}.${entry.receipt_url ? " Its receipt will be deleted too." : ""} This can't be undone.`,
      confirmLabel: "Delete entry",
      tone: "danger",
    });
    if (!ok) return;
    const done = await run(async () => {
      await deleteErrandDoc(entry.id);
      await syncBalance(staff.id, errands.filter((e) => e.id !== entry.id));
    });
    if (done) toast("Entry deleted");
  };

  return (
    <div className="space-y-5">
      <section aria-label="Balance" className="rounded-2xl bg-[#0b3860] p-4 text-white">
        <dl className="space-y-1.5 text-[13px]">
          <div className="flex justify-between gap-3">
            <dt className="text-white/80">You gave {who}</dt>
            <dd className="font-bold tabular-nums">{formatPeso(given)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-white/80">{who} spent</dt>
            <dd className="font-bold tabular-nums">{formatPeso(spent)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t border-white/20 pt-2">
            <dt className="font-bold">{net > 0 ? `${who} has to give back` : net < 0 ? `You owe ${who}` : "All settled"}</dt>
            <dd className="text-[20px] font-bold font-['Sora'] tabular-nums">{formatPeso(Math.abs(net))}</dd>
          </div>
        </dl>
        {open.length > 0 && (
          <button type="button" onClick={settle} disabled={working} className={`${BUTTON.secondary} mt-3 w-full`}>
            <Check size={16} aria-hidden="true" /> {working ? "Working…" : "Mark as settled"}
          </button>
        )}
      </section>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setForm("advance")} className={`${CARD_BUTTON.plain} flex-1`}>
          <Banknote size={16} aria-hidden="true" /> Cash advance
        </button>
        <button type="button" onClick={() => setForm("expense")} className={`${CARD_BUTTON.plain} flex-1`}>
          <ClipboardList size={16} aria-hidden="true" /> Log expense
        </button>
      </div>

      <section aria-label="Entries">
        <h3 className="mb-2 text-[12px] font-bold uppercase tracking-[0.06em] text-zinc-600">Entries ({errands.length})</h3>
        {errands.length === 0 ? (
          <EmptyNote>No expenses or cash advances yet.</EmptyNote>
        ) : (
          <ul className="space-y-2.5">
            {errands.map((e) => {
              const type = ENTRY_TYPES[e.type] || ENTRY_TYPES.errand_fee;
              return (
                <li key={e.id} className={`rounded-xl border p-3.5 ${e.is_paid ? "border-zinc-200 bg-zinc-50" : "border-zinc-200 bg-white shadow-xs"}`}>
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 shrink-0" aria-hidden="true">{type.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-[14px] font-semibold text-zinc-900">{e.title || type.label}</div>
                      <div className="mt-0.5 text-[12px] text-zinc-600">{formatDate(e.date)} · {type.label}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={`text-[14px] font-bold tabular-nums ${type.color}`}>{formatPeso(e.amount)}</div>
                      <div className={`text-[12px] font-semibold ${e.is_paid ? "text-green-800" : "text-amber-900"}`}>{e.is_paid ? "Settled" : "Open"}</div>
                    </div>
                  </div>
                  <div className="mt-1 flex items-center justify-end gap-1">
                    {e.receipt_url && <FileThumb file={e.receipt_url} alt={`receipt for ${e.title}`} className="mr-auto" />}
                    <button type="button" className={CARD_BUTTON.text} disabled={working} aria-label={`Edit ${e.title}`} onClick={() => setForm(e)}>
                      <Edit2 size={14} aria-hidden="true" /> Edit
                    </button>
                    <button type="button" className={CARD_BUTTON.danger} disabled={working} aria-label={`Delete ${e.title}`} onClick={() => remove(e)}>
                      <Trash2 size={14} aria-hidden="true" /> Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {form === "advance" && <CashAdvanceForm staff={staff} userId={userId} entries={errands} onClose={close} />}
      {form === "expense" && <ExpenseForm staff={staff} userId={userId} buildingId={buildingId} onClose={close} />}
      {form?.id && <EditEntryForm entry={form} entries={errands} staff={staff} onClose={close} />}
    </div>
  );
}

function TasksView({ staff, tickets, loading, error, retry }) {
  if (error) return <LoadProblem error={error} retry={retry} />;
  if (loading) return <div className="py-10 text-center text-[13px] text-zinc-600">Loading repairs…</div>;
  if (tickets.length === 0) {
    return <EmptyNote>No repairs are assigned to {firstName(staff)} at this property. You can assign one in the Maintenance tab.</EmptyNote>;
  }
  return (
    <ul className="space-y-2.5">
      {tickets.map((t) => (
        <li key={t.id} className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-3.5">
          <Wrench size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[#2270b8]" />
          <div className="min-w-0 flex-1">
            <div className="break-words text-[14px] font-semibold text-zinc-900">{t.title}</div>
            <div className="mt-0.5 text-[12px] text-zinc-600">{t.unit_label || "Common Area"} · {formatDate(t.created_at)}</div>
          </div>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${t.status === "settled" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}>
            {t.status === "settled" ? "Settled" : "Open"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ProfileView({ staff, buildings, entries, onEdit, onRemoved }) {
  const { saving: removing, run } = useSave(undefined, { errorToast: true });
  const { net } = ledgerSummary(entries);
  const properties = (staff.assigned_properties || []).map((pid) => buildings.find((b) => b.id === pid)?.name || "Another property");

  const remove = async () => {
    const debt = net > 0 ? ` ${firstName(staff)} still has ${formatPeso(net)} of your cash.` : net < 0 ? ` You still owe ${formatPeso(-net)}.` : "";
    const ok = await confirmDialog({
      title: `Remove ${staff.name}?`,
      message: `They disappear from all your properties, and their ledger can't be opened any more.${debt} This can't be undone.`,
      confirmLabel: "Remove staff member",
      tone: "danger",
    });
    if (!ok) return;
    if (!(await run(() => deleteStaffDoc(staff.id)))) return;
    toast(`${staff.name} removed`);
    onRemoved();
  };

  const rows = [
    ["Full name", staff.name],
    ["Role", staff.role],
    ["Phone", staff.phone || "Not set"],
    ["Pay", isPerTask(staff) ? "Paid per task" : `${formatPeso(staff.monthly_salary)} a month`],
    ["Works at", properties.length ? properties.join(", ") : "Every property"],
  ];

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-zinc-200 bg-white px-4 pb-3 pt-1">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-100 py-1.5">
          <h3 className="text-[12px] font-bold uppercase tracking-[0.06em] text-zinc-600">Details</h3>
          <button type="button" className={CARD_BUTTON.text} onClick={onEdit}><Edit2 size={14} aria-hidden="true" /> Edit</button>
        </div>
        <dl className="divide-y divide-zinc-100 text-[13px]">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-zinc-600">{label}</dt>
              <dd className="min-w-0 break-words text-right font-semibold text-zinc-900">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <button type="button" className={`${CARD_BUTTON.danger} border border-red-200`} disabled={removing} onClick={remove}>
        <Trash2 size={16} aria-hidden="true" /> {removing ? "Removing…" : "Remove staff member"}
      </button>
    </div>
  );
}

function StaffLedger({ staff, userId, buildingId, buildings, onClose, tickets }) {
  const ledger = useStaffErrands(staff.id, userId);
  const [tab, setTab] = useState("ledger");
  const [editing, setEditing] = useState(false);
  const assigned = tickets.tickets.filter((t) => t.assigned_staff_id === staff.id);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-white">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-100 px-3 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="md:hidden">
            <button type="button" onClick={onClose} aria-label="Back to staff list" className={ICON_BUTTON}><ArrowLeft size={18} /></button>
          </div>
          <AvatarInitials name={staff.name} />
          <div className="min-w-0">
            <h2 className="break-words text-[15px] font-bold leading-tight text-zinc-900 font-['Sora']">{staff.name}</h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-zinc-600">
              <RoleBadge role={staff.role} />
              {staff.phone && <a href={`tel:${staff.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">{staff.phone}</a>}
            </div>
          </div>
        </div>
        <div className="hidden md:block">
          <button type="button" onClick={onClose} aria-label="Close" className={ICON_BUTTON}><X size={18} /></button>
        </div>
      </div>

      <TabBar
        id="staff-tab"
        label={`${staff.name}, sections`}
        active={tab}
        onChange={setTab}
        tabs={[
          { key: "ledger", label: "Ledger", icon: <Receipt size={14} />, badge: ledgerSummary(ledger.errands).open.length },
          { key: "tasks", label: "Repairs", icon: <Wrench size={14} />, badge: assigned.length },
          { key: "profile", label: "Profile", icon: <User size={14} /> },
        ]}
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-zinc-200 px-3 no-scrollbar sm:px-6"
        tabClass={(on) => `border-b-2 px-3 text-[13px] font-bold ${on ? "border-[#0b3860] text-[#0b3860]" : "border-transparent text-zinc-600 hover:text-zinc-900"}`}
      />

      <div id="staff-tab-panel" role="tabpanel" aria-labelledby={`staff-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        {tab === "ledger" && <LedgerView staff={staff} userId={userId} buildingId={buildingId} {...ledger} />}
        {tab === "tasks" && <TasksView staff={staff} {...tickets} tickets={assigned} />}
        {tab === "profile" && <ProfileView staff={staff} buildings={buildings} entries={ledger.errands} onEdit={() => setEditing(true)} onRemoved={onClose} />}
      </div>

      {editing && <StaffForm staff={staff} userId={userId} buildings={buildings} onClose={() => setEditing(false)} />}
    </div>
  );
}

function StaffCard({ staff, userId, selected, onSelect }) {
  const { errands, loading, error } = useStaffErrands(staff.id, userId);
  const { net } = ledgerSummary(errands);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      className={`w-full rounded-xl border p-3 text-left transition animate-fade-up cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] ${selected ? "border-[#2270b8] bg-[#2270b8]/5" : "border-zinc-200 bg-white hover:border-zinc-300 hover:shadow-sm"}`}
    >
      <span className="flex items-center gap-3">
        <AvatarInitials name={staff.name} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[14px] font-bold text-zinc-900">{staff.name}</span>
          <RoleBadge role={staff.role} />
        </span>
        <ChevronRight size={16} aria-hidden="true" className={selected ? "text-[#2270b8]" : "text-zinc-500"} />
      </span>
      <span className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-zinc-600">
        <span>{isPerTask(staff) ? "Paid per task" : `${formatPeso(staff.monthly_salary)}/mo`}</span>
        {!loading && !error && net !== 0 && (
          <span className={`rounded-full px-2 py-0.5 font-bold ${net > 0 ? "bg-amber-100 text-amber-900" : "bg-[#e1ebf4] text-[#0b3860]"}`}>
            {net > 0 ? `Has ${formatPeso(net)} of your cash` : `You owe ${formatPeso(-net)}`}
          </span>
        )}
      </span>
    </button>
  );
}

export default function StaffTab({ building, buildings = [], userId }) {
  const buildingId = building?.id;
  const { staff, loading, error, retry } = useStaff(userId, buildingId);
  const tickets = useMaintenanceTickets(buildingId, userId);
  const [selectedId, setSelectedId] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  // Looked up in the live list, so someone removed or moved elsewhere also leaves this screen
  const selected = staff.find((s) => s.id === selectedId) || null;

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      <div className={`${selected ? "hidden md:flex" : "flex"} min-h-0 w-full shrink-0 flex-col overflow-hidden border-r border-zinc-200 bg-zinc-50 md:w-[290px] lg:w-[360px]`}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2.5">
          <h2 className="text-[14px] font-bold text-zinc-900 font-['Sora']">Staff <span className="font-semibold text-zinc-600 tabular-nums">({staff.length})</span></h2>
          <button type="button" onClick={() => setShowAdd(true)} className={BUTTON.primary}>
            <Plus size={16} aria-hidden="true" /> Add staff
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {error ? (
            <LoadProblem error={error} retry={retry} />
          ) : loading ? (
            <div className="py-8 text-center text-[13px] text-zinc-600">Loading staff…</div>
          ) : staff.length === 0 ? (
            <EmptyNote>
              <Users size={24} aria-hidden="true" className="mx-auto mb-2 text-zinc-500" />
              No staff yet. Add your caretaker or cleaner to keep track of cash and expenses.
            </EmptyNote>
          ) : staff.map((s) => (
            <StaffCard key={s.id} staff={s} userId={userId} selected={s.id === selectedId} onSelect={() => setSelectedId(s.id)} />
          ))}
        </div>
      </div>

      <div className={`${selected ? "flex" : "hidden md:flex"} min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white`}>
        {selected ? (
          <StaffLedger key={selected.id} staff={selected} userId={userId} buildingId={buildingId} buildings={buildings} tickets={tickets} onClose={() => setSelectedId(null)} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <Building2 size={28} aria-hidden="true" className="text-zinc-400" />
            <p className="max-w-xs text-[14px] text-zinc-600">Choose a staff member to see their cash advances, expenses and repairs.</p>
          </div>
        )}
      </div>

      {showAdd && <StaffForm userId={userId} buildingId={buildingId} buildings={buildings} onClose={() => setShowAdd(false)} />}
    </div>
  );
}
