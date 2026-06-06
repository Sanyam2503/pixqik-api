/**
 * api/convert.js
 * Converts an uploaded image to a target format.
 *
 * POST /api/convert
 * Form fields:
 *   - file       : image file (any format incl. HEIC)
 *   - format     : target format → "jpeg" | "png" | "webp" | "avif" (default: "jpeg")
 *   - quality    : 1–100 (default: 85, ignored for png)
 *
 * Returns: converted image binary with correct Content-Type header.
 */

const sharp = require("sharp");
const heicConvert = require("heic-convert");
const { parseUpload } = require("../lib/parseUpload");

const ALLOWED_FORMATS = ["jpeg", "png", "webp", "avif"];
const MIME_MAP = {
  jpeg: "image/jpeg",
  png:  "image/png",
  webp: "image/webp",
  avif: "image/avif",
};

module.exports = async function handler(req, res) {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  try {
    const { buffer, mimetype, fields } = await parseUpload(req);

    // Validate file size (extra guard beyond busboy limit)
    if (buffer.length > 20 * 1024 * 1024) {
      return res.status(413).json({ error: "File too large. Max 20 MB." });
    }

    const format  = ALLOWED_FORMATS.includes(fields.format) ? fields.format : "jpeg";
    const quality = Math.min(100, Math.max(1, parseInt(fields.quality, 10) || 85));

    // ── HEIC/HEIF → buffer conversion (browser can't do this) ──
    let inputBuffer = buffer;
    const isHeic =
      mimetype === "image/heic" ||
      mimetype === "image/heif" ||
      /\.(heic|heif)$/i.test("");

    if (isHeic) {
      // heic-convert produces a JPEG or PNG buffer
      inputBuffer = await heicConvert({
        buffer:   buffer,
        format:   "JPEG",
        quality:  1,         // fast intermediate; sharp will re-encode at target quality
      });
    }

    // ── sharp pipeline ──
    let pipeline = sharp(inputBuffer)
      .rotate()              // auto-fix EXIF orientation
      .withMetadata(false);  // strip EXIF (privacy + smaller file)

    switch (format) {
      case "jpeg":
        pipeline = pipeline.jpeg({ quality, mozjpeg: true });
        break;
      case "png":
        pipeline = pipeline.png({ compressionLevel: 9 });
        break;
      case "webp":
        pipeline = pipeline.webp({ quality });
        break;
      case "avif":
        pipeline = pipeline.avif({ quality });
        break;
    }

    const outputBuffer = await pipeline.toBuffer();

    res.setHeader("Content-Type", MIME_MAP[format]);
    res.setHeader("Content-Disposition", `attachment; filename="pixqik-converted.${format === "jpeg" ? "jpg" : format}"`);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(outputBuffer);

  } catch (err) {
    console.error("[convert]", err);
    return res.status(500).json({ error: "Conversion failed.", detail: err.message });
  }
};
