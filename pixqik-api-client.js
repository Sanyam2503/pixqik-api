/**
 * pixqik-api-client.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Drop this file into your Pixqik React/Vite project (e.g. src/lib/apiClient.js)
 * and import the helpers wherever you need server-side image processing.
 *
 * All functions accept a File or Blob and return a Blob (ready to display or
 * trigger a download), plus metadata where relevant.
 *
 * Usage example:
 *   import { serverResize, serverCompress, serverConvert } from "@/lib/apiClient";
 *
 *   // Resize:
 *   const { blob, width, height } = await serverResize(file, { width: 1200 });
 *
 *   // Compress:
 *   const { blob, savings } = await serverCompress(file, { quality: 80 });
 *
 *   // Convert HEIC → JPEG:
 *   const { blob } = await serverConvert(file, { format: "jpeg" });
 * ─────────────────────────────────────────────────────────────────────────────
 */

// ── Point this at your Vercel deployment URL ─────────────────────────────────
// During local dev set VITE_API_URL=http://localhost:3000 in .env.local
// In production Vercel will inject the actual domain automatically.
const API_BASE =
  import.meta.env?.VITE_API_URL?.replace(/\/$/, "") ??
  "https://pixqik-api.vercel.app"; // ← replace with your actual Vercel URL after deploy

// ── Internal helper ───────────────────────────────────────────────────────────
async function postImage(endpoint, file, fields = {}) {
  const formData = new FormData();
  formData.append("file", file);
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) {
      formData.append(key, String(value));
    }
  }

  const response = await fetch(`${API_BASE}/api/${endpoint}`, {
    method: "POST",
    body: formData,
    // NOTE: Do NOT set Content-Type manually — browser sets it with boundary
  });

  if (!response.ok) {
    let msg = `API error ${response.status}`;
    try {
      const json = await response.json();
      msg = json.error ?? msg;
    } catch {}
    throw new Error(msg);
  }

  return response;
}

// ── Helpers to trigger a browser download ────────────────────────────────────
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a   = document.createElement("a");
  a.href     = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Revoke after a short delay to let Safari finish
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Convert an image to a different format (incl. HEIC → JPEG).
 *
 * @param {File|Blob} file
 * @param {{ format?: "jpeg"|"png"|"webp"|"avif", quality?: number }} options
 * @returns {Promise<{ blob: Blob, format: string }>}
 */
export async function serverConvert(file, options = {}) {
  const { format = "jpeg", quality = 85 } = options;
  const response = await postImage("convert", file, { format, quality });
  const blob     = await response.blob();
  return { blob, format };
}

/**
 * Resize an image with Lanczos resampling (much sharper than canvas).
 *
 * @param {File|Blob} file
 * @param {{
 *   width?:  number,
 *   height?: number,
 *   fit?:    "cover"|"contain"|"fill"|"inside"|"outside",
 *   format?: "jpeg"|"png"|"webp",
 *   quality?: number,
 *   withoutEnlargement?: boolean
 * }} options
 * @returns {Promise<{ blob: Blob, width: number, height: number }>}
 */
export async function serverResize(file, options = {}) {
  const {
    width,
    height,
    fit = "inside",
    format,
    quality = 85,
    withoutEnlargement = true,
  } = options;

  const response = await postImage("resize", file, {
    width,
    height,
    fit,
    format,
    quality,
    withoutEnlargement: String(withoutEnlargement),
  });

  const outWidth  = parseInt(response.headers.get("X-Image-Width")  ?? "0", 10);
  const outHeight = parseInt(response.headers.get("X-Image-Height") ?? "0", 10);
  const blob      = await response.blob();

  return { blob, width: outWidth, height: outHeight };
}

/**
 * Compress an image using MozJPEG / WebP encoder (30–70% smaller than canvas).
 *
 * @param {File|Blob} file
 * @param {{
 *   quality?:   number,       // 1–100, default 80
 *   format?:    "jpeg"|"webp"|"png"|"auto",
 *   maxWidth?:  number,
 *   maxHeight?: number
 * }} options
 * @returns {Promise<{ blob: Blob, originalSize: number, outputSize: number, savings: string }>}
 */
export async function serverCompress(file, options = {}) {
  const {
    quality   = 80,
    format    = "auto",
    maxWidth,
    maxHeight,
  } = options;

  const response = await postImage("compress", file, {
    quality,
    format,
    maxWidth,
    maxHeight,
  });

  const originalSize = parseInt(response.headers.get("X-Original-Size") ?? "0", 10);
  const outputSize   = parseInt(response.headers.get("X-Output-Size")   ?? "0", 10);
  const savings      = response.headers.get("X-Savings") ?? "0%";
  const blob         = await response.blob();

  return { blob, originalSize, outputSize, savings };
}

/**
 * Detect if a file is HEIC/HEIF and needs server-side conversion.
 * Call this first before any canvas operation.
 *
 * @param {File} file
 * @returns {boolean}
 */
export function needsServerConversion(file) {
  return (
    file.type === "image/heic" ||
    file.type === "image/heif" ||
    /\.(heic|heif)$/i.test(file.name)
  );
}

/**
 * Smart upload: if the file is HEIC, convert it server-side first,
 * then return a JPEG blob that the browser can work with normally.
 *
 * @param {File} file
 * @returns {Promise<File|Blob>}
 */
export async function ensureBrowserCompatible(file) {
  if (needsServerConversion(file)) {
    const { blob } = await serverConvert(file, { format: "jpeg", quality: 90 });
    // Return as a File so callers get .name etc.
    return new File([blob], file.name.replace(/\.(heic|heif)$/i, ".jpg"), {
      type: "image/jpeg",
    });
  }
  return file;
}
