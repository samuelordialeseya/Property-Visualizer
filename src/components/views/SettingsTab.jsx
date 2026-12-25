"use client";
import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useUserProfile, updateUserProfile, deleteUserData } from "@/hooks/useFirestore";
import {
  User, Download, Save, LogOut, Trash2, AlertTriangle,
  Eye, EyeOff, Loader2, RotateCw, Check, ShieldCheck, Database,
} from "lucide-react";
import Dialog from "@/components/ui/Dialog";
import { BUTTON } from "@/components/ui/buttonStyles";
import { toast } from "@/components/ui/Toast";
import { LoadProblem } from "@/components/views/tabs/shared";
import { todayLocalISO } from "@/lib/finance";

const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;

export default function SettingsTab({ user, buildings = [], units = [], demo = false }) {
  const { logout, reauthenticate, deleteLogin } = useAuth();
  const { profile, loading, error, retry } = useUserProfile(demo ? null : user?.uid);

  const [draftName, setDraftName] = useState(null);
  const [draftCurrency, setDraftCurrency] = useState(null);
  const managerName = draftName ?? (profile?.manager_name || "");
  const currency = draftCurrency ?? (profile?.default_currency || "PHP");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reloading, setReloading] = useState(false);

  // Delete Account modal state (data deletion is unticked by default to prevent accidental wipes)
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [deleteWithData, setDeleteWithData] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const handleForceReload = async () => {
    setReloading(true);
    try {
      if (typeof window !== "undefined") {
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ("serviceWorker" in navigator) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          for (const reg of registrations) {
            await reg.unregister();
          }
        }
        const url = new URL(window.location.href);
        url.searchParams.set("reload", Date.now().toString());
        window.location.replace(url.toString());
      }
    } catch (e) {
      console.warn("Reload error:", e);
      window.location.reload();
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (demo || !user?.uid) return;
    setSaving(true);
    setSaved(false);
    try {
      await updateUserProfile(user.uid, {
        manager_name: managerName.trim(),
        default_currency: currency,
      });
      setSaved(true);
      toast.success("Profile settings saved.");
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      toast.error(err?.message || "Couldn't save your profile. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (demo || !user?.uid) return;
    if (!deletePassword) {
      setDeleteError("Please enter your current password to confirm.");
      return;
    }
    setDeleteLoading(true);
    setDeleteError("");
    try {
      // 1. Verify password FIRST before deleting any Firestore data.
      await reauthenticate(deletePassword);
      // 2. Delete Firestore user profile & owned properties if selected.
      //    If this throws, stop here so the login is not removed while data stays orphaned.
      await deleteUserData(user.uid, deleteWithData);
      // 3. Remove the Firebase Auth login.
      await deleteLogin();
    } catch (err) {
      console.error("Delete account error:", err);
      if (err?.code === "auth/invalid-credential" || err?.code === "auth/wrong-password") {
        setDeleteError("Incorrect password. Please verify your credentials and try again.");
      } else if (err?.code === "auth/too-many-requests") {
        setDeleteError("Too many attempts. Please wait a moment and try again.");
      } else {
        setDeleteError(err?.message || "Failed to delete account. Please try again.");
      }
      setDeleteLoading(false);
    }
  };

  const handleExportData = () => {
    if (!buildings || !units) return;

    const headers = [
      "Property Name", "Property Address", "Unit Name", "Floor",
      "Status", "Monthly Rent", "Tenant Name", "Tenant Phone",
      "Lease Start", "Lease End",
    ];

    const rows = [headers.map(csvCell).join(",")];

    buildings.forEach((building) => {
      const buildingUnits = units.filter((u) => u.buildingId === building.id);

      if (buildingUnits.length === 0) {
        rows.push([building.name, building.address || "", "No Units", "", "", "", "", "", "", ""].map(csvCell).join(","));
      } else {
        buildingUnits.forEach((unit) => {
          rows.push([
            building.name,
            building.address || "",
            unit.unit_label || "",
            unit.floor || "",
            unit.status || "vacant",
            unit.monthly_rent || 0,
            unit.tenant?.name || "",
            unit.tenant?.contact || "",
            unit.tenant?.lease_start || "",
            unit.tenant?.lease_end || "",
          ].map(csvCell).join(","));
        });
      }
    });

    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Property_Data_Export_${todayLocalISO()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!demo && loading) {
    return (
      <div className="flex h-full items-center justify-center text-zinc-500 text-[14px]">
        Loading settings…
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#f4f4f5] px-4 py-6 sm:px-8 sm:py-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header */}
        <div className="mb-2 animate-fade-down flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-[28px] sm:text-[34px] font-[800] text-[#0b3860] tracking-[-0.03em] font-['Sora']">Settings</h1>
            <p className="text-[14px] text-zinc-600 mt-1 font-['Manrope'] font-medium">
              {demo ? "Demo mode: sample data only. Export works; account changes are disabled." : "Manage your account profile and application preferences"}
            </p>
          </div>
          <button
            type="button"
            onClick={handleForceReload}
            disabled={reloading}
            title="Force reload and fetch latest version"
            className={`${BUTTON.secondary} self-start sm:self-auto`}
          >
            <RotateCw size={15} className={reloading ? "animate-spin text-[#0b3860]" : "text-[#0b3860]"} />
            <span>{reloading ? "Reloading App…" : "Reload App"}</span>
          </button>
        </div>

        {!demo && error && <LoadProblem error={error} retry={retry} />}

        {/* Account Profile Card */}
        {!demo && !error && (
          <div className="bg-white rounded-2xl shadow-[var(--shadow-card)] border border-zinc-200/70 overflow-hidden animate-fade-up delay-50">
            <div className="px-6 py-4 border-b border-zinc-100 bg-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#0b3860]/10 flex items-center justify-center text-[#0b3860]">
                  <User size={16} />
                </div>
                <div>
                  <h2 className="text-[14px] font-bold text-zinc-900 font-['Sora']">Account Profile</h2>
                  <p className="text-[12px] text-zinc-500 font-['Manrope']">Personal identity and presentation settings</p>
                </div>
              </div>
            </div>
            <div className="p-6 space-y-6">
              <div className="flex items-center gap-4">
                <div className="h-16 w-16 bg-[#0b3860] rounded-2xl flex items-center justify-center text-white text-[22px] font-extrabold font-['Sora'] shadow-sm ring-4 ring-zinc-100 shrink-0">
                  {(managerName || user?.email || "?")[0].toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider mb-0.5 font-['Manrope']">Signed in as</div>
                  <div className="text-[16px] font-semibold text-zinc-900 font-['Manrope'] break-all">{user?.email}</div>
                </div>
              </div>

              <form onSubmit={handleSave} className="pt-2">
                <div className="mb-4">
                  <label htmlFor="manager-name-input" className="block text-[11px] font-bold text-zinc-600 uppercase tracking-wider mb-2 font-['Manrope']">
                    Manager / Organization Name
                  </label>
                  <input
                    id="manager-name-input"
                    value={managerName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="e.g. Juan dela Cruz / Skyline Properties"
                    maxLength={80}
                    className="w-full max-w-md rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-2.5 text-[14px] font-medium text-zinc-900 outline-none focus:border-[#2270b8] focus:bg-white focus:ring-2 focus:ring-[#2270b8]/15 transition"
                  />
                </div>

                <div className="mb-6">
                  <label htmlFor="default-currency-select" className="block text-[11px] font-bold text-zinc-600 uppercase tracking-wider mb-2 font-['Manrope']">
                    Default Currency Display
                  </label>
                  <select
                    id="default-currency-select"
                    value={currency}
                    onChange={(e) => setDraftCurrency(e.target.value)}
                    className="w-full max-w-[280px] rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-2.5 text-[14px] font-medium text-zinc-900 outline-none focus:border-[#2270b8] focus:bg-white focus:ring-2 focus:ring-[#2270b8]/15 transition cursor-pointer"
                  >
                    <option value="PHP">PHP (₱) — Philippine Peso</option>
                    <option value="USD">USD ($) — US Dollar</option>
                  </select>
                  <p className="text-[12px] text-zinc-500 mt-2 font-['Manrope']">Controls currency symbol formatting across financial tables and cards.</p>
                </div>

                <div className="pt-4 border-t border-zinc-100 flex flex-wrap items-center gap-3">
                  <button type="submit" disabled={saving} className={BUTTON.primary}>
                    {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                    <span>{saving ? "Saving Changes…" : "Save Changes"}</span>
                  </button>
                  {saved && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-3 py-1.5 rounded-xl font-['Manrope']">
                      <Check size={14} className="text-emerald-600" />
                      Saved
                    </span>
                  )}
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Data Management Card */}
        <div className="bg-white rounded-2xl shadow-[var(--shadow-card)] border border-zinc-200/70 overflow-hidden animate-fade-up delay-100">
          <div className="px-6 py-4 border-b border-zinc-100 bg-white flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#0b3860]/10 flex items-center justify-center text-[#0b3860]">
                <Database size={16} />
              </div>
              <div>
                <h2 className="text-[14px] font-bold text-zinc-900 font-['Sora']">Data Management</h2>
                <p className="text-[12px] text-zinc-500 font-['Manrope']">Export and archive your property records</p>
              </div>
            </div>
            <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-100 text-zinc-700 text-[12px] font-semibold font-['Manrope']">
              <span>{buildings.length} {buildings.length === 1 ? "Property" : "Properties"}</span>
              <span>·</span>
              <span>{units.length} {units.length === 1 ? "Unit" : "Units"}</span>
            </div>
          </div>
          <div className="p-6">
            <p className="text-[14px] text-zinc-600 mb-4 font-['Manrope'] leading-relaxed">
              Export your properties, units, rents, and tenant dates as a CSV spreadsheet for bookkeeping or offline backup.
            </p>
            <button type="button" onClick={handleExportData} className={BUTTON.secondary}>
              <Download size={15} /> Export CSV Data
            </button>
          </div>
        </div>

        {/* App Updates & Cache Card */}
        <div className="bg-white rounded-2xl shadow-[var(--shadow-card)] border border-zinc-200/70 overflow-hidden animate-fade-up delay-120">
          <div className="px-6 py-4 border-b border-zinc-100 bg-white flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#0b3860]/10 flex items-center justify-center text-[#0b3860]">
                <RotateCw size={16} />
              </div>
              <div>
                <h2 className="text-[14px] font-bold text-zinc-900 font-['Sora']">App Updates & Cache</h2>
                <p className="text-[12px] text-zinc-500 font-['Manrope']">Refresh cached files on installed devices</p>
              </div>
            </div>
          </div>
          <div className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="max-w-md">
              <h3 className="text-[14px] font-bold text-zinc-900 font-['Sora'] mb-1">Check for Updates & Force Reload</h3>
              <p className="text-[13px] text-zinc-600 font-['Manrope'] leading-relaxed">
                If you use &ldquo;Add to Home Screen&rdquo; on iPad or iPhone, tap this to clear cached assets and load the latest version.
              </p>
            </div>
            <button type="button" onClick={handleForceReload} disabled={reloading} className={`${BUTTON.primary} shrink-0`}>
              <RotateCw size={15} className={reloading ? "animate-spin" : ""} />
              <span>{reloading ? "Updating App…" : "Reload App Now"}</span>
            </button>
          </div>
        </div>

        {/* Account Actions Card */}
        {!demo && (
          <div className="bg-white rounded-2xl shadow-[var(--shadow-card)] border border-zinc-200/70 overflow-hidden animate-fade-up delay-150">
            <div className="px-6 py-4 border-b border-zinc-100 bg-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-zinc-100 flex items-center justify-center text-zinc-700">
                  <ShieldCheck size={16} />
                </div>
                <div>
                  <h2 className="text-[14px] font-bold text-zinc-900 font-['Sora']">Account Security & Actions</h2>
                  <p className="text-[12px] text-zinc-500 font-['Manrope']">Session management and account removal</p>
                </div>
              </div>
            </div>

            <div className="divide-y divide-zinc-100">
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-[14px] font-bold text-zinc-900 font-['Sora'] mb-0.5">Log Out</h3>
                  <p className="text-[13px] text-zinc-600 font-['Manrope']">Sign out of your current session on this device.</p>
                </div>
                <button type="button" onClick={logout} className={`${BUTTON.secondary} self-start sm:self-auto shrink-0`}>
                  <LogOut size={15} /> Log Out
                </button>
              </div>

              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-[14px] font-bold text-zinc-900 font-['Sora'] mb-0.5">Delete Account</h3>
                  <p className="text-[13px] text-zinc-600 font-['Manrope']">
                    Permanently delete your login and optionally remove all property records. Export a CSV first if you want a backup.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError("");
                    setDeletePassword("");
                    setDeleteWithData(false);
                    setShowDeleteModal(true);
                  }}
                  className="self-start sm:self-auto inline-flex items-center justify-center gap-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 hover:border-red-300 px-4 py-2.5 rounded-xl text-[14px] font-bold transition cursor-pointer shrink-0 font-['Manrope']"
                >
                  <Trash2 size={15} /> Delete Account
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Delete Account Confirmation Dialog (portaled to body so phone nav never clips Save/Delete) */}
      <Dialog
        open={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        title="Delete Account"
        description="This action cannot be undone."
        size="sm"
        busy={deleteLoading}
        onSubmit={handleDeleteAccount}
        footer={
          <>
            <button
              type="button"
              data-autofocus
              onClick={() => setShowDeleteModal(false)}
              disabled={deleteLoading}
              className={BUTTON.secondary}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={deleteLoading || !deletePassword.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 px-4 py-2.5 text-[14px] font-bold text-white shadow-sm transition disabled:opacity-50 disabled:pointer-events-none cursor-pointer font-['Manrope']"
            >
              {deleteLoading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Deleting…
                </>
              ) : (
                <>
                  <Trash2 size={14} />
                  Permanently Delete
                </>
              )}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-[13px] text-zinc-700 leading-relaxed font-['Manrope']">
            You are about to permanently delete <strong>{user?.email}</strong>. Your password is checked before any data is removed.
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 cursor-pointer hover:bg-zinc-100/70 transition">
            <input
              type="checkbox"
              checked={deleteWithData}
              onChange={(e) => setDeleteWithData(e.target.checked)}
              disabled={deleteLoading}
              className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-red-600 focus:ring-red-500 cursor-pointer"
            />
            <div className="text-[13px] font-['Manrope']">
              <span className="font-bold text-zinc-900 block">Also delete all owned properties and units</span>
              <span className="text-zinc-600">Permanently removes all buildings, units, payment history, documents, tickets, and staff records.</span>
            </div>
          </label>

          <div>
            <label htmlFor="delete-password-input" className="block text-[11px] font-bold uppercase tracking-wider text-zinc-600 mb-1.5 font-['Manrope']">
              Confirm your password
            </label>
            <div className="relative">
              <input
                id="delete-password-input"
                type={showPassword ? "text" : "password"}
                value={deletePassword}
                onChange={(e) => {
                  setDeletePassword(e.target.value);
                  if (deleteError) setDeleteError("");
                }}
                placeholder="Enter current password"
                required
                disabled={deleteLoading}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-2.5 pr-10 text-[14px] font-medium text-zinc-900 outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-500/15 focus:bg-white disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-700 p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] rounded"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {deleteError && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-semibold text-red-700 font-['Manrope']">
              <AlertTriangle size={15} className="shrink-0 text-red-600" />
              <span>{deleteError}</span>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
