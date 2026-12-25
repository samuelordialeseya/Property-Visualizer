"use client";
import { User } from "lucide-react";
import StoredImage from "@/components/ui/StoredImage";
import { isVacant } from "@/lib/finance";
import { CARD_BUTTON, FormField, MoneyField, PhotoInput, UploadProgress, FormError, LABEL } from "@/components/unit/parts";
import { PAYMENT_METHODS } from "@/components/unit/billing";

export function TenantPhoto({ src, preview, size = "h-10 w-10" }) {
  const shape = `${size} shrink-0 rounded-full border border-zinc-200 object-cover`;
  // eslint-disable-next-line @next/next/no-img-element
  if (preview) return <img src={preview} alt="Chosen photo" className={shape} />;
  return (
    <StoredImage
      src={src}
      alt=""
      className={shape}
      fallback={<span className={`${size} grid shrink-0 place-items-center rounded-full bg-zinc-100 text-zinc-500`}><User size={18} aria-hidden="true" /></span>}
    />
  );
}

/** Unit and tenant fields. The panel owns the values and the Save button in its footer. */
export default function DetailsForm({ unit, draft, setField, errors, withTenant, setWithTenant, photo, setPhoto, saving, progress, error, onSubmit }) {
  const vacant = isVacant(unit);
  const billCount = vacant ? 0 : (unit.payment_history || []).length;
  const bind = (key) => ({
    value: draft[key],
    onChange: (e) => setField(key, e.target.value),
    error: errors[key],
    disabled: saving,
  });

  return (
    <form id="unit-form" noValidate tabIndex={-1} aria-label="Unit details" onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4 outline-none">
      <FormField id="edit-unit-label" label="Unit name or number" type="text" maxLength={80} placeholder="e.g. 101, A-1, Studio B" {...bind("unit_label")} />
      <MoneyField
        id="edit-unit-rent"
        label="Monthly rent (₱)"
        hint={
          withTenant && !(Number(draft.monthly_rent) > 0)
            ? "No rent set. That's fine for a rent-free unit; otherwise add the amount."
            : billCount > 0 && Number(draft.monthly_rent) !== Number(unit.monthly_rent || 0)
              ? "New bills will use this rent. Bills you already made keep their amount."
              : undefined
        }
        {...bind("monthly_rent")}
      />

      {vacant && !withTenant && (
        <button type="button" className={`${CARD_BUTTON.plain} w-full`} onClick={() => setWithTenant(true)}>
          <User size={16} aria-hidden="true" /> Add a tenant
        </button>
      )}

      {withTenant && (
        <fieldset className="min-w-0 space-y-4 border-t border-zinc-100 pt-4">
          <legend className="sr-only">Tenant details</legend>
          <div className="flex min-h-[42px] items-center justify-between">
            <div aria-hidden="true" className="text-[14px] font-bold text-zinc-900 font-['Sora']">{vacant ? "New tenant" : "Tenant"}</div>
            {vacant && <button type="button" className={CARD_BUTTON.text} disabled={saving} onClick={() => setWithTenant(false)}>Keep vacant</button>}
          </div>

          <FormField id="edit-tenant-name" label="Name" type="text" autoComplete="off" placeholder="Full name" {...bind("name")} />
          <FormField id="edit-tenant-contact" label="Contact" type="text" autoComplete="off" placeholder="Mobile number or email" {...bind("contact")} />
          <div className="grid grid-cols-2 gap-3">
            <FormField id="edit-lease-start" label="Lease start" type="date" {...bind("lease_start")} />
            <FormField id="edit-lease-end" label="Lease end" type="date" {...bind("lease_end")} />
            <FormField as="select" id="edit-payment-method" label="Usually pays with" {...bind("payment_method")}>
              {[...new Set([...PAYMENT_METHODS, draft.payment_method])].map((m) => <option key={m}>{m}</option>)}
            </FormField>
            <FormField id="edit-rent-due-date" label="Rent due day" type="number" min="1" max="31" step="1" inputMode="numeric" placeholder="1 to 31" {...bind("rent_due_date")} />
          </div>

          {!vacant && billCount === 0 && (
            <div role="group" aria-labelledby="rent-status-label">
              <div id="rent-status-label" className={LABEL}>Rent status</div>
              <div className="grid grid-cols-2 gap-2">
                {[[false, "Up to date", "bg-[#fef3c7] text-[#92400e] border-[#d98a53]"], [true, "Overdue", "bg-[#fee2e2] text-[#991b1b] border-[#e05c5c]"]].map(([value, label, on]) => (
                  <button key={label} type="button" aria-pressed={draft.overdue === value} disabled={saving} onClick={() => setField("overdue", value)}
                    className={`${CARD_BUTTON.plain} ${draft.overdue === value ? `!${on.split(" ").join(" !")}` : ""}`}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[12px] leading-snug text-zinc-600">Once you make bills for this tenant, the app works this out for you.</p>
            </div>
          )}

          <PhotoInput id="edit-tenant-photo" label="Photo (optional)" value={photo} onChange={setPhoto} disabled={saving}>
            <TenantPhoto src={vacant ? "" : unit.tenant?.tenant_photo_url} preview={photo?.url} size="h-12 w-12" />
          </PhotoInput>
          <FormField as="textarea" id="edit-tenant-notes" label="Notes (optional)" rows="3" {...bind("notes")} />
        </fieldset>
      )}
      <UploadProgress progress={progress} label="Uploading photo…" />
      <FormError>{error}</FormError>
    </form>
  );
}

