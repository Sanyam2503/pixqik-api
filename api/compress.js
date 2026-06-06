/**
 * api/compress.js
 * Compresses an image using MozJPEG (JPEG) or sharp's WebP encoder.
 * Typically achieves 30–70% smaller files vs browser canvas output.
 *
 * POST /api/compress
 * Form fields:
 *   - file       : image file
 *   - quality    : 1–100 (default: 80)
 *   - format     : "jpeg" | "webp" | "png" (default: "jpeg")
 *                  "auto" → picks webp if browser supports it (check Accept header)
 *   - maxWidth   : optional — downscale if wider than this (e.g. 1920)
 *   - maxHeight  : optional — downscale if taller than this
 *
 * Returns:
 *   - Compressed image binary
 *   - X-Original-Size  header: original bytes
 *   - X-Output-Size    header: compressed bytes
 *   - X-Savings        header: percentage saved  e.g. "43%"
 */

const sharp = require("sharp");
const { parseUpload } = require("../lib/parseUpload");

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  try {
    const { buffer, mimetype, fields } = await parseUpload(req);

    if (buffer.length > 20 * 1024 * 1024) {
      return res.status(413).json({ error: "File too large. Max 20 MB." });
    }

    const originalSize = buffer.length;
    const quality      = Math.min(100, Math.max(1, parseInt(fields.quality, 10) || 80));

    // Format selection
    let format = fields.format || "auto";
    if (format === "auto") {
      const accept = req.headers["accept"] || "";
      format = accept.includes("image/webp") ? "webp" : "jpeg";
    }
    if (!["jpeg", "webp", "png"].includes(format)) format = "jpeg";

    const maxWidth  = fields.maxWidth  ? parseInt(fields.maxWidth,  10) : undefined;
    const maxHeight = fields.maxHeight ? parseInt(fields.maxHeight, 10) : undefined;

    // ── sharp pipeline ──
    let pipeline = sharp(buffer)
      .rotate()
      .withMetadata(false);

    // Optional dimension cap (before compression)
    if (maxWidth || maxHeight) {
      pipeline = pipeline.resize({
        width:  maxWidth,
        height: maxHeight,
        fit: "inside",
        withoutEnlargement: true,
        kernel: sharp.kernel.lanczos3,
      });
    }

    switch (format) {
      case "jpeg":
        // mozjpeg: true uses Mozilla's encoder for ~10% better compression
        pipeline = pipeline.jpeg({ quality, mozjpeg: true, trellisQuantisation: true });
        break;
      case "webp":
        pipeline = pipeline.webp({ quality, effort: 6 });
        break;
      case "png":
        // For PNG, use pngquant-style palette compression
        pipeline = pipeline.png({ compressionLevel: 9, palette: true });
        break;
    }

    const outputBuffer = await pipeline.toBuffer();
    const outputSize   = outputBuffer.length;
    const savings      = Math.round((1 - outputSize / originalSize) * 100);

    const MIME_MAP = { jpeg: "image/jpeg", webp: "image/webp", png: "image/png" };
    const EXT_MAP  = { jpeg: "jpg", webp: "webp", png: "png" };

    res.setHeader("X-Original-Size", originalSize);
    res.setHeader("X-Output-Size",   outputSize);
    res.setHeader("X-Savings",       `${savings}%`);
    res.setHeader("Content-Type",    MIME_MAP[format]);
    res.setHeader("Content-Disposition", `attachment; filename="pixqik-compressed.${EXT_MAP[format]}"`);
    res.setHeader("Cache-Control",   "no-store");
    // Expose custom headers to browser JS (needed for CORS)
    res.setHeader("Access-Control-Expose-Headers", "X-Original-Size, X-Output-Size, X-Savings, X-Image-Width, X-Image-Height");

    return res.status(200).send(outputBuffer);

  } catch (err) {
    console.error("[compress]", err);
    return res.status(500).json({ error: "Compression failed.", detail: err.message });
  }
};
