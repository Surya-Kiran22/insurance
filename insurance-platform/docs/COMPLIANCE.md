# Compliance flags (get legal advice before launch)

This is a list of questions, not legal advice.

- **DPDP Act 2023**: you are a data fiduciary. Needed: clear notice and consent (the forms store a consent record with version and IP), a grievance contact, breach notification process, retention/deletion policy, handling of access/erasure requests (the portal collects them; you must act within your policy). The Privacy and Terms pages are **templates**.
- **Aadhaar**: collecting and storing Aadhaar numbers or images is restricted. Private entities generally need a lawful basis, and masking/limits apply. Confirm whether you may store the full number; if not, collect only the last 4 digits or use a UIDAI-licensed verification service (the schema keeps `aadhaar_last4` separately for that).
- **IRDAI**: agent/POSP onboarding, licensing and KYC rules are set by IRDAI and insurers. This platform records applications; it does not replace the regulated process (exam/licence verification, PAN/Aadhaar verification via approved services).
- **Retention**: decide how long rejected applications and documents are kept; implement deletion accordingly.
- **Data location**: choose the Mumbai region for Supabase and Render (Singapore) where you can; check requirements for your sector.
- **Free-tier terms**: Vercel Hobby is non-commercial.
