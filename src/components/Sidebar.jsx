import { ChevronRight, ChevronLeft } from "lucide-react";
import { useUserProfile } from "@/hooks/useFirestore";

/** `items` come from AppShell: { id, label, icon, badge, isActive }. `user` is null in the demo. */
export default function Sidebar({ user, items, activeView, setActiveView, collapsed, onToggleCollapse }) {
  const { profile } = useUserProfile(user?.uid);
  const managerName = String(profile?.manager_name || user?.email?.split("@")[0] || "User");
  const initial = managerName.charAt(0).toUpperCase();

  const isDark = activeView === "3d_view";

  return (
    <aside
      className={`relative hidden md:flex flex-col transition-all duration-300 ease-in-out shrink-0 ${
        isDark ? "bg-[#0b0f13] border-r border-white/10" : "border-r border-zinc-200 bg-[#f4f4f5]"
      } ${collapsed ? "w-[70px]" : "w-[25%] min-w-[190px] max-w-[240px] lg:w-[240px]"}`}
    >
      {/* Toggle button — sits on the edge of the sidebar */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label={collapsed ? "Expand sidebar navigation" : "Collapse sidebar navigation"}
        className={`absolute -right-3 top-1/2 -translate-y-1/2 z-20 grid h-6 w-6 place-items-center rounded-full border shadow-sm transition after:absolute after:-inset-2.5 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] ${
          isDark
            ? "border-white/15 bg-[#141a21] text-zinc-400 hover:bg-[#1f2933] hover:text-white hover:border-white/30"
            : "border-zinc-200 bg-white text-zinc-500 hover:bg-[var(--color-blue-50)] hover:text-[var(--color-blue-600)] hover:border-[var(--color-blue-300)]"
        }`}
      >
        {collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
      </button>

      {/* Brand */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Go to Dashboard"
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveView("dashboard"); } }}
        onClick={() => setActiveView("dashboard")}
        className="relative flex items-center justify-center cursor-pointer h-[96px] px-2 select-none overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]"
        title="Go to Dashboard"
      >
        {/* Full horizontal logo */}
        <div
          className={`absolute inset-0 flex items-center justify-center pt-4 transition-all duration-300 ease-in-out ${
            collapsed
              ? "opacity-0 scale-90 pointer-events-none"
              : "opacity-100 scale-100 pointer-events-auto"
          }`}
        >
          <img
            src="/branding/logo-horizontal.png"
            alt="Property Visualizer"
            className="h-[50px] w-auto max-w-[165px] object-contain hover:opacity-90 transition-opacity"
          />
        </div>

        {/* Collapsed building icon */}
        <div
          className={`absolute inset-0 flex items-center justify-center pt-2 transition-all duration-300 ease-in-out ${
            collapsed
              ? "opacity-100 scale-100 pointer-events-auto"
              : "opacity-0 scale-75 pointer-events-none"
          }`}
        >
          <img
            src="/branding/building-icon.png"
            alt="Property Visualizer"
            className="h-9 w-auto object-contain hover:scale-105 transition-transform"
          />
        </div>
      </div>

      {/* Navigation */}
      <nav aria-label="Main" className="flex-1 space-y-2 px-3 mt-3">
        {items.map(({ isActive, ...item }) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              aria-label={item.badge ? `${item.label}, ${item.badge} new` : item.label}
              aria-current={isActive ? "page" : undefined}
              title={collapsed ? item.label : undefined}
              className={`relative flex w-full items-center rounded-[12px] transition active:scale-95 cursor-pointer text-[14px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] ${
                collapsed ? "justify-center px-0 py-3" : "gap-3 px-3.5 py-3"
              } ${
                isActive
                  ? isDark
                    ? "bg-white/10 text-white shadow-sm border border-white/15"
                    : "bg-white text-[var(--color-blue-700)] shadow-sm border border-zinc-200/60"
                  : isDark
                  ? "text-zinc-400 hover:bg-white/5 hover:text-white border border-transparent"
                  : "text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900 border border-transparent"
              }`}
            >
              <Icon
                size={18}
                className={`shrink-0 ${
                  isActive
                    ? isDark
                      ? "text-[#479de9]"
                      : "text-[var(--color-blue-600)]"
                    : isDark
                    ? "text-zinc-500"
                    : "text-zinc-400"
                }`}
              />
              {!collapsed && <span className="whitespace-nowrap truncate transition-opacity duration-200">{item.label}</span>}
              {!!item.badge && (
                <span className={`rounded-full bg-[#0b3860] px-1.5 text-[11px] font-bold leading-[18px] text-white tabular-nums ${collapsed ? "absolute right-1 top-1" : "ml-auto"} ${isDark ? "border border-white/30" : ""}`}>
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer / Profile. The demo has no account behind it. */}
      {user && <div className={`p-2.5 mt-auto ${isDark ? "border-t border-white/10" : "border-t border-zinc-200"}`}>
        <button 
          type="button"
          onClick={() => setActiveView("settings")}
          aria-label="Open Profile Settings"
          title={collapsed ? "Profile Settings" : undefined}
          className={`w-full text-left flex items-center ${collapsed ? "justify-center" : "gap-2.5"} cursor-pointer p-2 rounded-xl transition duration-150 hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] ${
            isDark ? "hover:bg-white/5" : "hover:bg-zinc-200/50"
          }`}
        >
          <div className="h-8 w-8 bg-[#0b3860] rounded-full flex items-center justify-center text-white text-[14px] font-bold font-['Sora'] shadow-sm shrink-0 border border-white/10">
            {initial}
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <div className={`text-[14px] font-bold truncate ${isDark ? "text-white" : "text-zinc-900"}`}>{managerName}</div>
            </div>
          )}
        </button>
      </div>}
    </aside>
  );
}
