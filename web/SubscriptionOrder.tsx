// Your subscriptions (server/fallback.ts): the person's ready subscriptions (Claude, ChatGPT through Codex, Google through
// Antigravity) in their order. Automatic picks among them, and when one runs out the next takes over: in this order, or
// the one with the most usage left (`fallback.by`). Pay-per-use providers and local models never do by themselves.
// One group for the Models page (shared server) and ⇧A (one computer).
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useState,
} from "react";
import { api, type Fallback, type ProviderStatus } from "./api.ts";
import { Logo } from "./Logo.tsx";
import { RowMenu } from "./RowMenu.tsx";
import { moveInOrder } from "./team.ts";
import { record } from "./undo.ts";

export const FALLBACK_INFO: Record<
  Fallback["by"],
  { label: string; tip: string }
> = {
  order: {
    label: "Your order",
    tip: "Automatic starts on the first subscription with room; at a limit the next one takes over · O",
  },
  room: {
    label: "Most room left",
    tip: "Automatic starts on the subscription with the most usage left; at a limit the one with the most left takes over · O",
  },
};

/** The ready subscriptions of `subs` (the server's order), Claude by its accounts. Pure. */
export function readySubscriptions(
  subs: string[],
  providers: Pick<ProviderStatus, "id" | "ready">[],
  claudeReady: boolean,
): string[] {
  return subs.filter(
    (id) =>
      (id === "claude" && claudeReady) ||
      !!providers.find((p) => p.id === id)?.ready,
  );
}

export type OrderHandle = { toggle: () => void };

export const SubscriptionOrder = forwardRef<
  OrderHandle,
  {
    providers: ProviderStatus[];
    claudeReady: boolean;
    rev?: unknown;
    /** ⇧A dialog: its own section label above the box, like its other sections. */ section?: boolean;
    onSaved: (message: string) => void;
    onError: (e: unknown) => void;
  }
>(function SubscriptionOrder(
  { providers, claudeReady, rev, section, onSaved, onError },
  ref,
) {
  const [subs, setSubs] = useState<string[]>([]);
  const [fb, setFb] = useState<Fallback>({ by: "order", order: [] });
  const load = useCallback(() => {
    api.providers().then(
      (r) => {
        if (r.subscriptions) setSubs(r.subscriptions);
        if (r.fallback) setFb(r.fallback);
      },
      () => {},
    );
  }, []);
  useEffect(load, [load, rev]);
  const ready = readySubscriptions(subs, providers, claudeReady);
  const save = (next: Fallback, what: string) => {
    const was = fb;
    const wasSubs = subs;
    setFb(next);
    if (next.order.length)
      setSubs((l) => [
        ...next.order.filter((id) => l.includes(id)),
        ...l.filter((id) => !next.order.includes(id)),
      ]);
    record(
      what,
      () => (
        setFb(was),
        setSubs(wasSubs),
        api.saveSettings({ fallback: was }).then(load)
      ),
    );
    api.saveSettings({ fallback: next }).then(
      () => (onSaved(`${what}.`), load()),
      (e) => (setFb(was), setSubs(wasSubs), onError(e)),
    );
  };
  const pick = (by: Fallback["by"]) =>
    by !== fb.by &&
    save(
      { ...fb, by },
      `Next subscription: ${FALLBACK_INFO[by].label.toLowerCase()}`,
    );
  const move = (id: string, delta: number) => {
    const ids = moveInOrder(ready, id, delta);
    if (ids.join() !== ready.join())
      save(
        { ...fb, order: [...ids, ...subs.filter((x) => !ids.includes(x))] },
        "Changed the order of your subscriptions",
      );
  };
  useImperativeHandle(ref, () => ({
    toggle: () =>
      ready.length > 1 && pick(fb.by === "order" ? "room" : "order"),
  }));
  if (ready.length < 2) return null;
  return (
    <>
      {section && <div className="acct-section">Your subscriptions</div>}
      <div className="mgroup">
        {!section && <div className="mgroup-head">Your subscriptions</div>}
        <div className="mrow">
          <div className="mrow-main mrow-mode">
            <span className="mrow-name muted">Next one</span>
            <span className="mrow-fill" />
            <span
              className="seg"
              role="radiogroup"
              aria-label="Which subscription goes next"
            >
              {(Object.keys(FALLBACK_INFO) as Fallback["by"][]).map((by) => (
                <button
                  key={by}
                  type="button"
                  role="radio"
                  aria-checked={fb.by === by}
                  className={fb.by === by ? "on" : ""}
                  data-tip={FALLBACK_INFO[by].tip}
                  onClick={() => pick(by)}
                >
                  {FALLBACK_INFO[by].label}
                </button>
              ))}
            </span>
          </div>
        </div>
        {ready.map((id, i) => {
          const p = providers.find((x) => x.id === id);
          const name = id === "claude" ? "Claude" : (p?.name ?? id);
          return (
            <div key={id} className="mrow">
              <div className="mrow-main">
                <span className="muted">{i + 1}</span>
                <Logo kind={p?.kind ?? "claude"} size={16} />
                <span className="mrow-name">{name}</span>
                <span className="mrow-fill" />
                <RowMenu
                  label={name}
                  items={[
                    {
                      label: "Move up",
                      icon: "↑",
                      disabled: i === 0,
                      run: () => move(id, -1),
                    },
                    {
                      label: "Move down",
                      icon: "↓",
                      disabled: i === ready.length - 1,
                      run: () => move(id, 1),
                    },
                  ]}
                />
              </div>
            </div>
          );
        })}
        <p className="mgroup-note">
          Automatic picks among these, and when one runs out the next takes
          over:{" "}
          {fb.by === "room"
            ? "the one with the most usage left (your order breaks ties)"
            : "the first one in this order with room"}
          . Pay-per-use providers and local models only run when you pick them.
        </p>
      </div>
    </>
  );
});
