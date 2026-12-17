/**
 * The calculator sequence plays on the report page right after "Trim my bill", and only
 * then: the plan page leaves the report's code here, and the report page plays the
 * sequence when it finds its own code. A shared link never has it, so it opens straight
 * on the dashboard.
 */
export const SCAN_KEY = "bt-scan";

/**
 * The stored value is "<run id> <code>". The run id tells two Trims of the same workload
 * apart: Next keeps a visited page alive and restores it with its state, so the report
 * page must not mistake a new run for the one it already played.
 */
export const scanValue = (code: string) => `${Date.now().toString(36)} ${code}`;
export function readScan(): { run: string; code: string } | null {
  try {
    const raw = sessionStorage.getItem(SCAN_KEY);
    const at = raw?.indexOf(" ") ?? -1;
    return raw && at > 0 ? { run: raw.slice(0, at), code: raw.slice(at + 1) } : null;
  } catch {
    return null;
  }
}
/** Set when someone skips the sequence; it stays off for the rest of the tab session. */
export const SKIP_KEY = "bt-calc-skip";

/**
 * The sequence plays unless it was skipped this session. Under reduced motion it still
 * plays, with its flip swapped for a fade (globals.css, [data-motion="calm"]).
 */
export function wantsSequence(): boolean {
  try {
    if (document.documentElement.dataset.motion === "force") return true;
    return !sessionStorage.getItem(SKIP_KEY);
  } catch {
    return false;
  }
}
