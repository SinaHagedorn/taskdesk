// The design gallery (#/design, G D, ⌘K "Design system"): every token of design/tokens.json and every shared part
// of web/ui.tsx in all its states, in the theme the computer uses (light or dark). It is the page the design audit
// (scripts/design-audit.mjs) and the screenshot check run on first, and the place to look before building new UI:
// docs/design-system.md.
import { useEffect, useState } from "react";
import { Page } from "./Page.tsx";
import { I } from "./icons.tsx";
import { Badge, Button, Dialog, Icon, IconButton, Kbd, Notice, Select, Spinner, Switch, type IconName } from "./ui.tsx";
import { BADGE_TONES, BUTTON_SIZES, BUTTON_VARIANTS, NOTICE_TONES } from "./ui/classes.ts";
import { groupTokens, type TokenRow } from "./designsystem.ts";
import { SetupRail } from "./SetupChecklist.tsx";
import { Toast } from "./Toast.tsx";
import { UpdatePanel } from "./UpdateProgress.tsx";

const groups = groupTokens();
const ICONS = Object.keys(I).filter((k) => typeof (I as Record<string, unknown>)[k] === "function").sort() as IconName[];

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
  return (
    <span className="dg-name">
      <code>--{r.name}</code>
      <span className="dg-val">{r.light === r.dark ? r.light : `${r.light} / ${r.dark}`}</span>
      {r.phone && <span className="dg-phone" data-tip="The phone apps use another value (design/tokens.json names why)">phone {r.phone}</span>}
    </span>
  );
}

export function DesignGallery({ onBack }: { onBack: () => void }) {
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
    <Page title="Design system" lede="The tokens and shared parts every screen uses. Source: design/tokens.json and web/ui.tsx." onBack={onBack} back={false} className="dg">
      <Section id="colors" title="Colors" note="Shown in the theme this computer uses. A value pair reads light / dark.">
        <div className="dg-swatches">
          {groups.colors.map((r) => (
            <div key={r.name} className="dg-swatch">
              <span className="dg-chip" style={{ background: `var(--${r.name})` }} />
              <Name r={r} />
            </div>
          ))}
        </div>
      </Section>

      <Section id="type" title="Type" note="The only font sizes of the app.">
        <div className="dg-rows">
          {groups.type.filter((r) => r.name.startsWith("fs-")).map((r) => (
            <div key={r.name} className="dg-row">
              <span className="dg-sample" style={{ fontSize: `var(--${r.name})` }}>Needs you · 3 tasks</span>
              <Name r={r} />
            </div>
          ))}
          {groups.type.filter((r) => r.name.startsWith("font-")).map((r) => (
            <div key={r.name} className="dg-row">
              <span className="dg-sample" style={{ fontFamily: `var(--${r.name})` }}>Taskdesk 0123456789</span>
              <Name r={r} />
            </div>
          ))}
        </div>
      </Section>

      <Section id="shape" title="Radii, spacing, shadows">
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

      <Section id="layers" title="Layers and motion" note="z-index 0–9 orders things inside one part; above that, use a layer.">
        <div className="dg-rows">
          {[...groups.layers, ...groups.motion, ...groups.other].map((r) => (
            <div key={r.name} className="dg-row">
              <Name r={r} />
            </div>
          ))}
        </div>
      </Section>

      <Section id="buttons" title="Buttons" note="One primary per area. Row actions outline, minor ones ghost, destructive ones danger.">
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
            Send
          </Button>
          <Button icon={<I.plus />}>New task</Button>
          <Button disabled>Disabled</Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
        </div>
        <div className="dg-line">
          <IconButton label="Archive">
            <I.archive />
          </IconButton>
          <IconButton label="Pinned" on>
            <I.pin />
          </IconButton>
          <IconButton label="Delete" danger>
            <I.trash />
          </IconButton>
          <IconButton label="Small" size="sm">
            <I.plus />
          </IconButton>
          <IconButton label="Disabled" disabled>
            <I.archive />
          </IconButton>
          <span className="dg-cap">icon buttons</span>
        </div>
      </Section>

      <Section id="states" title="Badges and states">
        <div className="dg-line">
          {BADGE_TONES.map((t) => (
            <Badge key={t} tone={t}>
              {t}
            </Badge>
          ))}
        </div>
        <div className="dg-line">
          <Spinner />
          <Spinner size="sm" />
          <Kbd>⌘K</Kbd>
          <Kbd>esc</Kbd>
        </div>
      </Section>

      <Section id="notices" title="Notices" note="<Notice tone>: a box for a state the person should know about; inline for an error under a field or in a row.">
        <div className="dg-stack">
          {NOTICE_TONES.map((t) => (
            <Notice key={t} tone={t}>
              {t}: the server browser is not running. Start it from Settings › Browser, or ask the agent to start it for you.
            </Notice>
          ))}
          <Notice tone="warn" action={<Button size="sm">Update</Button>} onClose={() => {}}>
            Taskdesk is 23 changes behind. Update now, tasks resume by themselves.
          </Notice>
          {NOTICE_TONES.map((t) => (
            <Notice key={t} tone={t} inline>
              {t} inline: that token was not accepted.
            </Notice>
          ))}
        </div>
      </Section>

      <Section id="forms" title="Form controls">
        <div className="dg-form">
          <label className="dg-field">
            <span>Text</span>
            <input type="text" className="plain" placeholder="What needs doing" />
          </label>
          <label className="dg-field">
            <span>Notes</span>
            <textarea className="plain" rows={2} placeholder="Optional" />
          </label>
          <div className="dg-field">
            <span>Select</span>
            <Select ariaLabel="Example choice" value={pick} onChange={setPick} options={[{ value: "a", label: "Opus" }, { value: "b", label: "Sonnet" }, { value: "c", label: "Haiku", disabled: true }]} />
          </div>
        </div>
        <div className="dg-line">
          <label className="dg-check">
            <Switch checked={on} onChange={(e) => setOn(e.target.checked)} /> Switch
          </label>
          <label className="dg-check">
            <input type="checkbox" defaultChecked /> Checkbox
          </label>
          <label className="dg-check">
            <input type="radio" name="dg-r" defaultChecked /> Radio
          </label>
          <label className="dg-check">
            <input type="checkbox" disabled /> Disabled
          </label>
        </div>
      </Section>

      <Section id="dialog" title="Dialog">
        <div className="dg-line">
          <Button onClick={() => setDialog(true)}>Open a dialog</Button>
        </div>
        {dialog && (
          <Dialog onClose={() => setDialog(false)} className="dg-dialog">
            <h2>Archive this task?</h2>
            <p className="dialog-lede">It moves to the archive. Undo with Z.</p>
            <div className="dialog-bar">
              <Button variant="ghost" kbd="esc" onClick={() => setDialog(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => setDialog(false)}>
                Archive
              </Button>
            </div>
          </Dialog>
        )}
      </Section>

      <Section id="live" title="Notices in place" note="The app's floating parts with long texts, so the design audit checks how they wrap at every width.">
        <div className="dg-live">
          <Toast toast={{ text: "Archived “Connect the Google account of the team and check the shared calendars”", undo: true, next: "x" }} onUndo={() => {}} onOpen={() => {}} onNext={() => {}} />
          <UpdatePanel feed={{ where: "server", phase: "installing", message: "Installing ff3862f again (the last install did not finish before the restart)." }} startedAt={Date.now()} onClose={() => {}} />
          <UpdatePanel feed={{ where: "server", phase: "failed", message: "pnpm install failed: ERR_PNPM_OUTDATED_LOCKFILE Cannot install with frozen-lockfile because pnpm-lock.yaml is not up to date" }} startedAt={Date.now()} onClose={() => {}} onRetry={() => {}} />
          <div className="dg-rail">
            <SetupRail onOpenSection={() => false} onTerminal={() => {}} flash={() => {}} />
          </div>
        </div>
      </Section>

      <Section id="icons" title={`Icons (${ICONS.length})`} note="web/icons.tsx. Use them by name: <Icon name=… />.">
        <input type="search" className="plain dg-filter" placeholder="Filter icons" aria-label="Filter icons" value={q} onChange={(e) => setQ(e.target.value)} />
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
