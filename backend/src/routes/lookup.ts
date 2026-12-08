import { Router } from "express";
import { z } from "zod";
import { supabase } from "../supabase.js";
import { ApiError, asyncH, fetchJson } from "../http.js";
import { ifscRegex } from "../validators.js";

export const lookup = Router();

lookup.get("/pincode/:pin", asyncH(async (req, res) => {
  const pin = z.string().regex(/^\d{6}$/).safeParse(req.params.pin);
  if (!pin.success) throw new ApiError(400, "ERR_VALID_001", "Enter a 6-digit pincode");

  const cached = await supabase.from("pincode_cache").select("data").eq("pincode", pin.data).maybeSingle();
  if (cached.data) return res.json(cached.data.data);

  const raw = await fetchJson(`https://api.postalpincode.in/pincode/${pin.data}`);
  const entry = Array.isArray(raw) ? raw[0] : null;
  if (!entry || entry.Status !== "Success" || !entry.PostOffice?.length) {
    throw new ApiError(404, "ERR_LOOKUP_001", "Pincode not found. Please check it.");
  }
  const offices = entry.PostOffice as any[];
  const data = {
    state: offices[0].State,
    district: offices[0].District,
    city: offices[0].Block && offices[0].Block !== "NA" ? offices[0].Block : offices[0].District,
    places: offices.map((o) => o.Name),
  };
  await supabase.from("pincode_cache").upsert({ pincode: pin.data, data });
  res.json(data);
}));

lookup.get("/ifsc/:code", asyncH(async (req, res) => {
  const code = String(req.params.code).toUpperCase();
  if (!ifscRegex.test(code)) throw new ApiError(400, "ERR_VALID_002", "Invalid IFSC code");

  const cached = await supabase.from("ifsc_cache").select("data").eq("ifsc", code).maybeSingle();
  if (cached.data) return res.json(cached.data.data);

  const raw = await fetchJson(`https://ifsc.razorpay.com/${code}`);
  const data = { bank: raw.BANK, branch: raw.BRANCH, city: raw.CITY, state: raw.STATE };
  await supabase.from("ifsc_cache").upsert({ ifsc: code, data });
  res.json(data);
}));
