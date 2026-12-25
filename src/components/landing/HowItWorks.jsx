const STEPS = [
  {
    title: "You reach out",
    text: "Tell us about your buildings: how many floors, how many rooms, who lives where. A rough drawing or a few photos help.",
    image: { src: "/landing/step-plan.webp", alt: "Floor plan of a small L-shaped compound" },
  },
  {
    title: "We build it with you",
    text: "We put your buildings and units into the app and go through them with you until they look right.",
    image: { src: "/landing/step-model.webp", alt: "The same compound as a finished 3D model" },
  },
  {
    title: "You get a private login",
    text: "You choose your own password. From then on you keep the bills, tenants and repairs up to date yourself.",
    image: { src: "/landing/step-open.webp", alt: "The compound opened up, with every room filled in" },
  },
];

export default function HowItWorks() {
  return (
    <section aria-labelledby="how-title" className="bg-[#e1ebf4]">
      <div className="mx-auto max-w-[1320px] px-5 py-20 sm:px-8 lg:py-28">
        <h2 id="how-title" className="max-w-[18ch] text-[clamp(30px,4vw,46px)] font-extrabold leading-[1.08] tracking-[-0.025em] text-[#051b30] font-['Sora']">
          You don&apos;t have to set it up alone
        </h2>
        <ol className="mt-10 grid gap-10 md:mt-14 md:grid-cols-3 md:gap-6 lg:gap-10">
          {STEPS.map(({ title, text, image }) => (
            <li key={title}>
              <img {...image} width={800} height={600} loading="lazy" className="block h-auto w-full rounded-2xl" />
              <h3 className="mt-5 text-[20px] font-bold leading-snug text-[#051b30] font-['Sora']">{title}</h3>
              <p className="mt-2 max-w-[44ch] text-[16px] leading-relaxed text-[#29435a]">{text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-12 max-w-[62ch] text-[16px] leading-relaxed text-[#29435a]">
          Property Visualizer is private, so there is no public sign-up. Your records can be opened by you,
          and by us when you need help.
        </p>
      </div>
    </section>
  );
}
