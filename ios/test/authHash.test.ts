import { describe, expect, it } from "vitest";
import { parseAuthHash } from "../src/authHash";

describe("parseAuthHash", () => {
  it("reads the token of a recovery link", () => {
    expect(parseAuthHash("#access_token=aa.bb-_.cc&expires_in=3600&type=recovery")).toEqual({ kind: "token", accessToken: "aa.bb-_.cc" });
  });

  it("reports an error link, even with a token in it", () => {
    const hash = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid";
    expect(parseAuthHash(hash)).toEqual({ kind: "error", description: "Email link is invalid" });
    expect(parseAuthHash("#access_token=abc&error=access_denied")).toEqual({ kind: "error", description: "access_denied" });
  });

  it("has nothing without a usable token", () => {
    for (const hash of ["", "#", "#type=recovery", "#access_token=", "#access_token=a%0Ab"]) {
      expect(parseAuthHash(hash), hash).toEqual({ kind: "none" });
    }
  });
});
