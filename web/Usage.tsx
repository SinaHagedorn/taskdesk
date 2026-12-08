// Settings › Usage (⇧U): where the Claude capacity went, from the service's usage ledger (GET /api/usage).
// Shares per person (admins only), per kind (task turns, workflow runs, subagents, orchestrator, …), per category
// (coding, ops, …: a small model on OpenRouter sorts each task) and per model, the reasons the limits fill fast, and
// the tasks that cost most. Cost is the list price of the tokens (a price list the service fetches every 12 hours,
// server/prices.ts): for Claude accounts it measures how fast the limits fill, not money. "Actually paid" is the money:
// the calls paid per use (OpenRouter, an API key, a custom endpoint) plus the Claude accounts' monthly fees, spread over
// the days shown (server/fees.ts: prices from claude.com/pricing, plans from Anthropic or picked in Subscriptions).
import { useEffect, useState } from "react";
import { api, type UsagePlanList, type UsageShare, type UsageSummary, type UsageVendor } from "./api.ts";
import { SetGroup, SetTitle } from "./Settings.tsx";
import { Select } from "./ui.tsx";
import { personColor, personName } from "./team.ts";
import { isTyping } from "./typing.ts";

const money = (x: number) => (x >= 100 ? `$${Math.round(x).toLocaleString("en")}` : `$${x.toFixed(x >= 10 ? 0 : 2)}`);
const pct = (x: number) => `${Math.round(x * 100)} %`;
const kTok = (x: number) => `${Math.round(x / 1000)}k`;
const ago = (t: number) => {
  const h = (Date.now() - t) / 3_600_000;
  return h < 1 ? "less than an hour ago" : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};
const priceNote = (s: UsageSummary) => (s.prices.fetched ? `Prices from OpenRouter's model list, updated ${ago(s.prices.fetched)} (every 12 h).` : "Built-in Claude prices: the price list was not fetched yet.");

function Bars({ rows, color, tip }: { rows: UsageShare[]; color?: (id: string) => string | undefined; tip?: (r: UsageShare) => string }) {
  const max = Math.max(...rows.map((r) => r.cost), 0) || 1;
  return (
    <>
      {rows.map((r) => (
        <div key={r.id} className="mrow ubar-row" data-tip={tip ? tip(r) : `${r.calls.toLocaleString("en")} calls · ${money(r.cost)}`}>
          <span className="ubar-label">{r.label}</span>
          <span className="ubar-line">
            <span style={{ width: `${(r.cost / max) * 100}%`, background: color?.(r.id) }} />
          </span>
          <span className="ubar-val">
            {pct(r.share)} <span className="muted">· {money(r.cost)}</span>
          </span>
        </div>
      ))}
    </>
  );
}

/** The cost split the page shows (the parts add up to the total cost); the order is the one a reader expects. */
const COST_PARTS: { id: keyof UsageSummary["stats"]["parts"]; label: string }[] = [
  { id: "cacheRead", label: "Reading the prompt cache" },
  { id: "cacheWrite", label: "Writing the prompt cache" },
  { id: "output", label: "The answers" },
  { id: "input", label: "New input" },
];

/** `YYYY-MM` of a date (UTC, like the ledger's days) and the month `by` steps away from it. */
const monthOf = (d: Date) => d.toISOString().slice(0, 7);
const shiftMonth = (m: string, by: number) => monthOf(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1)));
const monthName = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

/** Every day of the month, the ones without use as empty columns, so months line up and compare by eye. */
function fillMonth(s: UsageSummary, month: string): UsageSummary["daily"] {
  const n = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const last = month === monthOf(new Date()) ? new Date().getUTCDate() : n;
  return Array.from({ length: last }, (_, i) => {
    const day = `${month}-${String(i + 1).padStart(2, "0")}`;
    return s.daily.find((d) => d.day === day) ?? { day, cost: 0, paid: 0, byPerson: {} };
  });
}

function Daily({ s, rows = s.daily, dense }: { s: UsageSummary; rows?: UsageSummary["daily"]; dense?: boolean }) {
  const max = Math.max(...rows.map((d) => d.cost), 0) || 1;
  const people = [...new Set(s.daily.flatMap((d) => Object.keys(d.byPerson)))];
  const changeDay = s.change ? new Date(s.change.at).toISOString().slice(0, 10) : null;
  return (
    <div className={`udaily ${dense ? "dense" : ""}`}>
      {rows.map((d) => (
        <div key={d.day} className={`udaily-col ${d.day === changeDay ? "change" : ""}`}>
          <span className="udaily-stack" style={{ height: `${(d.cost / max) * 100}%` }} data-tip={people.length > 1 ? undefined : `${d.day}: ${money(d.cost)} list price${d.paid ? `, ${money(d.paid)} paid` : ""}`}>
            {people.map((p) => {
              const c = d.byPerson[p] ?? 0;
              return (
                <span
                  key={p}
                  style={{ flex: c, background: people.length > 1 ? personColor(p) : undefined }}
                  data-tip={people.length > 1 ? `${d.day} · ${s.people.find((x) => x.id === p)?.label ?? p}: ${money(c)} · ${pct(d.cost ? c / d.cost : 0)} of the day (${money(d.cost)} list price${d.paid ? `, ${money(d.paid)} paid` : ""})` : undefined}
                />
              );
            })}
          </span>
          <span className="udaily-day">{dense && Number(d.day.slice(8)) % 5 !== 1 ? "" : d.day.slice(8)}</span>
        </div>
      ))}
    </div>
  );
}

/** The Claude accounts with their plan and its list price: what the subscriptions add to "actually paid" in the days
 *  shown. A plan comes from Anthropic where it says (`api`), else someone picks it here (`manual`, flagged as maybe out
 *  of date). The prices come from claude.com/pricing (server/fees.ts). */
const VENDOR_NAME: Record<UsageVendor, string> = { claude: "Anthropic", openai: "OpenAI", google: "Google" };

function Subscriptions({ s, onChange }: { s: UsageSummary; onChange: () => void }) {
  const total = s.fees.reduce((x, f) => x + (f.monthly ?? 0), 0);
  const used = [...new Set(s.fees.map((f) => f.vendor ?? "claude"))];
  const broken = used.filter((v) => s.plans[v]?.error);
  const unknown = s.fees.some((f) => (f.vendor ?? "claude") === "claude" && !f.plan && !s.plans.claude?.error);
  const notes = [
    ...broken.map((v) => `Plan prices can't be read from ${s.plans[v].source} right now (${s.plans[v].error}). ${VENDOR_NAME[v]} subscriptions don't count until an update fixes it.`),
    unknown
      ? s.feesEditable
        ? "Anthropic doesn't tell Taskdesk the plan of some Claude accounts. Pick it for each, so the page knows what you pay."
        : "Anthropic doesn't tell Taskdesk the plan of some Claude accounts. An admin can pick it here."
      : "",
    !broken.length && !unknown ? `${money(total)} a month in total.` : "",
  ].filter(Boolean);
  const read = used.map((v) => `${s.plans[v]?.source}${s.plans[v]?.fetched ? ` (read ${ago(s.plans[v].fetched!)})` : ""}`).join(", ");
  return (
    <SetGroup
      title="Subscriptions"
      tip={`Each subscription's plan at its list price (US prices from ${read}), spread over the ${s.days} days shown. Codex and Antigravity rows come from each person's own sign-in. Discounts, vouchers and credits are not included.`}
      note={`${notes.join(" ")} List prices: discounts and vouchers are not included.`}
    >
      {s.fees.map((f) => {
        const vendor = f.vendor ?? "claude";
        const plans = s.plans[vendor];
        return (
          <div key={f.id} className="mrow ubar-row">
            <span className="ubar-label">{f.label}</span>
            {f.source === "manual" && (
              <span className="uplan-warn" data-tip={`Set by hand${f.setBy ? ` by ${personName(f.setBy)}` : ""} on ${new Date(f.setAt ?? 0).toLocaleDateString()}. Anthropic doesn't say which plan this account has, so it may have changed since (an upgrade or downgrade).`}>
                set by hand · may have changed
              </span>
            )}
            <span className="mrow-fill" />
            {f.source === "api" ? (
              <span className="ubar-val" data-tip={`${VENDOR_NAME[vendor]} says it is on this plan.${f.monthly === null && !plans?.error ? ` Its price is not on ${plans?.source}.` : ""}`}>
                {f.planName ?? f.plan}
              </span>
            ) : vendor === "claude" && s.feesEditable && !plans?.error ? (
              <PlanPick id={f.id} plan={f.plan} plans={plans?.list ?? []} onSaved={onChange} />
            ) : (
              <span className="ubar-val">{f.planName ?? (f.plan || "unknown")}</span>
            )}
            <span className="ubar-val" data-tip={f.monthly === null ? "" : `${money(f.monthly)} a month; its part of the ${s.days} days`}>
              {f.monthly === null ? "–" : money(f.inPeriod)}
            </span>
          </div>
        );
      })}
    </SetGroup>
  );
}

function PlanPick({ id, plan, plans, onSaved }: { id: string; plan: string | null; plans: UsagePlanList["list"]; onSaved: () => void }) {
  const [err, setErr] = useState("");
  return (
    <Select
      className="uplan-select"
      value={plan ?? ""}
      ariaLabel="Plan"
      invalid={!!err}
      tip={err || "The plan this account is on"}
      onChange={(v) =>
        api
          .usagePlan(id, v || null)
          .then(() => (setErr(""), onSaved()))
          .catch((x: Error) => setErr(x.message))
      }
      options={[{ value: "", label: "Unknown" }, ...plans.map((p) => ({ value: p.id, label: `${p.name} · ${money(p.monthly)} a month`, short: p.name }))]}
    />
  );
}

const DAYS = [7, 14, 30];

export function UsagePage({ onOpenTask }: { onOpenTask?: (id: string) => void }) {
  const [days, setDays] = useState(7);
  // A calendar month (YYYY-MM) instead of the last N days; null = the last N days.
  const [month, setMonth] = useState<string | null>(null);
  const thisMonth = monthOf(new Date());
  const [s, setS] = useState<UsageSummary | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const costParts: UsageShare[] = s
    ? COST_PARTS.map((p) => {
        const cost = s.stats.parts[p.id];
        return { id: p.id, label: p.label, cost, share: s.total.cost ? cost / s.total.cost : 0, calls: 0 };
      })
    : [];
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api
        .usage(month ?? days)
        .then((r) => {
          if (!live) return;
          setS(r);
          setError("");
          // The classifier sorts new tasks in the background: look again shortly.
          if (r.classifying) timer = setTimeout(load, 5000);
        })
        .catch((e: Error) => live && setError(e.message));
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [days, month, reload]);
  // Keys on this page: D steps through 7 / 14 / 30 days, M the month view, ← / → the month before / after, T this month.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || isTyping(e)) return;
      const k = e.key.toLowerCase();
      if (k === "d") {
        // From the month view D goes back to the last N days; there it steps to the next span.
        if (!month) setDays((d) => DAYS[(DAYS.indexOf(d) + 1) % DAYS.length]);
        setMonth(null);
      }
      else if (k === "m") setMonth((m) => m ?? thisMonth);
      else if (k === "t" && month) setMonth(thisMonth);
      else if (e.key === "ArrowLeft" && month) setMonth(shiftMonth(month, -1));
      else if (e.key === "ArrowRight" && month && month < thisMonth) setMonth(shiftMonth(month, 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [month, thisMonth]);
  return (
    <>
      <SetTitle title="Usage">
        <span className="seg">
          {DAYS.map((d) => (
            <button key={d} className={!month && d === days ? "on" : ""} onClick={() => (setMonth(null), setDays(d))} data-tip={`The last ${d} days · D`}>
              {d} days
            </button>
          ))}
          <button className={month ? "on" : ""} onClick={() => setMonth(month ?? thisMonth)} data-tip="One calendar month · M">
            Month
          </button>
        </span>
      </SetTitle>
      {month && (
        <div className="umonth">
          <button className="icon-btn" aria-label="Previous month" data-tip="Previous month · ←" onClick={() => setMonth(shiftMonth(month, -1))}>
            ‹
          </button>
          <b>{monthName(month)}</b>
          <button className="icon-btn" aria-label="Next month" data-tip="Next month · →" disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))}>
            ›
          </button>
          {month !== thisMonth && (
            <button className="link-btn" onClick={() => setMonth(thisMonth)} data-tip="Back to this month · T">
              This month
            </button>
          )}
        </div>
      )}
      {error && <p className="muted">{error}</p>}
      {!s && !error && <p className="muted">Loading…</p>}
      {s && (
        <>
          <div className="usum">
            <div data-tip={`What all these tokens cost at list price. For Claude accounts it shows how fast the limits fill, not money. ${priceNote(s)}`}>
              <b>{money(s.total.cost)}</b>
              <span className="muted">list price · {s.scope === "all" ? "everyone" : "your tasks"}</span>
            </div>
            <div data-tip={`Money really spent in these ${s.days} days: the subscriptions (Claude accounts, and the ChatGPT and Google AI plans behind Codex and Antigravity: each plan's list price, spread over the days; discounts not included) ${money(s.total.subscriptions)} + calls paid per use (OpenRouter, an API key, a custom endpoint) ${money(s.total.perUse)}. Local models are free. ${priceNote(s)}`}>
              <b>{money(s.total.paid)}</b>
              <span className="muted">actually paid{s.fees.some((f) => s.plans[f.vendor ?? "claude"]?.error) ? " · plan prices unavailable" : s.fees.some((f) => !f.plan) ? " · some plans not set" : ""}</span>
            </div>
            {month && (
              <div>
                <b>{money(s.total.cost / Math.max(1, fillMonth(s, month).length))}</b>
                <span className="muted">a day on average</span>
              </div>
            )}
            <div>
              <b>{s.total.calls.toLocaleString("en")}</b>
              <span className="muted">model calls</span>
            </div>
            {s.change && s.change.afterHours >= 6 && (
              <div data-tip="Compaction at 400k, cache-stable workflow runs and the Opus/Sonnet router went live on 3 Dec.">
                <b>
                  {money(s.change.beforePerDay)} → {money(s.change.afterPerDay)}
                </b>
                <span className="muted">a day: before → since 3 Dec</span>
              </div>
            )}
          </div>
          <SetGroup title={month ? monthName(month) : "Per day"}>
            {month ? <Daily s={s} rows={fillMonth(s, month)} dense /> : <Daily s={s} />}
          </SetGroup>
          {s.scope === "all" && s.people.length > 1 && (
            <SetGroup title="Per person">
              <Bars rows={s.people} color={(id) => personColor(id)} />
            </SetGroup>
          )}
          {s.fees.length > 0 && <Subscriptions s={s} onChange={() => setReload((n) => n + 1)} />}
          {s.paid.length > 0 && (
            <SetGroup title="Paid per use" tip={`What the calls paid per use cost, per model. ${priceNote(s)}`}>
              <Bars rows={s.paid} />
            </SetGroup>
          )}
          <SetGroup title="Per kind" tip="Task turns: your tasks' own sessions. Workflow runs: scheduled runs. Orchestrator and router calls are recorded from 3 Dec on.">
            <Bars rows={s.kinds} />
          </SetGroup>
          <SetGroup title="Per category" note={s.classifying ? "Sorting new tasks…" : undefined} tip="A small model on OpenRouter sorts each task once.">
            <Bars rows={s.categories} />
          </SetGroup>
          <SetGroup title="Why the limits fill fast">
            <div className="mrow ubar-row">
              <span className="ubar-label">Opus and Fable</span>
              <span className="ubar-val">{pct(s.stats.opusShare)} of cost</span>
            </div>
            <div className="mrow ubar-row" data-tip="Every call sends the whole context again; above 400k a call costs 2–3× a 100k call.">
              <span className="ubar-label">Calls above 400k context</span>
              <span className="ubar-val">
                {pct(s.stats.over400kCalls)} of calls · {pct(s.stats.over400k)} of cost
              </span>
            </div>
            <div className="mrow ubar-row">
              <span className="ubar-label">Average context per call</span>
              <span className="ubar-val">{kTok(s.stats.avgContext)}</span>
            </div>
            <div className="mrow ubar-row" data-tip="Share of input tokens read from the prompt cache (cheap). The rest is written to the cache or sent new.">
              <span className="ubar-label">Cache hits</span>
              <span className="ubar-val">{pct(s.stats.cacheHit)}</span>
            </div>
            <Bars rows={s.stats.contexts.filter((c) => c.calls).map((c) => ({ id: c.label, label: `${c.label} · ${money(c.perCall)}/call`, cost: c.cost, share: s.total.cost ? c.cost / s.total.cost : 0, calls: c.calls }))} />
          </SetGroup>
          <SetGroup title="What the cost pays for" tip="The list price split by what a call paid for. A long session pays mostly for reading and writing its prompt cache, not for the answers.">
            <Bars rows={costParts} tip={(r) => `${money(r.cost)} of ${money(s.total.cost)}`} />
            <div className="mrow ubar-row" data-tip="Scheduled runs and long agents between 00:00 and 07:00: they fill the limits while nobody watches.">
              <span className="ubar-label">Night work (00:00–07:00)</span>
              <span className="ubar-val">{pct(s.stats.night)}</span>
            </div>
          </SetGroup>
          <SetGroup title="Top tasks">
            {s.top.map((t) => (
              <div key={t.id} className={`mrow utop ${onOpenTask && !t.id.includes(":") ? "link" : ""}`} onClick={() => onOpenTask && !t.id.includes(":") && onOpenTask(t.id)}>
                <div className="mrow-main">
                  {s.scope === "all" && t.person && <span className="udot" style={{ background: personColor(t.person) }} data-tip={s.people.find((p) => p.id === t.person)?.label} />}
                  <span className="mrow-name">{t.title}</span>
                  <span className="mrow-fill" />
                  <span className="badge">{s.categories.find((c) => c.id === t.category)?.label ?? t.category}</span>
                  <b className="utop-cost">{money(t.cost)}</b>
                </div>
                <div className="utop-why muted">
                  {t.why} · {t.calls.toLocaleString("en")} calls · {kTok(t.avgContext)} avg · {pct(t.cacheHit)} cache hits
                </div>
              </div>
            ))}
          </SetGroup>
        </>
      )}
    </>
  );
}
