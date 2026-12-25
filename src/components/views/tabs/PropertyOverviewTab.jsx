"use client";

import { useId, useRef, useState } from "react";
import {
  Building2, MapPin, Calendar, Eye, EyeOff, Layers, Coins, Edit3, Box, FileText, Wrench, Camera, ArrowUpRight, Trash2
} from "lucide-react";
import { deleteStoredFile } from "@/hooks/useFirestore";
import { formatPeso, fromCentavos, isRentable, parseLocalDate, rentRoll, toCentavos, unitStanding } from "@/lib/finance";
import Dialog from "@/components/ui/Dialog";
import StoredImage from "@/components/ui/StoredImage";
import { BUTTON, ICON_BUTTON } from "@/components/ui/buttonStyles";
import { toast } from "@/components/ui/Toast";
import { CARD_BUTTON, FormError, FormField, MoneyField, PhotoInput, UploadProgress, useSave } from "@/components/unit/parts";
import { safeFileName, useUploads } from "@/components/views/tabs/shared";

const PROPERTY_TYPES = ["Residential", "Commercial", "Mixed-Use", "Apartment Building", "Townhouse", "Industrial", "Land / Lot"];
const DEFAULT_PHOTO = "/images/default-property.jpg";
const CARD = "rounded-2xl border border-zinc-200/80 bg-white shadow-[var(--shadow-card)]";

const formatDate = (value) =>
  parseLocalDate(value)?.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }) || String(value || "");

// The building no longer points at it. If removing it fails, only some space is wasted.
const dropPhoto = (ref) => { if (ref) deleteStoredFile(ref).catch((err) => console.warn("Old photo not removed:", err?.code)); };

const coverPath = (building, file) => `buildings/${building.id}/cover_${Date.now()}_${safeFileName(file)}`;

export default function PropertyOverviewTab({
  building,
  units = [],
  updateBuilding,
  onNavigateTab,
  onLaunch3D,
  openTicketCount = 0,
  documentCount = 0,
  onDeleteProperty,
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const fileInputRef = useRef(null);
  const photoSave = useSave(undefined, { errorToast: true });
  const valueSave = useSave(undefined, { errorToast: true });
  const { upload, keep } = useUploads();

  const rent = rentRoll(units);
  const overdueCount = units.filter((u) => isRentable(u) && unitStanding(u) === "overdue").length;
  const upToDateCount = rent.occupiedCount - overdueCount;
  const valueHidden = !!building?.property_value_hidden;

  const toggleValue = () => valueSave.run(() => updateBuilding({ property_value_hidden: !valueHidden }));

  const changePhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const before = building.photo_url;
    const saved = await photoSave.run(async (setProgress) => {
      setProgress(0);
      const ref = await upload(coverPath(building, file), file, { buildingId: building.id, onProgress: setProgress });
      await updateBuilding({ photo_url: ref });
      keep();
    });
    if (!saved) return;
    dropPhoto(before);
    toast("Photo saved");
  };

  const facts = [
    {
      icon: <Calendar size={16} />, label: "Purchase date",
      value: building?.purchase_date ? formatDate(building.purchase_date) : "Not set",
    },
    { icon: <Layers size={16} />, label: "Lot or floor area", value: building?.lot_area || "Not set" },
  ];

  const shares = [
    { label: "Occupied", count: upToDateCount, color: "bg-[#d98a53]" },
    { label: "Overdue", count: overdueCount, color: "bg-[#e05c5c]" },
    { label: "Vacant", count: rent.vacantCount, color: "bg-[#6e8592]" },
  ];

  const shortcuts = [
    { key: "units", icon: <Box size={18} />, title: "Units Directory", text: `${rent.unitCount} ${rent.unitCount === 1 ? "unit" : "units"}, rent and leases` },
    { key: "documents", icon: <FileText size={18} />, title: "Property Documents", text: documentCount === 1 ? "1 document" : `${documentCount} documents` },
    { key: "maintenance", icon: <Wrench size={18} />, title: "Maintenance", text: openTicketCount === 1 ? "1 open repair" : `${openTicketCount} open repairs` },
  ];

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:space-y-6 sm:p-6 md:p-8">
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" aria-hidden="true" tabIndex={-1} onChange={changePhoto} />

      {/* Name on the left, faded photo on the right */}
      <div className="relative flex min-h-[240px] flex-col items-stretch justify-between overflow-hidden rounded-3xl border border-zinc-200/80 bg-white shadow-[var(--shadow-card)] md:min-h-[290px] md:flex-row">
        <div className="z-10 flex min-w-0 max-w-2xl flex-1 flex-col justify-between p-5 sm:p-7 md:p-9">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px] font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e1ebf4] px-3 py-1 text-[#0b3860]">
                <Building2 size={12} aria-hidden="true" /> {building?.property_type || "Residential"}
              </span>
              {building?.purchase_date && (
                <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-zinc-700">
                  <Calendar size={12} aria-hidden="true" /> Acquired {parseLocalDate(building.purchase_date)?.getFullYear() ?? building.purchase_date}
                </span>
              )}
            </div>
            <h1 className="break-words text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-[#0b3860] font-['Sora'] sm:text-[30px] md:text-[38px]">
              {building?.name || "Untitled Property"}
            </h1>
            <div className="mt-2.5 flex items-start gap-1.5 text-[14px] font-medium text-zinc-600">
              <MapPin size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[#0b3860]" />
              <span className="min-w-0 break-words">{building?.address || "No address yet"}</span>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5 pt-2">
            <button type="button" onClick={() => setIsEditing(true)} className={BUTTON.primary}>
              <Edit3 size={16} aria-hidden="true" /> Edit details
            </button>
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={photoSave.saving} className={BUTTON.secondary}>
              <Camera size={16} aria-hidden="true" className="text-[#0b3860]" />
              {photoSave.saving ? "Uploading…" : building?.photo_url ? "Change photo" : "Add photo"}
            </button>
            {onLaunch3D && (
              <button type="button" onClick={onLaunch3D} className={BUTTON.secondary}><Box size={16} aria-hidden="true" /> 3D view</button>
            )}
          </div>
          {photoSave.progress !== null && <div className="mt-3"><UploadProgress progress={photoSave.progress} label="Uploading photo…" /></div>}
        </div>

        <div className="relative min-h-[180px] shrink-0 overflow-hidden md:min-h-full md:w-[48%]">
          <div
            className="absolute inset-0"
            style={{
              maskImage: "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.2) 15%, rgba(0,0,0,0.85) 60%, black 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.2) 15%, rgba(0,0,0,0.85) 60%, black 100%)",
            }}
          >
            <StoredImage
              src={building?.photo_url || DEFAULT_PHOTO}
              alt={building?.photo_url ? `Photo of ${building?.name || "the property"}` : ""}
              className="h-full w-full object-cover object-center"
            />
          </div>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white/60 to-transparent md:from-transparent" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`${CARD} flex flex-col p-5`}>
          <div className="flex min-h-[42px] items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-zinc-600">Monthly rent</span>
            <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-lg bg-[#e1ebf4] text-[#0b3860]"><Coins size={16} /></span>
          </div>
          <div className="break-words text-[24px] font-extrabold tracking-tight text-[#0b3860] font-['Sora'] tabular-nums">{formatPeso(rent.total)}</div>
          <p className="mt-1 text-[13px] text-zinc-600">
            {rent.occupiedCount} of {rent.unitCount} units occupied ({rent.occupancyPct}%)
            {rent.vacantRent > 0 && <span className="block">{formatPeso(rent.vacantRent)} more if the vacant units are rented</span>}
          </p>
        </div>

        <div className={`${CARD} flex flex-col p-5`}>
          <div className="flex min-h-[42px] items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-zinc-600">Estimated value</span>
            <button type="button" onClick={toggleValue} disabled={valueSave.saving} aria-label={valueHidden ? "Show property value" : "Hide property value"} className={`${ICON_BUTTON} -mr-2`}>
              {valueHidden ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {valueHidden ? (
            <div className="select-none text-[24px] font-extrabold tracking-wider text-zinc-500 font-['Sora']"><span className="sr-only">Hidden</span><span aria-hidden="true">₱ ••••••</span></div>
          ) : building?.property_value ? (
            <div className="break-words text-[24px] font-extrabold tracking-tight text-[#0b3860] font-['Sora'] tabular-nums">{formatPeso(building.property_value)}</div>
          ) : (
            <button type="button" onClick={() => setIsEditing(true)} className={`${CARD_BUTTON.text} -ml-3 self-start`}>Add the value</button>
          )}
        </div>

        {facts.map(({ icon, label, value }) => (
          <div key={label} className={`${CARD} flex flex-col p-5`}>
            <div className="flex min-h-[42px] items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-zinc-600">{label}</span>
              <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-lg bg-zinc-100 text-zinc-600">{icon}</span>
            </div>
            <div className="break-words text-[18px] font-bold text-zinc-900 font-['Sora']">{value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:gap-6">
        <div className={`${CARD} flex flex-col justify-between p-5 sm:p-6 lg:col-span-2`}>
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-bold text-[#0b3860] font-['Sora']">Notes</h2>
              <button type="button" onClick={() => setIsEditing(true)} className={CARD_BUTTON.text}><Edit3 size={14} aria-hidden="true" /> Edit notes</button>
            </div>
            <p className="whitespace-pre-line break-words text-[14px] leading-relaxed text-zinc-700">
              {building?.description || <span className="text-zinc-600">No notes yet. This is a good place for land title status, contacts and reminders.</span>}
            </p>
          </div>

          <div className="mt-6 border-t border-zinc-100 pt-5">
            <div className="mb-2 flex items-center justify-between gap-3 text-[13px] font-semibold">
              <span className="text-zinc-600">{rent.unitCount} {rent.unitCount === 1 ? "unit" : "units"}</span>
              <span className="text-[#0b3860]">{rent.occupancyPct}% occupied</span>
            </div>
            <div aria-hidden="true" className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-200">
              {rent.unitCount > 0 && shares.map((s) => <div key={s.label} style={{ width: `${(s.count / rent.unitCount) * 100}%` }} className={s.color} />)}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium text-zinc-700">
              {shares.map((s) => (
                <span key={s.label} className="flex items-center gap-1.5"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${s.color}`} /> {s.count} {s.label.toLowerCase()}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {shortcuts.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => onNavigateTab?.(s.key)}
              className={`${CARD} group flex flex-1 items-center justify-between gap-3 p-4 text-left transition hover:border-[#0b3860]/40 hover:shadow-[var(--shadow-card-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]`}
            >
              <span className="flex min-w-0 items-center gap-3.5">
                <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e1ebf4] text-[#0b3860]">{s.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-zinc-900 font-['Sora']">{s.title}</span>
                  <span className="block text-[13px] text-zinc-600">{s.text}</span>
                </span>
              </span>
              <ArrowUpRight size={18} aria-hidden="true" className="shrink-0 text-zinc-500 transition group-hover:text-[#0b3860]" />
            </button>
          ))}
        </div>
      </div>

      {onDeleteProperty && (
        <div className={`${CARD} flex flex-col justify-between gap-4 border-red-200 p-5 sm:flex-row sm:items-center sm:p-6`}>
          <div>
            <h2 className="text-[15px] font-bold text-zinc-900 font-['Sora']">Delete this property</h2>
            <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-zinc-600">Removes the property with all its units, tenants, bills, repairs and documents.</p>
          </div>
          <button type="button" onClick={() => setIsDeleting(true)} className={`${CARD_BUTTON.danger} shrink-0 self-start border border-red-200 sm:self-auto`}>
            <Trash2 size={16} aria-hidden="true" /> Delete property
          </button>
        </div>
      )}

      {isEditing && <EditPropertyDialog building={building} updateBuilding={updateBuilding} onClose={() => setIsEditing(false)} />}
      {isDeleting && <DeletePropertyDialog building={building} unitCount={units.length} onDelete={onDeleteProperty} onClose={() => setIsDeleting(false)} />}
    </div>
  );
}

function EditPropertyDialog({ building, updateBuilding, onClose }) {
  const id = useId();
  const [initial] = useState(() => ({
    name: String(building?.name || ""),
    address: String(building?.address || ""),
    property_value: String(building?.property_value ?? ""),
    property_value_hidden: !!building?.property_value_hidden,
    purchase_date: String(building?.purchase_date || ""),
    property_type: building?.property_type || "Residential",
    lot_area: String(building?.lot_area || ""),
    description: String(building?.description || ""),
  }));
  const [form, setForm] = useState(initial);
  const [photo, setPhoto] = useState(null);
  const { saving, error, progress, run, setError } = useSave();
  const { upload, keep } = useUploads();
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async () => {
    if (!form.name.trim()) return setError("Give the property a name.");
    // Only what was changed here, so an edit made on another device meanwhile is not undone
    const patch = {};
    Object.keys(form).forEach((key) => {
      if (form[key] === initial[key]) return;
      if (key === "property_value") patch[key] = form[key] === "" ? null : fromCentavos(toCentavos(form[key]));
      else if (key === "property_value_hidden" || key === "property_type") patch[key] = form[key];
      else patch[key] = form[key].trim() || (key === "name" || key === "address" ? "" : null);
    });
    const oldPhoto = building.photo_url;
    const saved = await run(async (setProgress) => {
      if (photo) {
        setProgress(0);
        patch.photo_url = await upload(coverPath(building, photo.file), photo.file, { buildingId: building.id, onProgress: setProgress });
      }
      if (Object.keys(patch).length > 0) await updateBuilding(patch);
      keep();
    });
    if (!saved) return;
    if (photo) dropPhoto(oldPhoto);
    toast("Property saved");
    onClose();
  };

  return (
    <Dialog
      open
      title="Edit property"
      onClose={onClose}
      onSubmit={save}
      busy={saving}
      footer={
        <>
          <button type="button" className={BUTTON.secondary} disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className={BUTTON.primary} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField id={`${id}-name`} label="Property name" required value={form.name} onChange={set("name")} disabled={saving} />
        <FormField id={`${id}-address`} label="Address" value={form.address} onChange={set("address")} placeholder="e.g. 36 Malakas St, Diliman, Quezon City" disabled={saving} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField as="select" id={`${id}-type`} label="Property type" value={form.property_type} onChange={set("property_type")} disabled={saving}>
            {[...new Set([...PROPERTY_TYPES, form.property_type])].map((t) => <option key={t}>{t}</option>)}
          </FormField>
          <FormField id={`${id}-area`} label="Lot or floor area" value={form.lot_area} onChange={set("lot_area")} placeholder="e.g. 180 sqm" disabled={saving} />
          <FormField id={`${id}-date`} label="Purchase date" type="date" value={form.purchase_date} onChange={set("purchase_date")} disabled={saving} />
          <MoneyField id={`${id}-value`} label="Estimated value (₱)" value={form.property_value} onChange={set("property_value")} disabled={saving} />
        </div>
        <label className="flex min-h-[42px] cursor-pointer items-center gap-2.5 text-[14px] text-zinc-800">
          <input
            type="checkbox" checked={form.property_value_hidden} disabled={saving} className="h-4 w-4 accent-[#2270b8]"
            onChange={(e) => setForm((f) => ({ ...f, property_value_hidden: e.target.checked }))}
          />
          Hide the value on the overview
        </label>
        <PhotoInput id={`${id}-photo`} label="Photo" value={photo} onChange={setPhoto} disabled={saving}>
          {(photo || building?.photo_url) && (
            <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
              {photo
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={photo.url} alt="Chosen photo" className="h-full w-full object-cover" />
                : <StoredImage src={building.photo_url} alt="Current photo" className="h-full w-full object-cover" />}
            </div>
          )}
        </PhotoInput>
        <UploadProgress progress={progress} label="Uploading photo…" />
        <FormField as="textarea" rows={3} id={`${id}-notes`} label="Notes" value={form.description} onChange={set("description")} placeholder="Land title status, contacts, reminders" disabled={saving} />
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}

function DeletePropertyDialog({ building, unitCount, onDelete, onClose }) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const { saving: deleting, error, run } = useSave();
  const name = (building?.name || "").trim();
  // A property without a name still needs something to type
  const word = name || "DELETE";
  const confirmed = typed.trim().toLowerCase() === word.toLowerCase();

  return (
    <Dialog
      open
      size="sm"
      title="Delete this property?"
      onClose={onClose}
      onSubmit={() => confirmed && run(async () => {
        await onDelete();
        toast(`${name || "Property"} deleted`);
      })}
      busy={deleting}
      footer={
        <>
          <button type="button" className={BUTTON.secondary} disabled={deleting} onClick={onClose}>Cancel</button>
          <button type="submit" className={BUTTON.danger} disabled={!confirmed || deleting}>{deleting ? "Deleting…" : "Delete property"}</button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[14px] leading-relaxed text-zinc-700">
          <strong>{name || "This property"}</strong> is deleted for good, with {unitCount} {unitCount === 1 ? "unit" : "units"}, all tenants, bills, repairs, documents and files. This can&apos;t be undone.
        </p>
        <FormField id={`${id}-confirm`} label={<>Type <span className="normal-case text-zinc-900">{word}</span> to confirm</>} value={typed} onChange={(e) => setTyped(e.target.value)} disabled={deleting} autoComplete="off" data-autofocus="" />
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}
