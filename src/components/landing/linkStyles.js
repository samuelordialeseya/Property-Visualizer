// Links that look like buttons. Sizes follow the 42px touch minimum in PRODUCT.md.
const base =
  "inline-flex min-h-[50px] items-center justify-center rounded-xl px-6 text-[15px] font-semibold transition duration-150 active:scale-95 motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2";

export const LINK_BUTTON = {
  light: `${base} bg-white text-[#0b3860] hover:bg-[#e1ebf4] focus-visible:ring-[#479de9] focus-visible:ring-offset-[#0b0f13]`,
  outline: `${base} border border-white/35 text-white hover:border-white/60 hover:bg-white/10 focus-visible:ring-[#479de9] focus-visible:ring-offset-[#0b0f13]`,
};
