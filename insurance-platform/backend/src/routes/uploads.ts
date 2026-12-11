import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH } from "../http.js";
import { processUpload, removeDocs, storeDoc } from "../upload.js";

export const uploads = Router();

// A draft id is a random UUID made by the browser. Whoever holds it can add/replace files in that draft,
// so it acts as a capability. Drafts are deleted after 48 hours if never submitted.
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
const rawFile = express.raw({ type: ["image/jpeg", "image/png", "application/pdf"], limit: "5mb" });

uploads.post("/draft", limiter, rawFile, asyncH(async (req, res) => {
  const draft = z.string().uuid().safeParse(req.header("x-draft-id"));
  if (!draft.success) throw new ApiError(400, "ERR_UPLOAD_010", "Missing draft id");
  const docType = String(req.header("x-doc-type") ?? "");
  const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

  const { data: existing } = await supabase.from("registration_documents").select("id,doc_type,storage_path").eq("draft_id", draft.data);
  if ((existing?.length ?? 0) >= 16) throw new ApiError(429, "ERR_UPLOAD_011", "Too many files for this application");

  const processed = await processUpload(buf, docType);
  const path = await storeDoc(processed);
  const { data: row, error } = await supabase.from("registration_documents").insert({
    draft_id: draft.data, doc_type: docType, storage_path: path, mime: processed.mime,
    size_bytes: processed.bytes.length, blur_score: processed.blur,
  }).select("id").single();
  if (error || !row) {
    await removeDocs([path]);
    throw new ApiError(503, "ERR_UPLOAD_012", "Could not save the file. Please try again.");
  }
  // Replace an earlier upload of the same type in this draft.
  const old = (existing ?? []).filter((d) => d.doc_type === docType);
  if (old.length) {
    await supabase.from("registration_documents").delete().in("id", old.map((d) => d.id));
    await removeDocs(old.map((d) => d.storage_path));
  }
  res.status(201).json({ id: row.id, docType, mime: processed.mime, blur: processed.blur });
}));

// Lets the form show what is already uploaded after a page reload.
uploads.get("/draft/:draftId", limiter, asyncH(async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.draftId);
  if (!id.success) throw new ApiError(400, "ERR_UPLOAD_010", "Invalid draft id");
  const { data } = await supabase.from("registration_documents").select("id,doc_type,mime").eq("draft_id", id.data);
  res.json({ documents: data ?? [] });
}));
