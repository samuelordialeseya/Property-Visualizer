"use client";
import React from "react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="flex min-h-screen flex-col items-center justify-center bg-zinc-100 p-6 text-center font-sans">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-[var(--shadow-modal)] border border-zinc-200">
            <h2 className="text-[18px] font-bold text-zinc-900 font-['Sora']">Something went wrong</h2>
            {/* The technical message goes to the console: it means nothing to a landlord */}
            <p className="mt-2 text-[14px] leading-relaxed text-zinc-600 font-['Manrope']">
              This page stopped working. Reload it to continue. Anything you already saved is still there.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 min-h-[42px] w-full rounded-xl bg-[#0b3860] text-[13px] font-bold text-white transition hover:bg-[#051b30] active:scale-95 motion-reduce:active:scale-100 cursor-pointer font-['Manrope'] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2270b8]"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
