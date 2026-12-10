// The open cards (docs/cards.md §1): the questions, a proposal or the done card that wait for the person. They are the
// last thing in the chat's stream, whole, right above the reply box. web/dock.ts decides which show; this file draws them.

import type { ChatEvent, Command, RemindFrom, Task } from "./api.ts";
import { ArtifactCards, artifactsIn } from "./Artifact.tsx";
import { useEffect, useRef, useState } from "react";
import { answerText, answered, emptyPage, pagesOf, pickOn, type PageState } from "./multiask.ts";
import { modKey } from "./keys.ts";
import { archiveKey } from "./view.ts";
import {
  ExplainBtn,
  LinkChips,
  MediaList,
  PickBox,
  PicksBar,
  cardRuns,
  combineReplies,
  mediaOf,
  remindTip,
  stepText,
  useExplainKey,
  useExplained,
  usePicks,
  type CardRef,
} from "./Chat.tsx";
import { doneSteps, foldLineText, proposalButtons, wantsText, withNoteLabel, type AskEv, type Dock, type DoneEv } from "./dock.ts";
import { approvalGone, clock, openApproval, useMinuteTick } from "./approval.ts";
import { I } from "./icons.tsx";
import { MacCmd } from "./Mac.tsx";
import { Md } from "./md.tsx";
import { canDo, onlyText, type OwnerAction } from "./team.ts";
import { remindAtOf } from "./when.ts";
import { useT, useTN, whenAt } from "./i18n.ts";

/** A number key (1–9) for the focused open card (App.tsx sends it). */
export const DOCK_KEY = "taskdesk:dock-key";
const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : url);
const tipFor = (task: Task, action: OwnerAction, tip: string) => (canDo(task, action) ? tip : onlyText(task, action));
/** An option's label with " + note" when the reply box holds text (withNoteLabel of dock.ts, in the person's language). */
const noteLabel = (tr: (k: string, v?: Record<string, string | number>) => string, label: string, note: string) => (withNoteLabel(label, note) === label ? label : tr("{label} + note", { label }));

export type DockProps = {
  task: Task;
  events: ChatEvent[];
  dock: Dock;
  /** The reply box's text: options become "X + note" and a pick sends it along. */
  note: string;
  /** An option (or several, combined) of a question card, with the note. */
  onPick: (reply: string, askId: string, note: string) => void;
  /** The answers of a card with several questions (multiask.ts), as one message. */
  onAnswer: (reply: string, askId: string) => void;
  /** A button of a proposal ("Taskdesk suggests"). */
  onProposal: (reply: string, askId: string) => void;
  onCommand: (c: Command, card: CardRef) => void;
  onExplain: (cardId: string, index: number) => void;
  onRemind: (until: number | null, from?: RemindFrom) => void;
  onArchive: () => void;
  onNext: (index: number, note: string) => void;
  onNextMany: (indices: number[], note: string) => void;
  onTodo: (index: number, done: boolean) => void;
  /** A card that wants a written answer: the reply box opens and focuses. */
  onWrite: () => void;
};

/** The open card, the last thing in the chat's stream: only ever one (web/dock.ts). The open question, else a
 *  proposal, else the done card. Nothing when nothing waits for the person. */
export function OpenCards(p: DockProps) {
  const tr = useT();
  const { dock } = p;
  if (dock.asks.length) {
    const ask = dock.asks[0];
    return (
      <section className="dock" aria-label={tr("Needs you")}>
        {ask.offer && ask.options.length >= 2 && !ask.commands.length ? <DockOffer key={ask.id} p={p} ask={ask} /> : <DockAsk key={ask.id} p={p} ask={ask} />}
      </section>
    );
  }
  const split = dock.proposal?.proposal?.kind === "split" && dock.proposal.proposal.title ? dock.proposal : null;
  const body = split ? <DockSplit key={split.id} p={p} ask={split} /> : dock.proposal ? <DockProposal key={dock.proposal.id} p={p} ask={dock.proposal} /> : dock.done ? <DockDone key={dock.done.id} p={p} done={dock.done} /> : null;
  if (!body) return null;
  return (
    <section className="dock" aria-label={dock.done ? tr("Done") : tr("Taskdesk suggests")}>
      {body}
    </section>
  );
}

/** The open card folded to one line at the end of the chat: the person sent something while it stays open (an Explain
 *  click, a question with Q), so their message and the agent's answer show right above it (dock.ts sentAfterCard). A
 *  click (or a number key) shows the card whole again. */
export function FoldedOpenCard({ card, onOpen }: { card: AskEv | DoneEv; onOpen: () => void }) {
  const tr = useT();
  return (
    <section className="dock" aria-label={card.kind === "done" ? tr("Done") : tr("Needs you")}>
      {/* design-lint: allow a whole card line that opens, like the folded past cards, not a Button */}
      <button type="button" className="dock-folded" onClick={onOpen} data-tip={tr("Show the whole card · 1")} aria-expanded={false}>
        <span className="dock-folded-dot" aria-hidden="true" />
        <span className="dock-folded-text">{foldLineText(card, tr)}</span>
        <span className="dock-folded-open">
          {tr("Show card")} <I.chevron />
        </span>
      </button>
    </section>
  );
}

/** Calls `f(n)` for the number keys while `on` (the focused card). */
function useDockKey(on: boolean, f: (n: number) => void) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    if (!on) return;
    const h = (e: Event) => ref.current((e as CustomEvent<number>).detail);
    window.addEventListener(DOCK_KEY, h);
    return () => window.removeEventListener(DOCK_KEY, h);
  }, [on]);
}

/** A longer text of a card (the question's context, the Done summary): always whole, no "more". */
function CardText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={`dock-text${className ? ` ${className}` : ""}`}>
      <Md text={text} />
    </div>
  );
}

/** The shown question: the keys and the reply box answer it. */
function DockAsk({ p, ask }: { p: DockProps; ask: AskEv }) {
  const tr = useT();
  const tn = useTN();
  const on = true;
  const { task } = p;
  const note = p.note.trim();
  // Number keys follow the order on the card: the commands, then the options (no reminders).
  const opts = ask.options.flatMap((o, i) => (o.kind === "remind" ? [] : [{ o, i }]));
  const reminds = ask.options.flatMap((o, i) => (o.kind === "remind" && o.at ? [{ o, i }] : []));
  // Several questions (ask_user `more`): one page each, picked and sent together (DockPages).
  const paged = !!ask.more?.length && opts.length > 0;
  const multi = !paged && !!ask.multi && opts.length > 1;
  // An approval card: its page button is number 1 (after the commands); the options follow.
  const approval = ask.approval;
  // The site's request ended (approval.ts): its page has nothing to approve, so the button is off until a new request.
  const gone = !!approval && approvalGone(approval, Date.now());
  useMinuteTick(!!approval?.expires && !gone);
  const cmds = ask.commands.length + (approval ? 1 : 0);
  const picks = usePicks(multi && on, (idx) => p.onPick(combineReplies(idx.map((k) => opts[k]).filter(Boolean).map(({ o }) => o.reply || o.label)), ask.id, note), cmds);
  const explained = useExplained((k: number) => p.onExplain(ask.id, k));
  useExplainKey(on, (k) => k >= cmds && k - cmds < opts.length && explained.explain(opts[k - cmds].i));
  const runs = cardRuns(p.events, ask);
  const pick = (k: number) => {
    if (approval && k === ask.commands.length) return gone ? undefined : openApproval(approval.url);
    if (k < cmds) return p.onCommand(ask.commands[k], { askId: ask.id, index: k });
    const x = opts[k - cmds];
    if (x) p.onPick(x.o.reply || x.o.label, ask.id, note);
  };
  useDockKey(on && !paged, (n) => pick(n - 1));
  const text = !paged && wantsText(ask);
  // A card that wants text: the reply box is its answer field.
  const onWrite = p.onWrite;
  useEffect(() => {
    if (text && on) onWrite();
  }, [text, on, ask.id, onWrite]);
  const recommendedTag = !approval && opts.length > 1 && !/recommend/i.test(opts[0].o.label + (opts[0].o.description ?? ""));
  const an = ask.commands.length + 1;
  return (
    <div className={`dock-card ask${approval ? " approval" : ""}`}>
      {/* No "Needs you" head: the question is the head (the list already says it waits). A passkey card keeps its lock. */}
      {approval && (
        <div className="dock-head">
          <span className="dock-title">
            <span className="card-icon">
              <I.lock />
            </span>
            {tr("Needs your passkey")}
          </span>
        </div>
      )}
      <div className="dock-body">
        {!paged && <Md text={ask.question} className="dock-q" />}
        {ask.context && <CardText text={ask.context} className="dock-ctx" />}
        {ask.commands.length > 0 && (
          <div className="dock-cmds">
            {ask.commands.map((c, ci) => {
              const n = ci + 1;
              const run = runs[ci];
              if (c.where === "mac")
                return (
                  <MacCmd
                    key={c.command + ci}
                    c={c}
                    run={run}
                    state={ask.mac?.[ci]}
                    n={on && n <= 9 ? n : null}
                    live
                    can={canDo(task, "command")}
                    tip={tipFor(task, "command", "")}
                    onRun={() => p.onCommand(c, { askId: ask.id, index: ci })}
                  />
                );
              const ok = run?.exitCode === 0;
              return (
                <div className={`dock-cmd${run ? (ok ? " ok" : " failed") : ""}`} key={c.command + ci}>
                  <span className="dock-cmd-label">
                    {c.label}
                    {c.secret && <span className="badge">{tr("secret")}</span>}
                    {run && <span className={`cmd-state ${ok ? "ok" : "failed"}`}>{ok ? <I.check /> : "✗"} {tr("exit {code}", { code: run.exitCode ?? "" })}</span>}
                  </span>
                  <code title={c.command}>{c.command}</code>
                  <button type="button" className="icon-btn sm" onClick={() => navigator.clipboard.writeText(c.command)} data-tip={tr("Copy")} aria-label={tr("Copy the command")}>
                    <I.copy />
                  </button>
                  <button
                    type="button"
                    className={`btn sm ${ok ? "" : "primary"}`}
                    disabled={!canDo(task, "command")}
                    onClick={() => p.onCommand(c, { askId: ask.id, index: ci })}
                    data-tip={tipFor(task, "command", `${tr("Runs in the terminal; the agent gets the result")}${on && n <= 9 ? ` · ${n}` : ""}`)}
                  >
                    {run ? <I.repeat /> : <I.play />} {run ? tr("Again") : tr("Run")} {on && n <= 9 && <kbd>{n}</kbd>}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {approval && (
          <div className="approval-box">
            <div className="approval-what">
              {tn("{what} waits for your passkey", { what: <strong>{approval.label || tr("This approval")}</strong> })}
            </div>
            <button
              type="button"
              className={`btn approval-btn${gone ? "" : " primary"}`}
              disabled={!canDo(task, "command") || gone}
              onClick={() => openApproval(approval.url)}
              data-tip={tipFor(task, "command", `${tr("Opens {host} in a small window on this device", { host: hostOf(approval.url) })}${on && an <= 9 ? ` · ${an}` : ""}`)}
            >
              <I.lock /> {tr("Approve with passkey")} {on && an <= 9 && <kbd>{an}</kbd>}
            </button>
            <div className={`approval-hint${gone ? " expired" : ""}`}>
              {gone
                ? tr("The request on {host} expired at {time}. Pick New request below for a fresh one.", { host: hostOf(approval.url), time: clock(approval.expires ?? approval.expired ?? 0) })
                : `${hostOf(approval.url)}${approval.expires ? ` · ${tr("valid until {time}", { time: clock(approval.expires) })}` : ""} · ${approval.check ? tr("this card closes by itself once you approved") : tr("tap Approved below when you are done")}`}
            </div>
          </div>
        )}
        {ask.browser && (
          <div className="row">
            <button
              type="button"
              className="btn sm primary"
              disabled={!canDo(task, "browser")}
              onClick={() => window.dispatchEvent(new CustomEvent("taskdesk:browser", { detail: ask.browser }))}
              data-tip={tipFor(task, "browser", tr("Sign in in the server browser · ⇧B"))}
            >
              {tr("Open the server browser")} <kbd>⇧B</kbd>
            </button>
          </div>
        )}
        <MediaList paths={mediaOf(ask)} />
        <ArtifactCards items={artifactsIn(ask.links, ask.question, ask.context)} />
        {paged && <DockPages ask={ask} cmds={cmds} onRunCmd={(k) => pick(k)} onSend={(reply) => p.onAnswer(reply, ask.id)} />}
        {!paged && opts.length > 0 && (
          <div className="dock-opts">
            {opts.map(({ o, i }, k) => (
              <div className={`dock-opt-wrap${picks.picked.includes(k) ? " picked" : ""}`} key={o.label + i}>
                <button
                  type="button"
                  className={`dock-opt${k === 0 && !approval ? " first" : ""}`}
                  onClick={() => pick(cmds + k)}
                  data-hint={on && cmds + k < 9 ? "option" : undefined}
                  data-hint-key={String(cmds + k + 1)}
                  data-tip={note ? tr("Sends this option with your text from the reply box as a note") : undefined}
                >
                  {on && cmds + k < 9 && <kbd>{cmds + k + 1}</kbd>}
                  <span className="opt-text">
                    <span className="opt-label">{noteLabel(tr, o.label, note)}</span>
                    {o.description && <span className="opt-desc">{o.description}</span>}
                  </span>
                  {k === 0 && recommendedTag && <span className="dock-rec">{tr("Recommended")}</span>}
                </button>
                {multi && <PickBox on={picks.picked.includes(k)} n={cmds + k + 1} keys={on} onToggle={() => picks.toggle(k)} />}
                <ExplainBtn n={cmds + k + 1} keys={on} what="option" asked={explained.asked.includes(i)} onExplain={() => explained.explain(i)} />
              </div>
            ))}
            {multi && <PicksBar count={picks.picked.length} keys={on} onSend={picks.send} onClear={picks.clear} what="options" />}
          </div>
        )}
        {reminds.length > 0 && <RemindChips task={task} items={reminds.map(({ o, i }) => ({ at: o.at!, reply: o.reply, from: { askId: ask.id, option: i } }))} onRemind={p.onRemind} />}
        <LinkChips links={ask.links} />
        {text && (
          <button type="button" className="dock-write" onClick={p.onWrite}>
            <kbd>↵</kbd> {tr("Write your answer")}
          </button>
        )}
      </div>
    </div>
  );
}

/** A card with several questions, like Claude's: one page per question with "‹ 1 of 3 ›", radio buttons or tick
 *  boxes, Other with a text field, Skip, and Next / Submit (⌘↵). Number keys pick on the shown page. */
function DockPages({ ask, cmds, onRunCmd, onSend }: { ask: AskEv; cmds: number; onRunCmd: (k: number) => void; onSend: (reply: string) => void }) {
  const tr = useT();
  const pages = pagesOf(ask);
  const [at, setAt] = useState(0);
  const [states, setStates] = useState<PageState[]>(() => pages.map(emptyPage));
  const otherRef = useRef<HTMLTextAreaElement>(null);
  const page = pages[at];
  const st = states[at] ?? emptyPage();
  const last = at === pages.length - 1;
  const set = (s: PageState) => setStates((all) => all.map((x, i) => (i === at ? s : x)));
  // From the newest state: two quick picks in a row must both count.
  const choose = (i: number) => {
    setStates((all) => all.map((x, k) => (k === at ? pickOn(page, x, i) : x)));
  };
  // The text field exists only once Other is on: focus it then (a picked-again Other, a page change or the 1-9 key too).
  const otherOn = st.other !== null;
  useEffect(() => {
    if (otherOn) otherRef.current?.focus();
  }, [otherOn, at]);
  // Long answers wrap and the box grows with them (up to a limit, then it scrolls); it fits again when its width changes.
  const otherText = st.other ?? "";
  useEffect(() => {
    const el = otherRef.current;
    if (!el) return;
    const fit = () => {
      if (!el.offsetWidth) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    let w = el.offsetWidth;
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth === w) return;
      w = el.offsetWidth;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [otherText, otherOn, at]);
  const go = (dir: number) => setAt((a) => Math.min(pages.length - 1, Math.max(0, a + dir)));
  // Submit sends once: a second ⌘↵ or click while the card is still on screen must not send the answers again.
  const [sent, setSent] = useState(false);
  const sentRef = useRef(false);
  const next = (skip = false) => {
    if (sentRef.current) return;
    const s = skip ? { ...emptyPage(), skipped: true } : st;
    const all = states.map((x, i) => (i === at ? s : x));
    setStates(all);
    if (!last) return go(1);
    sentRef.current = true;
    setSent(true);
    onSend(answerText(pages, all));
  };
  const nextRef = useRef(next);
  nextRef.current = next;
  useDockKey(true, (n) => {
    if (n <= cmds) return onRunCmd(n - 1);
    const k = n - cmds - 1;
    if (k < page.options.length) choose(k);
    else if (k === page.options.length) choose(-1);
  });
  // ⌘↵ (Ctrl+↵): Next, or Submit on the last page. Not while the reply box holds text (↵ sends that).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !modKey(e)) return;
      const t = e.target as HTMLElement | null;
      if (t && t !== otherRef.current && (t.tagName === "TEXTAREA" || t.tagName === "INPUT") && (t as HTMLInputElement).value.trim()) return;
      e.preventDefault();
      e.stopPropagation();
      nextRef.current();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, []);
  const ok = answered(st);
  const num = (k: number) => cmds + k + 1;
  const row = (k: number, label: string, desc?: string) => {
    const on = k < 0 ? st.other !== null : st.picked.includes(k);
    const n = num(k < 0 ? page.options.length : k);
    return (
      <button key={k} type="button" className={`ask-page-opt${on ? " on" : ""}`} role={page.multi ? "checkbox" : "radio"} aria-checked={on} onClick={() => choose(k)}>
        <span className={`ask-mark ${page.multi ? "box" : "dot"}`}>{on && page.multi && <I.check />}</span>
        <span className="opt-text">
          <span className="opt-label">{label}</span>
          {desc && <span className="opt-desc">{desc}</span>}
        </span>
        {n <= 9 && <kbd>{n}</kbd>}
      </button>
    );
  };
  return (
    <div className="ask-pages">
      <div className="ask-page-head">
        <Md text={page.question} className="dock-q" />
        <span className="ask-page-nav">
          <button type="button" className="icon-btn sm" disabled={at === 0} onClick={() => go(-1)} aria-label={tr("Previous question")} data-tip={tr("Previous question")}>
            <I.back />
          </button>
          <span className="ask-page-n">{tr("{n} of {count}", { n: at + 1, count: pages.length })}</span>
          <button type="button" className="icon-btn sm" disabled={last} onClick={() => go(1)} aria-label={tr("Next question")} data-tip={tr("Next question")}>
            <I.forward />
          </button>
        </span>
      </div>
      <div className="ask-page-opts" role={page.multi ? "group" : "radiogroup"}>
        {page.options.map((o, k) => row(k, o.label, o.description))}
        {row(-1, tr("Other"))}
        {st.other !== null && (
          <textarea
            ref={otherRef}
            rows={1}
            className="ask-other"
            value={st.other}
            placeholder={tr("Write your own answer")}
            onChange={(e) => set({ ...st, other: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                next();
              }
            }}
          />
        )}
      </div>
      <div className="ask-page-foot">
        <button type="button" className="btn" disabled={sent} onClick={() => next(true)} data-tip={tr("Skip this question")}>
          {tr("Skip")}
        </button>
        <button type="button" className="btn primary" disabled={!ok || sent} onClick={() => next()} data-tip={last ? tr("Send all answers") : tr("Next question")}>
          {sent ? tr("Sent") : last ? tr("Submit") : tr("Next##step")} {!sent && <kbd>⌘↵</kbd>}
        </button>
      </div>
    </div>
  );
}

/** ⌘↵ (Ctrl+↵) calls `f` while `on`; not while a text field holds text (↵ sends that). */
export function useModEnter(on: boolean, f: () => void) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    if (!on) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !modKey(e)) return;
      const t = e.target as HTMLInputElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT") && t.value.trim()) return;
      e.preventDefault();
      e.stopPropagation();
      ref.current();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [on]);
}

/** A next-step box (ask_user `offer`), like Claude's: a short recap, one question, the action (⌘↵) and Not now; the ×
 *  is Not now too. */
function DockOffer({ p, ask }: { p: DockProps; ask: AskEv }) {
  const tr = useT();
  const [yes, no] = ask.options;
  const send = (o: typeof yes) => p.onPick(o.reply || o.label, ask.id, "");
  useDockKey(true, (n) => (n === 1 ? send(yes) : n === 2 ? send(no) : undefined));
  useModEnter(true, () => send(yes));
  return (
    <div className="dock-card offer">
      <button type="button" className="icon-btn sm offer-x" onClick={() => send(no)} aria-label={tr("Not now")} data-tip={tr("Not now · 2")}>
        <I.close />
      </button>
      {ask.context && <Md text={ask.context} className="offer-recap" />}
      <Md text={ask.question} className="offer-q" />
      <div className="offer-btns">
        <button type="button" className="btn primary" onClick={() => send(yes)} data-tip={yes.description}>
          {yes.label} <kbd>⌘↵</kbd>
        </button>
        <button type="button" className="btn" onClick={() => send(no)}>
          {no.label}
        </button>
      </div>
    </div>
  );
}

/** A suggested task (propose_split), like Claude's: "Suggested task", the title and the start of the brief; Start
 *  task (1) splits it off, Do it here (2) keeps it in this task; Options shows the whole brief and why, or copies it. */
function DockSplit({ p, ask }: { p: DockProps; ask: AskEv }) {
  const tr = useT();
  const [menu, setMenu] = useState(false);
  const [whole, setWhole] = useState(false);
  const { title = "", brief = "" } = ask.proposal ?? {};
  const why = (ask.context ?? "").split("\n\nThe new task's brief:")[0].trim();
  const start = ask.options.find((o) => o.reply === "split") ?? ask.options[0];
  const here = ask.options.find((o) => o.reply === "together") ?? ask.options[1];
  const send = (o?: { label: string; reply?: string }) => o && p.onProposal(o.reply || o.label, ask.id);
  useDockKey(true, (n) => (n === 1 ? send(start) : n === 2 ? send(here) : undefined));
  return (
    <div className="dock-card split-card">
      <div className="split-head">{tr("Suggested task")}</div>
      <div className="split-body">
        <div className="split-title">{title}</div>
        <div className={`split-brief${whole ? " whole" : ""}`}>
          <Md text={brief} />
        </div>
        {whole && why && <div className="split-why">{why}</div>}
      </div>
      <div className="split-foot">
        <span className="rowmenu">
          <button type="button" className="btn ghost" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            {tr("Options")}
          </button>
          {menu && (
            <span className="rowmenu-list" role="menu">
              <button type="button" role="menuitem" onClick={() => (setMenu(false), setWhole((w) => !w))}>
                {whole ? tr("Show less") : tr("Show the whole brief and why")}
              </button>
              <button type="button" role="menuitem" onClick={() => (setMenu(false), void navigator.clipboard.writeText(`${title}\n\n${brief}`))}>
                {tr("Copy the brief")}
              </button>
            </span>
          )}
        </span>
        <span className="split-btns">
          <button type="button" className="btn" onClick={() => send(here)} data-tip={tr("Keep it in this task: the agent does it here · 2")}>
            {tr("Do it here")} <kbd>2</kbd>
          </button>
          <button type="button" className="btn primary" onClick={() => send(start)} data-tip={tr("Start it as a task of its own, in the same folder · 1")}>
            {tr("Start task")} <kbd>1</kbd>
          </button>
        </span>
      </div>
    </div>
  );
}

/** The agent's suggested reminders: small bell chips ("🔔 Fri 9:35"). */
function RemindChips({ task, items, onRemind }: { task: Task; items: { at: string; reply?: string; from: RemindFrom }[]; onRemind: (until: number | null, from?: RemindFrom) => void }) {
  const tr = useT();
  return (
    <div className="dock-reminds">
      {items.map((r, k) => {
        const until = remindAtOf(r.at);
        return (
          <button
            type="button"
            key={k}
            className="dock-remind"
            disabled={until === null || !canDo(task, "remind")}
            onClick={() => until !== null && onRemind(until, r.from)}
            data-tip={tipFor(task, "remind", remindTip(r.at, r.reply))}
          >
            <I.bell /> {until === null ? tr("Passed") : whenAt(until)}
          </button>
        );
      })}
    </div>
  );
}

const PROPOSAL_ICON: Partial<Record<NonNullable<AskEv["proposal"]>["kind"], typeof I.merge>> = { merge: I.merge, split: I.split, move: I.server, mac: I.server, bug: I.bug };

/** "Taskdesk suggests": the icon, the question and its first line of context, then the main choice, the others as
 *  plain buttons, the last one (Not now, Keep separate, …) quiet on the right and rare ones (`more`) in a ⋯ menu.
 *  Every choice keeps its key 1–9 (proposalButtons in dock.ts). */
function DockProposal({ p, ask }: { p: DockProps; ask: AskEv }) {
  const tr = useT();
  const Icon = PROPOSAL_ICON[ask.proposal!.kind] ?? I.split;
  // An approved Mac command waits or runs: its buttons are done.
  const opts = ask.proposal?.kind === "mac" && ask.mac?.[0] ? [] : ask.options;
  const pick = (o: (typeof opts)[number]) => p.onProposal(o.reply || o.label, ask.id);
  useDockKey(true, (n) => {
    const o = opts[n - 1];
    if (o) pick(o);
  });
  const b = proposalButtons(opts);
  const why = ask.proposal?.kind === "bug" && ask.context ? ask.context.split("\n\n")[0] : "";
  const btn = (x: { o: (typeof opts)[number]; key: number }, cls: string) => (
    <button type="button" key={x.o.label} className={`btn sm${cls}`} onClick={() => pick(x.o)} data-tip={x.o.description}>
      {x.o.label} {x.key <= 9 && <kbd>{x.key}</kbd>}
    </button>
  );
  return (
    <div className="dock-card proposal">
      <div className="dock-suggest">
        <span className="dock-suggest-icon">
          <Icon />
        </span>
        <span className="dock-suggest-text">
          <span className="dock-suggest-k">{tr("Taskdesk suggests")}</span>
          <span className="dock-suggest-q" title={ask.question}>
            {ask.question.replace(/\s+/g, " ")}
          </span>
        </span>
      </div>
      {why && <p className="dock-suggest-why" title={why}>{why}</p>}
      {ask.commands.length > 0 && (
        <div className="dock-suggest-cmd">
          {ask.commands.map((c, i) => (
            <code key={i} title={c.command}>
              {c.command}
            </code>
          ))}
        </div>
      )}
      {(opts.length > 0 || ask.mac?.[0]) && (
        <div className="dock-suggest-btns">
          {b.main.map((x, k) => btn(x, k === 0 ? " primary" : ""))}
          {ask.proposal?.kind === "mac" && ask.mac?.[0] && <span className="hint">{ask.mac[0].state === "queued" ? tr("Waits for your computer") : tr("Runs on your computer…")}</span>}
          <span className="dock-suggest-end">
            {b.decline && btn(b.decline, " ghost")}
            {b.more.length > 0 && <SuggestMore items={b.more} onPick={pick} />}
          </span>
        </div>
      )}
    </div>
  );
}

/** The ⋯ menu of a suggestion card: its rare choices, each with its key. Opens upward (the card sits above the reply box). */
function SuggestMore<O extends { label: string; description?: string }>({ items, onPick }: { items: { o: O; key: number }[]; onPick: (o: O) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.stopImmediatePropagation(), setOpen(false));
    document.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc, true);
    return () => (document.removeEventListener("mousedown", off), window.removeEventListener("keydown", esc, true));
  }, [open]);
  return (
    <span className="rowmenu" ref={ref}>
      <button type="button" className="btn sm ghost dock-suggest-more" aria-label={tr("More choices")} aria-haspopup="menu" aria-expanded={open} data-tip={tr("More: {list}", { list: items.map((x) => x.o.label).join(", ") })} onClick={() => setOpen((v) => !v)}>
        <I.more />
      </button>
      {open && (
        <span className="rowmenu-list up" role="menu">
          {items.map((x) => (
            <button key={x.o.label} type="button" role="menuitem" title={x.o.description} onClick={() => (setOpen(false), onPick(x.o))}>
              {x.o.label}
              {x.key <= 9 && <kbd className="rowmenu-key">{x.key}</kbd>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function DockDone({ p, done }: { p: DockProps; done: DoneEv }) {
  const tr = useT();
  const { task } = p;
  const note = p.note.trim();
  const steps = done.nextSteps ?? [];
  const todos = done.todos ?? [];
  const openTodos = todos.filter((t) => !t.done).length;
  const s = doneSteps(steps);
  const picks = usePicks(true, (idx) => p.onNextMany(idx.map((k) => s.keys[k]).filter((i) => i !== undefined), note));
  const explained = useExplained((i: number) => p.onExplain(done.id, i));
  useExplainKey(true, (k) => k < s.keys.length && explained.explain(s.keys[k]));
  useDockKey(true, (n) => {
    const i = s.keys[n - 1];
    if (i !== undefined) p.onNext(i, note);
  });
  const kindTag = (kind: string) =>
    kind === "new" ? (
      <span className="step-kind kind-new">
        <I.plus /> {tr("New task")}
      </span>
    ) : null;
  const canArchive = canDo(task, "archive");
  return (
    <div className="dock-card done">
      <div className="dock-body">
        <CardText text={done.summary} className="dock-summary" />
        <MediaList paths={mediaOf(done)} />
        <ArtifactCards items={artifactsIn(done.links, done.summary)} />
        {todos.length > 0 && (
          <div className="dock-todos">
            {todos.map((t, i) => (
              <button type="button" key={t.text + i} className={`todo ${t.done ? "done" : ""}`} onClick={() => p.onTodo(i, !t.done)} data-tip={t.done ? tr("Mark as open") : tr("Mark as done")}>
                <span className="todo-box">{t.done && <I.check />}</span>
                <span className="todo-text">{t.text}</span>
              </button>
            ))}
          </div>
        )}
        {/* The steps as a list, the first (recommended) one dark, like the classic cards; several can be ticked. */}
        {s.keys.length > 0 && (
          <div className="dock-steps">
            {s.keys.map((i, k) => (
              <div className={`dock-opt-wrap${picks.picked.includes(k) ? " picked" : ""}`} key={steps[i].label + i}>
                <button
                  type="button"
                  className={`dock-opt${k === 0 ? " first" : ""}`}
                  onClick={() => p.onNext(i, note)}
                  data-tip={steps[i].kind === "new" ? `${tr("Archives this task and starts a new task in the same folder")} · ${k + 1}` : `${tr("The agent goes on with this here")} · ${k + 1}`}
                >
                  {k < 9 && <kbd>{k + 1}</kbd>}
                  <span className="opt-text">
                    <span className="opt-label">{noteLabel(tr, steps[i].label, note)}</span>
                    {stepText(steps[i]) && <span className="opt-desc">{stepText(steps[i])}</span>}
                  </span>
                  {kindTag(steps[i].kind)}
                </button>
                {s.keys.length > 1 && <PickBox on={picks.picked.includes(k)} n={k + 1} keys onToggle={() => picks.toggle(k)} />}
                <ExplainBtn n={k + 1} keys what="next step" asked={explained.asked.includes(i)} onExplain={() => explained.explain(i)} />
              </div>
            ))}
            {s.keys.length > 1 && <PicksBar count={picks.picked.length} keys onSend={picks.send} onClear={picks.clear} what="next steps" />}
          </div>
        )}
        {/* One foot row: Archive, the agent's reminders and the links. No divider, no hint line (the to-dos note is in the tip). */}
        <div className="dock-foot">
          <button
            type="button"
            className={`dock-archive${s.keys.length === 0 ? " primary" : ""}`}
            disabled={!canArchive}
            onClick={p.onArchive}
            data-hint="archive"
            data-tip={tipFor(task, "archive", openTodos ? tr("{action}; the open to-dos stay in To-dos · E", { action: tr(archiveKey(task)) }) : `${tr(archiveKey(task))} · E`)}
          >
            <I.archive /> {tr(archiveKey(task))} <kbd>E</kbd>
          </button>
          {s.remind.length > 0 && <RemindChips task={task} items={s.remind.map((i) => ({ at: steps[i].at ?? "", reply: steps[i].reply, from: { step: i } }))} onRemind={p.onRemind} />}
          <LinkChips links={done.links} />
        </div>
      </div>
    </div>
  );
}
