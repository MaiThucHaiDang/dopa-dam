// Checks public/app-config.json before it is published: the apps read it to find the sync server, so it must never
// carry a secret key and may only point at a Supabase project. The agent applies the same rules when it reads it.

const PROJECT_URL = /^https:\/\/[A-Za-z0-9-]+\.supabase\.co$/;

/** A secret API key, or a JWT of the service_role: either would let anyone read and change every account. */
export function looksSecret(key) {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"))?.role === "service_role";
  } catch {
    return false;
  }
}

/** The reason the file must not be published, or null when it is fine. */
export function appConfigProblem(text) {
  let config;
  try {
    config = JSON.parse(text);
  } catch {
    return "app-config.json is not valid JSON";
  }
  const { supabaseUrl: url, supabaseAnonKey: key } = config ?? {};
  if (typeof url !== "string" || typeof key !== "string") return "app-config.json needs the strings supabaseUrl and supabaseAnonKey";
  if (looksSecret(key)) {
    return "supabaseAnonKey looks like a SECRET key (sb_secret_… or service_role). Use the anon / publishable key, and revoke the secret one if it was committed";
  }
  if (url !== "" && !PROJECT_URL.test(url)) return "supabaseUrl must be empty or https://<project>.supabase.co (nothing after it)";
  return null;
}
