"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  FileText, Plus, Search, Upload, FolderLock, Trash2, Edit3, ExternalLink, File, Folder,
  Droplets, Zap, Landmark, Building2, Shield, FileCheck, ChevronLeft, ChevronRight
} from "lucide-react";
import {
  usePropertyDocuments, addPropertyDocument, updatePropertyDocument, deletePropertyDocument
} from "@/hooks/useFirestore";
import { parseLocalDate } from "@/lib/finance";
import Dialog from "@/components/ui/Dialog";
import StoredImage, { openStoredFile, useStoredFileUrl } from "@/components/ui/StoredImage";
import { BUTTON, ICON_BUTTON } from "@/components/ui/buttonStyles";
import { confirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import { CARD_BUTTON, Fact, FormError, FormField, UploadProgress, useSave, LABEL } from "@/components/unit/parts";
import { LoadProblem, safeFileName, useUploads } from "@/components/views/tabs/shared";

const CATEGORIES = [
  { id: "title", label: "Title & Ownership", icon: FileCheck, badge: "text-blue-800 border-blue-200" },
  { id: "water", label: "Water", icon: Droplets, badge: "text-cyan-800 border-cyan-200" },
  { id: "electricity", label: "Electricity", icon: Zap, badge: "text-amber-900 border-amber-200" },
  { id: "loan", label: "Bank Loan & Mortgage", icon: Landmark, badge: "text-emerald-800 border-emerald-200" },
  { id: "government", label: "Government & Permits", icon: Building2, badge: "text-purple-800 border-purple-200" },
  { id: "insurance", label: "Insurance", icon: Shield, badge: "text-rose-800 border-rose-200" },
  { id: "other", label: "Other", icon: FileText, badge: "text-zinc-700 border-zinc-200" },
];
const FILTERS = [{ id: "all", label: "All Documents", icon: Folder }, ...CATEGORIES];
const categoryOf = (doc) => CATEGORIES.find((c) => c.id === doc.category) || CATEGORIES[CATEGORIES.length - 1];

const LOCATION_CHIPS = ["Safe", "Master Closet", "Filing Cabinet", "Office Drawer", "Safety Deposit Box", "Blue Folder - Desk"];

const PDF = "application/pdf";
const isPdfFile = (file) => file.type === PDF || /\.pdf$/i.test(file.name || "");
const titleOf = (doc) => doc.title || doc.name || "Untitled document";
const formatDate = (value) =>
  parseLocalDate(value)?.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) || "";

// New records say what kind of file they hold. Older ones only have the link to go by.
function fileKind(doc) {
  const url = doc.file_url || doc.thumbnail_url;
  if (!url) return null;
  const isPdf = doc.file_type ? doc.file_type === PDF : /^data:application\/pdf|\.pdf/i.test(String(url).slice(0, 2000));
  return isPdf ? "pdf" : "image";
}

const EMPTY = { title: "", category: "title", physical_location: "", description: "", issue_date: "", expiry_date: "" };

// ─── Add or edit ──────────────────────────────────────────────────────────────

function DocumentForm({ building, doc, onClose }) {
  const id = useId();
  const [form, setForm] = useState(() => (doc
    ? { ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, doc[k] || ""])), title: titleOf(doc), category: categoryOf(doc).id }
    : EMPTY));
  const [file, setFile] = useState(null); // { file, url }
  const { saving, error, progress, run, setError } = useSave();
  const { upload, keep } = useUploads();
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const previewUrl = file?.url;
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const pickFile = (e) => {
    const picked = e.target.files?.[0];
    // Lets the same file be chosen again after an error
    e.target.value = "";
    if (!picked) return;
    // Photos from an iPhone sometimes come without a type
    if (picked.type && !picked.type.startsWith("image/") && !isPdfFile(picked)) {
      setError("Please choose a photo or a PDF.");
      return;
    }
    setError(null);
    setFile({ file: picked, url: URL.createObjectURL(picked) });
  };

  const save = async () => {
    if (!form.title.trim()) return setError("Give the document a name.");
    if (!form.physical_location.trim()) return setError("Say where the paper copy is kept.");
    const saved = await run(async (setProgress) => {
      const data = {
        title: form.title.trim(),
        category: form.category,
        physical_location: form.physical_location.trim(),
        description: form.description.trim(),
        issue_date: form.issue_date || null,
        expiry_date: form.expiry_date || null,
      };
      if (file) {
        setProgress(0);
        const pdf = isPdfFile(file.file);
        data.file_url = await upload(`buildings/${building.id}/documents/${Date.now()}_${safeFileName(file.file)}`, file.file, { buildingId: building.id, onProgress: setProgress });
        data.thumbnail_url = pdf ? null : data.file_url;
        data.file_type = pdf ? PDF : "image";
        data.file_name = (file.file.name || "").slice(0, 200);
      } else if (!doc) {
        data.file_url = null;
        data.thumbnail_url = null;
      }
      if (doc) await updatePropertyDocument(building.id, doc.id, data);
      else await addPropertyDocument(building.id, data);
      keep();
    });
    if (!saved) return;
    toast(`${form.title.trim()} saved`);
    onClose();
  };

  const savedKind = doc && fileKind(doc);
  const kind = file ? (isPdfFile(file.file) ? "pdf" : "image") : savedKind;

  return (
    <Dialog
      open
      title={doc ? "Edit document" : "Add document"}
      onClose={onClose}
      onSubmit={save}
      busy={saving}
      footer={
        <>
          <button type="button" className={BUTTON.secondary} disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className={BUTTON.primary} disabled={saving}>{saving ? "Saving…" : doc ? "Save changes" : "Add document"}</button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField id={`${id}-title`} label="Document name" required value={form.title} onChange={set("title")} placeholder="e.g. Land title TCT 12345" disabled={saving} data-autofocus={doc ? undefined : ""} />
        <FormField as="select" id={`${id}-category`} label="Category" value={form.category} onChange={set("category")} disabled={saving}>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </FormField>

        <div>
          <FormField id={`${id}-place`} label="Where is the paper copy?" required value={form.physical_location} onChange={set("physical_location")} placeholder="e.g. Safe in the master bedroom" disabled={saving} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {LOCATION_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={saving}
                aria-pressed={form.physical_location === chip}
                onClick={() => setForm((f) => ({ ...f, physical_location: chip }))}
                className={`min-h-[42px] rounded-xl border px-3 text-[12px] font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] ${
                  form.physical_location === chip ? "border-[#2270b8] bg-[#e1ebf4] text-[#0b3860]" : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                }`}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className={LABEL} id={`${id}-file-label`}>Photo or PDF (up to 5 MB)</span>
          <div className="flex items-center gap-3">
            {kind === "pdf" ? (
              <div className="grid h-16 w-20 shrink-0 place-items-center rounded-xl border border-zinc-200 bg-red-50 text-red-700"><File size={24} aria-label="PDF" /></div>
            ) : kind === "image" && (
              <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
                {file
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={file.url} alt="Chosen file" className="h-full w-full object-cover" />
                  : <StoredImage src={doc.thumbnail_url || doc.file_url} alt="Current file" className="h-full w-full object-cover" />}
              </div>
            )}
            <label className={`relative flex min-h-[56px] min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50 px-4 text-[13px] font-semibold text-zinc-700 transition focus-within:border-[#2270b8] focus-within:ring-2 focus-within:ring-[#2270b8]/40 ${saving ? "opacity-50" : "cursor-pointer hover:border-[#0b3860]"}`}>
              <Upload size={16} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 break-all">{file ? file.file.name : savedKind ? "Replace the file" : "Choose a photo or PDF"}</span>
              <input type="file" accept="image/*,application/pdf" aria-labelledby={`${id}-file-label`} disabled={saving} onChange={pickFile} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            </label>
          </div>
        </div>
        <UploadProgress progress={progress} label="Uploading file…" />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField id={`${id}-issued`} label="Issue date" type="date" value={form.issue_date} onChange={set("issue_date")} disabled={saving} />
          <FormField id={`${id}-expires`} label="Expiry or renewal date" type="date" value={form.expiry_date} onChange={set("expiry_date")} disabled={saving} />
        </div>
        <FormField as="textarea" rows={2} id={`${id}-notes`} label="Notes (optional)" value={form.description} onChange={set("description")} placeholder="Account numbers, contact person, reminders" disabled={saving} />
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}

// ─── View ─────────────────────────────────────────────────────────────────────

// Only our own files are embedded. Android browsers have no built-in PDF viewer and would
// show an empty box, so there the Open button has to do.
const canEmbed = (url) =>
  /^(blob:|https:\/\/firebasestorage\.googleapis\.com\/|http:\/\/(127\.0\.0\.1|localhost):)/.test(url || "") &&
  (typeof navigator === "undefined" || navigator.pdfViewerEnabled !== false);

function PdfPreview({ doc }) {
  const { url, error } = useStoredFileUrl(doc.file_url);
  if (canEmbed(url)) return <iframe src={url} title={`Preview of ${titleOf(doc)}`} className="h-[45vh] w-full rounded-lg border-0 bg-white" />;
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      <File size={40} aria-hidden="true" className="text-red-700" />
      <span className="text-[14px] font-semibold text-zinc-800">{error ? "This file couldn't be loaded." : url ? "PDF document" : "Loading PDF…"}</span>
    </div>
  );
}

function DocumentView({ doc, onEdit, onDelete, onClose, deleting }) {
  const kind = fileKind(doc);
  return (
    <Dialog
      open
      size="lg"
      title={titleOf(doc)}
      description={categoryOf(doc).label}
      onClose={onClose}
      busy={deleting}
      footer={
        <>
          <button type="button" className={`${CARD_BUTTON.danger} mr-auto`} disabled={deleting} onClick={onDelete}>
            <Trash2 size={16} aria-hidden="true" /> {deleting ? "Deleting…" : "Delete"}
          </button>
          <button type="button" className={BUTTON.secondary} disabled={deleting} onClick={onEdit}><Edit3 size={16} aria-hidden="true" /> Edit</button>
          <button type="button" className={BUTTON.primary} disabled={deleting} onClick={onClose}>Done</button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-xl bg-[#f0f5fa] p-4 text-[#0b3860]">
          <FolderLock size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-semibold">Paper copy is kept in</div>
            <div className="break-words text-[16px] font-bold font-['Sora']">{doc.physical_location || "Not recorded"}</div>
          </div>
        </div>

        {kind ? (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
            {kind === "pdf" ? <PdfPreview doc={doc} /> : (
              <StoredImage src={doc.thumbnail_url || doc.file_url} alt={titleOf(doc)} className="mx-auto max-h-[45vh] min-h-[120px] w-auto max-w-full rounded-lg object-contain" />
            )}
            <button type="button" className={`${CARD_BUTTON.plain} mt-3 w-full`} onClick={() => openStoredFile(doc.file_url || doc.thumbnail_url)}>
              <ExternalLink size={16} aria-hidden="true" /> {kind === "pdf" ? "Open PDF" : "Open full size"}
            </button>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-4 text-center text-[13px] text-zinc-600">No photo or PDF added yet. Tap <strong>Edit</strong> to add one.</p>
        )}

        <dl className="grid grid-cols-2 gap-4">
          <Fact label="Issue date">{formatDate(doc.issue_date)}</Fact>
          <Fact label="Expiry or renewal">{formatDate(doc.expiry_date)}</Fact>
          {doc.description && <Fact className="col-span-2 whitespace-pre-line" label="Notes">{doc.description}</Fact>}
        </dl>
      </div>
    </Dialog>
  );
}

// ─── Main Documents Tab ───────────────────────────────────────────────────────

/** Category pills. On a computer they can also be dragged, scrolled with the wheel or stepped through. */
function CategoryPills({ selected, onSelect }) {
  const scrollRef = useRef(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const drag = useRef({ moved: false, x: 0, scroll: 0 });

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft < el.scrollWidth - el.clientWidth - 4 });
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    const onWheel = (e) => {
      if (e.deltaY === 0 || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    const frame = requestAnimationFrame(checkScroll);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("scroll", checkScroll);
    window.addEventListener("resize", checkScroll);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("scroll", checkScroll);
      window.removeEventListener("resize", checkScroll);
    };
  }, [checkScroll]);

  const step = (direction) => scrollRef.current?.scrollBy({ left: direction * 220, behavior: "smooth" });
  const stepButton = "absolute z-10 grid h-[42px] w-[42px] place-items-center rounded-full border border-zinc-200 bg-white text-zinc-700 shadow-md transition hover:text-[#0b3860] cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]";

  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      {edges.left && <button type="button" onClick={() => step(-1)} aria-label="Earlier categories" className={`left-0 ${stepButton}`}><ChevronLeft size={16} /></button>}
      <div
        ref={scrollRef}
        role="group"
        aria-label="Filter by category"
        onMouseDown={(e) => { drag.current = { moved: false, x: e.pageX, scroll: scrollRef.current.scrollLeft }; }}
        onMouseMove={(e) => {
          const walk = e.pageX - drag.current.x;
          if (e.buttons !== 1 || Math.abs(walk) <= 4) return;
          drag.current.moved = true;
          scrollRef.current.scrollLeft = drag.current.scroll - walk;
        }}
        className="flex min-w-0 flex-1 select-none items-center gap-1.5 overflow-x-auto p-0.5 no-scrollbar"
      >
        {FILTERS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={selected === id}
            // Letting go after a drag also counts as a click
            onClick={() => { if (!drag.current.moved) onSelect(id); drag.current.moved = false; }}
            className={`inline-flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition font-['Manrope'] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] ${
              selected === id ? "bg-[#0b3860] text-white" : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            <Icon size={14} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      {edges.right && <button type="button" onClick={() => step(1)} aria-label="More categories" className={`right-0 ${stepButton}`}><ChevronRight size={16} /></button>}
    </div>
  );
}

function DocumentCard({ doc, onOpen, onEdit, onDelete, busy }) {
  const category = categoryOf(doc);
  const Icon = category.icon;
  const kind = fileKind(doc);
  const icon = <span className="grid h-14 w-14 place-items-center rounded-2xl bg-zinc-200/70 text-zinc-600"><Icon size={28} /></span>;
  return (
    <article className="relative flex flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[var(--shadow-card)] transition hover:border-[#0b3860]/40 hover:shadow-[var(--shadow-card-hover)] animate-fade-up">
      <div aria-hidden="true" className="relative grid h-36 place-items-center overflow-hidden border-b border-zinc-100 bg-zinc-100">
        {kind === "image" ? (
          <StoredImage src={doc.thumbnail_url || doc.file_url} alt="" fallback={icon} className="h-36 w-full object-cover" />
        ) : kind === "pdf" ? (
          <span className="flex flex-col items-center gap-1 text-[12px] font-bold text-red-700"><File size={36} /> PDF</span>
        ) : icon}
        <span className={`absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-0.5 text-[11px] font-bold ${category.badge}`}>
          <Icon size={12} /> {category.label}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-4 pb-2">
        <h3 className="text-[15px] font-bold text-zinc-900 font-['Sora']">
          {/* Stretched over the whole card. Edit and delete sit on top of it. */}
          <button type="button" onClick={onOpen} className="w-full break-words text-left cursor-pointer focus-visible:outline-none after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[#2270b8]">
            {titleOf(doc)}
          </button>
        </h3>
        {doc.description && <p className="mt-1 line-clamp-2 text-[13px] text-zinc-600">{doc.description}</p>}
        <p className="mt-2 flex items-start gap-1.5 text-[13px] font-semibold text-zinc-800">
          <FolderLock size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-[#2270b8]" />
          <span className="min-w-0 break-words">{doc.physical_location || "Paper copy not recorded"}</span>
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <span className="text-[12px] text-zinc-600">{doc.issue_date ? `Issued ${formatDate(doc.issue_date)}` : ""}</span>
          <div className="relative z-10 -mr-2 flex">
            <button type="button" onClick={onEdit} disabled={busy} aria-label={`Edit ${titleOf(doc)}`} className={ICON_BUTTON}><Edit3 size={16} /></button>
            <button type="button" onClick={onDelete} disabled={busy} aria-label={`Delete ${titleOf(doc)}`} className={`${ICON_BUTTON} hover:!bg-red-50 hover:!text-red-700`}><Trash2 size={16} /></button>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function DocumentsTab({ building }) {
  const { documents, loading, error, retry } = usePropertyDocuments(building?.id);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [form, setForm] = useState(null); // {} for a new document, { doc } for an existing one
  const [viewingId, setViewingId] = useState(null);
  const { saving: deleting, run } = useSave(undefined, { errorToast: true });
  const viewing = documents.find((d) => d.id === viewingId) || null;

  const wanted = search.trim().toLowerCase();
  const filtering = !!wanted || category !== "all";
  const shown = documents.filter((doc) =>
    (category === "all" || categoryOf(doc).id === category) &&
    (!wanted || [titleOf(doc), doc.physical_location, doc.description].some((v) => String(v || "").toLowerCase().includes(wanted))));

  const remove = async (doc) => {
    const ok = await confirmDialog({
      title: "Delete this document?",
      message: `${titleOf(doc)}${fileKind(doc) ? " and its file are" : " is"} deleted for good. This can't be undone.`,
      confirmLabel: "Delete document",
      tone: "danger",
    });
    if (!ok) return;
    if (await run(() => deletePropertyDocument(building.id, doc.id))) toast(`${titleOf(doc)} deleted`);
  };

  const addButton = (
    <button type="button" onClick={() => setForm({})} className={BUTTON.primary}><Plus size={16} aria-hidden="true" /> Add document</button>
  );

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-bold text-[#0b3860] font-['Sora']">Property Documents</h2>
          <p className="mt-0.5 text-[13px] text-zinc-600">Photos and PDFs of your papers, and where the originals are kept.</p>
        </div>
        {addButton}
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <CategoryPills selected={category} onSelect={setCategory} />
        <div className="relative w-full shrink-0 md:w-60">
          <Search size={16} aria-hidden="true" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            type="search" aria-label="Search documents" placeholder="Search documents" value={search} onChange={(e) => setSearch(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-zinc-200 bg-white pl-9 pr-3 text-[14px] outline-none focus:border-[#2270b8] focus-visible:ring-2 focus-visible:ring-[#2270b8]/40"
          />
        </div>
      </div>

      {error ? (
        <LoadProblem error={error} retry={retry} />
      ) : loading ? (
        <p className="py-16 text-center text-[14px] text-zinc-600">Loading documents…</p>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-zinc-200 bg-white px-6 py-12 text-center">
          <div aria-hidden="true" className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-[#e1ebf4] text-[#0b3860]"><FolderLock size={26} /></div>
          <h3 className="text-[16px] font-bold text-zinc-900 font-['Sora']">{filtering ? "No matching documents" : "No documents yet"}</h3>
          <p className="mb-5 mt-1 max-w-md text-[13px] text-zinc-600">
            {filtering ? "Try another word or category." : "Start with the land title: add a photo of it and where the original is kept."}
          </p>
          {filtering
            ? <button type="button" className={BUTTON.secondary} onClick={() => { setSearch(""); setCategory("all"); }}>Show all documents</button>
            : addButton}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((doc) => (
            <DocumentCard key={doc.id} doc={doc} busy={deleting} onOpen={() => setViewingId(doc.id)} onEdit={() => setForm({ doc })} onDelete={() => remove(doc)} />
          ))}
        </div>
      )}

      {viewing && (
        <DocumentView
          doc={viewing}
          deleting={deleting}
          onEdit={() => { setViewingId(null); setForm({ doc: viewing }); }}
          onDelete={() => remove(viewing)}
          onClose={() => setViewingId(null)}
        />
      )}
      {form && <DocumentForm building={building} doc={form.doc} onClose={() => setForm(null)} />}
    </div>
  );
}
