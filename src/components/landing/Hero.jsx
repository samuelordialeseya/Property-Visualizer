import OpenBuilding from "@/components/landing/OpenBuilding";
import { LINK_BUTTON } from "@/components/landing/linkStyles";
import { buildSampleData } from "@/lib/demo/seed";
import { formatPeso, unitBalance } from "@/lib/finance";

// The figures come from the same sample records as the demo, so both always agree
function heroTags() {
  const records = buildSampleData();
  const unit = (label) => records[`buildings/demo-sampaguita/units/demo-sampaguita-unit-${label}`];
  const late = unit("203");
  return [
    { unit: "Unit 401", note: "Paid this month", tone: "paid", x: 32, y: 24.5 },
    { unit: "Unit 202", note: "Lease ends soon", tone: "soon", x: 38, y: 50, wideOnly: true },
    { unit: "Unit 203", note: `${formatPeso(unitBalance(late))} late`, tone: "late", x: 56, y: 58, toLeft: true },
  ];
}

export default function Hero() {
  return (
    <div className="relative overflow-hidden bg-[#0b0f13] text-white">
      <header className="relative z-20 mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-5 pb-3 pt-[calc(1rem+env(safe-area-inset-top,0px))] sm:px-8">
        <div className="flex items-center gap-2.5">
          <img src="/branding/building-icon.png" alt="" width={144} height={160} className="h-9 w-auto rounded-md bg-white p-1" />
          <span className="text-[16px] font-bold tracking-tight font-['Sora'] sm:text-[17px]">Property Visualizer</span>
        </div>
        <a
          href="/app"
          className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-[14px] font-semibold text-[#c3d7e9] underline-offset-4 transition duration-150 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#479de9]"
        >
          Client sign in
        </a>
      </header>

      <div className="relative mx-auto max-w-[1320px] lg:min-h-[min(860px,calc(100vh-72px))]">
        <div className="relative z-10 px-5 pt-8 sm:px-8 sm:pt-12 lg:max-w-[560px] lg:pb-24 lg:pt-[clamp(48px,12vh,130px)]">
          <h1 className="max-w-[14ch] [text-wrap:balance] text-[clamp(38px,5.4vw,66px)] font-extrabold leading-[1.04] tracking-[-0.03em] font-['Sora']">
            Your building, with the rent written on it.
          </h1>
          <p className="mt-5 max-w-[46ch] text-[17px] leading-relaxed text-[#c3cdd6] sm:text-[18px]">
            See who has paid, who is late and what needs fixing on a 3D model of your own building.
            Made for small landlords in the Philippines, on iPad, laptop or phone.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="/demo" className={LINK_BUTTON.light}>Try the live demo</a>
            <a href="#contact" className={LINK_BUTTON.outline}>Get in touch</a>
          </div>
        </div>

        <div className="relative -mb-[8%] -ml-[26%] mt-3 w-[152%] sm:-ml-[18%] sm:-mt-4 sm:w-[136%] lg:absolute lg:left-[330px] lg:top-[-60px] lg:m-0 lg:w-[1200px]">
          <OpenBuilding tags={heroTags()} />
          {/* The picture has to melt into the page, or its left edge cuts through the text */}
          <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[34%] bg-gradient-to-r from-[#0b0f13] to-[#0b0f13]/0 lg:block" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[14%] bg-gradient-to-t from-[#0b0f13] to-[#0b0f13]/0" />
        </div>
      </div>
    </div>
  );
}
