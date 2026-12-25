// Dialog and toast buttons. 42px is the minimum touch target promised in PRODUCT.md.
const base =
  "inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-[13px] font-semibold font-['Manrope'] transition duration-150 active:scale-95 motion-reduce:active:scale-100 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2270b8]";

export const BUTTON = {
  primary: `${base} bg-[#0b3860] text-white hover:bg-[#051b30]`,
  secondary: `${base} border border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50`,
  danger: `${base} bg-red-700 text-white hover:bg-red-800`,
};

export const ICON_BUTTON =
  "grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full text-zinc-500 transition duration-150 hover:bg-zinc-100 hover:text-zinc-900 active:scale-95 motion-reduce:active:scale-100 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]";
