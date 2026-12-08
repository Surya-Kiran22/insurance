import { test } from "node:test";
import assert from "node:assert/strict";
import {
  verhoeff, canTransition, canSeeFull, canRevealSensitive, grantExpiry, validateField, laplacianVariance, parseYouTubeId,
  validFlagTarget, expandAllowed, isApplicantOnly, fromColumn, parseList, canContentTransition, ageOn, PAN_RE, IFSC_RE, MOBILE_RE, companiesFor, toColumn,
} from "../src/rules.ts";

test("verhoeff accepts a valid Aadhaar-format number and rejects a changed digit", () => {
  // 234567890124 is the standard Verhoeff-valid test number
  assert.equal(verhoeff("234567890124"), true);
  assert.equal(verhoeff("234567890125"), false);
  assert.equal(verhoeff("23456789012"), false);
  assert.equal(verhoeff("abcdefghijkl"), false);
});

test("PAN, IFSC and mobile formats", () => {
  assert.ok(PAN_RE.test("ABCDE1234F"));
  assert.ok(!PAN_RE.test("abcde1234f"));
  assert.ok(!PAN_RE.test("ABCD12345F"));
  assert.ok(IFSC_RE.test("SBIN0001234"));
  assert.ok(!IFSC_RE.test("SBIN1001234"));
  assert.ok(MOBILE_RE.test("9876543210"));
  assert.ok(!MOBILE_RE.test("5876543210"));
  assert.ok(!MOBILE_RE.test("987654321"));
});

test("status machine: the happy path is allowed, shortcuts are not", () => {
  const path = ["CLERK_VERIFICATION_PENDING", "L1_PENDING", "L2_PENDING", "APPROVED"];
  for (let i = 0; i < path.length - 1; i++) assert.ok(canTransition(path[i], path[i + 1]), `${path[i]} -> ${path[i + 1]}`);
  assert.ok(!canTransition("CLERK_VERIFICATION_PENDING", "APPROVED"));
  assert.ok(!canTransition("L1_PENDING", "APPROVED"));
  assert.ok(!canTransition("REJECTED", "APPROVED"));
  assert.ok(!canTransition("APPROVED", "L1_PENDING"));
  assert.ok(canTransition("APPROVED", "USER_REVIEW_PENDING"));
  assert.ok(canTransition("USER_REVIEW_PENDING", "APPROVED"));
});

test("visibility: after approval only Super Admin (or a grant) sees full data", () => {
  assert.equal(canSeeFull("super_admin", "APPROVED", false), true);
  for (const r of ["manager", "supervisor", "clerk"] as const) {
    assert.equal(canSeeFull(r, "APPROVED", false), false, r);
    assert.equal(canSeeFull(r, "APPROVED", true), true, `${r} with grant`);
  }
  assert.equal(canSeeFull("manager", "L2_PENDING", false), true);
  assert.equal(canSeeFull("clerk", "CLERK_VERIFICATION_PENDING", false), true);
  assert.equal(canSeeFull("clerk", "L1_PENDING", false), false);
  assert.equal(canSeeFull("supervisor", "REJECTED", false), false);
});

test("only Super Admin and in-stage clerks see unmasked PAN/Aadhaar/account", () => {
  assert.equal(canRevealSensitive("super_admin", "APPROVED"), true);
  assert.equal(canRevealSensitive("clerk", "CLERK_VERIFICATION_PENDING"), true);
  assert.equal(canRevealSensitive("clerk", "L2_PENDING"), false);
  assert.equal(canRevealSensitive("manager", "L2_PENDING"), false);
  assert.equal(canRevealSensitive("supervisor", "L1_PENDING"), false);
});

test("grant expiry follows the IST calendar", () => {
  // 2026-11-08 20:30 UTC is 2026-11-09 02:00 IST -> day ends at 2026-11-09 18:30 UTC
  const now = new Date("2026-11-08T20:30:00Z");
  assert.equal(grantExpiry("day", now).toISOString(), "2026-11-09T18:30:00.000Z");
  assert.equal(grantExpiry("month", now).toISOString(), "2026-11-30T18:30:00.000Z");
  assert.equal(grantExpiry("year", now).toISOString(), "2026-12-31T18:30:00.000Z");
  assert.equal(grantExpiry("application", now).toISOString(), "2026-12-08T20:30:00.000Z");
});

test("field validation", () => {
  assert.equal(validateField("mobile", "9876543210").ok, true);
  assert.equal(validateField("mobile", "12345").ok, false);
  assert.equal(validateField("pincode", "520010").ok, true);
  assert.equal(validateField("first_name", "Ravi").ok, true);
  assert.equal(validateField("first_name", "R4vi<script>").ok, false);
  assert.equal(validateField("bio", "x".repeat(99)).ok, false);
  assert.equal(validateField("bio", "x".repeat(100)).ok, true);
  assert.equal(validateField("password", "whatever").ok, false); // unknown fields are rejected
  assert.equal(validateField("dob", "2015-01-01").ok, false); // under 18
  assert.equal(validateField("call_time", "25:00").ok, false);
  assert.equal(toColumn("available_for_work", "true"), true);
  assert.equal(toColumn("address", "true"), "true");
  assert.ok(ageOn("2000-06-15", new Date("2026-06-14T00:00:00Z")) === 25);
  assert.ok(ageOn("2000-06-15", new Date("2026-06-15T00:00:00Z")) === 26);
});

test("flag targets and pincode expansion", () => {
  assert.ok(validFlagTarget("agent", "doc:aadhaar"));
  assert.ok(!validFlagTarget("customer", "doc:aadhaar"));
  assert.ok(!validFlagTarget("agent", "doc:passport"));
  assert.ok(validFlagTarget("customer", "call_time"));
  assert.ok(!validFlagTarget("customer", "bio"));
  assert.deepEqual(expandAllowed(["pincode"]).sort(), ["city", "district", "pincode", "place", "state"]);
  assert.deepEqual(expandAllowed(["mobile"]), ["mobile"]);
});

test("blur metric separates sharp from blurred", () => {
  const w = 64, h = 64;
  const sharp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sharp[y * w + x] = ((x >> 1) + (y >> 1)) % 2 ? 240 : 20; // fine checker
  const flat = new Uint8Array(w * h).fill(128);
  const blurred = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) blurred[y * w + x] = 100 + Math.round(40 * Math.sin(x / 12)); // gentle gradient
  assert.ok(laplacianVariance(sharp, w, h) > 1000);
  assert.ok(laplacianVariance(flat, w, h) < 1);
  assert.ok(laplacianVariance(blurred, w, h) < 60);
  assert.equal(laplacianVariance(new Uint8Array(4), 2, 2), 0);
});

test("YouTube parser accepts real forms and rejects look-alikes", () => {
  const id = "dQw4w9WgXcQ";
  assert.equal(parseYouTubeId(`https://www.youtube.com/watch?v=${id}`), id);
  assert.equal(parseYouTubeId(`https://youtu.be/${id}?t=5`), id);
  assert.equal(parseYouTubeId(`https://www.youtube.com/embed/${id}`), id);
  assert.equal(parseYouTubeId(`https://m.youtube.com/watch?v=${id}`), id);
  assert.equal(parseYouTubeId(`http://www.youtube.com/watch?v=${id}`), null);
  assert.equal(parseYouTubeId(`https://youtube.com.evil.com/watch?v=${id}`), null);
  assert.equal(parseYouTubeId(`https://evil.com/watch?v=${id}`), null);
  assert.equal(parseYouTubeId(`javascript:alert(1)`), null);
  assert.equal(parseYouTubeId(`https://www.youtube.com/watch?v=short`), null);
});

test("offer/video lifecycle", () => {
  assert.ok(canContentTransition("pending", "enabled"));
  assert.ok(canContentTransition("enabled", "disabled"));
  assert.ok(canContentTransition("disabled", "enabled"));
  assert.ok(!canContentTransition("enabled", "pending"));
});

test("companies follow the chosen associations", () => {
  assert.ok(companiesFor(["PLI"]).length === 1);
  assert.ok(companiesFor(["LI", "GI"]).includes("HDFC Life"));
  assert.ok(!companiesFor(["PLI"]).includes("HDFC Life"));
  assert.deepEqual(companiesFor([]), []);
});

test("agent bank, association and sensitive fields", () => {
  assert.ok(validFlagTarget("agent", "ifsc"));
  assert.ok(validFlagTarget("agent", "associations"));
  assert.ok(validFlagTarget("agent", "pan"));
  assert.ok(validFlagTarget("agent", "account_number"));
  assert.ok(!validFlagTarget("customer", "pan"));
  assert.ok(isApplicantOnly("aadhaar") && !isApplicantOnly("ifsc"));
  assert.equal(validateField("pan", "ABCDE1234F").ok, true);
  assert.equal(validateField("pan", "abcde1234f").ok, false);
  assert.equal(validateField("account_number", "123456789012").ok, true);
  assert.equal(validateField("account_number", "12ab").ok, false);
  assert.equal(validateField("ifsc", "SBIN0001234").ok, true);
  assert.equal(validateField("ifsc", "SBIN1001234").ok, false);
  assert.equal(validateField("aadhaar", "123456789012").ok, false); // starts with 1
  assert.equal(validateField("associations", '["LI","GI"]').ok, true);
  assert.equal(validateField("associations", "[]").ok, false);
  assert.equal(validateField("associations", '["XX"]').ok, false);
  assert.equal(validateField("achievements", "[]").ok, true);
  assert.equal(validateField("companies", '["HDFC Life"]').ok, true);
  assert.equal(validateField("companies", '["Not A Company"]').ok, false);
  assert.deepEqual(toColumn("associations", '["LI","GI"]'), ["LI", "GI"]);
  assert.equal(fromColumn(["LI", "GI"]), '["LI","GI"]');
  assert.equal(parseList("not json"), null);
});
