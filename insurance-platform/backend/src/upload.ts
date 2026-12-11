import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { supabase } from "./supabase.js";
import { ApiError } from "./http.js";
import { BLUR_MIN, DOC_TYPES, PDF_OK, laplacianVariance } from "./rules.js";

export const BUCKET = "registration-docs";
export const MAX_BYTES = 5 * 1024 * 1024;

function sniff(b: Buffer): "jpeg" | "png" | "pdf" | null {
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  return null; // judged by content (magic bytes), never by file name or declared type
}

export type Processed = { bytes: Buffer; mime: string; ext: string; blur: number | null };

// Validates, blur-checks and re-encodes an upload. Re-encoding strips EXIF (GPS, device) data.
export async function processUpload(buf: Buffer, docType: string): Promise<Processed> {
  if (!(DOC_TYPES as readonly string[]).includes(docType)) throw new ApiError(400, "ERR_UPLOAD_001", "Unknown document type");
  if (!buf?.length) throw new ApiError(400, "ERR_UPLOAD_002", "No file received");
  if (buf.length > MAX_BYTES) throw new ApiError(413, "ERR_UPLOAD_003", "File is too large (maximum 5 MB)");

  const kind = sniff(buf);
  if (!kind) throw new ApiError(415, "ERR_UPLOAD_004", "Upload a JPG or PNG image (or a PDF where allowed)");
  if (kind === "pdf") {
    if (!PDF_OK.has(docType)) throw new ApiError(415, "ERR_UPLOAD_005", "This document must be a photo (JPG or PNG), not a PDF");
    return { bytes: buf, mime: "application/pdf", ext: "pdf", blur: null }; // PDFs skip the blur check
  }

  try {
    const img = sharp(buf, { limitInputPixels: 40_000_000 }).rotate();
    const { data, info } = await img.clone().resize({ width: 512, withoutEnlargement: true }).greyscale().raw().toBuffer({ resolveWithObject: true });
    const blur = laplacianVariance(data, info.width, info.height);
    if (blur < BLUR_MIN[docType]) {
      throw new ApiError(422, "ERR_UPLOAD_BLUR", "This image looks blurry. Retake it in good light, hold the camera steady and fill the frame.");
    }
    const bytes = await img.resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    return { bytes, mime: "image/jpeg", ext: "jpg", blur: Math.round(blur * 10) / 10 };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(415, "ERR_UPLOAD_006", "That image could not be read. Try another photo.");
  }
}

export async function storeDoc(p: Processed): Promise<string> {
  const path = `${randomUUID()}.${p.ext}`; // random name: nothing about the user or original file leaks into the path
  const { error } = await supabase.storage.from(BUCKET).upload(path, p.bytes, { contentType: p.mime, upsert: false });
  if (error) throw new ApiError(503, "ERR_UPLOAD_007", "Could not save the file. Please try again.");
  return path;
}

export async function removeDocs(paths: string[]) {
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

export async function readDoc(path: string): Promise<Buffer> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new ApiError(404, "ERR_UPLOAD_008", "Document not found");
  return Buffer.from(await data.arrayBuffer());
}
