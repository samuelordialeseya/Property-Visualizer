"use client";
import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { ICON_BUTTON } from "@/components/ui/buttonStyles";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const WIDTHS = { sm: "sm:max-w-md", md: "sm:max-w-xl", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" };

// Open dialogs, last one on top. Only the top one answers to Escape and Tab.
const stack = [];
let pageOverflow = "";

const noSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noSubscribe, () => true, () => false);

/**
 * Every dialog in the app. Renders into <body>, so no page wrapper can clip it or paint the
 * phone navigation over it. The title and footer stay put and only the content scrolls.
 *
 *   <Dialog open={open} onClose={close} title="Edit property" onSubmit={save} busy={saving}
 *     footer={<><button className={BUTTON.secondary} type="button" onClick={close}>Cancel</button>
 *              <button className={BUTTON.primary} type="submit">Save</button></>}>
 *     ...fields...
 *   </Dialog>
 *
 * onSubmit  wraps content and footer in one <form>, so Enter and a type="submit" footer
 *           button both work. preventDefault is already done.
 * busy      blocks closing while something is being saved.
 * variant   "modal" (default) or "drawer", a full-height sheet on the right.
 * header    replaces the standard title bar; pass ariaLabel (or title) as well.
 * closeOnBackdrop  on by default, except for forms: a stray tap must not lose what was typed.
 * Focus starts on the element marked data-autofocus, or else on the dialog itself.
 */
export default function Dialog({ open, ...props }) {
  const isClient = useIsClient();
  if (!open || !isClient) return null;
  return createPortal(<DialogPanel {...props} />, document.body);
}

function DialogPanel({
  onClose,
  title,
  description,
  header,
  ariaLabel,
  footer,
  onSubmit,
  busy = false,
  size = "md",
  variant = "modal",
  role = "dialog",
  closeOnBackdrop = !onSubmit,
  className = "",
  bodyClassName = "px-5 py-5 sm:px-6",
  children,
}) {
  const id = useId();
  const overlayRef = useRef(null);
  const panelRef = useRef(null);
  const pressedBackdrop = useRef(false);

  const requestClose = () => { if (!busy) onClose?.(); };
  const requestCloseRef = useRef(requestClose);
  useEffect(() => { requestCloseRef.current = requestClose; });

  // Layout effect: focus has to move before the browser paints, or a fast Enter still
  // reaches the button behind the dialog
  useLayoutEffect(() => {
    const entry = {};
    const opener = document.activeElement;
    const panel = panelRef.current;
    if (stack.length === 0) {
      pageOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    stack.push(entry);
    (panel.querySelector("[data-autofocus]") || panel).focus({ preventScroll: true });

    const onKeyDown = (e) => {
      if (stack[stack.length - 1] !== entry) return;
      if (e.key === "Escape") {
        // Stops here, so the 3D view underneath does not also act on it
        e.preventDefault();
        e.stopImmediatePropagation();
        requestCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      const first = items[0] || panel;
      const last = items[items.length - 1] || panel;
      const active = document.activeElement;
      if (!panel.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || items.length === 0)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      stack.splice(stack.indexOf(entry), 1);
      if (stack.length === 0) document.body.style.overflow = pageOverflow;
      // Safari does not focus a tapped button, so there may be nothing to go back to
      if (opener && opener !== document.body && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // iOS slides the keyboard over the page instead of resizing it, which would hide the footer
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      const overlay = overlayRef.current;
      if (!overlay) return;
      const keyboardOpen = viewport.scale < 1.05 && window.innerHeight - viewport.height > 80;
      overlay.style.top = keyboardOpen ? `${viewport.offsetTop}px` : "";
      overlay.style.bottom = keyboardOpen ? "auto" : "";
      overlay.style.height = keyboardOpen ? `${viewport.height}px` : "";
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);

  // React events bubble to the component that opened the dialog, even through a portal:
  // without this, a click in here would also click the card it was opened from
  const stop = (e) => e.stopPropagation();

  const isDrawer = variant === "drawer";
  const Content = onSubmit ? "form" : "div";
  const contentProps = onSubmit
    ? { onSubmit: (e) => { e.preventDefault(); e.stopPropagation(); if (!busy) onSubmit(e); } }
    : {};

  return (
    <div
      ref={overlayRef}
      onClick={(e) => {
        stop(e);
        // Both press and release have to be on the backdrop, or selecting text in a field and
        // letting go outside would close the dialog
        if (e.target === e.currentTarget && pressedBackdrop.current && closeOnBackdrop) requestClose();
      }}
      onMouseDown={(e) => { stop(e); pressedBackdrop.current = e.target === e.currentTarget; }}
      onPointerDown={stop}
      onKeyDown={stop}
      className={`fixed inset-0 z-[1000] flex bg-black/50 animate-fade-in ${
        isDrawer
          ? "justify-end"
          : "items-center justify-center p-3 sm:p-6 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
      }`}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={!ariaLabel && title && !header ? `${id}-title` : undefined}
        aria-describedby={description && !header ? `${id}-description` : undefined}
        aria-busy={busy || undefined}
        tabIndex={-1}
        className={`flex flex-col overflow-hidden bg-white font-sans text-zinc-900 shadow-[var(--shadow-modal)] outline-none ${
          isDrawer
            ? "h-full w-full sm:w-[420px] sm:border-l border-zinc-200 pt-[env(safe-area-inset-top,0px)] animate-slide-in-right"
            : `max-h-full w-full rounded-2xl border border-zinc-200 animate-scale-in ${WIDTHS[size] || WIDTHS.md}`
        } ${className}`}
      >
        {header || (title && (
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-100 py-2.5 pl-5 pr-2.5 sm:pl-6">
            <div className="min-w-0 py-2">
              <h2 id={`${id}-title`} className="text-[16px] font-semibold leading-snug font-['Sora']">{title}</h2>
              {description && (
                <p id={`${id}-description`} className="mt-1 text-[13px] leading-normal text-zinc-600">{description}</p>
              )}
            </div>
            {onClose && (
              <button type="button" onClick={requestClose} disabled={busy} aria-label="Close" className={ICON_BUTTON}>
                <X size={18} />
              </button>
            )}
          </div>
        ))}

        <Content {...contentProps} className="flex min-h-0 flex-1 flex-col">
          <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${bodyClassName}`}>{children}</div>
          {footer && (
            <div
              className={`flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-100 bg-white px-5 pt-3 sm:px-6 ${
                isDrawer ? "pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]" : "pb-3"
              }`}
            >
              {footer}
            </div>
          )}
        </Content>
      </div>
    </div>
  );
}
