"use client";
import { useState, useEffect } from "react";
import { Building2, LayoutDashboard, LogOut, Plus, RefreshCw, Settings, Users, WifiOff } from "lucide-react";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { useBuildings, useAllUnits, useAllClients, useInquiries, useMembership } from "@/hooks/useFirestore";
import { isAdminUid } from "@/lib/admin";
import { setDemoMode } from "@/lib/demo/mode";

import Login from "@/components/Login";
import Sidebar from "@/components/Sidebar";
import BottomNav from "@/components/BottomNav";
import UnitPanel from "@/components/UnitPanel";

import DashboardOverview from "@/components/views/DashboardOverview";
import PropertiesList from "@/components/views/PropertiesList";
import PropertyDetail from "@/components/views/PropertyDetail";
import SettingsTab from "@/components/views/SettingsTab";
import ClientsTab from "@/components/views/ClientsTab";
import SpatialView from "@/components/SpatialView";
import { ToastProvider, toast } from "@/components/ui/Toast";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { BUTTON } from "@/components/ui/buttonStyles";

// Owner of every sample record in the public demo (see src/lib/demo/).
const DEMO_USER = { uid: "demo-owner", email: "demo@example.com" };

/**
 * The whole product. /app renders it for signed-in clients, /demo with `demo` for visitors:
 * no login, and every read and write goes to sample data in memory.
 */
export default function AppShell({ demo = false }) {
  // During render on purpose: children subscribe in their effects, which run before ours,
  // and by then the right database must already be chosen.
  setDemoMode(demo);

  return (
    <ToastProvider>
      <ConfirmProvider>
        {demo ? (
          <Workspace user={DEMO_USER} demo />
        ) : (
          <AuthProvider>
            <SignedInOnly />
          </AuthProvider>
        )}
      </ConfirmProvider>
    </ToastProvider>
  );
}

function SignedInOnly() {
  const { user, loading: authLoading, slow: authSlow, logout } = useAuth();

  if (authLoading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-zinc-100 font-sans text-zinc-600 p-4 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-3 border-zinc-300 border-t-[#0b3860]" />
        <p className="mt-4 text-[14px] font-semibold text-zinc-700 font-['Manrope']">
          {authSlow ? "Still checking your session…" : "Loading Property Visualizer…"}
        </p>
        {authSlow && (
          <p className="mt-1.5 text-[12px] text-zinc-500 max-w-xs">
            Your connection is slow. Keep waiting or reload if it does not finish.
          </p>
        )}
      </div>
    );
  }

  if (!user) return <Login />;

  // Keyed by account, so nothing on screen survives a switch to another login
  return <MembershipGate key={user.uid} user={user} logout={logout} />;
}

function MembershipGate({ user, logout }) {
  const { status, error, retry } = useMembership(user);

  if (status === "loading") {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-zinc-100 font-sans text-zinc-600 p-4">
        <div className="h-9 w-9 animate-spin rounded-full border-3 border-zinc-300 border-t-[#0b3860]" />
        <p className="mt-4 text-[14px] font-semibold text-zinc-700 font-['Manrope']">Checking access…</p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-100 p-4 font-sans">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-[var(--shadow-card)] border border-zinc-200/80 text-center space-y-4">
          <h1 className="text-[20px] font-bold text-[#0b3860] font-['Sora']">Couldn&apos;t verify your account</h1>
          <p className="text-[14px] text-zinc-600 leading-relaxed">
            {error?.message || "We couldn't reach the server right now. Check your internet connection and try again."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button type="button" onClick={retry} className={BUTTON.primary}>
              <RefreshCw size={15} /> Try again
            </button>
            <button type="button" onClick={logout} className={BUTTON.secondary}>
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (status !== "active") {
    const suspended = status === "suspended";
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-100 p-4 font-sans">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-[var(--shadow-card)] border border-zinc-200/80 text-center space-y-4">
          <h1 className="text-[20px] font-bold text-[#0b3860] font-['Sora']">
            {suspended ? "Account suspended" : "Access not active yet"}
          </h1>
          <p className="text-[14px] text-zinc-600 leading-relaxed">
            {suspended
              ? `Access for ${user.email} is currently paused. Contact the owner to restore it.`
              : `${user.email} does not have active access yet. Ask the owner to approve your account.`}
          </p>
          <div className="pt-2">
            <button type="button" onClick={logout} className={BUTTON.secondary}>
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <Workspace user={user} logout={logout} />;
}

function EmptyPortfolio({ onAddBuilding }) {
  return (
    <div className="rounded-2xl bg-white shadow-[var(--shadow-card)] border border-zinc-200/70 p-8 sm:p-12 text-center max-w-xl mx-auto">
      <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-[#e1ebf4] text-[#0b3860]">
        <Building2 size={24} aria-hidden="true" />
      </div>
      <h2 className="text-[20px] font-bold text-[#0b3860] font-['Sora']">No properties yet</h2>
      <p className="mt-2 text-[14px] text-zinc-600 leading-relaxed">
        Add your first building to map its rooms in 3D, track monthly rent, and keep documents in one place.
      </p>
      <button type="button" onClick={onAddBuilding} className={`${BUTTON.primary} mt-5`}>
        <Plus size={16} strokeWidth={3} aria-hidden="true" /> Add first building
      </button>
    </div>
  );
}

function Workspace({ user, logout, demo = false }) {
  const isAdmin = !demo && isAdminUid(user?.uid);
  // Admin can "view as" a client; every query and every new document then uses that
  // client's uid so what the admin builds shows up in the client's own account.
  const [actingUid, setActingUid] = useState(null);
  const effectiveUid = isAdmin && actingUid ? actingUid : user?.uid;
  const clients = useAllClients(isAdmin);
  const { inquiries } = useInquiries(isAdmin);
  const newInquiriesCount = isAdmin ? inquiries.filter((i) => i.status === "new").length : 0;

  const {
    buildings, loading: buildingsLoading, error: buildingsError, fromCache: buildingsCached, retry: retryBuildings,
    addBuilding, updateBuilding, deleteBuilding,
  } = useBuildings(effectiveUid);
  const {
    units, loading: unitsLoading, error: unitsError, fromCache: unitsCached, retry: retryUnits,
    updateUnit, addUnit, deleteUnit,
  } = useAllUnits(effectiveUid);

  const [activeView, setActiveView] = useState("dashboard");
  const [selectedBuildingId, setSelectedBuildingId] = useState(null);
  const [dashboardUnitId, setDashboardUnitId] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [optimisticBuilding, setOptimisticBuilding] = useState(null);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const mq = window.matchMedia("(max-width: 1023px)");
    const sync = (e) => setSidebarCollapsed(e.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const handleSetActiveView = (view) => {
    setActiveView(view);
    // Auto-collapse sidebar when entering 3D view, re-expand when leaving (if on desktop)
    if (view === "3d_view") {
      setSidebarCollapsed(true);
    } else if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      setSidebarCollapsed(false);
    }
  };

  const handleSelectProperty = (id) => {
    setSelectedBuildingId(id);
    handleSetActiveView("property_detail");
  };

  // Called from dashboard / properties — creates blank building and enters 3D setup
  const handleNewBuildingFromDashboard = async () => {
    const tempId = `new-bldg-${Date.now()}`;
    const initialData = {
      id: tempId,
      name: "",
      address: "",
      floors: 1,
      units_per_floor: 1,
      advanced_build_mode: true,
      is_new: true,
      user_id: effectiveUid,
    };
    setOptimisticBuilding(initialData);
    setSelectedBuildingId(tempId);
    handleSetActiveView("3d_view");

    try {
      const newId = await addBuilding({
        name: "",
        address: "",
        floors: 1,
        units_per_floor: 1,
        advanced_build_mode: true,
        is_new: true,
      });
      if (newId) {
        setOptimisticBuilding({ ...initialData, id: newId });
        setSelectedBuildingId(newId);
      }
    } catch (e) {
      console.error("Failed to add building:", e);
      setOptimisticBuilding(null);
      setSelectedBuildingId(null);
      handleSetActiveView("dashboard");
      toast.error(e?.message || "Couldn't create the new building. Please try again.");
    }
  };

  const handleOpen3D = (id) => {
    setSelectedBuildingId(id);
    handleSetActiveView("3d_view");
  };

  const handleCancelNewBuilding = async () => {
    const targetId = selectedBuildingId;
    setOptimisticBuilding(null);
    setSelectedBuildingId(null);
    handleSetActiveView("dashboard");
    if (targetId && !String(targetId).startsWith("new-bldg-")) {
      try {
        await deleteBuilding(targetId);
      } catch (e) {
        console.warn("Could not remove cancelled draft building:", e);
      }
    }
  };

  const selectedBuilding =
    buildings.find((b) => b.id === selectedBuildingId) ||
    (optimisticBuilding?.id === selectedBuildingId ? optimisticBuilding : null) ||
    (buildings.length > 0 && activeView === "3d_view" ? buildings[0] : null);
  const buildingUnits = units.filter((u) => u.buildingId === selectedBuilding?.id);
  const rentableUnits = units.filter((u) => !u.element_type || u.element_type === "unit");
  const rentableBuildingUnits = buildingUnits.filter((u) => !u.element_type || u.element_type === "unit");
  const dashboardUnit = dashboardUnitId ? units.find((u) => u.id === dashboardUnitId) || null : null;

  const dataLoading = buildingsLoading || unitsLoading;
  const dataError = buildingsError || unitsError;
  const fromCache = !demo && (buildingsCached || unitsCached);
  const retryData = () => {
    retryBuildings();
    retryUnits();
  };

  const navItems = [
    { id: "dashboard", label: "Overview", icon: LayoutDashboard, isActive: activeView === "dashboard" },
    {
      id: "properties",
      label: "Properties",
      icon: Building2,
      isActive: activeView === "properties" || activeView === "property_detail" || activeView === "3d_view",
    },
    ...(isAdmin
      ? [{ id: "clients", label: "Clients", icon: Users, badge: newInquiriesCount, isActive: activeView === "clients" }]
      : []),
    { id: "settings", label: "Settings", icon: Settings, isActive: activeView === "settings" },
  ];

  const emptyState = <EmptyPortfolio onAddBuilding={handleNewBuildingFromDashboard} />;

  return (
    <main className={`flex h-[100dvh] w-full max-w-full overflow-hidden font-sans ${activeView === "3d_view" ? "bg-[#0b0f13]" : "bg-zinc-100"}`}>
      <Sidebar
        user={demo ? null : user}
        items={navItems}
        activeView={activeView}
        setActiveView={handleSetActiveView}
        onLogout={logout}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
      />

      <div className={`flex-1 h-full min-h-0 flex flex-col overflow-hidden relative ${activeView !== "3d_view" ? "pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:pb-0" : "bg-[#0b0f13]"}`}>
        {isAdmin && (
          <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2 rounded-full border border-amber-400/40 bg-[#0b0f13]/90 px-3 py-1 text-[11px] font-semibold text-amber-300 shadow-lg backdrop-blur">
            <span>Admin · viewing as</span>
            <select
              aria-label="View as client"
              value={actingUid || ""}
              onChange={(e) => {
                setActingUid(e.target.value || null);
                setSelectedBuildingId(null);
                setDashboardUnitId(null);
                setOptimisticBuilding(null);
                handleSetActiveView("dashboard");
              }}
              className="max-w-[200px] rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-white outline-none cursor-pointer"
            >
              <option value="">My account</option>
              {clients
                .filter((c) => c.uid !== user.uid)
                .map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {c.label}
                  </option>
                ))}
            </select>
          </div>
        )}

        {fromCache && activeView !== "3d_view" && (
          <div role="status" className="shrink-0 flex items-center justify-center gap-2 bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-[12px] font-semibold text-amber-900">
            <WifiOff size={14} aria-hidden="true" />
            <span>Offline — showing saved data. Changes will sync when you reconnect.</span>
          </div>
        )}

        {activeView === "dashboard" && (
          <div key="dashboard" className="flex-1 flex flex-col overflow-hidden animate-fade-in">
            <DashboardOverview
              buildings={buildings}
              units={rentableUnits}
              loading={dataLoading}
              error={dataError}
              retry={retryData}
              emptyState={emptyState}
              onAddBuilding={handleNewBuildingFromDashboard}
              onSelectProperty={handleSelectProperty}
              onOpen3D={handleOpen3D}
              onOpenUnit={(unitId) => setDashboardUnitId(unitId)}
            />
          </div>
        )}

        {activeView === "properties" && (
          <div key="properties" className="flex-1 flex flex-col overflow-hidden animate-fade-in">
            <PropertiesList
              buildings={buildings}
              units={rentableUnits}
              loading={dataLoading}
              error={dataError}
              retry={retryData}
              emptyState={emptyState}
              onSelectProperty={handleSelectProperty}
              onAddBuilding={handleNewBuildingFromDashboard}
              onOpen3D={handleOpen3D}
            />
          </div>
        )}

        {activeView === "clients" && isAdmin && (
          <div key="clients" className="flex-1 flex flex-col overflow-hidden animate-fade-in">
            <ClientsTab
              adminUid={user.uid}
              onViewAs={(uid) => {
                setActingUid(uid);
                setSelectedBuildingId(null);
                setDashboardUnitId(null);
                setOptimisticBuilding(null);
                handleSetActiveView("dashboard");
              }}
            />
          </div>
        )}

        {activeView === "settings" && (
          <div key="settings" className="flex-1 flex flex-col overflow-hidden animate-fade-in">
            <SettingsTab user={user} buildings={buildings} units={rentableUnits} demo={demo} />
          </div>
        )}

        {activeView === "property_detail" && selectedBuilding && (
          <div key={`property_detail_${selectedBuilding.id}`} className="flex-1 flex flex-col overflow-hidden animate-fade-in">
            <PropertyDetail
              building={selectedBuilding}
              units={rentableBuildingUnits}
              buildings={buildings}
              userId={effectiveUid}
              updateUnit={updateUnit}
              updateBuilding={(data) => updateBuilding(selectedBuilding.id, data)}
              onLaunch3D={() => handleSetActiveView("3d_view")}
              onDeleteProperty={async () => {
                await deleteBuilding(selectedBuilding.id);
                handleSetActiveView("properties");
              }}
              onBack={() => handleSetActiveView("properties")}
            />
          </div>
        )}

        {activeView === "3d_view" && (
          <SpatialView
            building={selectedBuilding}
            units={buildingUnits}
            updateBuilding={updateBuilding}
            addUnit={addUnit}
            updateUnit={updateUnit}
            deleteUnit={deleteUnit}
            onCancelNewBuilding={handleCancelNewBuilding}
            onBack={() => handleSetActiveView(selectedBuilding?.is_new ? "dashboard" : "property_detail")}
            onGoToDashboard={() => handleSetActiveView("dashboard")}
          />
        )}

        {dashboardUnit && (
          <UnitPanel
            unit={dashboardUnit}
            isDrawerMode
            onClose={() => setDashboardUnitId(null)}
            onNavigateToMaintenance={() => {
              setDashboardUnitId(null);
              setSelectedBuildingId(dashboardUnit.buildingId);
              handleSetActiveView("property_detail");
            }}
          />
        )}

        {/* Mobile Bottom Navigation */}
        {activeView !== "3d_view" && (
          <BottomNav items={navItems} activeView={activeView} setActiveView={handleSetActiveView} />
        )}
      </div>
    </main>
  );
}
