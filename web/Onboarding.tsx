// The welcome tour. First start: name, the agent connection (one model account), GitHub (optional), the shortcuts (a practice inbox
// where every step waits for the real key), then the app opens on the setup task: an agent sets up the rest with the
// person, its checklist on the right (SetupRail). From ⌘K › Welcome tour: optional computer permissions, then practice and tips.
import { keyText, modKey } from './keys.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type OnboardingState, type SetupInfo } from './api.ts';
import { I } from './icons.tsx';
import { isMultiplayer } from './team.ts';
import { ConnectModel, TOUR_MODEL_NEXT } from './TourModel.tsx';
import { ConnectGithub } from './TourGithub.tsx';
import { AllowMac, canAllowMac } from './AllowMac.tsx';
import { forgetScreen, keepScreen, resumeScreen } from './tourresume.ts';
import { isTyping } from './typing.ts';

const inElectron = navigator.userAgent.includes('Electron');
/** The desktop app's File › Change Server…: the start page with the field for a server's join link (electron/main.cjs). */
const joinServerApp = () => (inElectron ? (window as Window & { taskdeskApp?: { changeServer?: () => Promise<boolean> } }).taskdeskApp?.changeServer : undefined);

type Screen = 'hello' | 'use' | 'model' | 'github' | 'computer' | 'access' | 'practice' | 'ready';
// Computer use only where the Mac app can show its permissions (Mac, Electron): first the question whether agents may
// use apps on this computer at all ('computer'); only a yes shows the permissions it needs ('access'), a no asks nothing.
// 'use': everyday work or software development; it sets the Developer switch (web/features.ts, Settings › Features).
const FIRST_RUN: Screen[] = canAllowMac() ? ['hello', 'use', 'model', 'github', 'computer', 'access', 'practice'] : ['hello', 'use', 'model', 'github', 'practice'];
/** The answers of the "How will you use Taskdesk?" screen. */
const USES: { id: 'everyday' | 'dev'; key: string; title: string; about: string }[] = [
  { id: 'everyday', key: '1', title: 'Everyday work', about: 'Research, email, documents, planning, errands. Taskdesk keeps folders, code and model details out of your way.' },
  { id: 'dev', key: '2', title: 'Software development', about: 'Agents work in your repositories: folders and branches on every task, the terminal, code changes and model details.' },
];
/** The answers of the "Should agents use apps on this computer?" screen. */
const COMPUTER: { on: boolean; key: string; title: string; about: string }[] = [
  { on: false, key: '1', title: 'Not now', about: 'Agents work in their own browser and with their own tools. Nothing on this computer asks for a permission. You can turn it on later in Settings › Features.' },
  { on: true, key: '2', title: 'Yes, let agents use apps here', about: 'For apps without a website. Agents click and type in the background with Cua Driver, never with your mouse. The next screen shows the two macOS permissions it needs.' },
];
const TOUR: Screen[] = canAllowMac() ? ['computer', 'access', 'practice', 'ready'] : ['practice', 'ready'];
/** What comes after the tour: the setup task (first start), a new task, or the app as it is. */
export type TourEnd = 'agent' | 'task' | 'none';

export function Onboarding({
  onFinish,
  firstRun = false,
}: {
  /** `task`: the setup task an outside agent already started when it finished the tour. */
  onFinish: (then: TourEnd, task?: string) => void;
  firstRun?: boolean;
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
  // The tour's state on the server (server/onboarding.ts, first start only): an outside agent can do or skip a step
  // there (POST /api/onboarding), and the open tour follows it. `remote` false: an older server without it (local storage only).
  const remote = useRef<boolean | null>(null);
  const last = useRef<OnboardingState | null>(null);
  // The server's mark of the screen shown, as it was when the screen opened: only a new mark by an agent moves the tour.
  const base = useRef<{ screen: Screen; mark: string } | null>(null);
  const markOf = (st: OnboardingState | null, s: Screen) => {
    const m = st?.steps.find((x) => x.id === s);
    return m ? `${m.state}:${m.at ?? ''}` : '';
  };
  useEffect(() => {
    base.current = { screen, mark: markOf(last.current, screen) };
  }, [screen]);
  /** Records the person's done or skip on the server (the step's effect runs there too; it is the same as the app's). */
  const record = useCallback((step: Screen, action: 'done' | 'skip', value?: unknown) => {
    if (!firstRun || remote.current === false || step === 'ready') return;
    void api
      .onboardingStep(step, action, value)
      .then((st) => {
        last.current = st;
        if (base.current?.screen === step) base.current = { screen: step, mark: markOf(st, step) };
      })
      .catch(() => {});
  }, [firstRun]);
  // A model choice is open on the agent connection: its fields and terminal own the keys.
  const [connecting, setConnecting] = useState(false);
  // The GitHub step: its terminal owns the keys while it runs; the login once known.
  const [ghTerm, setGhTerm] = useState(false);
  const [ghLogin, setGhLogin] = useState<string | null>(null);
  // The answer of the 'computer' screen (null: not picked yet). No: the permissions screen is left out.
  const [cu, setCu] = useState<boolean | null>(null);
  // The 'use' screen ticks any of the two (both at the start); the Developer switch is on when software development is ticked.
  const [uses, setUses] = useState<{ everyday: boolean; dev: boolean }>({ everyday: true, dev: true });
  const useTicked = uses.everyday || uses.dev;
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
    window.addEventListener('focus', load);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', load);
    };
  }, [screen, load]);
  const ready = !!setup && (setup.models ? setup.models.ready : setup.claude && !!setup.login);

  const finish = useCallback(
    (then: TourEnd) => {
      // Instant: the tour ends at once; the settings save in the background.
      forgetScreen(store);
      onFinish(then);
      void api.saveSettings({ name: name.trim() || setup?.name, onboarded: true }).catch(() => {});
      // The server's tour ends too; the app starts the setup task itself (onFinish), so the server starts none.
      if (firstRun && remote.current !== false) void api.onboardingFinish('none').catch(() => {});
    },
    [name, setup, onFinish, store, firstRun],
  );
  // Open the setup task only when a connected model can run it.
  const end = useCallback(() => {
    finish(firstRun && ready ? 'agent' : 'none');
  }, [finish, firstRun, ready]);

  // On to the next screen (the permissions screen is left out after a no to computer use).
  const go = useCallback(() => {
    const i = SCREENS.indexOf(screen);
    const to = SCREENS[i + 1] === 'access' && cu === false ? i + 2 : i + 1;
    if (to > SCREENS.length - 1) return end();
    setScreen(SCREENS[to]);
  }, [SCREENS, screen, end, cu]);
  const next = useCallback(() => {
    // The name is kept as soon as the person goes on, so a restart later in the tour does not ask it again.
    if (screen === 'hello') void api.saveSettings({ name: name.trim() || setup?.name }).catch(() => {});
    if (screen === 'hello') record('hello', 'done', name.trim() || undefined);
    else if (screen === 'model' && ready) record('model', 'done');
    else if (screen === 'github' && ghLogin) record('github', 'done');
    else if (screen === 'access' || screen === 'practice') record(screen, 'done');
    go();
  }, [screen, name, setup, ready, ghLogin, record, go]);
  // Skip on every screen: nothing of the screen is saved; the server marks it skipped (model and GitHub: Later on the checklist).
  const skip = useCallback(() => {
    if (screen === 'github') void api.setupItem('github', 'skip').catch(() => {});
    record(screen, 'skip');
    go();
  }, [screen, record, go]);
  // Computer use or not: saved at once (Settings › Features › Computer use), then on; a no skips the permissions.
  const pickComputer = useCallback(
    (on: boolean) => {
      setCu(on);
      // "Not now" is this screen's skip: the server turns computer use off and declines its checklist item, the same as here.
      record('computer', on ? 'done' : 'skip', on ? 'on' : undefined);
      void api.saveSettings({ features: { computerUse: on } }).catch(() => {});
      // The setup checklist follows: a no declines its computer-use item, so its agent does not ask again.
      void api.setupItem('cua', on ? 'unskip' : 'decline').catch(() => {});
      const i = SCREENS.indexOf(screen);
      const to = !on && SCREENS[i + 1] === 'access' ? i + 2 : i + 1;
      if (to > SCREENS.length - 1) return end();
      setScreen(SCREENS[to]);
    },
    [SCREENS, screen, end, record],
  );
  const toggleUse = useCallback((id: 'everyday' | 'dev') => setUses((u) => ({ ...u, [id]: !u[id] })), []);
  // Next on the 'use' screen: the Developer switch is saved, then on to the next screen.
  const confirmUse = useCallback(() => {
    if (!useTicked) return;
    void api.saveSettings({ features: { developer: uses.dev } }).catch(() => {});
    record('use', 'done', uses);
    go();
  }, [uses, useTicked, record, go]);
  // GitHub is optional: "Skip for now" puts it on the checklist as Later, so the setup agent does not ask again at once.
  const skipGithub = skip;

  // First start: the server's tour. It knows this app's screens, the tour starts on its first open step, and every 3 s
  // it checks again: a step an outside agent did or skipped moves the tour on, and a tour the agent finished closes.
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const close = useRef(onFinish);
  close.current = onFinish;
  const endRef = useRef(end);
  endRef.current = end;
  useEffect(() => {
    if (!firstRun) return;
    let gone = false;
    const apply = (st: OnboardingState, start: boolean) => {
      last.current = st;
      if (st.finished) {
        forgetScreen(store);
        close.current(st.then === 'agent' && st.task ? 'agent' : 'none', st.task);
        return;
      }
      const cur = screenRef.current;
      const at = (st.current && (SCREENS as string[]).includes(st.current) ? st.current : null) as Screen | null;
      if (start) {
        if (at) setScreen(at);
        return;
      }
      const m = st.steps.find((x) => x.id === cur);
      if (!m || m.state === 'open' || base.current?.screen !== cur || base.current.mark === markOf(st, cur)) return;
      // Someone else (an agent, another window) did or skipped the screen shown: on to the first open step, or the end.
      if (cur === 'computer') setCu(m.state === 'done' && m.value === 'on');
      if (at) setScreen(at);
      else if (!st.steps.some((x) => x.state === 'open')) endRef.current();
    };
    api
      .onboardingSteps(SCREENS)
      .then((st) => {
        remote.current = true;
        if (!gone) apply(st, true);
      })
      .catch(() => {
        remote.current = false;
      });
    const t = setInterval(() => {
      if (remote.current !== true) return;
      api
        .onboarding()
        .then((st) => !gone && apply(st, false))
        .catch(() => {});
    }, 3000);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [firstRun, SCREENS, store]);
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
      if (screen === 'github' && ghTerm) return;
      e.stopPropagation();
      // Skip: ⌘S on the name screen (its field takes letters), S on the other screens without a skip key of their own.
      if (screen === 'hello' && modKey(e) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        skip();
        return;
      }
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
          toggleUse(u.id);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmUse();
          return;
        }
        if (e.key.toLowerCase() === 's') {
          e.preventDefault();
          skip();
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
        if (screen === 'model' && !ready) {
          // The list of models: Enter is its Next.
          if (!connecting) window.dispatchEvent(new Event(TOUR_MODEL_NEXT));
          return;
        }
        if (screen === 'github' && !ghLogin) return;
        if (screen !== 'ready') next();
        return;
      }
      if (typing) return;
      if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
        e.preventDefault();
        back();
      } else if (((screen === 'github' && !ghLogin) || screen === 'access' || (screen === 'model' && !ready && !connecting)) && e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        skip();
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
  }, [screen, name, setup, ready, connecting, ghTerm, ghLogin, next, back, finish, end, toggleUse, confirmUse, server, cu, pickComputer, skip]);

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
        <button type="button" className="tour-skip" onClick={end} title="Skip the tour (esc)">
          Skip tour <kbd>esc</kbd>
        </button>
      </div>

      <div className={`tour-body ${screen === 'practice' ? 'wide' : ''}`} key={screen}>
        {screen === 'hello' && (
          <section className="tour-card">
            <p className="tour-eyebrow">Welcome</p>
            <h1>Hi{first ? ` ${first}` : ''}. Let’s get you set up.</h1>
            <p className="tour-lede">
              Give an AI assistant a job, like researching a question, planning a project, or working on code. Taskdesk lets it work in the background and brings you back in when it has a result or needs a decision.
            </p>
            <label className="tour-field">
              <span>What should your agents call you?</span>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Your first name" maxLength={40} />
            </label>
            <p className="tour-note">Your assistant will use this name when it talks to you.</p>
            <Footer onNext={next} onSkip={skip} skipKey="⌘S" skipTip="Skip: keep the name Taskdesk has (⌘S)" />
          </section>
        )}

        {screen === 'use' && (
          <section className="tour-card">
            <p className="tour-eyebrow">Your work</p>
            <h1>How will you use Taskdesk?</h1>
            <p className="tour-lede">Taskdesk shows what fits your work. You can change it any time in Settings › Features.</p>
            <div className="tour-uses" role="group" aria-label="How will you use Taskdesk?">
              {USES.map((u) => (
                <button
                  key={u.key}
                  type="button"
                  role="checkbox"
                  aria-checked={uses[u.id]}
                  className={`tour-use ${uses[u.id] ? 'on' : ''}`}
                  onClick={() => toggleUse(u.id)}
                  title={`${u.title} (${u.key})`}
                >
                  <kbd>{u.key}</kbd>
                  <b>{u.title}</b>
                  <span>{u.about}</span>
                  <i className="tour-box" aria-hidden>
                    {uses[u.id] && <I.check />}
                  </i>
                </button>
              ))}
            </div>
            <div className="tour-foot">
              <button type="button" className="btn ghost" onClick={back}>
                Back <kbd>←</kbd>
              </button>
              <span className="tour-foot-right">
                <button type="button" className="btn ghost" onClick={skip} title="Skip: Taskdesk picks what to show by itself (S)">
                  Skip <kbd>S</kbd>
                </button>
                <button type="button" className="btn primary" disabled={!useTicked} onClick={confirmUse}>
                  Next <kbd>↵</kbd>
                </button>
              </span>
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
            <Footer onNext={next} onBack={back} onSkip={skip} skipTip="Skip: allow it later in System Settings (S)" />
          </section>
        )}

        {screen === 'model' && (
          <section className="tour-card">
            <p className="tour-eyebrow">Agent connection</p>
            <h1>{ready ? 'Your agents can think.' : 'Connect the model your agents use.'}</h1>
            <p className="tour-lede">
              {ready
                ? 'That is all Taskdesk needs from you now. Next GitHub (optional) and the shortcuts, then an agent sets up the rest with you.'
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
                <ConnectModel server={server} shared={isMultiplayer()} admin={admin} claudeInstalled={!!setup.claude} onKeys={setConnecting} onBack={back} onConnected={load} />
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
                {connecting && <button type="button" className="btn ghost" onClick={back}>Back</button>}
                <button type="button" className="btn ghost" onClick={skip} title="Connect later: it stays on the setup checklist (S)">
                  Connect later <kbd>S</kbd>
                </button>
              </div>
            )}
          </section>
        )}

        {screen === 'github' && (
          <section className="tour-card">
            <p className="tour-eyebrow">GitHub · optional</p>
            <h1>{ghLogin ? 'Agents can work on GitHub as you.' : 'Let agents work on GitHub as you.'}</h1>
            <p className="tour-lede">
              {ghLogin
                ? 'They clone your repos, push branches and open pull requests with this login. It is also how you report a Taskdesk bug best.'
                : 'Agents clone your repos, push branches and open pull requests as you. It is also how you report a Taskdesk bug or idea best: an agent opens the issue and, when it can, the fix. Not on GitHub? Skip it.'}
            </p>
            <ConnectGithub onKeys={setGhTerm} onLogin={setGhLogin} />
            {ghLogin ? (
              <Footer onNext={next} onBack={back} />
            ) : (
              <div className="tour-foot">
                <button type="button" className="btn ghost" onClick={back}>
                  Back <kbd>←</kbd>
                </button>
                <button type="button" className="btn" onClick={skipGithub} title="Skip for now: it stays on the setup checklist (S)">
                  Skip for now <kbd>S</kbd>
                </button>
              </div>
            )}
          </section>
        )}

        {screen === 'practice' && <Practice onDone={next} onSkip={skip} onEnd={end} />}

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


function Footer({ onNext, onBack, onSkip, skipKey = 'S', skipTip, label = 'Continue' }: { onNext: () => void; onBack?: () => void; onSkip?: () => void; skipKey?: string; skipTip?: string; label?: string }) {
  return (
    <div className="tour-foot">
      {onBack ? (
        <button type="button" className="btn ghost" onClick={onBack}>
          Back <kbd>←</kbd>
        </button>
      ) : (
        <span />
      )}
      <span className="tour-foot-right">
        {onSkip && (
          <button type="button" className="btn ghost" onClick={onSkip} title={skipTip ?? `Skip this step (${skipKey})`}>
            Skip <kbd>{skipKey}</kbd>
          </button>
        )}
        <button type="button" className="btn primary" onClick={onNext}>
          {label} <kbd>↵</kbd>
        </button>
      </span>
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

function Practice({ onDone, onSkip, onEnd }: { onDone: () => void; onSkip: () => void; onEnd: () => void }) {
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
        onSkip();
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
  }, [cur, composer, advance, more, onDone, onSkip, onEnd]); // eslint-disable-line react-hooks/exhaustive-deps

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
          <button type="button" className="btn ghost coach-skip" onClick={onSkip} title="Skip the practice (S)">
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
