import { useEffect, useRef, useState } from "react";
import type { State } from "./main";

// Only the server can confirm a payment. Pending checks never block the rest of the page.
export function usePaymentStatus(
  number: string,
  until: number,
  busy: boolean,
  update: (s: State) => void,
) {
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [expired, setExpired] = useState(false);
  const checkNow = useRef(() => {});
  useEffect(() => {
    setChecking(false);
    setProblem("");
    setStopped(false);
    setExpired(!!until && Date.now() >= until - 60000);
    if (!until || busy) return;
    const lifetime = new AbortController();
    let running = false,
      failures = 0,
      timer = 0;
    const expiry = until - 60000;
    const expiryTimer = window.setTimeout(
      () => setExpired(true),
      Math.max(0, expiry - Date.now()),
    );
    function schedule(ms: number) {
      clearTimeout(timer);
      if (!document.hidden && !lifetime.signal.aborted)
        timer = window.setTimeout(check, ms);
    }
    async function check() {
      if (lifetime.signal.aborted || document.hidden || running) return;
      clearTimeout(timer);
      running = true;
      setChecking(true);
      let finished = false;
      try {
        const signal = AbortSignal.any([
          lifetime.signal,
          AbortSignal.timeout(18000),
        ]);
        const response = await fetch("/api/sync", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ number }),
          signal,
        });
        if (!response.ok && ![401, 403, 404, 409].includes(response.status))
          throw Error();
        const result = await response.json();
        // Another window or a signed notification may have settled the order already.
        if (!response.ok || result.paid || result.closed) {
          const snapshot = await fetch("/api/state", {
            signal,
            cache: "no-store",
          });
          if (!snapshot.ok) throw Error();
          const state: State = await snapshot.json();
          if (lifetime.signal.aborted) return;
          const order = state.orders.find((o) => o.number === number);
          finished =
            !order?.mine || order.status !== "待支付" || !state.sandboxReady;
          update(state);
          if (!finished) throw Error();
        } else if (!result.pending) throw Error();
        failures = 0;
        setProblem("");
      } catch {
        if (lifetime.signal.aborted) return;
        failures++;
        setProblem("暂时无法确认支付结果，请勿重复付款。");
      } finally {
        running = false;
        if (!lifetime.signal.aborted) {
          setChecking(false);
          const remaining = until - Date.now();
          setStopped(remaining <= 0);
          if (!finished && remaining > 0) {
            const delay = failures
              ? Math.min(30000, 4000 * 2 ** Math.min(failures, 3))
              : remaining > 840000
                ? 4000
                : 10000;
            schedule(Math.min(delay, remaining));
          }
        }
      }
    }
    function resume() {
      clearTimeout(timer);
      if (!document.hidden) check();
    }
    checkNow.current = check;
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    schedule(3000);
    return () => {
      lifetime.abort();
      checkNow.current = () => {};
      clearTimeout(timer);
      clearTimeout(expiryTimer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [number, until, busy, update]);
  return {
    checking,
    problem,
    stopped,
    expired,
    check: () => checkNow.current(),
  };
}
