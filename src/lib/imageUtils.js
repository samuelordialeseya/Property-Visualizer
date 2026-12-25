/**
 * Pure native browser image compressor using HTML5 Canvas.
 * Zero external dependencies, zero WebAssembly, zero Web Workers.
 * 100% compatible with all mobile browsers (iOS Safari, Chrome, WebViews).
 *
 * The long edge stays at 1600px by default so a scanned title or receipt is still readable.
 * Anything the browser cannot draw (for example HEIC outside Safari) comes back unchanged.
 */
export async function compressImage(file, opts = {}) {
  if (!file || typeof window === "undefined" || !file.type?.startsWith("image/")) {
    return file;
  }

  const maxDimension = opts.maxWidthOrHeight || 1600;
  const quality = opts.initialQuality || 0.82;
  const previewUrl = URL.createObjectURL(file);

  try {
    const img = await loadImage(previewUrl);
    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    // JPEG has no transparency: without this, see-through PNGs turn black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    // iPad Safari keeps canvas memory around until the size is dropped.
    canvas.width = canvas.height = 0;
    if (!blob) return file;

    const baseName = (file.name || "photo").replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
  } catch (err) {
    console.warn("Image could not be resized, keeping the original:", err?.message);
    return file;
  } finally {
    URL.revokeObjectURL(previewUrl);
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The browser cannot open this image."));
    img.src = src;
  });
}
