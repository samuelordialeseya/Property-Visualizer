import { OPEN_APP_SCRIPT } from "./openAppIfSignedIn";
import Hero from "@/components/landing/Hero";
import Month from "@/components/landing/Month";
import DemoLaunch from "@/components/landing/DemoLaunch";
import HowItWorks from "@/components/landing/HowItWorks";
import Contact from "@/components/landing/Contact";

export default function LandingPage() {
  return (
    <>
      {/* First on the page, so it runs before anything below is drawn */}
      <script dangerouslySetInnerHTML={{ __html: OPEN_APP_SCRIPT }} />
      <main className="font-sans text-zinc-900">
        <Hero />
        <Month />

        <section id="demo" aria-labelledby="demo-title" className="bg-[#0b3860] text-white">
          <div className="mx-auto max-w-[1320px] px-5 py-20 sm:px-8 lg:py-28">
            <h2 id="demo-title" className="max-w-[18ch] text-[clamp(30px,4vw,46px)] font-extrabold leading-[1.08] tracking-[-0.025em] font-['Sora']">
              Walk through three sample buildings
            </h2>
            <p className="mb-10 mt-4 max-w-[56ch] text-[17px] leading-relaxed text-[#c3d7e9]">
              This is the real app with made-up tenants. Turn the buildings around, record a payment,
              report a repair or upload a photo.
            </p>
            <DemoLaunch />
          </div>
        </section>

        <HowItWorks />
        <Contact />
      </main>

      <footer className="bg-[#051b30] font-sans text-white">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 pb-[calc(1.75rem+env(safe-area-inset-bottom,0px))] pt-7 sm:px-8">
          <span className="text-[15px] font-bold font-['Sora']">Property Visualizer</span>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6">
            {[["/demo", "Live demo"], ["#contact", "Get in touch"], ["/app", "Client sign in"]].map(([href, label]) => (
              <a key={href} href={href} className="inline-flex min-h-[44px] items-center text-[14px] font-medium text-[#c3d7e9] underline-offset-4 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#479de9]">
                {label}
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </>
  );
}
