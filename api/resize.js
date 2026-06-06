/**
 * api/resize.js
 * Resizes an uploaded image using sharp's Lanczos kernel (far superior
 * to browser canvas bilinear/bicubic interpolation).
 *
 * POST /api/resize
 * Form fields:
 *   - file       : image file
 *   - width      : target width  in px  (optional)
 *   - height     : target height in px  (optional)
 *   - fit        : "cover" | "contain" | "fill" | "inside" | "outside" (default: "inside")
 *   - format     : "jpeg" | "png" | "webp"  (default: preserves original, falls back to jpeg)
 *   - quality    : 1–100 (default: 85)
 *   - withoutEnlargement : "true" | "false"  (default: "true" — never upscale)
 *
 * Returns: resized image binary.
 */

const sharp = require("sharp");
const { parseUpload } = require("../lib/parseUpload");

const FIT_OPTIONS  = ["cover", "contain", "fill", "inside", "outside"];
const VALID_FORMATS = ["jpeg", "png", "webp"];
const MIME_MAP = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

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

    // Parse dimensions — at least one must be provided
    const width  = fields.width  ? parseInt(fields.width,  10) : undefined;
    const height = fields.height ? parseInt(fields.height, 10) : undefined;

    if (!width && !height) {
      return res.status(400).json({ error: "Provide at least width or height." });
    }

    // Clamp to sensible limits
    const safeWidth  = width  ? Math.min(width,  8000) : undefined;
    const safeHeight = height ? Math.min(height, 8000) : undefined;

    const fit               = FIT_OPTIONS.includes(fields.fit) ? fields.fit : "inside";
    const withoutEnlargement = fields.withoutEnlargement !== "false"; // default true
    const quality           = Math.min(100, Math.max(1, parseInt(fields.quality, 10) || 85));

    // Detect output format
    let format = fields.format;
    if (!VALID_FORMATS.includes(format)) {
      // Preserve original type where possible
      if (mimetype === "image/png")  format = "png";
      else if (mimetype === "image/webp") format = "webp";
      else format = "jpeg";
    }

    // ── sharp pipeline ──
    let pipeline = sharp(buffer)
      .rotate()                       // auto-fix EXIF orientation
      .resize({
        width:  safeWidth,
        height: safeHeight,
        fit,
        withoutEnlargement,
        kernel: sharp.kernel.lanczos3, // Lanczos = highest quality downscale
      })
      .withMetadata(false);

    switch (format) {
      case "jpeg": pipeline = pipeline.jpeg({ quality, mozjpeg: true }); break;
      case "png":  pipeline = pipeline.png({ compressionLevel: 9 }); break;
      case "webp": pipeline = pipeline.webp({ quality }); break;
    }

    const outputBuffer = await pipeline.toBuffer();

    // Return image dimensions in headers so frontend can display them
    const meta = await sharp(outputBuffer).metadata();
    res.setHeader("X-Image-Width",  meta.width  ?? "");
    res.setHeader("X-Image-Height", meta.height ?? "");
    res.setHeader("Content-Type", MIME_MAP[format]);
    res.setHeader("Content-Disposition", `attachment; filename="pixqik-resized.${format === "jpeg" ? "jpg" : format}"`);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(outputBuffer);

  } catch (err) {
    console.error("[resize]", err);
    return res.status(500).json({ error: "Resize failed.", detail: err.message });
  }
};
