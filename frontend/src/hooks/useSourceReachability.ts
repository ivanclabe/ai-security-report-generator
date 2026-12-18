import { useCallback, useEffect, useState } from "react";
import * as api from "../services/api";

const RECHECK_DOWN_MS = 10_000;
const RECHECK_UP_MS = 60_000;

/**
 * Whether the saved server can be reached right now (VPN up). null while unknown.
 * Keeps asking (often while there is no path), so the page notices by itself when the VPN comes back or drops.
 */
export function useSourceReachability(host: string | undefined) {
  const [state, setState] = useState<{ host: string; reachable: boolean; checks: number } | null>(null);
  const reachable = host && state?.host === host ? state.reachable : null;
  const checks = state?.checks ?? 0;

  const report = useCallback(
    (value: boolean) => host && setState((s) => ({ host, reachable: value, checks: (s?.checks ?? 0) + 1 })),
    [host],
  );

  useEffect(() => {
    if (!host) return;
    let cancelled = false;
    const check = () => {
      if (document.hidden) return; // resumed by visibilitychange
      api
        .getSourceReachability()
        .then((r) => !cancelled && report(r.reachable))
        .catch(() => {}); // only informative: the explicit test reports errors
    };
    const timer = window.setTimeout(check, reachable === null ? 0 : reachable ? RECHECK_UP_MS : RECHECK_DOWN_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [host, reachable, checks, report]);

  return { reachable, report };
}
