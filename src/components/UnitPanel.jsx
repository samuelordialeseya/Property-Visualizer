"use client";
import { useEffect, useRef, useState } from "react";
import { LogOut, Pencil, UserPlus, X } from "lucide-react";
import { updateUnitTx, uploadFile, deleteStoredFile } from "@/hooks/useFirestore";
import {
  formatPeso, isVacant, leaseDaysLeft, overdueBalance, unitBalance, unitStanding, unpaidStatements,
} from "@/lib/finance";
import Dialog from "@/components/ui/Dialog";
import { BUTTON, ICON_BUTTON } from "@/components/ui/buttonStyles";
import { confirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import BillList from "@/components/unit/BillList";
import DetailsForm, { TenantPhoto } from "@/components/unit/DetailsForm";
import MoveOutDialog from "@/components/unit/MoveOutDialog";
import PastTenants from "@/components/unit/PastTenants";
import UnitTickets from "@/components/unit/UnitTickets";
import { CARD_BUTTON, Fact, useSave } from "@/components/unit/parts";
import { billName, billRows, monthKey, detailErrors, draftOf, formatDay, saveDetails } from "@/components/unit/billing";

const STANDING = {
  vacant: ["Vacant", "bg-[#6e8592]"],
  paid: ["Occupied", "bg-[#d98a53]"],
  due: ["Occupied", "bg-[#d98a53]"],
  overdue: ["Overdue", "bg-[#e05c5c]"],
};

const oldestUnpaid = (unit) => unpaidStatements(unit)[0] || null;

// "Pay" goes to the oldest unpaid bill. With nothing unpaid, this month needs its bill first.
function payFormFor(unit) {
  const bill = oldestUnpaid(unit);
  if (bill) return { type: "pay", id: bill.id };
  const [newest] = isVacant(unit) ? [] : billRows(unit);
  return newest?.missing ? { type: "month", id: monthKey(newest.missing) } : null;
}

/**
 * Details, tenant and bills of one unit. Pass the live unit: read-only values and bills always
 * show what is stored, while an open form keeps what is being typed.
 *
 * isDrawerMode   a modal drawer. Otherwise it floats inside the 3D/2D view.
 * initialAction  "pay" opens the payment form of the oldest unpaid bill (or this month's new bill
 *                when nothing is unpaid), "edit" the details form.
 */
export default function UnitPanel({ unit, ...props }) {
  if (!unit) return null;
  // The key starts everything afresh for another unit: a bill, receipt or note entered for one
  // tenant must never show up at the next.
  return <Panel key={`${unit.buildingId}/${unit.id}`} unit={unit} {...props} />;
}

function Panel({ unit, onClose, isDrawerMode, onNavigateToMaintenance, initialAction }) {
  // { initial, draft, withTenant, errors } while the details are being edited
  const [edit, setEdit] = useState(() => (initialAction === "edit" ? startEdit(unit) : null));
  const [photo, setPhoto] = useState(null);
  const [billForm, setBillForm] = useState(() => (initialAction === "pay" ? payFormFor(unit) : null));
  const [movingOut, setMovingOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const { saving, progress, error, run, setError } = useSave(setBusy);
  // Set by any input event in the panel, so closing can ask before typed details are lost
  const typed = useRef(false);

  const vacant = isVacant(unit);
  const standing = unitStanding(unit);
  const [standingLabel, dot] = STANDING[standing];
  const balance = unitBalance(unit);
  const overdue = overdueBalance(unit);
  const nextBill = oldestUnpaid(unit);
  const label = unit.unit_label || "Unnamed unit";

  const changeBillForm = (form) => { typed.current = false; setBillForm(form); };

  const openEdit = (withTenant) => {
    changeBillForm(null);
    setEdit(startEdit(unit, withTenant));
  };
  const closeEdit = () => {
    typed.current = false;
    setEdit(null);
    setPhoto(null);
    setError(null);
  };

  const requestClose = async () => {
    if (busy) return;
    if ((edit || (billForm && !vacant)) && typed.current && !(await confirmDialog({
      title: "Close without saving?",
      message: "What you entered for this unit hasn't been saved.",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      tone: "danger",
    }))) return;
    onClose();
  };

  const save = async () => {
    const { initial, draft, withTenant } = edit;
    const errors = detailErrors(draft, withTenant);
    setEdit((e) => ({ ...e, errors }));
    if (Object.keys(errors).length > 0) {
      // After the messages are on screen, so a screen reader announces them with the field
      requestAnimationFrame(() => document.querySelector('#unit-form [aria-invalid="true"]')?.focus());
      return;
    }
    const oldPhoto = !vacant && unit.tenant?.tenant_photo_url;
    const saved = await run(async (setProgress) => {
      let photoUrl = "";
      if (photo && withTenant) {
        setProgress(0);
        photoUrl = await uploadFile(`buildings/${unit.buildingId}/units/${unit.id}/tenant_photo_${Date.now()}`, photo.file, {
          buildingId: unit.buildingId,
          onProgress: setProgress,
        });
      }
      await updateUnitTx(unit.ref || unit, (cur) => saveDetails(cur, unit, initial, draft, { withTenant, photoUrl }));
      if (photoUrl && oldPhoto) deleteStoredFile(oldPhoto).catch((err) => console.warn("Old photo not removed:", err));
    });
    if (!saved) return;
    toast(`${draft.unit_label.trim()} saved`);
    closeEdit();
  };

  // The button that was pressed is gone after switching between viewing and editing
  const headingRef = useRef(null);
  const bodyRef = useRef(null);
  const editing = !!edit;
  const wasEditing = useRef(editing);
  useEffect(() => {
    if (wasEditing.current === editing) return;
    wasEditing.current = editing;
    // The scrolling box is shared, and would open the form halfway down
    bodyRef.current.parentElement.scrollTop = 0;
    (editing ? document.getElementById("unit-form") : headingRef.current)?.focus({ preventScroll: true });
  }, [editing]);

  const header = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-100 py-3 pl-4 pr-2.5 sm:pl-6">
      <div className="flex min-w-0 items-center gap-3">
        <TenantPhoto src={vacant ? "" : unit.tenant?.tenant_photo_url} preview={photo?.url} />
        <div className="min-w-0">
          <h2 ref={headingRef} tabIndex={-1} className="break-words text-[16px] font-semibold leading-tight text-zinc-900 outline-none font-['Sora']">{label}</h2>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-zinc-600">
            <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
            {standingLabel}{unit.floor !== undefined && unit.floor !== null && ` · Floor ${unit.floor}`}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {!edit && (
          <button type="button" disabled={busy} onClick={() => openEdit(!vacant)} aria-label="Edit unit details" className={CARD_BUTTON.plain}>
            <Pencil size={14} aria-hidden="true" /> Edit
          </button>
        )}
        <button type="button" onClick={requestClose} disabled={busy} aria-label="Close unit details" className={ICON_BUTTON}>
          <X size={18} />
        </button>
      </div>
    </div>
  );

  const footer = edit && (
    <>
      <button type="button" className={BUTTON.secondary} disabled={saving} onClick={closeEdit}>Cancel</button>
      <button type="submit" form="unit-form" className={`${BUTTON.primary} flex-1`} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
    </>
  );

  const body = (
    <div ref={bodyRef} onInput={() => { typed.current = true; }}>
      {edit ? (
        <DetailsForm
          unit={unit}
          draft={edit.draft}
          errors={edit.errors}
          withTenant={edit.withTenant}
          setWithTenant={(withTenant) => setEdit((e) => ({ ...e, withTenant }))}
          setField={(key, value) => setEdit((e) => ({ ...e, draft: { ...e.draft, [key]: value }, errors: { ...e.errors, [key]: undefined } }))}
          photo={photo}
          setPhoto={setPhoto}
          saving={saving}
          progress={progress}
          error={error}
          onSubmit={save}
        />
      ) : (
        <div className="space-y-5">
          <dl className="flex items-start justify-between gap-3 rounded-xl bg-[#f0f5fa] px-4 py-3 text-[#0b3860]">
            <div>
              <dt className="text-[11px] font-bold tracking-[0.06em] uppercase">Monthly rent</dt>
              <dd className="text-[22px] font-bold leading-tight font-['Sora'] tabular-nums">{formatPeso(unit.monthly_rent)}</dd>
            </div>
            {!vacant && (
              <div className="text-right">
                <dt className="text-[11px] font-bold tracking-[0.06em] uppercase">Due day</dt>
                <dd className="mt-0.5 text-[15px] font-semibold font-['Sora'] tabular-nums">{unit.tenant?.rent_due_date ? `Day ${unit.tenant.rent_due_date}` : "Not set"}</dd>
              </div>
            )}
          </dl>

          {nextBill && (
            <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${overdue > 0 ? "border-[#e05c5c]/60 bg-[#fee2e2]/50" : "border-[#d98a53]/60 bg-[#fef3c7]/50"}`}>
              <div>
                <div className={`text-[18px] font-bold font-['Sora'] tabular-nums ${overdue > 0 ? "text-[#991b1b]" : "text-[#92400e]"}`}>{formatPeso(balance)} unpaid</div>
                <div className="text-[13px] text-zinc-700">{overdue > 0 ? (overdue === balance ? "Overdue" : `${formatPeso(overdue)} of it is overdue`) : `Due ${formatDay(nextBill.due_date)}`}</div>
              </div>
              {billForm?.type !== "pay" && (
                <button type="button" className={CARD_BUTTON.pay} disabled={busy} aria-label={`Record payment for ${billName(nextBill)}`} onClick={() => changeBillForm({ type: "pay", id: nextBill.id })}>
                  Record payment
                </button>
              )}
            </div>
          )}

          {vacant ? (
            <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-5 text-center">
              <p className="text-[14px] text-zinc-700">This unit is vacant.</p>
              <button type="button" className={`${BUTTON.primary} mt-3`} onClick={() => openEdit(true)}>
                <UserPlus size={16} aria-hidden="true" /> Add tenant
              </button>
            </div>
          ) : (
            <TenantFacts unit={unit} busy={busy} onMoveOut={() => setMovingOut(true)} />
          )}

          {!vacant && <BillList unit={unit} form={billForm} setForm={changeBillForm} busy={busy} setBusy={setBusy} />}
          <PastTenants unit={unit} />
          <UnitTickets unit={unit} onNavigateToMaintenance={onNavigateToMaintenance} />
        </div>
      )}
      {movingOut && <MoveOutDialog unit={unit} onClose={() => setMovingOut(false)} />}
    </div>
  );

  if (isDrawerMode) {
    return (
      <Dialog open variant="drawer" ariaLabel={`Details of ${label}`} header={header} footer={footer} onClose={requestClose} busy={busy} closeOnBackdrop={!edit && !billForm} bodyClassName="px-4 py-4 sm:px-6 sm:py-5">
        {body}
      </Dialog>
    );
  }

  // Not modal, so the building stays usable next to it: tapping another room switches to it
  return (
    <section
      aria-label={`Details of ${label}`}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); requestClose(); } }}
      className="fixed inset-x-0 bottom-0 top-16 z-[999] flex flex-col overflow-hidden rounded-t-2xl border border-zinc-200 bg-white font-sans text-zinc-900 shadow-[var(--shadow-modal)] animate-slide-in-right sm:absolute sm:inset-x-auto sm:bottom-20 sm:right-4 sm:top-20 sm:w-96 sm:rounded-2xl"
    >
      {header}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:px-6">{body}</div>
      {footer && (
        <div className="flex shrink-0 items-center gap-2 border-t border-zinc-100 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:px-6">{footer}</div>
      )}
    </section>
  );
}

function startEdit(unit, withTenant = !isVacant(unit)) {
  const initial = draftOf(unit);
  return { initial, draft: initial, withTenant, errors: {} };
}

function TenantFacts({ unit, busy, onMoveOut }) {
  const tenant = unit.tenant;
  const ended = leaseDaysLeft(unit) < 0;
  return (
    <section aria-label="Tenant">
      {tenant ? (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
          <Fact className="col-span-2" label="Tenant">{tenant.name}</Fact>
          <Fact label="Contact">{tenant.contact}</Fact>
          <Fact label="Usually pays with">{tenant.payment_method}</Fact>
          <Fact label="Lease start">{formatDay(tenant.lease_start)}</Fact>
          <Fact label="Lease end">
            {ended ? (
              <>{formatDay(tenant.lease_end)}<span className="block text-[12px] font-semibold text-[#991b1b]">Lease has ended</span></>
            ) : formatDay(tenant.lease_end)}
          </Fact>
          {tenant.notes && <Fact className="col-span-2" label="Notes">{tenant.notes}</Fact>}
        </dl>
      ) : (
        <p className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-4 text-center text-[13px] text-zinc-600">
          Marked as occupied, but without tenant details. Tap <strong>Edit</strong> to add them.
        </p>
      )}
      <button type="button" className={`${CARD_BUTTON.plain} mt-4 w-full`} disabled={busy} onClick={onMoveOut}>
        <LogOut size={16} aria-hidden="true" /> {tenant ? "Move out" : "Mark as vacant"}
      </button>
    </section>
  );
}
