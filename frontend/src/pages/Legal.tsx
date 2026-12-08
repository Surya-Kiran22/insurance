const COMPANY = (import.meta.env.VITE_COMPANY_NAME as string | undefined) ?? "the Company";
const EMAIL = (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) ?? "the support email shown in the page footer";

export function Privacy() {
  return (
    <article className="card prose">
      <h1>Privacy policy</h1>
      <p className="alert wait">Template text. Have a qualified lawyer review and adapt it to {COMPANY} before going live (DPDP Act 2023, IRDAI, Aadhaar rules).</p>
      <h2>What we collect</h2>
      <p>Identity and contact details, address, and, for agents, PAN, Aadhaar, bank details, education and professional documents, photographs and signature.</p>
      <h2>Why</h2>
      <p>To verify your identity and eligibility, process your registration, contact you, and meet legal obligations. We do not sell your data.</p>
      <h2>How it is protected</h2>
      <p>PAN, Aadhaar and account numbers are stored encrypted. Documents are kept in private storage and are shown only to authorised staff, with every view logged. Access follows role-based rules and approved applications are visible only to people who hold a time-limited right.</p>
      <h2>Retention</h2>
      <p>We keep your records while your registration is active and as long as the law requires.</p>
      <h2>Your rights</h2>
      <p>You may ask for a copy of your data, correction, or deletion from your account page, or write to {EMAIL}. Where law requires us to keep a record, we will tell you why.</p>
      <h2>Grievances</h2>
      <p>Contact {EMAIL}. We aim to reply within 7 days.</p>
    </article>
  );
}

export function Terms() {
  return (
    <article className="card prose">
      <h1>Terms of use</h1>
      <p className="alert wait">Template text. Have a lawyer review it before going live.</p>
      <p>By registering you confirm the information you give is true and the documents are yours. Submitting false or another person's documents leads to rejection and may be reported. {COMPANY} may approve, reject or block applications at its discretion and according to its verification process. Registration is not an offer of appointment or an insurance contract.</p>
    </article>
  );
}
