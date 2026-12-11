-- PAN, Aadhaar and the whole bank block are optional for agents.
-- (pan_enc, aadhaar_enc, account_enc and bank_proof_type were already nullable.)
alter table agent_registrations
  alter column account_type drop not null,
  alter column ifsc drop not null,
  alter column bank_name drop not null,
  alter column branch_name drop not null;
