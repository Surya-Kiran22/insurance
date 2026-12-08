import { authenticator } from "otplib";

authenticator.options = { window: 1 }; // tolerate +/- 30s clock drift

export const newSecret = () => authenticator.generateSecret();
export const otpUri = (email: string, secret: string) => authenticator.keyuri(email, "Insurance Platform", secret);
export const checkCode = (code: string, secret: string) => /^\d{6}$/.test(code) && authenticator.check(code, secret);
