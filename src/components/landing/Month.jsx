// What the app does, told as the days of a landlord's month. Pictures come from the demo.
const DAYS = [
  {
    day: "1",
    title: "Write the bills",
    text: "Rent, electricity, water and extras like parking go on one bill per unit. Type in the amounts and the app adds them up.",
    image: { src: "/landing/month-bills.webp", width: 1180, height: 820, alt: "A new bill for one unit, with rent, electricity, water, parking and the total" },
  },
  {
    day: "5",
    title: "See who hasn't paid",
    text: "Late units turn red on the building itself. Tap one for the amount, the months still open and the tenant's number.",
    dark: true,
    image: { src: "/landing/month-late.webp", width: 1180, height: 820, alt: "The opened-up 3D building with only the late unit in red" },
  },
  {
    day: "12",
    title: "Handle the leaking aircon",
    text: "Write the repair down on the unit it belongs to, give it to your caretaker or a contractor, and keep the receipt with it.",
    image: { src: "/landing/month-repairs.webp", width: 1180, height: 820, alt: "Repairs of one building, sorted by how urgent they are" },
  },
  {
    day: "28",
    title: "Find the permit in a minute",
    text: "Titles, permits, insurance and contracts sit with the building, with a note on where you keep the original.",
    image: { src: "/landing/month-papers.webp", width: 1180, height: 610, alt: "The papers of one building: business permit, fire insurance and land title" },
  },
];

function Day({ day, title, text, image, dark }) {
  return (
    <li className={dark ? "bg-[#0b0f13] text-white" : ""}>
      <div className="mx-auto grid max-w-[1320px] items-center gap-x-10 gap-y-7 px-5 py-12 sm:px-8 lg:py-16 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-x-16">
        <div>
          <p className={`text-[72px] font-extrabold leading-none tracking-[-0.04em] tabular-nums font-['Sora'] lg:text-[104px] ${dark ? "text-[#e05c5c]" : "text-[#0b3860]"}`}>
            <span className="sr-only">Day </span>{day}
          </p>
          <h3 className="mt-4 text-[24px] font-bold leading-tight tracking-[-0.01em] font-['Sora'] lg:text-[28px]">{title}</h3>
          <p className={`mt-3 max-w-[42ch] text-[16px] leading-relaxed ${dark ? "text-[#c3cdd6]" : "text-zinc-700"}`}>{text}</p>
        </div>
        <picture>
          {/* On phones: the app as it looks on a phone, so the text can be read */}
          <source media="(max-width: 639px)" srcSet={image.src.replace(".webp", "-phone.webp")} width={780} height={1040} />
          <img
            {...image}
            loading="lazy"
            className={`block h-auto w-full rounded-2xl border ${dark ? "border-[#262f38]" : "border-zinc-200 shadow-[var(--shadow-card)]"}`}
          />
        </picture>
      </div>
    </li>
  );
}

export default function Month() {
  return (
    <section aria-labelledby="month-title" className="bg-zinc-100">
      <div className="mx-auto max-w-[1320px] px-5 pt-20 sm:px-8 lg:pt-28">
        <h2 id="month-title" className="max-w-[16ch] text-[clamp(30px,4vw,46px)] font-extrabold leading-[1.08] tracking-[-0.025em] text-[#051b30] font-['Sora']">
          A month with your building
        </h2>
        <p className="mt-4 max-w-[52ch] text-[17px] leading-relaxed text-zinc-700">
          No spreadsheet to keep up to date. Everything is filed under the unit it is about.
        </p>
      </div>
      <ol>{DAYS.map((d) => <Day key={d.day} {...d} />)}</ol>
    </section>
  );
}
