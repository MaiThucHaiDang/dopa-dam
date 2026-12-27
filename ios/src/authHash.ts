// Reads what Supabase puts after the # of the password e-mail link.

export type AuthHash = { kind: "token"; accessToken: string } | { kind: "error"; description: string } | { kind: "none" };

export function parseAuthHash(hash: string): AuthHash {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const error = params.get("error_description") || params.get("error") || params.get("error_code");
  if (error) return { kind: "error", description: error };
  const accessToken = params.get("access_token");
  // A token is sent back in a header: anything else than the characters of a token is a broken link.
  return accessToken && /^[A-Za-z0-9._~+/=-]+$/.test(accessToken) ? { kind: "token", accessToken } : { kind: "none" };
}
