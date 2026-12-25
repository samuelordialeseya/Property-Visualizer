"use client";
import { useEffect, useId, useRef, useState } from "react";
import {
  Wrench, Plus, AlertTriangle, Filter, Trash2, CheckCircle, Check, Coins, Edit3, Receipt
} from "lucide-react";
import {
  useMaintenanceTickets, useStaff, updateUnitTx,
  addMaintenanceTicketDoc, updateMaintenanceTicketDoc, deleteMaintenanceTicketDoc,
} from "@/hooks/useFirestore";
import { formatPeso, fromCentavos, parseLocalDate, sumPesos, toCentavos } from "@/lib/finance";
import Dialog from "@/components/ui/Dialog";
import StoredImage from "@/components/ui/StoredImage";
import { BUTTON, ICON_BUTTON } from "@/components/ui/buttonStyles";
import { confirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import { CARD_BUTTON, FormError, FormField, MoneyField, PhotoInput, UploadProgress, useSave, LABEL } from "@/components/unit/parts";
import { billName } from "@/components/unit/billing";
import { Choices, FileThumb, LoadProblem, SELECT, safeFileName, useUploads } from "@/components/views/tabs/shared";
import { billChoices, canBillTenant, findRepairCharge, hasTenant, removeRepairCharge, setRepairCharge, ticketPlace } from "@/components/views/tabs/repairBilling";

const STATUSES = [
  { key: "reported",      label: "Reported" },
  { key: "approved",      label: "Approved" },
  { key: "work_finished", label: "Work finished" },
  { key: "settled",       label: "Settled" },
];

const PRIORITIES = [
  { key: "urgent",  label: "Urgent",  color: "bg-red-700 text-white" },
  { key: "high",    label: "High",    color: "bg-orange-100 text-orange-900" },
  { key: "medium",  label: "Medium",  color: "bg-amber-100 text-amber-900" },
  { key: "low",     label: "Low",     color: "bg-zinc-100 text-zinc-700" },
];

const WORKFORCE_TYPES = [
  { key: "diy",    label: "Me",         desc: "You do it yourself" },
  { key: "vendor", label: "Contractor", desc: "Someone you hire" },
  { key: "staff",  label: "Staff",      desc: "One of your staff" },
];

// "deduct_security_deposit" was offered before, but no deposit is tracked anywhere. Old
// tickets keep it, new ones can't choose it.
const DEPOSIT = "deduct_security_deposit";

const priorityOf = (ticket) => PRIORITIES.find((p) => p.key === ticket.priority) || PRIORITIES[2];
const stageOf = (ticket) => Math.max(0, STATUSES.findIndex((s) => s.key === ticket.status));
const pesos = (value) => fromCentavos(toCentavos(value));
const isShared = (unitId) => !unitId || unitId === "common_area";
const unitRef = (unit) => unit.ref || unit;
const formatDate = (value) =>
  parseLocalDate(value)?.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) || "No date";

// ─── Report or edit a repair ──────────────────────────────────────────────────

function TicketForm({ buildingId, units, userId, ticket, onClose, staffList, billingFirst }) {
  const id = useId();
  const [unitId, setUnitId] = useState(ticket ? ticket.unit_id || "common_area" : "");
  const [title, setTitle] = useState(ticket?.title || "");
  const [description, setDescription] = useState(ticket?.description || "");
  const [priority, setPriority] = useState(ticket?.priority || "medium");
  const [workforce, setWorkforce] = useState(ticket?.workforce || "diy");
  const [vendorName, setVendorName] = useState(ticket?.vendor_name || "");
  const [assignedStaffId, setAssignedStaffId] = useState(ticket?.assigned_staff_id || "");
  const [materialCost, setMaterialCost] = useState(ticket?.material_cost || "");
  const [laborCost, setLaborCost] = useState(ticket?.labor_cost || "");
  const [billingType, setBillingType] = useState(ticket?.billing_type || "landlord_expense");
  const [photos, setPhotos] = useState([]);
  const { saving, error, progress, run, setError } = useSave();
  const { upload, keep } = useUploads();
  // Set once a new ticket is stored, so trying again after a failed step doesn't add a second one
  const [createdId, setCreatedId] = useState(null);

  const unit = isShared(unitId) ? null : units.find((u) => u.id === unitId) || null;
  const total = sumPesos([materialCost, laborCost]);
  const sameUnit = !!ticket && unitId === (ticket.unit_id || "common_area");
  const charge = sameUnit ? findRepairCharge(unit, ticket.id) : null;
  // What has been paid, or belongs to a tenant who left, is history
  const chargeLocked = !!charge && (charge.movedOut || charge.bill.is_paid);
  const billable = sameUnit ? canBillTenant(ticket, unit) : hasTenant(unit);
  const tenantName = (sameUnit && ticket.tenant_name) || (billable && unit.tenant.name) || "";

  const { choices, suggested } = billChoices(billable ? unit : null);
  const [chosenBill, setChosenBill] = useState(null);
  // An existing ticket is only put on a bill when that is asked for, never as a side effect of
  // fixing a typo in an old one
  const defaultBill = charge ? charge.bill.id : ticket && !billingFirst && ticket.billing_type === "billed_to_rent" ? "" : suggested;
  const billId = chosenBill !== null && (chosenBill === "" || choices.some((c) => c.id === chosenBill)) ? chosenBill : defaultBill;
  const target = choices.find((c) => c.id === billId) || null;

  const billSelectRef = useRef(null);
  useEffect(() => {
    if (billingFirst) billSelectRef.current?.scrollIntoView({ block: "center" });
  }, [billingFirst]);

  const chooseUnit = (value) => {
    setUnitId(value);
    setChosenBill(null);
    // The choice was made for another tenant, or there is nobody to bill
    setBillingType("landlord_expense");
  };

  const save = async () => {
    if (!unitId) return setError("Choose the unit or area.");
    if (!title.trim()) return setError("Say what needs fixing.");
    if (workforce === "staff" && !assignedStaffId) return setError("Choose who will do the work.");

    const label = title.trim();
    const onBill = billingType === "billed_to_rent" && target && total > 0;
    const staffName = staffList.find((s) => s.id === assignedStaffId)?.name || ticket?.assigned_to_name || "";
    const saved = await run(async (setProgress) => {
      const urls = [];
      for (let i = 0; i < photos.length; i++) {
        setProgress(i / photos.length);
        urls.push(await upload(`buildings/${buildingId}/maintenance/${Date.now()}_${i}_${safeFileName(photos[i])}`, photos[i], {
          buildingId,
          onProgress: (p) => setProgress((i + p) / photos.length),
        }));
      }
      const data = {
        unit_id: unitId,
        title: label,
        description: description.trim(),
        priority,
        workforce,
        vendor_name: workforce === "vendor" ? vendorName.trim() : null,
        assigned_staff_id: workforce === "staff" ? assignedStaffId : null,
        assigned_to_name: workforce === "staff" ? staffName : null,
        material_cost: pesos(materialCost),
        labor_cost: pesos(laborCost),
        total_cost: total,
        billing_type: billingType,
        receipt_urls: [...(ticket?.receipt_urls || []), ...urls],
        // Kept from when it was reported, unless the unit changed or an old ticket never had it
        ...(sameUnit && !(onBill && ticket.tenancy_no === undefined) ? {} : ticketPlace(unit)),
      };
      const updateBill = (ticketId) => updateUnitTx(unitRef(unit), (cur) =>
        onBill ? setRepairCharge(cur, unit, { ticketId, label, amount: total, target }) : removeRepairCharge(cur, ticketId));

      const existingId = ticket?.id || createdId;
      if (existingId) {
        // The bill goes first: when it can't change any more, the ticket must not say otherwise
        if (unit && !chargeLocked && (onBill || charge || createdId)) await updateBill(existingId);
        await updateMaintenanceTicketDoc(existingId, data);
        keep();
      } else {
        const added = await addMaintenanceTicketDoc({ ...data, building_id: buildingId, user_id: userId });
        setCreatedId(added.id);
        keep();
        if (onBill) await updateBill(added.id);
      }
    });
    if (!saved) return;
    toast(onBill && !chargeLocked ? `${formatPeso(total)} is on ${tenantName}'s ${target.name} bill` : ticket ? "Repair saved" : "Repair reported");
    onClose();
  };

  const billingOptions = [
    { key: "landlord_expense", label: "You", desc: "Your own expense" },
    { key: "billed_to_rent", label: "Tenant, on a monthly bill", desc: "Added to the bill you choose, as a separate line", disabled: !billable },
    { key: "separate_tenant_bill", label: "Tenant, separately", desc: "Not on the monthly bill. Mark it as paid here when you get the money.", disabled: !billable },
  ];

  let billingNote = null;
  if (!unitId) billingNote = "Choose the unit first.";
  else if (isShared(unitId)) billingNote = "Shared areas have no tenant, so the cost is yours.";
  else if (chargeLocked) {
    billingNote = charge.movedOut
      ? `${formatPeso(charge.charge.amount)} is on the ${billName(charge.bill)} bill of a tenant who moved out, so the cost can't change here.`
      : `${formatPeso(charge.charge.amount)} is on the ${billName(charge.bill)} bill, which is already paid. To change the cost, mark that bill as unpaid first.`;
  } else if (!billable) {
    billingNote = sameUnit && ticket.tenant_name
      ? `${ticket.tenant_name} has moved out, so this can't go on a bill any more.`
      : "This unit had no tenant to bill, so the cost is yours.";
  } else if (billingType === DEPOSIT) {
    billingNote = "This was marked as taken from the deposit. PropViz doesn't keep track of deposits, so nothing was deducted. You can choose who pays instead.";
  }

  return (
    <Dialog
      open
      size="lg"
      title={ticket ? "Edit repair" : "Report a repair"}
      description={sameUnit && ticket.tenant_name ? `${ticket.unit_label}, reported while ${ticket.tenant_name} lived there` : undefined}
      onClose={onClose}
      onSubmit={save}
      busy={saving}
      footer={
        <>
          <button type="button" className={BUTTON.secondary} disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className={BUTTON.primary} disabled={saving}>{saving ? "Saving…" : ticket ? "Save changes" : "Report repair"}</button>
        </>
      }
    >
      <div className="space-y-5">
        <FormField
          as="select" id={`${id}-unit`} label="Unit or area" required value={unitId} onChange={(e) => chooseUnit(e.target.value)}
          disabled={saving || !!charge || !!createdId}
          hint={charge ? "Can't change while the repair is on a bill." : undefined}
          data-autofocus={ticket ? undefined : ""}
        >
          <option value="" disabled>Choose a unit…</option>
          <option value="common_area">Common area</option>
          {/* The room may have been removed since */}
          {ticket && !isShared(ticket.unit_id) && !units.some((u) => u.id === ticket.unit_id) && <option value={ticket.unit_id}>{ticket.unit_label || "Removed unit"}</option>}
          {units.map((u) => (
            <option key={u.id} value={u.id}>{u.unit_label || "Unnamed unit"}, {hasTenant(u) ? u.tenant.name : "vacant"}</option>
          ))}
        </FormField>

        <FormField id={`${id}-title`} label="What needs fixing?" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Leaking pipe in the bathroom" disabled={saving} />
        <FormField as="textarea" rows={2} id={`${id}-description`} label="Details (optional)" value={description} onChange={(e) => setDescription(e.target.value)} disabled={saving} />

        <Choices legend="How urgent is it?" name={`${id}-priority`} value={priority} onChange={setPriority} options={PRIORITIES.map(({ key, label }) => ({ key, label }))} disabled={saving} className="grid-cols-2 sm:grid-cols-4" />
        <Choices legend="Who will do the work?" name={`${id}-work`} value={workforce} onChange={setWorkforce} options={WORKFORCE_TYPES} disabled={saving} className="grid-cols-1 sm:grid-cols-3" />

        {workforce === "staff" && (staffList.length > 0 || assignedStaffId ? (
          <FormField as="select" id={`${id}-staff`} label="Staff member" required value={assignedStaffId} onChange={(e) => setAssignedStaffId(e.target.value)} disabled={saving}>
            <option value="" disabled>Choose…</option>
            {assignedStaffId && !staffList.some((s) => s.id === assignedStaffId) && <option value={assignedStaffId}>{ticket?.assigned_to_name || "Former staff member"}</option>}
            {staffList.map((s) => <option key={s.id} value={s.id}>{s.name}{s.role ? `, ${s.role}` : ""}</option>)}
          </FormField>
        ) : (
          <p className="text-[13px] text-zinc-600">No staff at this property yet. Add them in the Staff tab first.</p>
        ))}
        {workforce === "vendor" && (
          <FormField id={`${id}-vendor`} label="Contractor name" value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="e.g. ABC Plumbing" disabled={saving} />
        )}

        <div>
          <div className="grid grid-cols-2 gap-3">
            <MoneyField id={`${id}-materials`} label="Materials (₱)" value={materialCost} onChange={(e) => setMaterialCost(e.target.value)} disabled={saving || chargeLocked} />
            <MoneyField id={`${id}-labor`} label="Labor (₱)" value={laborCost} onChange={(e) => setLaborCost(e.target.value)} disabled={saving || chargeLocked} />
          </div>
          <div className="mt-2 flex items-baseline justify-between text-[13px] text-zinc-600">
            Total cost <strong className="text-[16px] text-zinc-900 font-['Sora'] tabular-nums">{formatPeso(total)}</strong>
          </div>
        </div>

        <div className="space-y-3">
          <Choices legend="Who pays for it?" name={`${id}-billing`} value={billingType} onChange={setBillingType} options={billingOptions} disabled={saving || chargeLocked || !unitId} className="grid-cols-1 sm:grid-cols-3" />
          {billingNote && <p className="rounded-xl bg-[#f0f5fa] px-3 py-2 text-[13px] leading-snug text-zinc-800">{billingNote}</p>}
          {billingType === "billed_to_rent" && billable && !chargeLocked && (
            <div ref={billSelectRef}>
              <FormField
                as="select" id={`${id}-bill`} label="Which bill?" value={billId} onChange={(e) => setChosenBill(e.target.value)} disabled={saving}
                data-autofocus={billingFirst ? "" : undefined}
                hint={
                  !target ? "The tenant isn't charged until you choose a bill."
                    : total <= 0 ? "Enter the cost above. Nothing is charged while it is ₱0."
                    : `${formatPeso(total)} goes on ${unit.tenant.name}'s bill${target.month ? `. The bill is made now, with the rent of ${formatPeso(unit.monthly_rent)}. You can add electric and water later.` : "."}`
                }
              >
                <option value="">Not yet, I&apos;ll add it later</option>
                {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </FormField>
            </div>
          )}
        </div>

        <div>
          <label htmlFor={`${id}-photos`} className={LABEL}>Photos (optional)</label>
          <input
            id={`${id}-photos`} type="file" accept="image/*" multiple disabled={saving} onChange={(e) => setPhotos(Array.from(e.target.files || []))}
            className="w-full rounded-xl text-[12px] text-zinc-700 cursor-pointer file:mr-2 file:min-h-[42px] file:cursor-pointer file:rounded-xl file:border-0 file:bg-zinc-200 file:px-3 file:text-[13px] file:font-semibold file:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]"
          />
          {ticket?.receipt_urls?.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {ticket.receipt_urls.map((ref, i) => <StoredImage key={ref} src={ref} alt={`Saved photo ${i + 1}`} className="h-14 w-14 rounded-xl border border-zinc-200 object-cover" />)}
            </div>
          )}
        </div>
        <UploadProgress progress={progress} label="Uploading photos…" />
        <FormError>{error && createdId ? `The repair is saved, but it isn't on the bill yet. ${error}` : error}</FormError>
      </div>
    </Dialog>
  );
}

// ─── One repair ───────────────────────────────────────────────────────────────

function SettleForm({ ticket, charge, onClose }) {
  const id = useId();
  const [receipt, setReceipt] = useState(null);
  const { saving, error, progress, run } = useSave();
  const { upload, keep } = useUploads();
  const fromTenant = ticket.billing_type === "separate_tenant_bill";

  const save = async () => {
    const saved = await run(async (setProgress) => {
      const patch = { is_paid: true, status: "settled" };
      if (receipt) {
        setProgress(0);
        patch.payment_receipt_url = await upload(`buildings/${ticket.building_id}/maintenance/${ticket.id}_payment_${Date.now()}`, receipt.file, { buildingId: ticket.building_id, onProgress: setProgress });
      }
      await updateMaintenanceTicketDoc(ticket.id, patch);
      keep();
    });
    if (!saved) return;
    toast(`${ticket.title} settled`);
    onClose();
  };

  return (
    <Dialog
      open
      size="sm"
      title={fromTenant ? "Tenant paid for this repair" : "Pay and settle this repair"}
      description={`${ticket.title}, ${formatPeso(ticket.total_cost)}`}
      onClose={onClose}
      onSubmit={save}
      busy={saving}
      footer={
        <>
          <button type="button" className={BUTTON.secondary} disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className={BUTTON.primary} disabled={saving}>{saving ? "Saving…" : "Mark as paid"}</button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[14px] leading-relaxed text-zinc-700">
          {fromTenant
            ? `Confirm that ${ticket.tenant_name || "the tenant"} paid you ${formatPeso(ticket.total_cost)}.`
            : `Confirm that the materials and labor are paid.`}
          {ticket.billing_type === "billed_to_rent" && (charge
            ? charge.bill.is_paid
              ? ` The tenant already paid their share with the ${billName(charge.bill)} bill.`
              : ` The tenant's share stays on the ${billName(charge.bill)} bill until you mark that bill as paid.`
            : " The tenant hasn't been charged for it yet.")}
        </p>
        <PhotoInput id={`${id}-receipt`} label="Receipt photo (optional)" value={receipt} onChange={setReceipt} disabled={saving} />
        <UploadProgress progress={progress} label="Uploading receipt…" />
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}

function payerText(ticket, charge) {
  if (ticket.billing_type === "separate_tenant_bill") return ticket.is_paid ? "Tenant paid separately" : "Tenant pays separately";
  if (ticket.billing_type === DEPOSIT) return "Meant for the deposit, not deducted";
  if (ticket.billing_type !== "billed_to_rent") return "You pay";
  if (!charge) return "Tenant, not on a bill yet";
  return `On the ${billName(charge.bill)} bill, ${charge.bill.is_paid ? "paid" : "unpaid"}`;
}

function TicketCard({ ticket, units, staffList, onEdit }) {
  const [settling, setSettling] = useState(false);
  const { saving, run } = useSave(undefined, { errorToast: true });
  const unit = isShared(ticket.unit_id) ? null : units.find((u) => u.id === ticket.unit_id) || null;
  const charge = findRepairCharge(unit, ticket.id);
  const priority = priorityOf(ticket);
  const stage = stageOf(ticket);
  const cost = Number(ticket.total_cost) || 0;
  const needsBill = ticket.billing_type === "billed_to_rent" && !charge && cost > 0 && canBillTenant(ticket, unit);
  // Older tickets have no tenant name, and today's tenant may be someone else
  const place = [ticket.unit_label || "Common Area", ticket.tenant_name].filter(Boolean).join(", ");
  const worker = {
    vendor: ticket.vendor_name || "Contractor",
    staff: staffList.find((s) => s.id === ticket.assigned_staff_id)?.name || ticket.assigned_to_name || "Staff",
  }[ticket.workforce] || "You do it";

  const moveTo = async (next, patch) => {
    const before = { status: STATUSES[stage].key, is_paid: !!ticket.is_paid };
    if (!(await run(() => updateMaintenanceTicketDoc(ticket.id, patch)))) return;
    toast(`Marked as ${next.label.toLowerCase()}`, {
      action: { label: "Undo", onClick: () => run(() => updateMaintenanceTicketDoc(ticket.id, before)) },
    });
  };

  const advance = () => {
    const next = STATUSES[stage + 1];
    if (next.key !== "settled") return moveTo(next, { status: next.key });
    // Nothing to pay, or it was paid before: no payment to confirm
    if (cost <= 0 || ticket.is_paid) return moveTo(next, { status: "settled", is_paid: true });
    setSettling(true);
  };

  const remove = async () => {
    const onUnpaidBill = charge && !charge.movedOut && !charge.bill.is_paid;
    const ok = await confirmDialog({
      title: "Delete this repair?",
      message: `${ticket.title}, ${place}.${
        onUnpaidBill ? ` ${formatPeso(charge.charge.amount)} also comes off the ${billName(charge.bill)} bill.`
          : charge ? ` The ${billName(charge.bill)} bill keeps its repair line.` : ""
      }${ticket.receipt_urls?.length || ticket.payment_receipt_url ? " Its photos are deleted too." : ""} This can't be undone.`,
      confirmLabel: "Delete repair",
      tone: "danger",
    });
    if (!ok) return;
    const done = await run(async () => {
      if (onUnpaidBill) await updateUnitTx(unitRef(unit), (cur) => removeRepairCharge(cur, ticket.id));
      await deleteMaintenanceTicketDoc(ticket.id);
    });
    if (done) toast("Repair deleted");
  };

  return (
    <article aria-label={ticket.title} className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-2 py-3 pl-4 pr-2 sm:pl-5">
        <div className="min-w-0 flex-1 pt-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-[15px] font-bold text-zinc-900 font-['Sora']">{ticket.title}</h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${priority.color}`}>{priority.label}</span>
          </div>
          <p className="mt-0.5 break-words text-[13px] text-zinc-600">
            <span className="font-semibold text-zinc-800">{place}</span> · {formatDate(ticket.created_at)} · {worker}
          </p>
          {ticket.description && <p className="mt-1 break-words text-[13px] text-zinc-700">{ticket.description}</p>}
        </div>
        <div className="flex shrink-0">
          <button type="button" onClick={() => onEdit(ticket)} disabled={saving} aria-label={`Edit ${ticket.title}`} className={ICON_BUTTON}><Edit3 size={16} /></button>
          <button type="button" onClick={remove} disabled={saving} aria-label={`Delete ${ticket.title}`} className={`${ICON_BUTTON} hover:!bg-red-50 hover:!text-red-700`}><Trash2 size={16} /></button>
        </div>
      </div>

      <ol aria-label="Progress" className="grid grid-cols-4 gap-1.5 border-y border-zinc-100 bg-zinc-50 px-4 py-3 sm:px-5">
        {STATUSES.map((s, i) => (
          <li key={s.key} aria-current={i === stage ? "step" : undefined} className={`text-[11px] font-bold leading-tight sm:text-[12px] ${i <= stage ? "text-[#0b3860]" : "text-zinc-500"}`}>
            <span className={`mb-1.5 block h-1.5 rounded-full ${i <= stage ? "bg-[#2270b8]" : "bg-zinc-200"}`} />
            <span className="flex items-center gap-1">{i < stage && <Check size={12} aria-hidden="true" className="shrink-0" />}{s.label}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="min-w-0 text-[13px] text-zinc-600">
          <div>
            {cost > 0 ? (
              <>
                <strong className="text-[16px] text-zinc-900 font-['Sora'] tabular-nums">{formatPeso(cost)}</strong>
                {ticket.material_cost > 0 && ticket.labor_cost > 0 && ` (materials ${formatPeso(ticket.material_cost)}, labor ${formatPeso(ticket.labor_cost)})`}
              </>
            ) : "No cost entered"}
          </div>
          <div className="font-semibold text-zinc-800">
            {payerText(ticket, charge)}
            {cost > 0 && ticket.is_paid && ticket.billing_type !== "separate_tenant_bill" && " · repair paid"}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {needsBill && (
            <button type="button" onClick={() => onEdit(ticket, true)} disabled={saving} className={CARD_BUTTON.plain}>
              <Receipt size={16} aria-hidden="true" /> Add to a bill
            </button>
          )}
          {stage < STATUSES.length - 1 && (
            <button type="button" onClick={advance} disabled={saving} className={BUTTON.primary}>
              <CheckCircle size={16} aria-hidden="true" />
              {stage < 2 ? `Mark as ${STATUSES[stage + 1].label.toLowerCase()}`
                : cost <= 0 || ticket.is_paid ? "Mark as settled"
                : ticket.billing_type === "separate_tenant_bill" ? "Tenant paid" : "Pay and settle"}
            </button>
          )}
        </div>
      </div>

      {(ticket.receipt_urls?.length > 0 || ticket.payment_receipt_url) && (
        <div className="flex flex-wrap gap-2 px-4 pb-4 sm:px-5">
          {(ticket.receipt_urls || []).map((ref, i) => <FileThumb key={ref} file={ref} alt={`photo ${i + 1} of ${ticket.title}`} />)}
          {ticket.payment_receipt_url && (
            <span className="flex items-center gap-2 text-[12px] font-semibold text-green-800">
              <FileThumb file={ticket.payment_receipt_url} alt={`payment receipt for ${ticket.title}`} className="!border-green-600" /> Payment receipt
            </span>
          )}
        </div>
      )}

      {settling && <SettleForm ticket={ticket} charge={charge} onClose={() => setSettling(false)} />}
    </article>
  );
}

// ─── Main Maintenance Tab ─────────────────────────────────────────────────────

export default function MaintenanceTab({ building, units = [], userId }) {
  const buildingId = building?.id;
  const { tickets, loading, error, retry } = useMaintenanceTickets(buildingId, userId);
  const { staff } = useStaff(userId, buildingId);
  const [form, setForm] = useState(null); // {} for a new repair, { ticket, billingFirst } for an old one
  const [unitFilter, setUnitFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("active");

  const open = tickets.filter((t) => t.status !== "settled");
  const urgent = open.filter((t) => ["urgent", "high"].includes(t.priority));
  const known = !loading && !error;
  const stats = [
    { icon: <Wrench size={16} className="text-[#2270b8]" />, iconBg: "bg-[#e1ebf4]", label: "Open repairs", value: open.length },
    { icon: <AlertTriangle size={16} className="text-amber-700" />, iconBg: "bg-amber-100", label: "Urgent or high", value: urgent.length },
    { icon: <Coins size={16} className="text-[#0b3860]" />, iconBg: "bg-[#e1ebf4]", label: "Cost of open repairs", value: formatPeso(sumPesos(open.map((t) => t.total_cost))) },
  ];

  const shown = tickets.filter((t) => {
    if (unitFilter === "common_area" ? !isShared(t.unit_id) : unitFilter !== "all" && t.unit_id !== unitFilter) return false;
    return statusFilter === "all" || (statusFilter === "settled") === (t.status === "settled");
  });

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="grid grid-cols-3 gap-2 px-4 py-4 sm:gap-3 sm:px-6 md:px-8">
        {stats.map(({ icon, iconBg, label, value }) => (
          <div key={label} className="flex items-center gap-3 rounded-2xl border border-zinc-200/70 bg-white px-3 py-3 shadow-[var(--shadow-card)] sm:px-4">
            <div aria-hidden="true" className={`hidden shrink-0 rounded-xl p-2.5 sm:block ${iconBg}`}>{icon}</div>
            <div className="flex h-full min-w-0 flex-col justify-between">
              <div className="text-[12px] font-semibold leading-tight text-zinc-600">{label}</div>
              <div className="break-words text-[16px] sm:text-[18px] font-extrabold leading-tight text-zinc-900 font-['Sora'] tabular-nums">{known ? value : "–"}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2.5 border-y border-zinc-200/70 bg-white px-4 py-2.5 sm:px-6 md:px-8">
        <Filter size={14} aria-hidden="true" className="hidden shrink-0 text-zinc-500 sm:block" />
        <select aria-label="Filter by unit" value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)} className={`${SELECT} min-w-0 flex-1 sm:flex-none`}>
          <option value="all">All units</option>
          <option value="common_area">Common area</option>
          {units.map((u) => <option key={u.id} value={u.id}>{u.unit_label || "Unnamed unit"}</option>)}
        </select>
        <select aria-label="Filter by progress" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${SELECT} min-w-0 flex-1 sm:flex-none`}>
          <option value="active">Open</option>
          <option value="settled">Settled</option>
          <option value="all">All repairs</option>
        </select>
        <button type="button" onClick={() => setForm({})} className={`${BUTTON.primary} w-full sm:ml-auto sm:w-auto`}>
          <Plus size={16} aria-hidden="true" /> Report a repair
        </button>
      </div>

      <div className="space-y-4 p-4 sm:p-6 md:p-8">
        {error ? (
          <LoadProblem error={error} retry={retry} />
        ) : loading ? (
          <div className="py-10 text-center text-[14px] text-zinc-600">Loading repairs…</div>
        ) : shown.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <div aria-hidden="true" className="mb-4 rounded-full bg-zinc-200/70 p-5"><Wrench size={28} className="text-zinc-500" /></div>
            <p className="text-[15px] font-semibold text-zinc-800">{tickets.length === 0 ? "No repairs yet" : "Nothing here"}</p>
            <p className="mt-1 text-[13px] text-zinc-600">{tickets.length === 0 ? "Report the first one and follow it until it is settled." : "No repairs match these filters."}</p>
          </div>
        ) : shown.map((t) => (
          <TicketCard key={t.id} ticket={t} units={units} staffList={staff} onEdit={(ticket, billingFirst) => setForm({ ticket, billingFirst })} />
        ))}
      </div>

      {form && (
        <TicketForm
          buildingId={buildingId}
          units={units}
          userId={userId}
          staffList={staff}
          ticket={form.ticket}
          billingFirst={form.billingFirst}
          onClose={() => setForm(null)}
        />
      )}
    </div>
  );
}
