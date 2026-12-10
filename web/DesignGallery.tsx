// The design gallery (#/design, G D, ⌘K "Design system"): every token of design/tokens.json and every shared part
// of web/ui.tsx in all its states, in the theme the computer uses (light or dark). It is the page the design audit
// (scripts/design-audit.mjs) and the screenshot check run on first, and the place to look before building new UI:
// docs/design-system.md.
import { useEffect, useState } from "react";
import { Page } from "./Page.tsx";
import { I } from "./icons.tsx";
import { Badge, Button, Card, CloseX, Chip, Dialog, Dot, Empty, Icon, IconButton, Kbd, Menu, MenuSep, Notice, Progress, Segmented, Select, Spinner, Switch, type IconName } from "./ui.tsx";
import { BADGE_TONES, BUTTON_SIZES, BUTTON_VARIANTS, DOT_TONES, NOTICE_TONES, PROGRESS_SIZES, PROGRESS_TONES } from "./ui/classes.ts";
import { groupTokens, type TokenRow } from "./designsystem.ts";
import { SetupRail } from "./SetupChecklist.tsx";
import { Toast } from "./Toast.tsx";
import { UpdatePanel } from "./UpdateProgress.tsx";
import { useT } from "./i18n.ts";

const groups = groupTokens();
const ICONS = Object.keys(I).filter((k) => typeof (I as Record<string, unknown>)[k] === "function").sort() as IconName[];

function ChipDemo() {
  const tr = useT();
  const [on, setOn] = useState<string[]>(["Work"]); // i18n-ignore
  const flip = (g: string) => setOn((l) => (l.includes(g) ? l.filter((x) => x !== g) : [...l, g]));
  return (
    <div className="dg-line">
      {["Work", "Private", "Home"].map((g) => ( // i18n-ignore: sample group names
        <Chip key={g} on={on.includes(g)} onClick={() => flip(g)}>
          {g}
        </Chip>
      ))}
      <Chip square aria-label={tr("New group")} data-tip={tr("New group")}>
        <Icon name="plus" />
      </Chip>
      <Chip size="sm" on>
        sm
      </Chip>
    </div>
  );
}

function SegDemo() {
  const tr = useT();
  const [a, setA] = useState<"economy" | "balanced" | "quality">("balanced");
  const [b, setB] = useState<"backlog" | "doing" | "done">("doing");
  return (
    <>
      <Segmented label={tr("Automatic leans to")} value={a} onChange={setA} options={[{ value: "economy", label: tr("Economy") }, { value: "balanced", label: tr("Balanced") }, { value: "quality", label: tr("Quality") }]} />
      <Segmented tabs label={tr("Bot work")} value={b} onChange={setB} options={[{ value: "backlog", label: tr("Backlog"), count: 4 }, { value: "doing", label: tr("Now"), count: 1 }, { value: "done", label: tr("Done"), count: 12 }]} />
    </>
  );
}

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="dg-sec" id={`dg-${id}`} data-design-section={id}>
      <h2>{title}</h2>
      {note && <p className="dg-note">{note}</p>}
      {children}
    </section>
  );
}

function Name({ r }: { r: TokenRow }) {
  const tr = useT();
  return (
    <span className="dg-name">
      <code>--{r.name}</code>
      <span className="dg-val">{r.light === r.dark ? r.light : `${r.light} / ${r.dark}`}</span>
      {r.phone && <span className="dg-phone" data-tip={tr("The phone apps use another value (design/tokens.json names why)")}>{tr("phone {value}", { value: r.phone })}</span>}
    </span>
  );
}

export function DesignGallery({ onBack }: { onBack: () => void }) {
  const tr = useT();
  const [dialog, setDialog] = useState(false);
  const [on, setOn] = useState(true);
  const [pick, setPick] = useState("b");
  const [q, setQ] = useState("");
  // Esc goes back (Page.tsx), unless the example dialog or a field has it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (dialog) return setDialog(false);
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, .select.open")) return;
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, onBack]);
  const icons = ICONS.filter((n) => n.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page title={tr("Design system")} lede={tr("The tokens and shared parts every screen uses. Source: design/tokens.json and web/ui.tsx.")} onBack={onBack} back={false} className="dg">
      <Section id="colors" title={tr("Colors")} note={tr("Shown in the theme this computer uses. A value pair reads light / dark.")}>
        <div className="dg-swatches">
          {groups.colors.map((r) => (
            <div key={r.name} className="dg-swatch">
              <span className="dg-chip" style={{ background: `var(--${r.name})` }} />
              <Name r={r} />
            </div>
          ))}
        </div>
      </Section>

      <Section id="type" title={tr("Type")} note={tr("The only font sizes of the app.")}>
        <div className="dg-rows">
          {groups.type.filter((r) => r.name.startsWith("fs-")).map((r) => (
            <div key={r.name} className="dg-row">
              <span className="dg-sample" style={{ fontSize: `var(--${r.name})` }}>{tr("Needs you · 3 tasks")}</span>
              <Name r={r} />
            </div>
          ))}
          {groups.type.filter((r) => r.name.startsWith("font-")).map((r) => (
            <div key={r.name} className="dg-row">
              <span className="dg-sample" style={{ fontFamily: `var(--${r.name})` }}>{/* i18n-ignore */}Taskdesk 0123456789</span>
              <Name r={r} />
            </div>
          ))}
        </div>
      </Section>

      <Section id="shape" title={tr("Radii, spacing, shadows")}>
        <div className="dg-grid">
          {groups.radii.map((r) => (
            <div key={r.name} className="dg-tile">
              <span className="dg-box" style={{ borderRadius: `var(--${r.name})` }} />
              <Name r={r} />
            </div>
          ))}
          {groups.shadows.map((r) => (
            <div key={r.name} className="dg-tile">
              <span className="dg-box raised" style={{ boxShadow: `var(--${r.name})` }} />
              <Name r={r} />
            </div>
          ))}
        </div>
        <div className="dg-rows">
          {groups.space.map((r) => (
            <div key={r.name} className="dg-row">
              <span className="dg-bar" style={{ width: `var(--${r.name})` }} />
              <Name r={r} />
            </div>
          ))}
        </div>
      </Section>

      <Section id="layers" title={tr("Layers and motion")} note={tr("z-index 0–9 orders things inside one part; above that, use a layer.")}>
        <div className="dg-rows">
          {[...groups.layers, ...groups.motion, ...groups.other].map((r) => (
            <div key={r.name} className="dg-row">
              <Name r={r} />
            </div>
          ))}
        </div>
      </Section>

      <Section id="buttons" title={tr("Buttons")} note={tr("One primary per area. Row actions outline, minor ones ghost, destructive ones danger.")}>
        {BUTTON_SIZES.map((size) => (
          <div key={size} className="dg-line">
            {BUTTON_VARIANTS.map((v) => (
              <Button key={v} variant={v} size={size}>
                {v}
              </Button>
            ))}
            <span className="dg-cap">{size}</span>
          </div>
        ))}
        <div className="dg-line">
          <Button variant="primary" kbd="⌘↵">
            {tr("Send")}
          </Button>
          <Button icon={<I.plus />}>{tr("New task")}</Button>
          <Button disabled>{tr("Disabled")}</Button>
          <Button variant="primary" disabled>
            {tr("Disabled")}
          </Button>
        </div>
        <div className="dg-line">
          <IconButton label={tr("Archive##verb")}>
            <I.archive />
          </IconButton>
          <IconButton label={tr("Pinned")} on>
            <I.pin />
          </IconButton>
          <IconButton label={tr("Delete")} danger>
            <I.trash />
          </IconButton>
          <IconButton label={tr("Small")} size="sm">
            <I.plus />
          </IconButton>
          <IconButton label={tr("Disabled")} disabled>
            <I.archive />
          </IconButton>
          <IconButton label={tr("Extra small")} size="xs">
            <I.plus />
          </IconButton>
          <CloseX label={tr("Close the example")} onClick={() => {}} />
          <span className="dg-cap">{tr("icon buttons")}</span>
        </div>
        <div className="dg-line dg-media">
          <IconButton glass label={tr("Zoom in")}>
            <I.plus />
          </IconButton>
          <IconButton glass label={tr("Close")}>
            <I.close />
          </IconButton>
          <span className="dg-cap">glass</span>
        </div>
      </Section>

      <Section id="states" title={tr("Badges and states")}>
        <div className="dg-line">
          {BADGE_TONES.map((t) => (
            <Badge key={t} tone={t}>
              {t}
            </Badge>
          ))}
          <Badge tone="warn" size="sm">
            <Dot tone="warn" size="sm" /> sm
          </Badge>
        </div>
        <div className="dg-line">
          {DOT_TONES.map((t) => (
            <span key={t} className="dg-check">
              <Dot tone={t} /> {t}
            </span>
          ))}
          <span className="dg-check">
            <Dot tone="ok" pulse /> pulse
          </span>
          <span className="dg-check">
            <Dot tone="info" size="sm" /> sm
          </span>
        </div>
        <div className="dg-stack">
          {PROGRESS_TONES.map((t, i) => (
            <span key={t} className="dg-check dg-progress">
              <Progress tone={t} value={20 + i * 12} /> {t}
            </span>
          ))}
          {PROGRESS_SIZES.map((z) => (
            <span key={z} className="dg-check dg-progress">
              <Progress size={z} value={55} /> {z}
            </span>
          ))}
          <span className="dg-check dg-progress">
            <Progress tone="info" value={70} moving /> moving
          </span>
        </div>
        <div className="dg-line">
          <Spinner />
          <Spinner size="sm" />
          <Kbd>⌘K</Kbd>
          <Kbd>esc</Kbd>
        </div>
      </Section>
      <Section id="segmented" title={tr("Segmented and chips")} note={tr("<Segmented>: one pick out of a few (a radio group), or tabs over one view with an optional count. <Chip>: a round toggle in a row of choices.")}>
        <div className="dg-stack">
          <SegDemo />
          <ChipDemo />
        </div>
      </Section>
      <Section id="card" title={tr("Cards")} note={tr("<Card>: a surface for a block of content, or with onClick a whole card that is a choice (hover lift, focus ring). sm for tiles; selected for the picked one of a set.")}>
        <div className="dg-cards">
          <Card>
            <b>{tr("Blank Bot")}</b>
            <span className="muted">{tr("Describe any job in your own words. The Bot works out its name, schedule and how much it does alone with you in its chat.")}</span>
          </Card>
          <Card size="sm" onClick={() => {}}>
            <b>{tr("Templates")}</b>
            <span className="muted">{tr("Ready-made Bots. Pick one, then change anything before you create it.")}</span>
          </Card>
          <Card size="sm" selected onClick={() => {}}>
            <b>{tr("Recommended")}</b>
            <span className="muted">{tr("model calls")}</span>
          </Card>
        </div>
      </Section>
      <Section id="menu" title={tr("Menus")} note={tr("<Menu>: a small popover of actions (⋯ menus, sort, context menus). Plain buttons inside, an icon first, the key at the right, <MenuSep /> between groups.")}>
        <div className="dg-menu">
          <Menu label={tr("Menus")}>
            <div className="menu-label">{tr("Show")}</div>
            <button type="button" role="menuitem"><Icon name="pin" /> {tr("Pin")}</button>
            <button type="button" role="menuitem"><Icon name="pencil" /> {tr("Rename")} <Kbd>R</Kbd></button>
            <button type="button" role="menuitem" disabled><Icon name="folder" /> {tr("Move to folder…")}</button>
            <MenuSep />
            {/* design-lint: allow a menu item's danger class is part of <Menu> */}
            <button type="button" role="menuitem" className="danger"><Icon name="trash" /> {tr("Delete…")}</button>
          </Menu>
        </div>
      </Section>
      <Section id="empty" title={tr("Empty states")} note={tr("<Empty>: what a list, panel or page says when it has nothing or is loading.")}>
        <div className="dg-stack">
          <Empty>{tr("No folder matches.")}</Empty>
          <Empty size="sm">{tr("Nothing open in this group.")}</Empty>
          <Empty size="sm" center boxed>{tr("Nothing waiting. Add one above.")}</Empty>
          <div className="dg-empty-page">
            <Empty page icon={<Icon name="check" />} title={tr("Inbox zero")} actions={<Button size="sm">{tr("Open Channels")}</Button>}>
              {tr("New messages come in here by themselves, every 2 minutes.")}
            </Empty>
          </div>
        </div>
      </Section>

      <Section id="notices" title={tr("Notices")} note={tr("<Notice tone>: a box for a state the person should know about; inline for an error under a field or in a row.")}>
        <div className="dg-stack">
          {NOTICE_TONES.map((t) => (
            <Notice key={t} tone={t}>
              {tr("{tone}: the server browser is not running. Start it from Settings › Browser, or ask the agent to start it for you.", { tone: t })}
            </Notice>
          ))}
          <Notice tone="warn" action={<Button size="sm">{tr("Update")}</Button>} onClose={() => {}}>
            {tr("Taskdesk is 23 changes behind. Update now, tasks resume by themselves.")}
          </Notice>
          {NOTICE_TONES.map((t) => (
            <Notice key={t} tone={t} inline>
              {tr("{tone} inline: that token was not accepted.", { tone: t })}
            </Notice>
          ))}
        </div>
      </Section>

      <Section id="forms" title={tr("Form controls")}>
        <div className="dg-form">
          <label className="dg-field">
            <span>{tr("Text")}</span>
            <input type="text" className="plain" placeholder={tr("What needs doing")} />
          </label>
          <label className="dg-field">
            <span>{tr("Notes")}</span>
            <textarea className="plain" rows={2} placeholder={tr("Optional")} />
          </label>
          <div className="dg-field">
            <span>{tr("Select")}</span>
            <Select ariaLabel={tr("Example choice")} value={pick} onChange={setPick} options={[{ value: "a", label: "Opus" }, { value: "b", label: "Sonnet" }, { value: "c", label: "Haiku", disabled: true }]} />
          </div>
        </div>
        <div className="dg-line">
          <label className="dg-check">
            <Switch checked={on} onChange={(e) => setOn(e.target.checked)} /> {tr("Switch")}
          </label>
          <label className="dg-check">
            <input type="checkbox" defaultChecked /> {tr("Checkbox")}
          </label>
          <label className="dg-check">
            <input type="radio" name="dg-r" defaultChecked /> {tr("Radio")}
          </label>
          <label className="dg-check">
            <input type="checkbox" disabled /> {tr("Disabled")}
          </label>
        </div>
      </Section>

      <Section id="dialog" title={tr("Dialog")}>
        <div className="dg-line">
          <Button onClick={() => setDialog(true)}>{tr("Open a dialog")}</Button>
        </div>
        {dialog && (
          <Dialog onClose={() => setDialog(false)} className="dg-dialog">
            <h2>{tr("Archive this task?")}</h2>
            <p className="dialog-lede">{tr("It moves to the archive. Undo with Z.")}</p>
            <div className="dialog-bar">
              <Button variant="ghost" kbd="esc" onClick={() => setDialog(false)}>
                {tr("Cancel")}
              </Button>
              <Button variant="primary" onClick={() => setDialog(false)}>
                {tr("Archive##verb")}
              </Button>
            </div>
          </Dialog>
        )}
      </Section>

      <Section id="live" title={tr("Notices in place")} note={tr("The app's floating parts with long texts, so the design audit checks how they wrap at every width.")}>
        <div className="dg-live">
          <Toast toast={{ text: tr("Archived {title}", { title: `“${tr("Connect the Google account of the team and check the shared calendars")}”` }), undo: true, next: "x" }} onUndo={() => {}} onOpen={() => {}} onNext={() => {}} />
          {/* i18n-ignore: what the server says, as it says it */}
          <UpdatePanel feed={{ where: "server", phase: "installing", message: "Installing ff3862f again (the last install did not finish before the restart)." }} startedAt={Date.now()} onClose={() => {}} />
          {/* i18n-ignore */}
          <UpdatePanel feed={{ where: "server", phase: "failed", message: "pnpm install failed: ERR_PNPM_OUTDATED_LOCKFILE Cannot install with frozen-lockfile because pnpm-lock.yaml is not up to date" }} startedAt={Date.now()} onClose={() => {}} onRetry={() => {}} />
          <div className="dg-rail">
            <SetupRail onOpenSection={() => false} onTerminal={() => {}} flash={() => {}} />
          </div>
        </div>
      </Section>

      <Section id="icons" title={tr("Icons ({n})", { n: ICONS.length })} note={tr("web/icons.tsx. Use them by name: <Icon name=… />.")}>
        <input type="search" className="plain dg-filter" placeholder={tr("Filter icons")} aria-label={tr("Filter icons")} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="dg-icons">
          {icons.map((n) => (
            <div key={n} className="dg-icon" data-tip={n}>
              <Icon name={n} />
              <span>{n}</span>
            </div>
          ))}
        </div>
      </Section>
    </Page>
  );
}
