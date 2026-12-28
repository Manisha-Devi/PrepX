import {normalizeAspirantEnv} from "./aspirantCompatibility.js";
import {brand} from "./brand.js";
// Optional transactional email adapter. No secrets or tokens are logged.
export function createAspirantMailer(env = process.env) {
  env=normalizeAspirantEnv(env);
  if (!env.ASPIRANT_MAIL_API_KEY || !env.ASPIRANT_MAIL_FROM || !env.ASPIRANT_APP_URL) return undefined;
  const base = new URL(env.ASPIRANT_APP_URL);
  if (base.protocol !== "https:") throw new Error("Aspirant app URL must use HTTPS");
  return async ({email,purpose,token}) => {
    const url = new URL(purpose === "verify" ? "/verify-email" : "/reset-password", base);
    url.hash = new URLSearchParams({token}).toString();
    const response = await fetch("https://api.resend.com/emails", {
      method:"POST", headers:{"Authorization":"Bearer "+env.ASPIRANT_MAIL_API_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({from:env.ASPIRANT_MAIL_FROM,to:[email],subject:purpose==="verify"?`Verify your ${brand.name} account`:`Reset your ${brand.name} password`,text:"Open this link within 30 minutes: "+url.href}),
      signal:AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error("Aspirant email delivery failed");
  };
}
