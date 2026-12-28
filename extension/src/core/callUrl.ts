import { hostMatches } from "./domain";

/** Sites whose voice and video calls open on a page of their own. */
export const CALL_HOSTS = ["facebook.com", "messenger.com"];

/** The same pages as isCallUrl, for a rule limited to CALL_HOSTS. */
export const CALL_PAGE_REGEX = "^https?://[^/?#]+/(groupcall|videocall)([/?#].*)?$";

const CALL_PAGE = new RegExp(CALL_PAGE_REGEX);

/** A Messenger call: talking to someone is never entertainment, whatever the tag of the site. */
export function isCallUrl(urlText: string): boolean {
  let url: URL;
  try {
    url = new URL(urlText);
  } catch {
    return false;
  }
  return CALL_HOSTS.some((host) => hostMatches(url.hostname, host)) && CALL_PAGE.test(url.href);
}
