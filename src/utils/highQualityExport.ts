import type { ScannedPage } from '../types/scanner';
import { loadImage, perspectiveDewarp, perspectiveDewarpCanvas, processPagePipeline } from './imageProcessor';
import { isFullFrameQuad } from './cvGeometry';

// Only restore original pixels if the old crop can be reproduced exactly. This excludes
// legacy split-book halves, composites and edited crops of unknown provenance.
export async function renderHighQualityExport(page: ScannedPage) {
  if (!page.originalDataUrl?.startsWith('data:image/') || page.backgroundColor === 'transparent') return null;
  // Preserve existing redactions/annotation geometry and all their current output behavior.
  if (page.annotations?.length || page.watermark?.enabled) return null;
  try {
    const oldCanvas = await loadImage(page.croppedDataUrl);
    const originalIsCrop = page.originalDataUrl === page.croppedDataUrl && isFullFrameQuad(page.quad);
    if (!originalIsCrop) {
      const old = await perspectiveDewarp(page.originalDataUrl, page.quad, 1450);
      if (old.dataUrl !== page.croppedDataUrl) return null;
    }
    // Bound portrait, landscape and square pages to about 8.7 megapixels; no artificial upscaling.
    const maxDim = Math.min(3508, Math.floor(Math.sqrt(8700000 * Math.max(oldCanvas.width,oldCanvas.height) / Math.max(1, Math.min(oldCanvas.width,oldCanvas.height)))));
    const source = await perspectiveDewarpCanvas(page.originalDataUrl, page.quad, maxDim, 4000);
    try {
      const betterResolution = source.width * source.height > oldCanvas.width * oldCanvas.height * 1.1 || originalIsCrop;
      return await processPagePipeline(page.croppedDataUrl, page.filter, page.adjustments, page.rotation, page.flipH, {
        maxDim, sourceCanvas: betterResolution ? source : undefined, highQuality: true, jpegQuality: .96,
        annotations: page.annotations, watermark: page.watermark, includeOverlays: true,
        backgroundColor: page.backgroundColor || '#ffffff',
      });
    } finally {
      source.width = 0; source.height = 0;
    }
  } catch {
    // Unreadable source, unavailable canvas, or mismatched provenance: preserve old export.
    return null;
  }
}
