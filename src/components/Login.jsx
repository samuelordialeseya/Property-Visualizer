"use client";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { sendPasswordSetup } from "@/hooks/useFirestore";
import { BUTTON } from "@/components/ui/buttonStyles";
import { FormError } from "@/components/unit/parts";

const FIELD =
  "w-full min-h-[46px] rounded-xl border border-zinc-300 bg-white px-4 text-[14px] text-zinc-900 placeholder-zinc-500 outline-none transition focus:border-[#2270b8] focus-visible:ring-2 focus-visible:ring-[#2270b8]/40";
const FIELD_LABEL = "mb-1.5 block text-[13px] font-semibold text-zinc-700";
const LINK =
  "inline-flex min-h-[42px] items-center rounded-lg font-semibold text-[#0b3860] underline underline-offset-4 decoration-[#0b3860]/30 hover:decoration-[#0b3860] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8] cursor-pointer";

/** Logo and card for every screen before the app itself: sign-in, access, connection problems. */
export function EntryCard({ children, footer }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-100 px-4 py-8 font-sans sm:p-6">
      <div className="w-full max-w-sm">
        <img
          src="/branding/logo-full.png"
          alt="Property Visualizer"
          className="mx-auto mb-6 h-28 w-auto max-w-[260px] select-none object-contain"
        />
        <div className="rounded-2xl border border-zinc-200/70 bg-white p-6 shadow-[var(--shadow-card)] animate-fade-up">{children}</div>
        {footer}
      </div>
    </main>
  );
}

const NETWORK_ERROR = "Can't reach the server. Check your internet connection and try again.";
const TOO_MANY = "Too many tries in a short time. Please wait a few minutes.";

const loginError = (err) => {
  if (err?.code === "auth/network-request-failed") return NETWORK_ERROR;
  if (err?.code === "auth/too-many-requests") return TOO_MANY;
  // The same answer for an unknown email, a wrong password and a disabled login: anything
  // more exact would tell a stranger which emails have an account.
  return "That email and password don't match. Check both and try again.";
};

export default function Login() {
  const [email, setEmail] = useState("");
  const [forgot, setForgot] = useState(false);

  return (
    <EntryCard
      footer={
        <div className="mt-5 text-center text-[14px] leading-relaxed text-zinc-700">
          <p>Accounts are by invitation. New here?</p>
          <p className="flex flex-wrap items-center justify-center gap-x-5">
            <a href="/#contact" className={LINK}>Ask for an account</a>
            <a href="/demo" className={LINK}>Try the live demo</a>
          </p>
        </div>
      }
    >
      {forgot
        ? <ForgotPassword email={email} setEmail={setEmail} onBack={() => setForgot(false)} />
        : <SignIn email={email} setEmail={setEmail} onForgot={() => setForgot(true)} />}
    </EntryCard>
  );
}

function SignIn({ email, setEmail, onForgot }) {
  const { login } = useAuth();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await login(email.trim(), password);
      // The app takes over from here, so the button stays busy until this form is gone
    } catch (err) {
      setError(loginError(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <h1 className="text-[20px] font-bold text-zinc-900 font-['Sora']">Sign in</h1>
      <FormError>{error}</FormError>
      <EmailField value={email} onChange={setEmail} />
      <div>
        <label htmlFor="login-password" className={FIELD_LABEL}>Password</label>
        <div className="relative">
          <input
            id="login-password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            autoCapitalize="none"
            className={`${FIELD} pr-12`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute right-0.5 top-1/2 grid h-[42px] w-[42px] -translate-y-1/2 place-items-center rounded-lg text-zinc-600 transition hover:text-zinc-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]"
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </div>
      <button type="submit" disabled={busy} className={`${BUTTON.primary} min-h-[46px] w-full`}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <div className="text-center text-[13px]">
        <button type="button" onClick={onForgot} className={LINK}>Forgot password?</button>
      </div>
    </form>
  );
}

function ForgotPassword({ email, setEmail, onBack }) {
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const address = email.trim();
    setBusy(true);
    setError("");
    try {
      await sendPasswordSetup(address);
      setSentTo(address);
    } catch (err) {
      if (err?.code === "auth/network-request-failed") setError(NETWORK_ERROR);
      else if (err?.code === "auth/too-many-requests") setError(TOO_MANY);
      else if (err?.code === "auth/invalid-email") setError("That email address doesn't look right. Please check it.");
      // An unknown email gets the same answer as a known one
      else setSentTo(address);
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <div className="space-y-4">
        <h1 className="text-[20px] font-bold text-zinc-900 font-['Sora']">Check your email</h1>
        <p role="status" className="text-[14px] leading-relaxed text-zinc-700">
          If <strong className="break-words">{sentTo}</strong> has an account, a link to choose a new password is on its way.
          It can take a few minutes. Look in your spam folder too.
        </p>
        <button type="button" onClick={onBack} className={`${BUTTON.primary} min-h-[46px] w-full`}>Back to sign in</button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-zinc-900 font-['Sora']">Forgot your password?</h1>
        <p className="mt-1.5 text-[14px] leading-relaxed text-zinc-700">Enter your email and we&apos;ll send you a link to choose a new one.</p>
      </div>
      <FormError>{error}</FormError>
      <EmailField value={email} onChange={setEmail} />
      <button type="submit" disabled={busy} className={`${BUTTON.primary} min-h-[46px] w-full`}>
        {busy ? "Sending…" : "Send the link"}
      </button>
      <div className="text-center text-[13px]">
        <button type="button" onClick={onBack} className={LINK}>Back to sign in</button>
      </div>
    </form>
  );
}

function EmailField({ value, onChange }) {
  return (
    <div>
      <label htmlFor="login-email" className={FIELD_LABEL}>Email</label>
      <input
        id="login-email"
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        className={FIELD}
        placeholder="you@example.com"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
      />
    </div>
  );
}
