<div align="center">

<img src="public/pwa-192x192.png" width="84" height="84" alt="BitScanner icon" />

# BitScanner

**A document scanner that keeps your documents yours.**

Scan, straighten, clean up, sign, and export documents from your browser.
Built for people who want a useful scanning tool without sending their files to a cloud service.

[Open BitScanner](https://bitscan.bitnepal.net/) · [Get started](#get-started) · [Report an issue](https://github.com/Shubhamnpk/bitscanner/issues)

[![CI](https://github.com/Shubhamnpk/bitscanner/actions/workflows/ci.yml/badge.svg)](https://github.com/Shubhamnpk/bitscanner/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-0D9488?style=flat-square)](LICENSE)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4.4-191919?style=flat-square&logo=bun&logoColor=white)](https://bun.sh/)
[![PWA](https://img.shields.io/badge/Installable-PWA-0D9488?style=flat-square)](https://web.dev/learn/pwa/)

</div>

## What you can do

| | |
| :--- | :--- |
| **Scan a document** | Capture with the camera or import photos. Detect the edges, adjust the corners, and straighten the page. |
| **Clean up the image** | Use Magic Color, Magic HD, black-and-white, grayscale, or manual adjustments for lighting and clarity. |
| **Read the text** | Extract text locally with OCR, including lists and tables. Copy it as plain text or Markdown. |
| **Sign and mark up** | Add signatures, notes, highlights, shapes, and redaction overlays. |
| **Make a PDF** | Combine and reorder pages. Choose the paper size, margins and compression. Export PDF, images, or Word-compatible documents. |
| **Write a document** | Create and manage local drafts, edit text with headings, lists, tables, emphasis, color and highlights, then export a genuine DOCX or print to PDF. |
| **Organize your scans** | Save projects, find text, star documents, and back up your workspace. |
| **Transfer files offline** | Use QR File Beam to transfer files between devices, with a 5 MB limit. |
| **Use the everyday tools** | Merge PDFs, turn images into PDFs, extract PDF pages, prepare ID card layouts, or make passport photos. |

## Write and import

On desktop, select **Write** for the document workspace or use **New → Upload document**. On mobile, the + button opens the scanner directly; use **Upload** there to choose a file. Images enter the scan crop workflow, PDFs open the PDF-to-images tool (rasterized pages can be saved in the library), and DOCX/TXT files open as editable local copies. Your original files stay untouched.

The writer supports everyday document formatting and locally saved drafts. Complex Word layouts, embedded images, and arbitrary PDF text editing are not supported by this initial writer. Its individual draft backup is separate from the scan-workspace backup; export a backup before clearing site data.

## The scanning workflow

```mermaid
flowchart LR
    A[Camera or photo] --> B[Find page corners]
    B --> C[Perspective correction]
    C --> D[Image enhancement]
    D --> E[OCR and markup]
    E --> F[PDF or image export]
    D --> G[(Local workspace)]
```

The camera uses a fast preview for edge detection; final processing is a separate step. The [scan quality experiment](docs/scan-quality-prototype.md) documents a High Resolution PDF prototype, its measured improvements, and the cases that still need testing.

## Get started

You need [Node.js 22.x](https://nodejs.org/) and [Bun 1.4.4](https://bun.sh/). The repository uses one Bun lockfile for reproducible installs.

```sh
git clone https://github.com/Shubhamnpk/bitscanner.git
cd bitscanner

bun install --frozen-lockfile
bun run dev
```

Open [localhost:3000](http://localhost:3000). Allow camera access to scan directly, or import an image instead.

| Command | What it does |
| :--- | :--- |
| `bun run dev` | Start the development server |
| `bun run test` | Run the test suite |
| `bun run lint` | Check TypeScript |
| `bun run build` | Build the production app into `dist/` |
| `bun run preview` | Preview the production build locally |
| `bun run cloudflare:check` | Validate the Workers deployment locally without publishing |

## Under the hood

| Layer | Stack |
| :--- | :--- |
| Interface | [React 19](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/) |
| Image processing | Canvas, projective geometry and local image filters |
| OCR | [Tesseract.js](https://github.com/naptha/tesseract.js), WebAssembly, Web Workers |
| PDF | [jsPDF](https://github.com/parallax/jsPDF) and [PDF.js](https://mozilla.github.io/pdf.js/) |
| Storage and offline support | IndexedDB, LocalStorage and service workers via [Vite PWA](https://vite-pwa-org.netlify.app/) |
| QR transfer | [qrcode](https://github.com/soldair/node-qrcode), [jsQR](https://github.com/cozmo/jsQR) |
| Build and test | [Bun](https://bun.sh/), [Vite](https://vite.dev/), GitHub Actions |

```text
src/
  components/   Camera, document editor, library and tools
  utils/        Geometry, filters, OCR, storage and export
  types/        Scanner and document models
  assets/       Icons and demo images
public/         PWA icons and static assets
docs/           Experiments and technical notes
```

## Deployment

BitScanner builds to a static web application. No application server is required for the scan workflow.

- **Vercel:** the repository's `vercel.json` specifies Bun for dependency installation and the build.
- **Cloudflare Workers:** `wrangler.jsonc` serves the built files from `dist/`, including SPA navigation. The Worker is named `bitscanner`. Workers Builds can use the default deploy and preview commands with the committed config; its Wrangler build hook runs Bun. Leave any separate dashboard build command empty to avoid building twice. If installation is overridden, use `bun install --frozen-lockfile` with Bun 1.4.4. Preview branches use `wrangler preview`; the empty `previews` block enables isolated previews without production bindings.

GitHub Actions checks the locked install, types, tests and build before changes are merged.

## Your files, your device

Document processing and OCR run in the browser, and your workspace is stored on that browser and origin. The app may require a connection on first load and to fetch OCR language assets before offline use. Keep backups; clearing browser storage, changing the site address or switching devices does not automatically carry your documents over.

For sensitive documents, verify that an exported redaction covers the intended content, including any searchable text. The scan/OCR Word-compatible export uses HTML in a `.doc` download; the separate writer exports genuine `.docx` files.

## Contributing

Found something rough? [Open an issue](https://github.com/Shubhamnpk/bitscanner/issues) with your device/browser, reproduction steps and a non-sensitive sample if it helps. See [CONTRIBUTING.md](CONTRIBUTING.md).

BitScanner is open source under the [MIT License](LICENSE).

<div align="center">

**Made for everyday documents. Built in Nepal.**

</div>
