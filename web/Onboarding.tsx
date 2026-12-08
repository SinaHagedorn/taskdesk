// The welcome tour. First start: name, the agent connection (one model account), the shortcuts (a practice inbox
// where every step waits for the real key), then the app opens on the setup task: an agent sets up the rest with the
// person, its checklist on the right (SetupRail). From ⌘K › Welcome tour: how it works, the practice, tips.
import { keyText } from './keys.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type SetupInfo } from './api.ts';
import { I } from './icons.tsx';
import { isMultiplayer } from './team.ts';
import { ConnectModel } from './TourModel.tsx';
import { AllowMac, canAllowMac } from './AllowMac.tsx';
import { forgetScreen, keepScreen, resumeScreen } from './tourresume.ts';
import { isTyping } from './typing.ts';

const inElectron = navigator.userAgent.includes('Electron');
/** The desktop app's File › Change Server…: the start page with the field for a server's join link (electron/main.cjs). */
const joinServerApp = () => (inElectron ? (window as Window & { taskdeskApp?: { changeServer?: () => Promise<boolean> } }).taskdeskApp?.changeServer : undefined);

type Screen = 'hello' | 'use' | 'model' | 'computer' | 'access' | 'how' | 'practice' | 'ready';
// Computer use only where the Mac app can show its permissions (Mac, Electron): first the question whether agents may
// use apps on this computer at all ('computer'); only a yes shows the permissions it needs ('access'), a no asks nothing.
// 'use': everyday work or software development; it sets the Developer switch (web/features.ts, Settings › Features).
const FIRST_RUN: Screen[] = canAllowMac() ? ['hello', 'use', 'model', 'computer', 'access', 'practice'] : ['hello', 'use', 'model', 'practice'];
/** The answers of the "How will you use Taskdesk?" screen. */
const USES: { dev: boolean; key: string; title: string; about: string }[] = [
  { dev: false, key: '1', title: 'Everyday work', about: 'Research, email, documents, planning, errands. Taskdesk keeps folders, code and model details out of your way.' },
  { dev: true, key: '2', title: 'Software development', about: 'Agents work in your repositories: folders and branches on every task, the terminal, code changes and model details.' },
];
/** The answers of the "Should agents use apps on this computer?" screen. */
const COMPUTER: { on: boolean; key: string; title: string; about: string }[] = [
  { on: false, key: '1', title: 'Not now', about: 'Agents work in their own browser and with their own tools. Nothing on this computer asks for a permission. You can turn it on later in Settings › Features.' },
  { on: true, key: '2', title: 'Yes, let agents use apps here', about: 'For apps without a website. Agents click and type in the background with Cua Driver, never with your mouse. The next screen shows the two macOS permissions it needs.' },
];
const TOUR: Screen[] = canAllowMac() ? ['how', 'computer', 'access', 'practice', 'ready'] : ['how', 'practice', 'ready'];
/** What comes after the tour: the setup task (first start), a new task, or the app as it is. */
export type TourEnd = 'agent' | 'task' | 'none';

export function Onboarding({
  onFinish,
  firstRun = false,
  developer,
}: {
  onFinish: (then: TourEnd) => void;
  firstRun?: boolean;
  /** The saved Developer switch: the tour from ⌘K (no 'use' screen) words the steps for it. */
  developer?: boolean;
}) {
  const SCREENS = firstRun ? FIRST_RUN : TOUR;
  // First start: go on where the tour was before a restart (macOS reopens the app after some permissions).
  const store = typeof localStorage === 'undefined' ? null : localStorage;
  const [screen, setScreen] = useState<Screen>(() => (firstRun ? resumeScreen(SCREENS, store) : SCREENS[0]));
  useEffect(() => {
    if (firstRun) keepScreen(screen, store);
  }, [firstRun, screen, store]);
  const [name, setName] = useState('');
  const [setup, setSetup] = useState<SetupInfo | null>(null);
  // A model choice is open on the agent connection: its fields and terminal own the keys.
  const [connecting, setConnecting] = useState(false);
  // The answer of the 'computer' screen (null: not picked yet). No: the permissions screen is left out.
  const [cu, setCu] = useState<boolean | null>(null);
  // The answer of the 'use' screen (null: not picked yet).
  const [dev, setDev] = useState<boolean | null>(null);
  // For the wording only: the pick on the 'use' screen, else the saved switch.
  const devWords = dev ?? developer ?? true;
  const server = setup?.mode === 'server';
  // Server-wide setup (/etc/taskdesk/env) is the admin's; an older server without caps: as before.
  const admin = setup?.caps?.admin !== false;

  const load = useCallback(() => {
    api
      .setup()
      .then((s) => {
        setSetup(s);
        setName((n) => n || s.name);
      })
      .catch(() => {});
  }, []);
  useEffect(load, [load]);
  // On the agent connection: check again every few seconds, so the tour goes on once a model is connected.
  useEffect(() => {
    if (screen !== 'model') return;
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [screen, load]);
  const ready = !!setup && (setup.models ? setup.models.ready : setup.claude && !!setup.login);
  // Resumed past the agent connection but no model works (any more): back to it, it is the one mandatory step.
  useEffect(() => {
    if (firstRun && setup && !ready && SCREENS.indexOf(screen) > SCREENS.indexOf('model')) setScreen('model');
  }, [firstRun, setup, ready, SCREENS, screen]);

  const finish = useCallback(
    (then: TourEnd) => {
      // Instant: the tour ends at once; the settings save in the background.
      forgetScreen(store);
      onFinish(then);
      void api.saveSettings({ name: name.trim() || setup?.name, onboarded: true }).catch(() => {});
    },
    [name, setup, onFinish, store],
  );
  // First start: the end is the setup task, as soon as a model can run it.
  // The model connection is the one mandatory step: on first start the tour cannot end (skip, esc) before a model is connected.
  const end = useCallback(() => {
    if (firstRun && !ready) return;
    finish(firstRun ? 'agent' : 'none');
  }, [finish, firstRun, ready]);

  const next = useCallback(() => {
    const i = SCREENS.indexOf(screen);
    // The name is kept as soon as the person goes on, so a restart later in the tour does not ask it again.
    if (screen === 'hello') void api.saveSettings({ name: name.trim() || setup?.name }).catch(() => {});
    const to = SCREENS[i + 1] === 'access' && cu === false ? i + 2 : i + 1;
    if (to > SCREENS.length - 1) return end();
    setScreen(SCREENS[to]);
  }, [SCREENS, screen, end, name, setup, cu]);
  // Computer use or not: saved at once (Settings › Features › Computer use), then on; a no skips the permissions.
  const pickComputer = useCallback(
    (on: boolean) => {
      setCu(on);
      void api.saveSettings({ features: { computerUse: on } }).catch(() => {});
      // The setup checklist follows: a no declines its computer-use item, so its agent does not ask again.
      void api.setupItem('cua', on ? 'unskip' : 'decline').catch(() => {});
      const i = SCREENS.indexOf(screen);
      const to = !on && SCREENS[i + 1] === 'access' ? i + 2 : i + 1;
      if (to > SCREENS.length - 1) return end();
      setScreen(SCREENS[to]);
    },
    [SCREENS, screen, end],
  );
  // Everyday work or software development: saved at once as the Developer switch, then on to the next screen.
  const pickUse = useCallback(
    (d: boolean) => {
      setDev(d);
      void api.saveSettings({ features: { developer: d } }).catch(() => {});
      next();
    },
    [next],
  );
  const back = useCallback(() => {
    setScreen((s) => {
      const i = SCREENS.indexOf(s);
      const to = SCREENS[i - 1] === 'access' && cu === false ? i - 2 : i - 1;
      return SCREENS[Math.max(0, to)];
    });
  }, [SCREENS, cu]);

  // Every key belongs to the tour while it is open: nothing reaches the app behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen === 'model' && connecting && !ready) return;
      e.stopPropagation();
      if (screen === 'computer' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const c = COMPUTER.find((x) => x.key === e.key);
        if (c) {
          e.preventDefault();
          pickComputer(c.on);
          return;
        }
        if (e.key === 'Enter' && cu === null) {
          e.preventDefault();
          return;
        }
      }
      if (screen === 'use' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const u = USES.find((x) => x.key === e.key);
        if (u) {
          e.preventDefault();
          pickUse(u.dev);
          return;
        }
        if (e.key === 'Enter' && dev === null) {
          e.preventDefault();
          return;
        }
      }
      // The practice handles its own keys, Esc too (a step may want it; else it skips the rest of the tour).
      if (screen === 'practice') return;
      const typing = isTyping(e);
      // J: this computer's agents need no model of their own when a server runs them: join that server instead.
      const join = joinServerApp();
      if (screen === 'model' && !ready && !server && join && !typing && e.key.toLowerCase() === 'j' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void join();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (screen === 'model' && !ready) return;
        if (screen !== 'ready') next();
        return;
      }
      if (typing) return;
      if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
        e.preventDefault();
        back();
      } else if (screen === 'ready' && e.key.toLowerCase() === 'c' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        finish('task');
      } else if (e.key === 'Escape') {
        // Esc skips the rest of the tour (on the last screen: "look around first").
        e.preventDefault();
        end();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [screen, name, setup, ready, connecting, next, back, finish, end, dev, pickUse, server, cu, pickComputer]);

  const first = (name.trim() || setup?.name || '').split(/\s+/)[0];

  return (
    <div className="tour">
      <div className="drag-strip" />
      <div className="tour-top">
        <span className="tour-brand">
          <svg className="tour-logo" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray="60.9 27.0" transform="rotate(-112 24 24)" /><circle cx="11.1" cy="18.5" r="4.5" fill="var(--live)" /></svg> Taskdesk
        </span>
        <span className="tour-dots" aria-label={`Step ${SCREENS.indexOf(screen) + 1} of ${SCREENS.length}`}>
          {SCREENS.map((s) => (
            <span key={s} className={`tour-dot ${s === screen ? 'on' : SCREENS.indexOf(s) < SCREENS.indexOf(screen) ? 'done' : ''}`} />
          ))}
        </span>
        {(!firstRun || ready) && (
          <button type="button" className="tour-skip" onClick={end} title="Skip the tour (esc)">
            Skip <kbd>esc</kbd>
          </button>
        )}
      </div>

      <div className={`tour-body ${screen === 'practice' ? 'wide' : ''}`} key={screen}>
        {screen === 'hello' && (
          <section className="tour-card">
            <p className="tour-eyebrow">Welcome</p>
            <h1>Hi{first ? ` ${first}` : ''}. Let’s get you set up.</h1>
            <p className="tour-lede">
              Taskdesk is your desk for AI agents: Claude Code, OpenAI Codex, Google Antigravity or any model through OpenRouter or on your own computer. You hand over a task, an agent works on it in the background, and you only hear back when it is done or truly needs you. Think of it as an inbox where
              the emails do the work.
            </p>
            <label className="tour-field">
              <span>What should your agents call you?</span>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Your first name" maxLength={40} />
            </label>
            <p className="tour-note">They use it when they ask you something. Two minutes, then you are ready.</p>
            <Footer onNext={next} />
          </section>
        )}

        {screen === 'use' && (
          <section className="tour-card">
            <p className="tour-eyebrow">Your work</p>
            <h1>How will you use Taskdesk?</h1>
            <p className="tour-lede">Taskdesk shows what fits your work. You can change it any time in Settings › Features.</p>
            <div className="tour-uses" role="radiogroup" aria-label="How will you use Taskdesk?">
              {USES.map((u) => (
                <button
                  key={u.key}
                  type="button"
                  role="radio"
                  aria-checked={dev === u.dev}
                  className={`tour-use ${dev === u.dev ? 'on' : ''}`}
                  onClick={() => pickUse(u.dev)}
                  title={`${u.title} (${u.key})`}
                >
                  <kbd>{u.key}</kbd>
                  <b>{u.title}</b>
                  <span>{u.about}</span>
                </button>
              ))}
            </div>
            <div className="tour-foot">
              <button type="button" className="btn ghost" onClick={back}>
                Back <kbd>←</kbd>
              </button>
              <span className="tour-wait">Pick one to go on</span>
            </div>
          </section>
        )}

        {screen === 'computer' && (
          <section className="tour-card">
            <p className="tour-eyebrow">This computer</p>
            <h1>Should agents use apps on this computer?</h1>
            <p className="tour-lede">Most tasks need no apps on your computer. Say yes only if agents should work in apps here, for example a desktop app without a website.</p>
            <div className="tour-uses" role="radiogroup" aria-label="Should agents use apps on this computer?">
              {COMPUTER.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={cu === c.on}
                  className={`tour-use ${cu === c.on ? 'on' : ''}`}
                  onClick={() => pickComputer(c.on)}
                  title={`${c.title} (${c.key})`}
                >
                  <kbd>{c.key}</kbd>
                  <b>{c.title}</b>
                  <span>{c.about}</span>
                </button>
              ))}
            </div>
            <div className="tour-foot">
              <button type="button" className="btn ghost" onClick={back}>
                Back <kbd>←</kbd>
              </button>
              <span className="tour-wait">Pick one to go on</span>
            </div>
          </section>
        )}

        {screen === 'access' && (
          <section className="tour-card">
            <p className="tour-eyebrow">Computer use</p>
            <h1>Allow computer use on this computer.</h1>
            <p className="tour-lede">
              macOS asks for two permissions for Cua Driver, the helper agents use for apps. Press Allow: a window walks you through both, and the tick turns on by itself.
            </p>
            <AllowMac only="computer" />
            <Footer onNext={next} onBack={back} />
          </section>
        )}

        {screen === 'how' && (
          <section className="tour-card">
            <p className="tour-eyebrow">How it works</p>
            <h1>One task, one agent, zero babysitting.</h1>
            <ol className="tour-steps">
              <li>
                <span className="tour-num">1</span>
                <span>
                  <b>You start a task</b> with <kbd>C</kbd>: say what you want{devWords ? ' and pick a folder' : ''}. Each task is a normal agent session{devWords ? ' in that folder' : ''}, on the engine you pick: Claude Code, Codex, Antigravity or a model through OpenRouter or on your own machine.
                </span>
              </li>
              <li>
                <span className="tour-num">2</span>
                <span>
                  <b>The agent works</b> on its own: {devWords ? 'code, tests, checks' : 'research, writing, web work'} in {server ? 'a headless browser' : 'Chrome'}. When it stops early, a second, small model call (the <i>orchestrator</i>) reads the stop and sends it back to work if it does not really need you.
                </span>
              </li>
              <li>
                <span className="tour-num">3</span>
                <span>
                  <b>You get a card</b> only for real decisions, logins, approvals and finished work. Those land in <b>Needs you</b>. Everything else stays in <b>Working</b>.
                </span>
              </li>
            </ol>
            <div className="tour-tabs">
              <span className="tour-tab on">Active</span>
              <span className="tour-tab">Archive</span>
              <span className="tour-tabs-note">In the sidebar: Active lists Needs you on top and Working below. Scheduled and To-dos sit just above.</span>
            </div>
            <Footer onNext={next} onBack={back} />
          </section>
        )}

        {screen === 'model' && (
          <section className="tour-card">
            <p className="tour-eyebrow">Agent connection</p>
            <h1>{ready ? 'Your agents can think.' : 'Connect the model your agents use.'}</h1>
            <p className="tour-lede">
              {ready
                ? 'That is all Taskdesk needs from you now. Next the shortcuts, then an agent sets up the rest with you.'
                : 'Each task is an agent session. Pick the account it thinks with and connect it right here. The agent then sets up the rest with you.'}
            </p>
            {!setup ? (
              <p className="muted">Checking…</p>
            ) : (
              ready && (
                <ul className="tour-checks">
                  {(setup.models?.which ?? [setup.login?.email ?? 'Claude']).map((m) => (
                    <Check key={m} ok label={m} detail={m === 'Claude' && setup.login ? [setup.login.email, setup.login.plan].filter(Boolean).join(' · ') : 'Ready'} fix="" />
                  ))}
                </ul>
              )
            )}
            {setup && !ready && (
              <>
                {!setup.claude && !server && (
                  <p className="tm-note">
                    Claude Code is not installed yet. Claude, OpenRouter and local models run on it (Codex and Antigravity bring their own): <code>curl -fsSL https://claude.ai/install.sh | bash</code>
                  </p>
                )}
                <ConnectModel server={server} shared={isMultiplayer()} admin={admin} onKeys={setConnecting} />
                {!server && joinServerApp() && (
                  <p className="tm-note">
                    Have a Taskdesk server? Its agents run there, with the server’s model accounts: join it with the link its setup gave you (taskdesk://join?…).{' '}
                    <button type="button" className="btn sm" onClick={() => void joinServerApp()?.()} data-tip="Paste your server's join link · J">
                      Join your server <kbd>J</kbd>
                    </button>
                  </p>
                )}
              </>
            )}
            {ready ? (
              <Footer onNext={next} onBack={back} />
            ) : (
              <div className="tour-foot">
                <button type="button" className="btn ghost" onClick={back}>
                  Back
                </button>
                {/* No way on without a model: it is the one mandatory step. */}
                <span className="tour-wait">Connect one to go on</span>
              </div>
            )}
          </section>
        )}

        {screen === 'practice' && <Practice onDone={next} onEnd={end} />}

        {screen === 'ready' && (
          <section className="tour-card">
            <p className="tour-eyebrow">You’re ready</p>
            <h1>Nice work{first ? `, ${first}` : ''}. Now a real one.</h1>
            <p className="tour-lede">A few things that help in the first days:</p>
            <ul className="tour-tips">
              <li>
                <b>Write tasks like you would to a colleague.</b> What you want, where, and how you know it is done. The agent asks if something is unclear.
              </li>
              {server ? (
                <li>
                  <b>Agents test in headless browsers</b> on the server and show you screenshots and videos. <b>Bottom left</b> shows the Claude login and your connectors; <kbd>⇧A</kbd> shows each account's usage.
                </li>
              ) : (
                <>
                  <li>
                    <b>Bottom left</b> shows the Claude login{inElectron && setup?.chrome !== false ? ', the Chrome profile' : ''} and your connectors. <kbd>⇧A</kbd> shows the usage that is left.
                  </li>
                </>
              )}
              <li>
                <b>Forgot a key?</b> <kbd>?</kbd> lists all of them, <kbd>⌘K</kbd> finds every command, also this tour again.
              </li>
            </ul>
            <div className="tour-cta">
              <button type="button" className="btn primary lg" onClick={() => finish('task')}>
                <I.plus /> Start your first task <kbd>C</kbd>
              </button>
              <button type="button" className="btn ghost" onClick={() => finish('none')}>
                Look around first <kbd>esc</kbd>
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}


function Footer({ onNext, onBack, label = 'Continue' }: { onNext: () => void; onBack?: () => void; label?: string }) {
  return (
    <div className="tour-foot">
      {onBack ? (
        <button type="button" className="btn ghost" onClick={onBack}>
          Back <kbd>←</kbd>
        </button>
      ) : (
        <span />
      )}
      <button type="button" className="btn primary" onClick={onNext}>
        {label} <kbd>↵</kbd>
      </button>
    </div>
  );
}

function Check({ ok, warn, label, detail, fix }: { ok: boolean; warn?: boolean; label: string; detail: string; fix: string }) {
  const cls = ok ? 'ok' : warn ? 'warn' : 'bad';
  return (
    <li className={`tour-check ${cls}`}>
      <span className="tour-check-mark">{ok ? <I.check /> : warn ? '·' : '!'}</span>
      <span className="tour-check-text">
        <b>{label}</b>
        <span>{detail}</span>
        {!ok && <span className="tour-fix">{fix}</span>}
      </span>
    </li>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Practice: a small inbox with demo tasks. Each step names one shortcut and waits until it is pressed.

type DemoTask = {
  id: string;
  title: string;
  folder: string;
  kind: 'ask' | 'done' | 'reply';
  tab: 'input' | 'working' | 'archived';
  text: string;
  options?: string[];
};

const DEMO: DemoTask[] = [
  {
    id: 'a',
    title: 'Fix the signup button on phones',
    folder: 'webshop',
    kind: 'ask',
    tab: 'input',
    text: 'The button is cut off below 380 px. Should it take the full width on phones?',
    options: ['Yes, full width (Recommended)', 'No, keep it small and wrap the text'],
  },
  {
    id: 'b',
    title: 'Weekly bug report from Linear',
    folder: 'ops',
    kind: 'done',
    tab: 'input',
    text: 'Done. 14 new bugs this week, 3 urgent. The report is in docs/reports/week-46.md, and I posted the summary to the issue.',
  },
  {
    id: 'c',
    title: 'Update the pricing page copy',
    folder: 'website',
    kind: 'reply',
    tab: 'input',
    text: 'I rewrote the three plan cards. What price should the Pro plan show per month?',
  },
];

type Step = {
  id: string;
  say: string;
  keys: string[];
  /** Check a key press; return true when it is the one the step wants. */
  match: (e: KeyboardEvent) => boolean;
};

const plain = (e: KeyboardEvent) => !e.metaKey && !e.ctrlKey && !e.altKey;
const STEP: Record<string, Step> = Object.fromEntries(
  ([
    { id: 'down', say: 'Move to the next task.', keys: ['J'], match: (e) => plain(e) && (e.key.toLowerCase() === 'j' || e.key === 'ArrowDown') },
    { id: 'archive', say: 'This one is done. Archive it.', keys: ['E'], match: (e) => plain(e) && e.key.toLowerCase() === 'e' },
    { id: 'option', say: 'The agent asks you something. Pick the first answer.', keys: ['1'], match: (e) => plain(e) && e.key === '1' },
    { id: 'palette', say: 'Every command is one search away.', keys: ['⌘', 'K'], match: (e) => (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' },
    { id: 'close', say: 'Close it again.', keys: ['esc'], match: (e) => e.key === 'Escape' },
    { id: 'undo', say: 'Archived too fast? Undo it.', keys: ['Z'], match: (e) => plain(e) && e.key.toLowerCase() === 'z' },
    { id: 'archive2', say: 'All read. Archive it again.', keys: ['E'], match: (e) => plain(e) && e.key.toLowerCase() === 'e' },
    { id: 'reply', say: 'This agent needs a few words. Open the reply box.', keys: ['↵'], match: (e) => plain(e) && e.key === 'Enter' },
    { id: 'send', say: 'Write an answer, then send it.', keys: ['↵'], match: () => false },
    { id: 'goto', say: 'Nothing needs you anymore. Go to Working.', keys: ['G', 'W'], match: () => false },
    { id: 'help', say: 'Last one: the list of all keys.', keys: ['?'], match: (e) => e.key === '?' || (e.shiftKey && e.code === 'Slash') },
    { id: 'close2', say: 'That’s it. Close the list.', keys: ['esc'], match: (e) => e.key === 'Escape' },
  ] as Step[]).map((s) => [s.id, s]),
);
// The basics everyone learns: move, archive, answer, find any command. The rest is optional (M after the basics).
const BASICS: Step[] = ['down', 'archive', 'option', 'palette', 'close'].map((id) => STEP[id]);
const MORE: Step[] = ['undo', 'archive2', 'reply', 'send', 'goto', 'help', 'close2'].map((id) => STEP[id]);
/** The shortcuts the basics teach, for the done line. */
const BASIC_KEYS = 'J, E, 1 and ⌘K';

const WHY: Record<string, string> = {
  down: 'J and K move through the list, like in Gmail or Superhuman. The arrow keys work too.',
  archive: 'E archives. The agent stops; its session stays, so you can come back to it later.',
  option: 'Number keys pick the options and run the commands an agent offers. The agent goes on right away.',
  undo: 'Z puts back the last archive or reminder.',
  archive2: 'Inbox zero is the goal: everything you read either gets an answer or goes to the archive.',
  reply: '↵ opens the reply box. While it is open, letters are text, never shortcuts.',
  send: '↵ sends and the task goes back to Working. ⌥↵ sends and keeps you in the chat for a quick back and forth.',
  goto: 'G then a letter jumps to a tab: G I Needs you, G W Working, G A Archive. ⌘1 to ⌘5 work too.',
  palette: '⌘K finds every action, also those without their own key.',
  close: 'esc always closes the top dialog or leaves a text field.',
  help: '? shows every shortcut. You do not need to learn them all today.',
  close2: '',
};

function Practice({ onDone, onEnd }: { onDone: () => void; onEnd: () => void }) {
  const [step, setStep] = useState(0);
  // After the basics: the person picks whether to learn the other keys too.
  const [more, setMore] = useState(false);
  const STEPS = more ? [...BASICS, ...MORE] : BASICS;
  const [tasks, setTasks] = useState(DEMO);
  const [tab, setTab] = useState<'input' | 'working'>('input');
  const [sel, setSel] = useState(0);
  const [composer, setComposer] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<'palette' | 'help' | null>(null);
  const [miss, setMiss] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const gAt = useRef(0);
  const lastArchived = useRef<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const cur = STEPS[step];

  const list = useMemo(() => tasks.filter((t) => t.tab === tab), [tasks, tab]);
  const selected = list[Math.min(sel, Math.max(0, list.length - 1))];

  const say = (t: string) => {
    setToast(t);
    window.setTimeout(() => setToast((x) => (x === t ? null : x)), 1800);
  };
  const advance = useCallback(() => {
    setMiss(0);
    setStep((s) => s + 1);
  }, []);
  const moveTo = (id: string, to: DemoTask['tab']) => setTasks((l) => l.map((t) => (t.id === id ? { ...t, tab: to } : t)));

  useEffect(() => {
    if (more && step >= STEPS.length) {
      const t = window.setTimeout(onDone, 700);
      return () => window.clearTimeout(t);
    }
  }, [more, step, STEPS.length, onDone]);

  const send = () => {
    const text = (composer ?? '').trim();
    if (!text || !selected) return;
    setAnswers((a) => ({ ...a, [selected.id]: text }));
    moveTo(selected.id, 'working');
    setComposer(null);
    setSel(0);
    say('Sent. The agent goes on.');
    advance();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (['Shift', 'Meta', 'Control', 'Alt', 'CapsLock'].includes(e.key)) return;
      // Esc skips the rest of the tour, as on every screen, unless this step wants Esc.
      if (e.key === 'Escape' && !cur?.match(e)) {
        e.preventDefault();
        onEnd();
        return;
      }
      // S skips the practice on every step (not while typing an answer).
      if (cur?.id !== 'send' && plain(e) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onDone();
        return;
      }
      // The basics are done: ↵ goes on, M learns the other keys.
      if (!cur) {
        if (more) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          onDone();
        } else if (plain(e) && e.key.toLowerCase() === 'm') {
          e.preventDefault();
          setMore(true);
        }
        return;
      }
      // Typing in the reply box.
      if (cur.id === 'send') {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          if ((composer ?? '').trim()) send();
          else setMiss((m) => m + 1);
        }
        return;
      }
      if (cur.id === 'goto') {
        e.preventDefault();
        if (plain(e) && e.key.toLowerCase() === 'g') {
          gAt.current = Date.now();
          return;
        }
        if (plain(e) && e.key.toLowerCase() === 'w' && Date.now() - gAt.current < 1500) {
          setTab('working');
          setSel(0);
          advance();
          return;
        }
        setMiss((m) => m + 1);
        return;
      }
      if (!cur.match(e)) {
        if (e.key !== 'Tab') e.preventDefault();
        setMiss((m) => m + 1);
        return;
      }
      e.preventDefault();
      switch (cur.id) {
        case 'down':
          setSel(1);
          break;
        case 'option':
          setAnswers((a) => ({ ...a, a: DEMO[0].options![0] }));
          moveTo('a', 'working');
          setSel(0);
          say('Answered. The agent goes on.');
          break;
        case 'archive':
        case 'archive2':
          lastArchived.current = 'b';
          moveTo('b', 'archived');
          setSel(0);
          say('Archived. Z to undo.');
          break;
        case 'undo':
          if (lastArchived.current) moveTo(lastArchived.current, 'input');
          setSel(0);
          say('Back in Needs you.');
          break;
        case 'reply':
          setComposer('');
          window.setTimeout(() => boxRef.current?.focus(), 0);
          break;
        case 'palette':
          setOverlay('palette');
          break;
        case 'help':
          setOverlay('help');
          break;
        case 'close':
        case 'close2':
          setOverlay(null);
          break;
      }
      advance();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [cur, composer, advance, more, onDone, onEnd]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = { input: tasks.filter((t) => t.tab === 'input').length, working: tasks.filter((t) => t.tab === 'working').length };
  const doneSteps = Math.min(step, STEPS.length);

  return (
    <div className="practice">
      <div className="coach">
        <p className="tour-eyebrow">
          Practice · {doneSteps} of {STEPS.length}
        </p>
        <h1 className="coach-title">Your hands stay on the keyboard.</h1>
        <p className="tour-lede">This inbox is a demo with made-up tasks. Four keys get you through your day; every step waits for the real key, so your fingers learn it once.</p>
        <div className="coach-bar">
          <div style={{ width: `${(doneSteps / STEPS.length) * 100}%` }} />
        </div>
        {cur ? (
          <div className={`coach-step ${miss ? 'miss' : ''}`} key={`${cur.id}-${miss}`}>
            <div className="coach-say">{cur.say}</div>
            <div className="coach-keys">
              {cur.id === 'send' ? <span className="coach-or">type, then</span> : null}
              {cur.keys.map((k, i) => (
                <span key={k + i} className="coach-flow">
                  {i > 0 && <span className="coach-then">{cur.id === 'goto' ? 'then' : '+'}</span>}
                  <kbd className="keycap">{k}</kbd>
                </span>
              ))}
            </div>
            {miss > 0 && <div className="coach-miss">{miss > 2 ? `Press ${cur.keys.join(cur.id === 'goto' ? ', then ' : ' + ')} on your keyboard.` : 'Not that one. Try again.'}</div>}
            {WHY[cur.id] && <p className="coach-why">{keyText(WHY[cur.id])}</p>}
          </div>
        ) : more ? (
          <div className="coach-step">
            <div className="coach-say">
              <I.check /> All keys done.
            </div>
          </div>
        ) : (
          <div className="coach-step">
            <div className="coach-say">
              <I.check /> That’s the basics: {BASIC_KEYS}.
            </div>
            <p className="coach-why">Undo, reply, jumping between tabs and the list of all keys are optional. ? shows every key any time.</p>
            <div className="coach-choice">
              <button type="button" className="btn primary" onClick={onDone}>
                Continue <kbd>↵</kbd>
              </button>
              <button type="button" className="btn ghost" onClick={() => setMore(true)} title="Learn the other keys too (M)">
                Learn more keys <kbd>M</kbd>
              </button>
            </div>
          </div>
        )}
        {cur && (
          <button type="button" className="btn ghost coach-skip" onClick={onDone} title="Skip the practice (S)">
            Skip practice <kbd>S</kbd>
          </button>
        )}
        <ol className="coach-list">
          {STEPS.map((s, i) => (
            <li key={s.id} className={i < step ? 'done' : i === step ? 'on' : ''}>
              <span className="coach-list-keys">{s.keys.join(s.id === 'goto' ? ' ' : '')}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="demo" aria-label="Demo inbox">
        <div className="demo-side">
          <div className="demo-tabs">
            <span className={tab === 'input' ? 'on' : ''}>
              Needs you {counts.input > 0 && <b>{counts.input}</b>}
            </span>
            <span className={tab === 'working' ? 'on' : ''}>
              Working {counts.working > 0 && <i>{counts.working}</i>}
            </span>
            <span>Archive</span>
          </div>
          <div className="demo-list">
            {list.length === 0 && <div className="demo-empty">Nothing needs you.</div>}
            {list.map((t, i) => (
              <div key={t.id} className={`demo-row ${t === selected ? 'sel' : ''}`}>
                {t.tab === 'working' ? <span className="spin" /> : <span className={`mark ${t.kind === 'done' ? 'ring' : 'needs'}`} />}
                <span className="demo-row-text">
                  <span className="demo-row-title">{t.title}</span>
                  <span className="demo-row-meta">
                    {t.folder} · {t.tab === 'working' ? 'working' : t.kind === 'ask' ? 'question' : t.kind === 'done' ? 'done' : 'question'}
                  </span>
                </span>
                <span className="demo-row-time">{i + 2}m</span>
              </div>
            ))}
          </div>
        </div>
        <div className="demo-main">
          {selected ? (
            <>
              <div className="demo-head">
                <b>{selected.title}</b>
                <span className="muted">~/{selected.folder}</span>
              </div>
              <div className="demo-chat">
                <div className="demo-bubble">
                  {selected.kind === 'done' ? 'Make the weekly report from our Linear bugs.' : selected.kind === 'ask' ? 'The signup button breaks on small phones, fix it.' : 'Make the pricing page copy shorter and clearer.'}
                </div>
                {selected.tab === 'working' ? (
                  <>
                    {answers[selected.id] && <div className="demo-bubble">{answers[selected.id]}</div>}
                    <div className="demo-working">
                      <span className="spin" /> Working on it…
                    </div>
                  </>
                ) : (
                  <div className={`demo-card ${selected.kind}`}>
                    <div className="demo-card-k">{selected.kind === 'done' ? 'Done' : 'Question'}</div>
                    <div>{selected.text}</div>
                    {selected.options && (
                      <div className="demo-opts">
                        {selected.options.map((o, i) => (
                          <span key={o} className={`demo-opt ${cur?.id === 'option' && i === 0 ? 'hot' : ''}`}>
                            <kbd>{i + 1}</kbd> {o}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
              {composer !== null && (
                <div className="demo-composer">
                  <textarea
                    ref={boxRef}
                    value={composer}
                    onChange={(e) => setComposer(e.target.value)}
                    placeholder="For example: $29 per month"
                    rows={2}
                  />
                  <span className="hint">
                    <kbd>↵</kbd> send
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="demo-empty big">Nothing needs you. Your agents have it.</div>
          )}
          {overlay === 'palette' && (
            <div className="demo-overlay">
              <div className="demo-pal">
                <div className="demo-pal-q">Type a command…</div>
                {[
                  ['New task', 'C'],
                  ['Remind me later…', 'H'],
                  ['Terminal in the task folder', 'T'],
                  ['Switch the Claude account…', '⇧A'],
                  ['Welcome tour', ''],
                ].map(([l, k]) => (
                  <div key={l} className="demo-pal-row">
                    <span>{l}</span>
                    {k && <kbd>{k}</kbd>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {overlay === 'help' && (
            <div className="demo-overlay">
              <div className="demo-pal">
                <div className="demo-pal-q">Keyboard</div>
                {[
                  ['C', 'New task'],
                  ['J / K', 'Next / previous task'],
                  ['↵', 'Reply'],
                  ['1 – 9', 'Pick an option'],
                  ['E · Z', 'Archive · undo'],
                  ['H', 'Remind me later'],
                  ['T', 'Terminal'],
                  ['⌘\\', 'Details panel'],
                ].map(([k, l]) => (
                  <div key={k} className="demo-pal-row">
                    <span>{l}</span>
                    <kbd>{k}</kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
          {toast && <div className="demo-toast">{toast}</div>}
        </div>
      </div>
    </div>
  );
}
