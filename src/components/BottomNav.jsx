"use client";

/** Phone navigation. `items` are the same as in the sidebar. */
export default function BottomNav({ items, setActiveView }) {
  return (
    <nav 
      aria-label="Mobile Navigation"
      className="fixed bottom-0 inset-x-0 z-40 flex md:hidden items-center justify-around bg-white border-t border-zinc-200 shadow-[0_-2px_10px_rgba(0,0,0,0.05)] px-2 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))]"
    >
      {items.map(({ isActive, ...item }) => {
        const Icon = item.icon;

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveView(item.id)}
            aria-label={item.badge ? `${item.label}, ${item.badge} new` : item.label}
            aria-current={isActive ? "page" : undefined}
            className={`flex flex-col items-center justify-center flex-1 min-w-0 py-1 px-1 rounded-xl transition-all duration-150 active:scale-95 cursor-pointer relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] ${
              isActive
                ? "text-[#0b3860]"
                : "text-zinc-500 hover:text-zinc-700"
            }`}
          >
            <div className={`relative p-1 rounded-full transition-colors ${isActive ? "bg-[#e1ebf4]" : "bg-transparent"}`}>
              <Icon
                size={20}
                className={`transition-transform duration-200 ${isActive ? "text-[#0b3860] scale-105" : "text-zinc-500"}`}
              />
              {!!item.badge && (
                <span className="absolute -right-2 -top-1 rounded-full bg-[#0b3860] px-1.5 text-[11px] font-bold leading-[18px] text-white tabular-nums">{item.badge}</span>
              )}
            </div>
            <span
              className={`text-[11px] font-bold font-['Manrope'] mt-0.5 tracking-tight ${
                isActive ? "text-[#0b3860]" : "text-zinc-600 font-medium"
              }`}
            >
              {item.label}
            </span>
            {isActive && (
              <span className="absolute -bottom-1 w-8 h-0.5 bg-[#0b3860] rounded-full" />
            )}
          </button>
        );
      })}
    </nav>
  );
}
