// Browser-side image preparation: resize, check sharpness, re-encode as JPEG.
// The SERVER repeats the sharpness check (it is the authority); this just saves the user a round trip.

// Slightly more lenient than the server so a borderline photo reaches the server's verdict instead of failing twice.
export const BLUR_MIN: Record<string, number> = {
  aadhaar: 45, pan: 45, bank_proof: 45, education: 45, profile_pic: 30, signature: 15, bio_file: 0, experience_file: 0,
};
export const PDF_OK = new Set(["bank_proof", "education", "bio_file", "experience_file"]);
export const MAX_BYTES = 5 * 1024 * 1024;

export function laplacianVariance(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let n = 0, sum = 0, sumSq = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      sum += lap; sumSq += lap * lap; n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

export async function prepareImage(file: Blob): Promise<{ blob: Blob; blur: number; url: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * scale));
  c.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();

  const s = Math.min(1, 512 / c.width);
  const w = Math.max(3, Math.round(c.width * s));
  const h = Math.max(3, Math.round(c.height * s));
  const t = document.createElement("canvas");
  t.width = w; t.height = h;
  const tctx = t.getContext("2d")!;
  tctx.drawImage(c, 0, 0, w, h);
  const px = tctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const blur = laplacianVariance(gray, w, h);

  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.88));
  return { blob, blur, url: URL.createObjectURL(blob) };
}

// Uses the browser's built-in face detector where available (Chrome/Android). Elsewhere it cannot judge, so it passes.
export async function hasFace(blob: Blob): Promise<boolean> {
  const FD = (window as unknown as { FaceDetector?: new () => { detect: (b: ImageBitmap) => Promise<unknown[]> } }).FaceDetector;
  if (!FD) return true;
  try {
    const bmp = await createImageBitmap(blob);
    const faces = await new FD().detect(bmp);
    bmp.close?.();
    return faces.length > 0;
  } catch { return true; }
}
