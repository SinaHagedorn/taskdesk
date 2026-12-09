// Bots (docs/bots.md, server/bots.ts): tasks with a job instead of an end. The UI, like Devin's Bots:
// - BotsSide: the sidebar's Bots section, folded by default (one short row per Bot: face, name, a dot when it needs you).
// - BotsBoard: All Bots, one card per Bot in the main pane (G B), with the templates when there is none yet. By company, and
//   inside a company as a tree of teams and subteams (bot.unit), each with its count, what needs you and its spend.
// - BotTiles: the stat tiles on top of a Bot's chat (outcome, shipped, budget, wake-ups).
// - HireBot.tsx (⇧N): Hire a Bot, from a blank Bot or a template. BotSettings (⇧G on a Bot): name, face, job, budget, level, end.
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { t as tr } from "./i18n.ts";
import { api, type BotStats, type Task } from "./api.ts";
import { quiet, record } from "./undo.ts";
import { I } from "./icons.tsx";
import { Avatar } from "./Team.tsx";
import { InfoTip, Select } from "./ui.tsx";
import { Page } from "./Page.tsx";
import { BotFace, BotFaceEdit, FacePicker, faceText } from "./BotFace.tsx";
import { whenText } from "./when.ts";
import { getMe, isMultiplayer, myId, personName } from "./team.ts";
import { JobButtons, pausedTip } from "./jobs.tsx";

export const LEVELS = ["Watch and tell", "Propose", "Merge on green", "Deploy"] as const;
export const LEVEL_HINT = [
  "Looks and reports. Everything it wants to do is a card for you.",
  "Opens PRs and drafts. You merge and send.",
  "Merges its own PRs when CI is green. Deploys stay yours.",
  "Merges and deploys by itself. Messages to people stay cards.",
];
export const WAKES = ["every 3 hours", "every morning at 9:00", "weekdays at 9:00", "3 times a day (8:00, 13:00, 18:00)", "Mondays at 9:00"];

/** A ready-made Bot. `wake`, `level` and `budget` are its usual setup: the new Bot suggests them in its first card
 *  (botdir.ts builderPrompt), so Hire a Bot asks nothing about them. `needs`: the connectors it works with (NEEDS). */
export type BotTemplate = { id: string; area: string; face: string; name: string; tagline: string; job: string; wake: string; budget: number; level: 0 | 1 | 2 | 3; needs?: NeedId[]; popular?: boolean };
/** What a template works with, and how Hire a Bot tells whether it is there: a connector whose name starts with one of
 *  `match` (google-work, sentry, …), or for GitHub also the GitHub sign-in of the setup checklist. */
export const NEEDS = {
  github: { label: "GitHub", match: ["github"] },
  sentry: { label: "Sentry", match: ["sentry"] },
  gmail: { label: "Gmail", match: ["google", "gmail", "ms-365", "microsoft", "outlook"] },
  crm: { label: "a CRM", match: ["hubspot", "pipedrive", "attio", "salesforce", "close"] },
  bank: { label: "a bank or Stripe", match: ["qonto", "stripe", "bank", "wise", "revolut"] },
} as const;
export type NeedId = keyof typeof NEEDS;
/** The ready-made Bots, grouped by `area` in Hire a Bot; `popular` ones also show first. */
export const TEMPLATES: BotTemplate[] = [
  // Engineering
  { id: "bugs", area: "Engineering", face: "g:bolt:red", name: "Production Bug Fixer", popular: true, needs: ["sentry", "github"], tagline: "New errors in production get a root cause and a fix PR", job: "Watch Sentry and the logs for new and rising errors. For each: find the root cause, open a fix PR with a test, and tell me at once when many users are hit.", wake: WAKES[0], budget: 0, level: 1 },
  { id: "release", area: "Engineering", face: "g:planet:blue", name: "Release Manager", popular: true, needs: ["github"], tagline: "The trunk stays green and every release ships with notes", job: "Keep the trunk green and ship: when CI fails, find the cause and open a fix PR; quarantine flaky tests with an issue; write release notes and keep the docs true to what shipped; check every deploy is healthy.", wake: WAKES[0], budget: 0, level: 2 },
  { id: "security", area: "Engineering", face: "g:owl:teal", name: "Security & Updates", needs: ["github"], tagline: "Dependencies fresh, security alerts closed, nothing leaked", job: "Keep us safe and up to date: group dependency updates into PRs and fix what breaks (only versions out for 3 days), close security alerts, catch leaked secrets and risky auth changes in new PRs, and watch expiring certificates. Anything serious: tell me at once.", wake: WAKES[1], budget: 0, level: 2 },
  { id: "qa", area: "Engineering", face: "g:flask:purple", name: "Daily App Tester", tagline: "Uses the app like a real user every morning and files what breaks", job: "Every morning, use the app like a real user: sign up, the main flows, payments, on staging or production. File clear issues with screenshots and steps for everything that breaks or feels wrong.", wake: WAKES[2], budget: 0, level: 0 },
  { id: "oss", area: "Engineering", face: "g:cap:blue", name: "Open-Source Maintainer", needs: ["github"], tagline: "Every issue and PR on the public repo answered within a day", job: "Run our public repo like a great full-time maintainer: every outside issue and PR answered within 24 h, the repo best in class (README, docs, community files, CI, releases), steady growth in stars and contributors, and nothing that breaks trust.", wake: WAKES[0], budget: 0, level: 1 },
  // Growth
  { id: "growth", area: "Growth", face: "g:bulb:yellow", name: "Growth Hacker", popular: true, tagline: "Finds the channels that bring users, tests them, doubles down", job: "Find the channels that bring us users: run small, cheap experiments every week (directories, communities, launch sites, partnerships, SEO pages), measure what each brought, and double down on what works. A short weekly note with results and the next tests.", wake: WAKES[4], budget: 50, level: 1 },
  { id: "outbound", area: "Growth", face: "g:bell:orange", name: "Outbound Sales Manager", needs: ["gmail", "crm"], tagline: "Finds the right customers and books meetings with them", job: "Run our outbound: find the right customers, keep the sending healthy (domains, mailboxes, warm-up), write and test sequences, follow up on time, keep the CRM true, and book meetings. Nothing that hurts our domains or our name.", wake: WAKES[3], budget: 150, level: 1 },
  { id: "seo", area: "Growth", face: "g:note:orange", name: "SEO & AI Search Writer", tagline: "One useful page a week, so people and AI assistants find us", job: "Make us easy to find for people and AI assistants: research the questions people ask, write one useful article or page a week as a PR, fix technical SEO, and report rankings and AI-search mentions once a month.", wake: WAKES[4], budget: 0, level: 1 },
  { id: "social", area: "Growth", face: "g:smile:pink", name: "Social Media & Launches", tagline: "Posts for what we ship, replies to mentions, launch kits", job: "Keep our voice out there: draft posts for what we shipped, find mentions and questions about us or our space and draft replies, and prepare launch posts and listings for every release.", wake: WAKES[2], budget: 0, level: 0 },
  { id: "competitors", area: "Growth", face: "g:atom:purple", name: "Competitor Watch", tagline: "A weekly note on what competitors changed and what it means", job: "Watch our competitors: pricing, features, launches, hiring and reviews. A short weekly note on what changed and what it means for us; at once when something big happens.", wake: WAKES[4], budget: 0, level: 0 },
  // Customers
  { id: "inbound", area: "Customers", face: "g:coffee:teal", name: "Inbound Manager", popular: true, needs: ["gmail"], tagline: "Every support mail, lead and request answered fast", job: "Answer everything that comes in, fast and well: support mails, contact forms and new leads. Triage, draft replies for my OK (send the clear ones when allowed), put leads into the CRM, turn repeated questions into help docs, and file real bugs as issues.", wake: WAKES[3], budget: 0, level: 0 },
  { id: "health", area: "Customers", face: "g:heart:green", name: "Product Health", tagline: "Usage, signups and churn signals in one weekly page, with next steps", job: "Know how the product is doing: one page every Monday with signups, activation, usage, revenue and churn against last week; find accounts that struggle or may leave, and propose a concrete next step for each (fix, mail, call).", wake: WAKES[4], budget: 0, level: 0 },
  { id: "feedback", area: "Customers", face: "g:checklist:blue", name: "Customer Feedback Analyst", tagline: "What customers say, grouped into a ranked list of problems", job: "Turn what customers say into product decisions: read calls, tickets, issues and mails, group them into themes with counts and quotes, and keep a ranked list of the top problems with an issue for each clear one.", wake: WAKES[4], budget: 0, level: 1 },
  // Finance
  { id: "credits", area: "Finance", face: "g:gift:green", name: "Startup Credits Hunter", popular: true, needs: ["gmail"], tagline: "Finds and applies for free cloud, AI and SaaS credits", job: "Get us every startup credit and perk we qualify for: cloud, AI models, SaaS tools and accelerator deals. Find the programs, prepare and send the applications for my OK, track their status, and warn before credits expire.", wake: WAKES[4], budget: 0, level: 1 },
  { id: "bookkeeper", area: "Finance", face: "g:book:orange", name: "Bookkeeper", needs: ["bank", "gmail"], tagline: "Every transaction has its receipt; month-end ready for the accountant", job: "Keep the books clean: match receipts and invoices to bank transactions, chase the missing ones in the mail, set the categories, and prepare the month-end close for the accountant.", wake: WAKES[2], budget: 0, level: 0 },
  { id: "spend", area: "Finance", face: "g:brush:red", name: "Cost Cutter", needs: ["bank"], tagline: "Finds unused tools, seats and price rises, and what to cancel", job: "Keep costs down: track SaaS subscriptions and cloud bills, flag price rises, unused seats and tools nobody uses, and propose what to cancel or downgrade with the saving for each.", wake: WAKES[4], budget: 0, level: 0 },
];
export const AREAS = [...new Set(TEMPLATES.map((t) => t.area))];

const money = (n: number) => `$${n < 10 && n % 1 ? n.toFixed(2) : Math.round(n)}`;
const pct = (b: BotStats) => (b.budget > 0 ? Math.min(100, Math.round((b.spent / b.budget) * 100)) : 0);
const ago = (ms: number, now: number) => {
  const m = Math.round((now - ms) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const statusLine = (b: BotStats) => (b.stuck ? `Stuck: ${b.stuck.why}` : b.bot.metric?.text ?? (b.working ? "Working…" : "No status yet"));

/** The budget bar: grey, amber at 80 %, red when used up. */
function Bar({ b, big = false }: { b: BotStats; big?: boolean }) {
  if (b.budget <= 0) return null;
  return (
    <span className={`bot-bar ${b.budgetState} ${big ? "big" : ""}`} title={`${money(b.spent)} of ${money(b.budget)} company spend this month`}>
      <i style={{ width: `${pct(b)}%` }} />
    </span>
  );
}

/** The org tree of a list of Bots: the ones without a team first, then the teams A-Z, each with its subteams. */
export type UnitNode = { name: string; path: string; bots: BotStats[]; kids: UnitNode[] };
export function unitTree(bots: BotStats[]): { loose: BotStats[]; teams: UnitNode[] } {
  const root: UnitNode = { name: "", path: "", bots: [], kids: [] };
  for (const b of bots) {
    let node = root;
    for (const part of unitParts(b.bot.unit)) {
      const path = node.path ? `${node.path} / ${part}` : part;
      let kid = node.kids.find((k) => k.path.toLowerCase() === path.toLowerCase());
      if (!kid) node.kids.push((kid = { name: part, path, bots: [], kids: [] }));
      node = kid;
    }
    node.bots.push(b);
  }
  const sort = (n: UnitNode) => (n.kids.sort((a, b) => a.name.localeCompare(b.name)), n.kids.forEach(sort));
  sort(root);
  return { loose: root.bots, teams: root.kids };
}
const unitParts = (u?: string) => (u ?? "").split("/").map((x) => x.trim()).filter(Boolean);
/** Every Bot in a team and its subteams. */
const allIn = (n: UnitNode): BotStats[] => [...n.bots, ...n.kids.flatMap(allIn)];

/** The sidebar's rows of one group: the Bots without a team, then each team's under a small heading (subteams indented). */
function sideRows(bots: BotStats[]): { head?: { name: string; depth: number; path: string }; bot?: BotStats }[] {
  const { loose, teams } = unitTree(bots);
  const out: { head?: { name: string; depth: number; path: string }; bot?: BotStats }[] = loose.map((bot) => ({ bot }));
  const walk = (n: UnitNode, depth: number) => {
    out.push({ head: { name: n.name, depth, path: n.path } }, ...n.bots.map((bot) => ({ bot })));
    n.kids.forEach((k) => walk(k, depth + 1));
  };
  teams.forEach((t) => walk(t, 0));
  return out;
}

/** The sidebar's Bots by company (none when no Bot has one): the assistant in "Personal", companies A-Z, then "Other". */
function sideGroups(bots: BotStats[]): { name: string; bots: BotStats[] }[] {
  const plain = bots.filter((b) => !b.channel);
  const companies = companiesOf(plain);
  if (!companies.length && !plain.some((b) => isPersonal(b.bot.company))) return [{ name: "", bots }];
  return [
    { name: "Personal", bots: [...bots.filter((b) => !!b.channel), ...plain.filter((b) => isPersonal(b.bot.company))] },
    ...companies.map((c) => ({ name: c, bots: plain.filter((b) => b.bot.company?.trim() === c) })),
    { name: "Other", bots: plain.filter((b) => !b.bot.company?.trim()) },
  ].filter((g) => g.bots.length);
}

/** Which company groups are folded, remembered on this device (`prefix` + group name; the sidebar and All Bots each keep their own). */
function useGroupFold(prefix: string): [(name: string) => boolean, (name: string) => void] {
  const [shut, setShut] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(prefix)) out[k.slice(prefix.length)] = localStorage.getItem(k) === "1";
      }
    } catch {
      /* private mode */
    }
    return out;
  });
  const toggle = (name: string) => {
    const next = !shut[name];
    setShut({ ...shut, [name]: next });
    try {
      if (next) localStorage.setItem(prefix + name, "1");
      else localStorage.removeItem(prefix + name);
    } catch {
      /* private mode: this session only */
    }
  };
  return [(name) => !!shut[name], toggle];
}

/** The sidebar section: "Bots" (opens All Bots), + (Hire), then one compact row per Bot. */
export function BotsSide({ bots: all, selected, board, onBoard, onOpen, onHire, needMe }: { bots: BotStats[]; selected: string | null; board: boolean; onBoard: () => void; onOpen: (id: string) => void; onHire: () => void; needMe: (b: BotStats) => boolean }) {
  // A short list: face and name only, to open a Bot. What a Bot needs is in Needs you; the details are on All Bots.
  const bots = all;
  const needing = bots.filter(needMe).length;
  // Folded by default, remembered on this device.
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem("bots:open") === "1";
    } catch {
      return false;
    }
  });
  const [groupShut, toggleGroup] = useGroupFold("bots:sfold:");
  const fold = () => {
    setOpen(!open);
    try {
      localStorage.setItem("bots:open", open ? "0" : "1");
    } catch {
      /* private mode: this session only */
    }
  };
  return (
    <div className={`bots-side${open ? "" : " folded"}`} data-testid="bots-side">
      <div className={`side-item bots-head ${board ? "sel" : ""}`}>
        <button type="button" className="bots-head-btn" onClick={onBoard} data-tip="All Bots · G B">
          <I.orchestrator />
          <span>{tr("Bots")}</span>
          {needing > 0 ? <span className="count strong" title="Bots that need you">{needing}</span> : bots.length > 0 && <span className="count">{bots.length}</span>}
        </button>
        <button type="button" className="bots-fold" onClick={fold} aria-expanded={open} aria-label={open ? "Fold Bots" : "Show the Bots"} data-tip={open ? "Fold" : "Show the Bots"}>
          <span className={`chev${open ? " down" : ""}`}>
            <I.chevron />
          </span>
        </button>
        <button type="button" className="bots-hire" onClick={onHire} data-tip="Hire a Bot · ⇧N" aria-label="Hire a Bot">
          <I.plus />
        </button>
      </div>
      {open &&
        sideGroups(bots).map((g) => (
          <Fragment key={g.name || "all"}>
            {g.name && (
              <button type="button" className="bots-side-group" onClick={() => toggleGroup(g.name)} aria-expanded={!groupShut(g.name)}>
                <span className={`chev${groupShut(g.name) ? "" : " down"}`}>
                  <I.chevron />
                </span>
                {g.name}
              </button>
            )}
            {!(g.name && groupShut(g.name)) && sideRows(g.bots).map(({ head, bot: b }) =>
              head ? (
                <span key={`u:${head.path}`} className="bots-side-unit" style={{ paddingLeft: 34 + head.depth * 10 }} title={head.path.split(" / ").join(" › ")}>
                  {head.name}
                </span>
              ) : (
                <button type="button" key={b!.id} className={`bot-row slim ${b!.id === selected && !board ? "sel" : ""}`} onClick={() => onOpen(b!.id)}>
                  <span className="bot-face"><BotFace face={b!.bot.face} /></span>
                  <span className="bot-row-name">{b!.bot.name}</span>
                  {(b!.stuck || needMe(b!)) && <span className={`bot-dot${b!.stuck ? " bad" : ""}`} title={b!.stuck ? `Stuck: ${b!.stuck.why}` : "Needs you"} />}
                </button>
              ),
            )}
          </Fragment>
        ))}
    </div>
  );
}

/** The personal assistant on All Bots: a row like every Bot's. A click opens its chat (it is a Bot whose chat is
 *  also in WhatsApp); the gear opens WhatsApp's settings (⇧H). */
function AssistantCard({ b, now, onOpen, onSettings }: { b: BotStats; now: number; onOpen: () => void; onSettings: () => void }) {
  const wa = b.wa;
  return (
    <BotLine
      b={b}
      sub={`In WhatsApp · ${wa?.linked ? (wa.state === "connected" ? "connected" : wa.state) : "not linked"}`}
      pill={b.stuck ? <span className="bot-pill bad">Not linked</span> : b.working ? <span className="bot-pill live">Working</span> : null}
      when={wa?.lastAt ? `last message ${ago(wa.lastAt, now)}` : "no messages yet"}
      money={<span title="Claude use this week">{money(b.aiCost)} this week</span>}
      gear="WhatsApp settings · ⇧H"
      onOpen={onOpen}
      onSettings={onSettings}
    />
  );
}

/** One row of All Bots (shadcn-like list): face, name and level, its status line, a pill, spend, gear. */
function BotLine({ b, sub, pill, when, money: spend, gear, onOpen, onSettings }: { b: BotStats; sub: string; pill: ReactNode; when: string; money: ReactNode; gear: string; onOpen: () => void; onSettings: () => void }) {
  return (
    <div role="button" tabIndex={0} className={`bot-line${b.needsYou ? " needs" : ""}`} onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && onOpen()}>
      <span className="bot-face" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <BotFaceEdit face={b.bot.face} onPick={(f) => void api.setBot(b.id, { face: f }).catch(() => {})} />
      </span>
      <span className="bot-line-name">
        <b>{b.bot.name}</b>
        <span className="bot-sub">{sub}</span>
      </span>
      <span className={`bot-line-metric${b.stuck ? " bad" : ""}`} title={statusLine(b)}>{statusLine(b)}</span>
      <span className="bot-line-pill">{pill}</span>
      <span className="bot-line-num">
        <span>{spend}</span>
        <span className="bot-sub">{when}</span>
        <Bar b={b} />
      </span>
      <button
        type="button"
        className="link-btn bot-gear"
        aria-label={gear}
        data-tip={gear}
        onClick={(e) => {
          e.stopPropagation();
          onSettings();
        }}
      >
        <I.gear />
      </button>
    </div>
  );
}

/** All Bots: one card per Bot; with none yet, the templates to start from. */
export function BotsBoard({ bots: all, now, onOpen, onHire, onSettings, onAssistant }: { bots: BotStats[]; now: number; onOpen: (id: string) => void; onHire: (t?: BotTemplate) => void; onSettings: (id: string) => void; onAssistant: () => void }) {
  const bots = all.filter((b) => !b.channel);
  const pa = all.find((b) => b.channel === "whatsapp");
  const spent = bots.reduce((n, b) => n + b.spent, 0);
  const budget = bots.reduce((n, b) => n + b.budget, 0);
  const shipped = bots.reduce((n, b) => n + b.shipped, 0);
  const card = (b: BotStats) => (
    <BotLine
      key={b.id}
      b={b}
      sub={`${LEVELS[b.bot.level]} · ${b.working ? "working now" : b.nextWake ? `wakes ${whenText(b.nextWake, now)}` : "no wake-ups"}`}
      pill={b.stuck ? <span className="bot-pill bad">Stuck</span> : b.needsYou ? <span className="bot-pill">Needs you</span> : b.working ? <span className="bot-pill live">Working</span> : null}
      when={`${b.shipped} PR${b.shipped === 1 ? "" : "s"} · ${b.lastWake ? `last ${ago(b.lastWake, now)}` : "not awake yet"}`}
      money={<span title={`Claude use this week: ${money(b.aiCost)}`}>{b.budget > 0 ? `${money(b.spent)} / ${money(b.budget)}` : b.spent > 0 ? `${money(b.spent)} this month` : "no budget"}</span>}
      gear={`Settings of ${b.bot.name}`}
      onOpen={() => onOpen(b.id)}
      onSettings={() => onSettings(b.id)}
    />
  );
  const [groupShut, toggleGroup] = useGroupFold("bots:gfold:");
  // Grouped by company (bot.company) when any Bot has one: companies A-Z, then the rest; the assistant in "Personal".
  const companies = companiesOf(bots);
  const personal = bots.filter((b) => isPersonal(b.bot.company));
  const groups: { name: string; bots: BotStats[]; pa?: BotStats }[] = companies.length || personal.length
    ? [
        ...(pa || personal.length ? [{ name: "Personal", bots: personal, pa }] : []),
        ...companies.map((c) => ({ name: c, bots: bots.filter((b) => b.bot.company?.trim() === c) })),
        ...(bots.some((b) => !b.bot.company?.trim()) ? [{ name: "Other", bots: bots.filter((b) => !b.bot.company?.trim()) }] : []),
      ]
    : [{ name: "", bots, pa }];
  return (
    <section className="bots-board" data-testid="bots-board">
      <header className="bots-board-head">
        <h1>Bots</h1>
        {bots.length > 0 && (
          <span className="bots-sum">
            {money(spent)}{budget > 0 ? ` of ${money(budget)}` : ""} spent this month · {shipped} PR{shipped === 1 ? "" : "s"} shipped
          </span>
        )}
        <button type="button" className="btn primary" onClick={() => onHire()} data-tip="Hire a Bot · ⇧N">
          <I.plus /> Hire a Bot <kbd>⇧N</kbd>
        </button>
      </header>
      {bots.length === 0 ? (
        <>
          {pa && <div className="bots-list"><AssistantCard b={pa} now={now} onOpen={() => onOpen(pa.id)} onSettings={onAssistant} /></div>}
          <p className="bots-intro">
            A teammate with a standing job. Popular ones to start with:
            <InfoTip>
              A Bot is a teammate with a job, not a task with an end. It wakes up on its own, does the work, keeps its own notes, and asks you only
              when it must. Each one has a level of trust and, when its job costs money, a monthly budget for company spend.
            </InfoTip>
          </p>
          <div className="bots-grid">
            {TEMPLATES.filter((t) => t.popular).map((t) => (
              <button type="button" key={t.id} className="bot-card tpl" onClick={() => onHire(t)}>
                <span className="bot-card-top">
                  <span className="bot-face big"><BotFace face={t.face} /></span>
                  <span className="bot-card-title">
                    <b>{t.name}</b>
                    <span className="bot-sub">{LEVELS[t.level]} · {t.wake}{t.budget ? ` · $${t.budget}/month` : ""}</span>
                  </span>
                </span>
                <span className="bot-job">{t.tagline}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn sm" onClick={() => onHire()} data-tip="Hire a Bot · ⇧N">All templates, or describe your own</button>
        </>
      ) : (
        <>
          {groups.map((g) => (
            <div key={g.name} className="bots-group">
              {groups.length > 1 && (
                <h2 className="bots-group-head">
                  <button type="button" onClick={() => toggleGroup(g.name)} aria-expanded={!groupShut(g.name)}>
                    <span className={`chev${groupShut(g.name) ? "" : " down"}`}>
                      <I.chevron />
                    </span>
                    {g.name} <span>{g.bots.length + (g.pa ? 1 : 0)}</span>
                  </button>
                </h2>
              )}
              {!(groups.length > 1 && groupShut(g.name)) && <Org group={g.name} bots={g.bots} card={card} lead={g.pa && <AssistantCard b={g.pa} now={now} onOpen={() => onOpen(g.pa!.id)} onSettings={onAssistant} />} />}
            </div>
          ))}
        </>
      )}
    </section>
  );
}

/** The Bots of one company on All Bots: the ones without a team in one list, then a block per team (subteams inside,
 *  indented), each with its heading: name, Bots, what needs you or is stuck, spend this month. A click on the heading
 *  folds the team (remembered on this device). */
function Org({ group, bots, card, lead }: { group: string; bots: BotStats[]; card: (b: BotStats) => ReactNode; lead?: ReactNode }) {
  const { loose, teams } = unitTree(bots);
  const key = (path: string) => `bots:fold:${group}:${path.toLowerCase()}`;
  const [folded, setFolded] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(`bots:fold:${group}:`)) out[k] = localStorage.getItem(k) === "1";
      }
    } catch {
      /* private mode */
    }
    return out;
  });
  const fold = (path: string) => {
    const k = key(path);
    const next = !folded[k];
    setFolded({ ...folded, [k]: next });
    try {
      if (next) localStorage.setItem(k, "1");
      else localStorage.removeItem(k);
    } catch {
      /* private mode: this session only */
    }
  };
  const team = (n: UnitNode, depth: number): ReactNode => {
    const all = allIn(n);
    const needs = all.filter((b) => b.needsYou).length;
    const stuck = all.filter((b) => b.stuck).length;
    const spent = all.reduce((x, b) => x + b.spent, 0);
    const budget = all.reduce((x, b) => x + b.budget, 0);
    const shut = !!folded[key(n.path)];
    return (
      <div key={n.path} className={`bots-unit${depth ? " sub" : ""}`}>
        <button type="button" className="bots-unit-head" onClick={() => fold(n.path)} aria-expanded={!shut} title={n.path.split(" / ").join(" › ")}>
          <span className={`chev${shut ? "" : " down"}`}>
            <I.chevron />
          </span>
          <b>{n.name}</b>
          <span className="bots-unit-n">
            {all.length} Bot{all.length === 1 ? "" : "s"}
            {n.kids.length > 0 && ` · ${n.kids.length} subteam${n.kids.length === 1 ? "" : "s"}`}
          </span>
          {stuck > 0 && <span className="bot-pill bad">{stuck} stuck</span>}
          {needs > 0 && <span className="bot-pill">{needs} need{needs === 1 ? "s" : ""} you</span>}
          <span className="bots-unit-money">{budget > 0 ? `${money(spent)} / ${money(budget)}` : spent > 0 ? `${money(spent)} this month` : ""}</span>
        </button>
        {!shut && (
          <>
            {n.bots.length > 0 && <div className="bots-list">{n.bots.map(card)}</div>}
            {n.kids.map((k) => team(k, depth + 1))}
          </>
        )}
      </div>
    );
  };
  return (
    <>
      {(lead || loose.length > 0) && (
        <div className="bots-list">
          {lead}
          {loose.map(card)}
        </div>
      )}
      {teams.map((t) => team(t, 0))}
    </>
  );
}

/** The stat tiles on top of a Bot's chat. */
export function BotTiles({ b, now, onSettings }: { b: BotStats; now: number; onSettings: () => void }) {
  const tile = (k: string, v: ReactNode, sub: ReactNode, extra?: ReactNode) => (
    <div className="bot-tile">
      <span className="bot-tile-k">{k}</span>
      <span className="bot-tile-v">{v}</span>
      <span className="bot-tile-s">{sub}</span>
      {extra}
    </div>
  );
  const wa = b.wa;
  if (b.channel === "whatsapp" && wa) {
    // Older servers send no `via`: the chat was WhatsApp only then.
    const via = wa.via ?? (wa.linked ? ["WhatsApp"] : []);
    const next = wa.routines.filter((r) => r.nextRunAt).sort((x, y) => x.nextRunAt! - y.nextRunAt!)[0];
    return (
      <div className="bot-tiles" data-testid="bot-tiles">
        {tile(
          via.length ? via.join(" · ") : "Messenger",
          <span className={b.stuck ? "bad" : ""}>{!wa.linked ? "Not linked" : via.includes("WhatsApp") && wa.state !== "connected" ? wa.state : "Connected"}</span>,
          `${wa.number && via.includes("WhatsApp") ? `${wa.number} · ` : ""}this chat is also in ${via.length ? via.join(" and ") : "your messenger"}`,
        )}
        {tile("Messages · this week", `${wa.fromYou + wa.fromAssistant}`, `${wa.fromYou} from you · ${wa.fromAssistant} from it${wa.lastAt ? ` · last ${ago(wa.lastAt, now)}` : ""}`)}
        {tile("Routines", `${wa.routines.length}`, next ? `next: ${next.what.slice(0, 40)} ${whenText(next.nextRunAt!, now)}` : "none scheduled")}
        {tile("Claude use · this week", money(b.aiCost), "information only")}
        <button type="button" className="link-btn bot-tiles-gear" onClick={onSettings} aria-label="Messenger settings" data-tip={via.includes("WhatsApp") || !via.length ? "WhatsApp settings · ⇧H" : `${via[0]} settings`}>
          <I.gear />
        </button>
      </div>
    );
  }
  return (
    <div className="bot-tiles" data-testid="bot-tiles">
      {tile("Outcome", <span className={b.stuck ? "bad" : ""}>{statusLine(b)}</span>, b.bot.metric ? `updated ${ago(b.bot.metric.at, now)}` : "the Bot sets this line after each wake-up")}
      {tile("Shipped · 7 days", `${b.shipped} PR${b.shipped === 1 ? "" : "s"}`, `a Bot since ${new Date(b.bot.since).toLocaleDateString()}`)}
      {tile(
        "Spend · this month",
        <>
          {money(b.spent)} <small>{b.budget > 0 ? `/ ${money(b.budget)} a month` : "· no budget: every payment is a card"}</small>
        </>,
        <>
          {b.budgetState === "over" ? "used up: payments are cards first" : b.budgetState === "near" ? "80 % used" : "domains, mailboxes, tools"} · Claude use {money(b.aiCost)} this week
        </>,
        <Bar b={b} big />,
      )}
      {tile(
        "Wake-ups",
        b.working ? "Working now" : b.nextWake ? `next ${whenText(b.nextWake, now)}` : "none planned",
        <>
          {b.tally?.checks ? `${b.tally.checks} checks · ${b.tally.runs} runs · ${b.tally.quiet} quiet · ` : b.lastWake ? `last ${ago(b.lastWake, now)} · ` : ""}level {b.bot.level} {LEVELS[b.bot.level]}
        </>,
      )}
      <button type="button" className="link-btn bot-tiles-gear" onClick={onSettings} data-tip="Bot settings · ⇧G" aria-label="Bot settings">
        <I.gear />
      </button>
    </div>
  );
}

/** Esc closes a Bot dialog (the app's own keys stay off while it is open). */
function useEsc(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
}

/** Multiplayer: whose Bot it is. Picking someone on its team offers it to them on Save; it is theirs once they take
 *  it over (server/handover.ts): it then runs as their user with their accounts and logins, its cards, approvals and
 *  to-dos go to them, and the old owner leaves it. */
function Owner({ was, owner, setOwner, team }: { was: string; owner: string; setOwner: (o: string) => void; team: string[] }) {
  const people = (getMe().people ?? []).filter((p) => p.id === was || team.includes(p.id));
  return (
    <div className="bot-team">
      <span className="bot-team-label">Owner</span>
      <div className="bot-levels" role="radiogroup" aria-label="Owner">
        {people.map((p) => (
          <button type="button" key={p.id} role="radio" aria-checked={owner === p.id} className={owner === p.id ? "on" : ""} onClick={() => setOwner(p.id)}>
            {p.name}
          </button>
        ))}
      </div>
      <span className="bot-hint">
        {owner !== was
          ? `Save offers it to ${personName(owner)}. Once ${personName(owner)} takes it over, it runs as ${personName(owner)} with their accounts and logins, its cards, approvals and to-dos go to them, and you leave it. Files in your home stay there.`
          : people.length > 1
            ? "To hand it over, pick someone on its team."
            : "To hand it over, put the person on its team first."}
      </span>
    </div>
  );
}

/** The person a Bot was offered to: take it over, or say no. */
function TakeOver({ task, flash, onClose }: { task: Task; flash: (m: string) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (no: boolean) => {
    setBusy(true);
    try {
      await api.takeBot(task.id, no);
      flash(no ? `Said no: it stays with ${personName(task.owner)}.` : `${faceText(task.bot!.face)} ${task.bot!.name} is yours now.`.trim());
      onClose();
    } catch (e) {
      flash((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="bot-team">
      <span className="bot-team-label">{personName(task.owner)} hands this Bot over to you</span>
      <span className="bot-hint">It then runs as you, with your accounts and logins; its cards, approvals and to-dos come to you, and {personName(task.owner)} leaves it. The open tasks it started for {personName(task.owner)} come along. Its routines pause: resume them after a look.</span>
      <div className="bot-levels">
        <button type="button" className="on" disabled={busy} onClick={() => void act(false)}>
          Take it over
        </button>
        <button type="button" disabled={busy} onClick={() => void act(true)}>
          No
        </button>
      </div>
    </div>
  );
}

/** Multiplayer: who works with the Bot (they see it and write in its thread like a group chat), who it asks, and
 *  whether it asks only the manager (default) or everyone on the team. */
function Team({ owner, team, setTeam, manager, setManager, notify, setNotify }: { owner?: string; team: string[]; setTeam: (t: string[]) => void; manager: string; setManager: (m: string) => void; notify: "manager" | "team"; setNotify: (n: "manager" | "team") => void }) {
  const others = (getMe().people ?? []).filter((p) => p.id !== owner);
  const crew = [owner, ...team].filter((x): x is string => !!x);
  const flip = (id: string) => {
    const next = team.includes(id) ? team.filter((x) => x !== id) : [...team, id];
    setTeam(next);
    if (!next.includes(manager) && manager !== owner) setManager(owner ?? "");
  };
  return (
    <div className="bot-team">
      <span className="bot-team-label">People</span>
      <div className="bot-levels" role="group" aria-label="People">
        <button type="button" className="on" disabled title="The owner is always on the team">
          {personName(owner)} · owner
        </button>
        {others.map((p) => (
          <button type="button" key={p.id} role="checkbox" aria-checked={team.includes(p.id)} className={team.includes(p.id) ? "on" : ""} onClick={() => flip(p.id)}>
            {p.name}
          </button>
        ))}
      </div>
      {team.length > 0 && (
        <>
          <span className="bot-team-label">When it needs someone</span>
          <div className="bot-levels" role="radiogroup" aria-label="Who it asks">
            <button type="button" role="radio" aria-checked={notify === "manager"} className={notify === "manager" ? "on" : ""} onClick={() => setNotify("manager")}>
              Ask the manager
            </button>
            <Select value={manager} onChange={setManager} disabled={notify !== "manager"} ariaLabel="Manager" options={crew.map((id) => ({ value: id, label: personName(id), icon: <Avatar person={id} size={18} /> }))} />
            <button type="button" role="radio" aria-checked={notify === "team"} className={notify === "team" ? "on" : ""} onClick={() => setNotify("team")}>
              Ask everyone
            </button>
          </div>
          <span className="bot-hint">
            Everyone on the team sees the Bot and writes in its thread like in a group chat; it knows who wrote what.{" "}
            {notify === "manager" ? `Its cards go to ${personName(manager || owner)}'s Needs you.` : "Its cards go to everyone's Needs you; the first answer counts."}
          </span>
        </>
      )}
    </div>
  );
}

function Levels({ level, setLevel }: { level: number; setLevel: (l: 0 | 1 | 2 | 3) => void }) {
  return (
    <div className="bot-levels" role="radiogroup" aria-label="Level">
      {LEVELS.map((l, i) => (
        <button type="button" key={l} role="radio" aria-checked={i === level} className={i === level ? "on" : ""} onClick={() => setLevel(i as 0 | 1 | 2 | 3)} title={LEVEL_HINT[i]}>
          <b>{i}</b> {l}
        </button>
      ))}
      <span className="bot-hint">{LEVEL_HINT[level]}</span>
    </div>
  );
}

/** The company a Bot works for: free text with the names already in use as suggestions. */
function Company({ value, set, companies }: { value: string; set: (v: string) => void; companies: string[] }) {
  return (
    <label className="company" title="Group Bots by company or area on All Bots and in the sidebar">
      Company
      <input list="bot-companies" value={value} onChange={(e) => set(e.target.value)} placeholder="e.g. Acme" />
      <datalist id="bot-companies">
        {[...companies, "Personal"].map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </label>
  );
}
/** Its team in the org: free text, "Engineering / Platform" for a subteam, the teams already in use as suggestions. */
function Unit({ value, set, units }: { value: string; set: (v: string) => void; units: string[] }) {
  return (
    <label className="company" title="Its team in your org. Use / for a subteam, e.g. Engineering / Platform. All Bots shows each company as a tree of teams.">
      Team
      <input list="bot-units" value={value} onChange={(e) => set(e.target.value)} placeholder="e.g. Engineering / Platform" />
      <datalist id="bot-units">
        {units.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
    </label>
  );
}
/** The teams in use with every level above them ("Engineering" and "Engineering / Platform"), A-Z. */
export const unitsOf = (bots: { bot: { unit?: string } }[]) => {
  const out = new Set<string>();
  for (const b of bots) {
    const parts = unitParts(b.bot.unit);
    parts.forEach((_, i) => {
      const u = parts.slice(0, i + 1).join(" / ");
      if (![...out].some((x) => x.toLowerCase() === u.toLowerCase())) out.add(u);
    });
  }
  return [...out].sort((a, b) => a.localeCompare(b));
};
/** "Personal": the person's own matters; these Bots group with the assistant. */
const isPersonal = (c?: string) => c?.trim().toLowerCase() === "personal";
/** The companies in use, A-Z ("Personal" not counted: it has its own group). */
export const companiesOf = (bots: { bot: { company?: string } }[]) => [...new Set(bots.map((b) => b.bot.company?.trim()).filter((c): c is string => !!c && !isPersonal(c)))].sort((a, b) => a.localeCompare(b));


/** A Bot's settings: name, face, job, budget, level; End Bot keeps the task and its workflow. */
export function BotSettings({ task, companies, units, onClose, flash }: { task: Task; companies: string[]; units: string[]; onClose: () => void; flash: (m: string) => void }) {
  useEsc(onClose);
  const bot = task.bot!;
  const [face, setFace] = useState(bot.face);
  const [name, setName] = useState(bot.name);
  const [job, setJob] = useState(bot.job);
  const [company, setCompany] = useState(bot.company ?? "");
  const [unit, setUnit] = useState(bot.unit ?? "");
  const [budget, setBudget] = useState(bot.budget);
  const [level, setLevel] = useState<0 | 1 | 2 | 3>(bot.level);
  const [team, setTeam] = useState<string[]>(bot.team ?? []);
  const [owner, setOwner] = useState<string>(task.ownerOffer?.to ?? task.owner ?? "");
  const [manager, setManager] = useState<string>(bot.manager ?? task.owner ?? "");
  const [notify, setNotify] = useState<"manager" | "team">(bot.notify ?? "manager");
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      // Another owner: an offer, theirs once they take it over. Back to the owner: the offer is taken back.
      const offer = isMultiplayer() && !!owner && owner !== (task.ownerOffer?.to ?? task.owner);
      const old = { face: bot.face, name: bot.name, job: bot.job, company: bot.company ?? "", unit: bot.unit ?? "", budget: bot.budget, level: bot.level, ...(isMultiplayer() ? { team: bot.team ?? [], manager: bot.manager ?? null, notify: bot.notify ?? "manager" } : {}) };
      record(`Changed the Bot ${bot.name}`, () => api.setBot(task.id, old));
      await api.setBot(task.id, { face, name: name.trim(), job: job.trim(), company: company.trim(), unit: unit.trim(), budget, level, ...(isMultiplayer() ? { team, manager: manager && manager !== task.owner && team.includes(manager) ? manager : null, notify } : {}), ...(offer ? { owner } : {}) });
      flash(offer && owner !== task.owner ? `${faceText(face)} ${name.trim()} is offered to ${personName(owner)}: theirs once they take it over.` : `${faceText(face)} ${name.trim()} saved.`.trim());
      onClose();
    } catch (e) {
      flash((e as Error).message);
      setBusy(false);
    }
  };
  const end = async () => {
    try {
      await quiet(() => api.endBot(task.id));
      const old = { face: bot.face, name: bot.name, job: bot.job, company: bot.company ?? "", unit: bot.unit ?? "", budget: bot.budget, level: bot.level, ...(isMultiplayer() ? { team: bot.team ?? [], manager: bot.manager ?? null, notify: bot.notify ?? "manager" } : {}) };
      record(`Ended the Bot ${bot.name}`, () => api.setBot(task.id, old));
      flash(`${bot.name} is a normal task again. Its scheduled runs go on until you end the workflow.`);
      onClose();
    } catch (e) {
      flash((e as Error).message);
    }
  };
  return (
    <Page
      title={`${faceText(face)} ${name || bot.name}`.trim()}
      lede={
        <>
          Its notes: <code>{bot.dir}</code>
        </>
      }
      onBack={onClose}
      label="Bot settings"
      className="bot-page"
    >
      <div className="bot-dialog">
        <form
          className="bot-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <FacePicker face={face} onPick={setFace} />
          <div className="bot-form-row">
            <label>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <Company value={company} set={setCompany} companies={companies} />
            <Unit value={unit} set={setUnit} units={units} />
          </div>
          <label>
            Job
            <textarea rows={4} value={job} onChange={(e) => setJob(e.target.value)} />
          </label>
          <label className="narrow" title="Real company spend a month (domains, mailboxes, tools). Not its Claude use. Every payment still needs your OK on the phone.">
            Spend a month (0 = every payment is a card)
            <span className="bot-money">
              $<input type="number" min={0} step={5} value={budget} onChange={(e) => setBudget(Math.max(0, Number(e.target.value) || 0))} />
            </span>
          </label>
          <Levels level={level} setLevel={setLevel} />
          {isMultiplayer() && task.owner && task.ownerOffer?.to === myId() && <TakeOver task={task} flash={flash} onClose={onClose} />}
          {isMultiplayer() && task.owner && task.owner === myId() && <Owner was={task.owner} owner={owner} setOwner={setOwner} team={team} />}
          {isMultiplayer() && <Team owner={task.owner} team={team} setTeam={setTeam} manager={manager} setManager={setManager} notify={notify} setNotify={setNotify} />}
          <Routines task={task} />
          <div className="bot-actions">
            {ending ? (
              <span className="bot-end">
                End the Bot? The task and its runs stay.
                <button type="button" className="btn sm danger" onClick={() => void end()}>
                  End Bot
                </button>
                <button type="button" className="btn sm ghost" onClick={() => setEnding(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" className="btn ghost" onClick={() => setEnding(true)}>
                End Bot…
              </button>
            )}
            <span style={{ flex: 1 }} />
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancel <kbd>esc</kbd>
            </button>
            <button type="submit" className="btn primary" disabled={busy || !name.trim() || !job.trim()}>
              Save <kbd>↵</kbd>
            </button>
          </div>
        </form>
      </div>
    </Page>
  );
}

/** A Bot's routines in its settings: when each runs, and Run now, Pause / Resume (jobs.tsx). */
function Routines({ task }: { task: Task }) {
  const jobs = task.workflow?.jobs ?? [];
  return (
    <div className="bot-routines">
      <div className="bot-routines-head">Routines</div>
      {!jobs.length && <div className="muted small">None: it wakes up only when you write to it.</div>}
      {jobs.map((j) => (
        <div key={j.id} className="bot-routine">
          <div className="bot-routine-main">
            <code>{j.cron}</code>{" "}
            {j.paused ? (
              <span className="sched-paused" data-tip={pausedTip(j)}>
                paused
              </span>
            ) : (
              <span className="muted">next {whenText(j.nextRunAt)}</span>
            )}
            <div className="muted small bot-routine-prompt" title={j.prompt}>
              {j.title || j.prompt}
            </div>
          </div>
          <JobButtons task={task} job={j} />
        </div>
      ))}
    </div>
  );
}
