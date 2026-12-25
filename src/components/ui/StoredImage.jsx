"use client";
import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { resolveFileUrl } from "@/hooks/useFirestore";
import { toast } from "@/components/ui/Toast";

/**
 * Turns a saved file reference into a usable URL. Returns { url, error }: both empty while
 * loading. Pass null when there is no file.
 */
export function useStoredFileUrl(fileRef) {
  const [result, setResult] = useState({});

  useEffect(() => {
    if (!fileRef) return;
    let current = true;
    resolveFileUrl(fileRef).then(
      (url) => current && setResult({ fileRef, url }),
      (error) => current && setResult({ fileRef, error })
    );
    return () => { current = false; };
  }, [fileRef]);

  // Never show the previous picture (possibly another tenant's) while the next one loads
  return result.fileRef === fileRef ? { url: result.url || null, error: result.error || null } : { url: null, error: null };
}

/**
 * <img> for anything saved through uploadFile. `className` should set the size, because the
 * loading and "can't load" boxes use it too. `fallback` replaces the default "can't load" box
 * and is also what shows when there is no file at all.
 */
export default function StoredImage({ src, alt = "", className = "", fallback, ...imgProps }) {
  const { url, error } = useStoredFileUrl(src);
  const [brokenUrl, setBrokenUrl] = useState(null);

  if (!src) return fallback ?? null;
  if (error || (url && brokenUrl === url)) {
    return fallback ?? (
      <span role="img" aria-label={alt ? `${alt} (can't be shown)` : "Picture can't be shown"} className={`grid place-items-center bg-zinc-100 text-zinc-500 ${className}`}>
        <ImageOff size={18} aria-hidden="true" />
      </span>
    );
  }
  if (!url) {
    return <span aria-hidden="true" className={`block animate-pulse motion-reduce:animate-none bg-zinc-200/70 ${className}`} />;
  }
  return <img {...imgProps} src={url} alt={alt} className={className} onError={() => setBrokenUrl(url)} />;
}

/**
 * Opens a saved file in a new tab. Call it straight from a click or tap: the tab has to be
 * opened before the file is ready, or the browser blocks it as a pop-up. Shows its own error
 * message and resolves to false when the file can't be opened.
 */
export async function openStoredFile(fileRef) {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  try {
    const url = await resolveFileUrl(fileRef);
    if (!tab) throw new Error("The browser blocked the new tab");
    tab.location.replace(url);
    return true;
  } catch (err) {
    console.warn("Could not open file:", err);
    tab?.close();
    toast.error(
      tab
        ? "That file couldn't be opened. Check your connection and try again."
        : "Your browser blocked the new tab. Allow pop-ups for this site, then try again."
    );
    return false;
  }
}
