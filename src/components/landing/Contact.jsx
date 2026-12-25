import { Mail, MessageCircle, Phone, ThumbsUp } from "lucide-react";
import ContactForm from "@/components/landing/ContactForm";
import { CONTACT_CHANNELS } from "@/components/landing/contact.config";

const isWebLink = (value) => /^https:\/\//.test(value);

// Only what is filled in is shown, and only links that lead where they say
function channels({ email, mobile, messenger, facebook }) {
  return [
    email && { icon: Mail, label: email, href: `mailto:${email}` },
    mobile && { icon: Phone, label: mobile, href: `tel:${mobile.replace(/[^+\d]/g, "")}` },
    isWebLink(messenger) && { icon: MessageCircle, label: "Message us on Messenger", href: messenger },
    isWebLink(facebook) && { icon: ThumbsUp, label: "Our Facebook page", href: facebook },
  ].filter(Boolean);
}

export default function Contact() {
  const ways = channels(CONTACT_CHANNELS);
  return (
    <section id="contact" aria-labelledby="contact-title" className="scroll-mt-4 bg-zinc-100">
      <div className="mx-auto grid max-w-[1320px] gap-10 px-5 py-20 sm:px-8 md:grid-cols-2 lg:gap-16 lg:py-28">
        <div>
          <h2 id="contact-title" className="max-w-[14ch] text-[clamp(30px,4vw,46px)] font-extrabold leading-[1.08] tracking-[-0.025em] text-[#051b30] font-['Sora']">
            Tell us about your building
          </h2>
          <p className="mt-4 max-w-[44ch] text-[17px] leading-relaxed text-zinc-700">
            A few lines are enough. We&apos;ll reply to talk about your buildings and how to get them in.
          </p>
          {ways.length > 0 && (
            <ul className="mt-8 space-y-1">
              {ways.map(({ icon: Icon, label, href }) => (
                <li key={href}>
                  <a href={href} className="inline-flex min-h-[44px] items-center gap-3 rounded-lg text-[16px] font-semibold text-[#0b3860] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]">
                    <Icon size={18} aria-hidden="true" /> {label}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
        <ContactForm />
      </div>
    </section>
  );
}
