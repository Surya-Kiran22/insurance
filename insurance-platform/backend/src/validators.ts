import { z } from "zod";
import { PASSWORD_MAX, PASSWORD_MIN } from "./config.js";
import {
  ASSOCIATIONS, BANK_PROOF_TYPES, CALL_PREFS, FIELD_RULES, IFSC_RE, PAN_RE, QUALIFICATIONS, WORK_MODES, verhoeff,
} from "./rules.js";

export const ifscRegex = IFSC_RE;

export const password = z
  .string()
  .min(PASSWORD_MIN, `At least ${PASSWORD_MIN} characters`)
  .max(PASSWORD_MAX, `At most ${PASSWORD_MAX} characters`)
  .regex(/[A-Za-z]/, "Include a letter")
  .regex(/\d/, "Include a number")
  .regex(/[^A-Za-z0-9]/, "Include a special character");

// One rule table (rules.ts) drives forms, edits and tickets, so they can never disagree.
const f = (name: string) =>
  z.string().trim().superRefine((v, ctx) => {
    const e = FIELD_RULES[name](v);
    if (e) ctx.addIssue({ code: z.ZodIssueCode.custom, message: e });
  });
const blankToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const baseUser = {
  title: f("title"),
  firstName: f("first_name"),
  lastName: f("last_name"),
  dob: f("dob"),
  mobile: f("mobile"),
  email: z.string().trim().toLowerCase().email().max(120),
  password,
  confirmPassword: z.string(),
  address: f("address"),
  pincode: f("pincode"),
  state: f("state"),
  district: f("district"),
  city: f("city"),
  place: f("place"),
  consent: z.literal(true, { errorMap: () => ({ message: "Consent is required" }) }),
};

const samePassword = (v: { password: string; confirmPassword: string }) => v.password === v.confirmPassword;
const todayIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

export const customerSchema = z
  .object({
    ...baseUser,
    availableForCall: z.enum(["YES", "NO"]),
    callPreference: z.preprocess(blankToUndef, z.enum(CALL_PREFS as [string, ...string[]]).optional()),
    callDate: z.preprocess(blankToUndef, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
    callTime: z.preprocess(blankToUndef, z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional()),
  })
  .refine(samePassword, { path: ["confirmPassword"], message: "Passwords do not match" })
  .refine((v) => v.availableForCall === "NO" || (v.callPreference && v.callDate && v.callTime), {
    path: ["callPreference"], message: "Choose a preference, date and time for the call",
  })
  .refine((v) => v.availableForCall === "NO" || !v.callDate || v.callDate >= todayIst(), {
    path: ["callDate"], message: "The call date cannot be in the past",
  });

export const agentSchema = z
  .object({
    ...baseUser,
    draftId: z.string().uuid(),
    panNumber: z.preprocess(blankToUndef, z.string().trim().toUpperCase().regex(PAN_RE, "Invalid PAN").optional()),
    aadhaarNumber: z.preprocess(blankToUndef, z.string().trim().refine(verhoeff, "Invalid Aadhaar number").optional()),
    associations: z.array(z.enum(ASSOCIATIONS)).min(1, "Choose at least one association"),
    companies: z.array(z.string().max(80)).max(40).default([]),
    achievements: z.array(z.string().max(80)).max(20).default([]),
    bio: z.preprocess(blankToUndef, f("bio").optional()),
    experience: z.preprocess(blankToUndef, f("experience").optional()),
    availableForWork: z.enum(["YES", "NO"]),
    workMode: z.preprocess(blankToUndef, z.enum(WORK_MODES as [string, ...string[]]).optional()),
    educationQualification: z.enum(QUALIFICATIONS as [string, ...string[]]),
    educationRollNo: f("education_roll_no"),
    // The whole bank block is optional. If an account number is given, the rules in the refine below apply.
    bankProofType: z.preprocess(blankToUndef, z.enum(BANK_PROOF_TYPES as [string, ...string[]]).optional()),
    accountType: z.preprocess(blankToUndef, z.enum(["SB", "Current"]).optional()),
    accountNumber: z.preprocess(blankToUndef, z.string().regex(/^\d{9,18}$/, "Account number must be 9-18 digits").optional()),
    ifsc: z.preprocess(blankToUndef, z.string().trim().toUpperCase().regex(IFSC_RE, "Invalid IFSC").optional()),
    bankName: z.preprocess(blankToUndef, z.string().trim().max(100).optional()),
    branchName: z.preprocess(blankToUndef, z.string().trim().max(100).optional()),
  })
  .refine(samePassword, { path: ["confirmPassword"], message: "Passwords do not match" })
  .refine((v) => v.availableForWork === "NO" || !!v.workMode, { path: ["workMode"], message: "Choose how you are available" })
  // Bank details are all-or-nothing: once any is given, the account number, type and IFSC are needed so payouts can work.
  .refine((v) => !(v.ifsc || v.bankName || v.branchName || v.bankProofType) || !!v.accountNumber, { path: ["accountNumber"], message: "Enter the account number, or clear the other bank details" })
  .refine((v) => !v.accountNumber || !!v.accountType, { path: ["accountType"], message: "Choose the account type" })
  .refine((v) => !v.accountNumber || !!v.ifsc, { path: ["ifsc"], message: "Enter the IFSC code" })
  .refine((v) => !v.accountNumber || !!v.bankProofType, { path: ["bankProofType"], message: "Choose the bank proof type" });
