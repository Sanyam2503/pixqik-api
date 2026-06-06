/**
 * lib/parseUpload.js
 * Parses a multipart/form-data POST request and returns
 * { buffer, mimetype, filename, fields }
 * Works in Vercel serverless (Node.js runtime).
 */
const Busboy = require("busboy");

/**
 * @param {import('http').IncomingMessage} req
 * @returns {Promise<{ buffer: Buffer, mimetype: string, filename: string, fields: Object }>}
 */
function parseUpload(req) {
  return new Promise((resolve, reject) => {
    const contentType = req.headers["content-type"] || "";

    if (!contentType.includes("multipart/form-data")) {
      return reject(
        new Error("Expected multipart/form-data request")
      );
    }

    const bb = Busboy({ headers: req.headers, limits: { fileSize: 20 * 1024 * 1024 } }); // 20 MB max
    const fields = {};
    let fileBuffer = null;
    let fileMime = "application/octet-stream";
    let fileName = "upload";

    bb.on("field", (name, value) => {
      fields[name] = value;
    });

    bb.on("file", (name, stream, info) => {
      const chunks = [];
      fileMime = info.mimeType;
      fileName = info.filename || "upload";

      stream.on("data", (chunk) => chunks.push(chunk));
      stream.on("end", () => {
        fileBuffer = Buffer.concat(chunks);
      });
      stream.on("error", reject);
    });

    bb.on("finish", () => {
      if (!fileBuffer) {
        return reject(new Error("No file found in request"));
      }
      resolve({ buffer: fileBuffer, mimetype: fileMime, filename: fileName, fields });
    });

    bb.on("error", reject);
    req.pipe(bb);
  });
}

module.exports = { parseUpload };
