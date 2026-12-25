"use client";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";

// Loaded when someone starts typing: the database code is far heavier than this whole page
const loadSender = () => import("@/hooks/useFirestore");

// Same limits as INQUIRY_LIMITS in the data layer, so nothing is cut off without telling
const FIELDS = {
  name: { limit: 100 },
  contact: { limit: 120 },
  buildings: { limit: 60 },
  message: { limit: 2000 },
};
const EMPTY = { name: "", contact: "", buildings: "", message: "" };
const BUILDING_COUNTS = ["1 building", "2 to 3 buildings", "4 to 10 buildings", "More than 10 buildings"];

const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
const looksLikeNumber = (value) => /^[+()\d\s.-]+$/.test(value) && value.replace(/\D/g, "").length >= 7;

const problemsIn = (values) => {
  const problems = {};
  const contact = values.contact.trim();
  if (!values.name.trim()) problems.name = "Please tell us your name.";
  if (!contact) problems.contact = "Please add an email or mobile number so we can reply.";
  else if (!looksLikeEmail(contact) && !looksLikeNumber(contact)) {
    problems.contact = "This doesn't look like an email or mobile number. Please check it.";
  }
  if (!values.buildings) problems.buildings = "Please choose how many buildings you have.";
  return problems;
};

const control = (hasProblem) =>
  `block w-full rounded-xl border bg-white px-3.5 text-[15px] text-zinc-900 transition duration-150 placeholder:text-zinc-500 focus:outline-none focus:ring-2 ${
    hasProblem
      ? "border-red-700 focus:ring-red-700/25"
      : "border-zinc-300 focus:border-[#2270b8] focus:ring-[#2270b8]/30"
  }`;

function Field({ id, label, problem, optional, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-semibold text-[#051b30]">
        {label}
        {optional && <span className="font-normal text-zinc-600"> (optional)</span>}
      </label>
      {children}
      {problem && (
        <p id={`${id}-problem`} className="mt-1.5 text-[13px] font-medium text-red-700">{problem}</p>
      )}
    </div>
  );
}

export default function ContactForm() {
  const [values, setValues] = useState(EMPTY);
  const [problems, setProblems] = useState({});
  const [state, setState] = useState("editing"); // editing | sending | sent
  const [failure, setFailure] = useState("");
  const formRef = useRef(null);
  const trapRef = useRef(null);
  const sentRef = useRef(null);

  useEffect(() => {
    if (state === "sent") sentRef.current?.focus();
  }, [state]);

  const change = (e) => {
    const { name, value } = e.target;
    setValues((v) => ({ ...v, [name]: value }));
    // A corrected field stops complaining at once; new complaints wait for the next try
    setProblems((p) => (p[name] ? { ...p, [name]: undefined } : p));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (state === "sending") return;
    const found = problemsIn(values);
    setProblems(found);
    setFailure("");
    const first = Object.keys(FIELDS).find((name) => found[name]);
    if (first) {
      formRef.current.elements[first].focus();
      return;
    }

    setState("sending");
    try {
      // Only programs fill in the hidden field. They get the thank-you and nothing is stored.
      if (!trapRef.current.value) {
        const { submitInquiry } = await loadSender();
        await submitInquiry(values);
      }
      setValues(EMPTY);
      setState("sent");
    } catch (err) {
      console.warn("Contact form:", err?.code || err?.message);
      // Errors from submitInquiry are written for people; a failed download is not
      setFailure(err?.code ? err.message : "Your message couldn't be sent. Check your internet connection and try again.");
      setState("editing");
    }
  };

  if (state === "sent") {
    return (
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8">
        <CheckCircle2 size={32} className="text-emerald-700" aria-hidden="true" />
        <h3 ref={sentRef} tabIndex={-1} className="mt-4 text-[22px] font-bold leading-tight text-[#051b30] font-['Sora'] focus:outline-none">
          Message sent. Thank you!
        </h3>
        <p className="mt-2 text-[15px] leading-relaxed text-zinc-700">
          We&apos;ll reply to the email or mobile number you gave. While you wait, the demo is open anytime.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href="/demo" className="inline-flex min-h-[46px] items-center rounded-xl bg-[#0b3860] px-5 text-[14px] font-semibold text-white transition duration-150 hover:bg-[#051b30] active:scale-95 motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2270b8]">
            Open the live demo
          </a>
          <button
            type="button"
            onClick={() => setState("editing")}
            className="inline-flex min-h-[46px] items-center rounded-xl border border-zinc-300 bg-white px-5 text-[14px] font-semibold text-zinc-900 transition duration-150 hover:bg-zinc-50 active:scale-95 motion-reduce:active:scale-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]"
          >
            Send another message
          </button>
        </div>
      </div>
    );
  }

  const fieldProps = (name) => ({
    id: `contact-${name}`,
    name,
    value: values[name],
    onChange: change,
    maxLength: FIELDS[name].limit,
    "aria-invalid": problems[name] ? true : undefined,
    "aria-describedby": problems[name] ? `contact-${name}-problem` : undefined,
  });

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      onFocus={() => { loadSender().catch(() => {}); }}
      noValidate
      className="space-y-5 rounded-3xl border border-zinc-200 bg-white p-5 shadow-[var(--shadow-card)] sm:p-8"
    >
      <Field id="contact-name" label="Your name" problem={problems.name}>
        <input {...fieldProps("name")} type="text" autoComplete="name" required className={`${control(problems.name)} h-[48px]`} />
      </Field>
      <Field id="contact-contact" label="Email or mobile number" problem={problems.contact}>
        <input {...fieldProps("contact")} type="text" autoComplete="email" autoCapitalize="none" spellCheck={false} required className={`${control(problems.contact)} h-[48px]`} />
      </Field>
      <Field id="contact-buildings" label="How many buildings do you rent out?" problem={problems.buildings}>
        <select {...fieldProps("buildings")} maxLength={undefined} required className={`${control(problems.buildings)} h-[48px]`}>
          <option value="">Choose one</option>
          {BUILDING_COUNTS.map((count) => <option key={count}>{count}</option>)}
        </select>
      </Field>
      <Field id="contact-message" label="Anything we should know?" optional>
        <textarea {...fieldProps("message")} rows={4} placeholder="For example: 3 floors, 12 rooms, dormitory in Laguna" className={`${control(false)} resize-y py-3 leading-relaxed`} />
      </Field>

      {/* Off screen rather than display:none, which form-filling programs skip */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="contact-website">Leave this empty</label>
        <input ref={trapRef} id="contact-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <div role="alert">
        {failure && (
          <p className="flex gap-2.5 rounded-xl bg-[#fee2e2] px-4 py-3 text-[14px] font-medium leading-snug text-[#991b1b]">
            <AlertCircle size={18} className="mt-px shrink-0" aria-hidden="true" />
            <span>{failure} What you typed is still here.</span>
          </p>
        )}
      </div>

      <div>
        <button
          type="submit"
          disabled={state === "sending"}
          className="inline-flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#0b3860] px-6 text-[15px] font-semibold text-white transition duration-150 hover:bg-[#051b30] active:scale-[0.98] motion-reduce:active:scale-100 cursor-pointer disabled:cursor-wait disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2270b8]"
        >
          {state === "sending" ? "Sending…" : "Send message"}
        </button>
        <p className="mt-3 text-[13px] leading-relaxed text-zinc-600">
          We use these details only to reply to you about Property Visualizer.
        </p>
      </div>
    </form>
  );
}
