# Pixqik API — Phase 1 Deployment Guide
Vercel Serverless Functions · Node.js · sharp · heic-convert

---

## Folder Structure

```
pixqik-api/
├── api/
│   ├── convert.js          ← HEIC + format conversion endpoint
│   ├── resize.js           ← Lanczos high-quality resize endpoint
│   └── compress.js         ← MozJPEG / WebP compression endpoint
├── lib/
│   └── parseUpload.js      ← Shared multipart parser (used by all endpoints)
├── pixqik-api-client.js    ← Drop into your React app (src/lib/apiClient.js)
├── package.json
├── vercel.json
└── README.md
```

---

## Step 1 — Prerequisites

Install the Vercel CLI globally (one-time):
```bash
npm install -g vercel
```

---

## Step 2 — Deploy to Vercel (Free)

```bash
cd pixqik-api
npm install          # installs sharp, heic-convert, busboy
vercel               # follow the prompts:
                     #   - Set up a new project? → Y
                     #   - Project name: pixqik-api
                     #   - Root directory: ./  (just press Enter)
                     #   - Override settings? → N
```

Vercel will give you a URL like:
```
https://pixqik-api-xxxx.vercel.app
```

To deploy to production (your custom subdomain):
```bash
vercel --prod
```

---

## Step 3 — Update CORS Origin

In `vercel.json`, the CORS header is locked to `https://pixqik.com`:
```json
{ "key": "Access-Control-Allow-Origin", "value": "https://pixqik.com" }
```
This is correct for production. During local dev, temporarily change it to `*`.

---

## Step 4 — Update CSP in index.html

Your site's Content-Security-Policy `connect-src` must allow the Vercel API URL.

In `index.html`, find the CSP meta tag and add your Vercel URL:

```html
<!-- BEFORE -->
connect-src 'self' https://*.google-analytics.com https://*.googletagmanager.com;

<!-- AFTER -->
connect-src 'self' https://*.google-analytics.com https://*.googletagmanager.com https://pixqik-api.vercel.app;
```

Replace `pixqik-api.vercel.app` with your actual Vercel project URL.

---

## Step 5 — Add the API Client to Your React App

Copy `pixqik-api-client.js` into your Pixqik source:
```bash
cp pixqik-api-client.js /path/to/pixqik-src/src/lib/apiClient.js
```

Update the `API_BASE` constant at the top of the file:
```js
const API_BASE = "https://pixqik-api-xxxx.vercel.app"; // ← your actual URL
```

Or use an environment variable (recommended):
1. Create `.env.local` in your Pixqik project root:
   ```
   VITE_API_URL=https://pixqik-api-xxxx.vercel.app
   ```
2. The client already reads `import.meta.env.VITE_API_URL` automatically.

---

## Step 6 — Use in Your React Components

### Handle HEIC uploads (most important fix)
```jsx
import { ensureBrowserCompatible } from "@/lib/apiClient";

async function handleFileUpload(event) {
  let file = event.target.files[0];

  // Convert HEIC → JPEG server-side before loading into canvas
  file = await ensureBrowserCompatible(file);

  // Now load into your existing canvas/image editor normally
  const url = URL.createObjectURL(file);
  setImageSrc(url);
}
```

### Server-side resize (higher quality than canvas)
```jsx
import { serverResize, downloadBlob } from "@/lib/apiClient";

async function handleResizeDownload(file, targetWidth) {
  setLoading(true);
  try {
    const { blob, width, height } = await serverResize(file, {
      width: targetWidth,
      quality: 85,
    });
    setDimensions({ width, height });
    downloadBlob(blob, "pixqik-resized.jpg");
  } catch (err) {
    setError(err.message);
  } finally {
    setLoading(false);
  }
}
```

### Smart compress + show savings
```jsx
import { serverCompress } from "@/lib/apiClient";

async function handleCompress(file) {
  const { blob, originalSize, outputSize, savings } = await serverCompress(file, {
    quality: 80,
    format: "webp",
    maxWidth: 1920,
  });

  setResult({
    url:      URL.createObjectURL(blob),
    original: (originalSize / 1024).toFixed(1) + " KB",
    output:   (outputSize   / 1024).toFixed(1) + " KB",
    savings,  // e.g. "43%"
  });
}
```

---

## API Endpoints Reference

### POST /api/convert
| Field   | Type   | Default  | Description                              |
|---------|--------|----------|------------------------------------------|
| file    | File   | required | Any image incl. HEIC/HEIF               |
| format  | string | "jpeg"   | "jpeg" \| "png" \| "webp" \| "avif"     |
| quality | number | 85       | 1–100 (ignored for PNG)                  |

### POST /api/resize
| Field              | Type    | Default   | Description                             |
|--------------------|---------|-----------|-----------------------------------------|
| file               | File    | required  | Any image                               |
| width              | number  | —         | Target width in px                      |
| height             | number  | —         | Target height in px                     |
| fit                | string  | "inside"  | cover/contain/fill/inside/outside       |
| format             | string  | auto      | "jpeg" \| "png" \| "webp"               |
| quality            | number  | 85        | 1–100                                   |
| withoutEnlargement | boolean | true      | Never upscale                           |

### POST /api/compress
| Field     | Type   | Default | Description                              |
|-----------|--------|---------|------------------------------------------|
| file      | File   | required| Any image                                |
| quality   | number | 80      | 1–100                                    |
| format    | string | "auto"  | "jpeg" \| "webp" \| "png" \| "auto"     |
| maxWidth  | number | —       | Downscale first if wider than this       |
| maxHeight | number | —       | Downscale first if taller than this      |

Response headers from `/api/compress`:
- `X-Original-Size` — bytes before compression
- `X-Output-Size`   — bytes after compression
- `X-Savings`       — e.g. `"43%"`

---

## Free Tier Limits (Vercel Hobby)

| Limit               | Value          |
|---------------------|----------------|
| Serverless functions| 100 GB-hrs/mo  |
| Bandwidth           | 100 GB/mo      |
| Function invocations| Unlimited      |
| Function timeout    | 30 seconds      |
| Max payload         | 20 MB          |

For a typical image tool with moderate traffic this is **completely free**.

---

## Local Development

```bash
cd pixqik-api
npm install
vercel dev       # runs on http://localhost:3000
```

Set in your Pixqik `.env.local`:
```
VITE_API_URL=http://localhost:3000
```

---

## Troubleshooting

| Problem                            | Fix                                                        |
|------------------------------------|------------------------------------------------------------|
| CORS errors in browser             | Check `vercel.json` CORS origin matches your domain        |
| CSP blocked                        | Add Vercel URL to `connect-src` in `index.html`           |
| HEIC conversion fails              | Ensure `heic-convert` is in `package.json` dependencies    |
| "Function timeout"                 | Reduce image size; max 20 MB is enforced                   |
| Blank/corrupt downloaded file      | Check `Access-Control-Expose-Headers` includes `X-*` headers|
