// The welcome tour. First start in the desktop app on its own computer: first where agents run (a server set up
// already: paste its join code right here; a new server: the setup page; or this computer). Then name, the agent connection (one model account), GitHub (optional), the shortcuts (a practice inbox
// where every step waits for the real key), then the app opens on the setup task: an agent sets up the rest with the
// person, its checklist on the right (SetupRail). From ⌘K › Welcome tour: optional computer permissions, then practice and tips.
import { Button } from "./ui/parts.tsx";
import { keyText, modKey } from './keys.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type OnboardingState, type SetupInfo } from './api.ts';
import { I } from './icons.tsx';
import { isMultiplayer } from './team.ts';
import { ConnectModel, TOUR_MODEL_NEXT } from './TourModel.tsx';
import { ConnectGithub } from './TourGithub.tsx';
import { AllowMac, canAllowMac } from './AllowMac.tsx';
import { forgetScreen, keepScreen, resumeScreen } from './tourresume.ts';
import { ImportComputer, type ImportControls } from './ImportComputer.tsx';
import { tourButton } from './importcomputer.ts';
import { isTyping } from './typing.ts';
import { useT, useTN } from './i18n.ts';

const inElectron = navigator.userAgent.includes('Electron');
/** The desktop app's File › Change Server…: the start page with the field for a server's join link (electron/main.cjs). */
const joinServerApp = () => (inElectron ? (window as Window & { taskdeskApp?: { changeServer?: () => Promise<boolean> } }).taskdeskApp?.changeServer : undefined);
type ServerApp = { joinServer?: (code: string) => Promise<{ ok: boolean; error?: string }>; setupServer?: () => Promise<boolean> };
/** The desktop app's calls for the "Where should your agents run?" screen (electron/preload.cjs); older apps lack them. */
const serverApp = (): ServerApp | undefined => (inElectron ? (window as Window & { taskdeskApp?: ServerApp }).taskdeskApp : undefined);

type Screen = 'where' | 'hello' | 'use' | 'model' | 'import' | 'github' | 'computer' | 'access' | 'practice' | 'ready';
// Computer use only where the Mac app can show its permissions (Mac, Electron): first the question whether agents may
// use apps on this computer at all ('computer'); only a yes shows the permissions it needs ('access'), a no asks nothing.
// 'use': everyday work or software development; it sets the Developer switch (web/features.ts, Settings › Features).
const FIRST_RUN: Screen[] = canAllowMac() ? ['hello', 'use', 'model', 'github', 'computer', 'access', 'practice'] : ['hello', 'use', 'model', 'github', 'practice'];
/** On a server, after the agent connection: what the person's computer has (connectors, keys, memory, rules), to bring along. */
const withImport = (s: Screen[]): Screen[] => s.flatMap((x) => (x === 'model' ? ['model', 'import'] : [x]));
/** The answers of the "How will you use Taskdesk?" screen. */
// The texts of USES, COMPUTER, WHERE, DEMO, STEP and WHY stay English here (the keys); the screens translate them.
const USES: { id: 'everyday' | 'dev'; key: string; title: string; about: string }[] = [
  // i18n-ignore (English keys, translated where they show)
  { id: 'everyday', key: '1', title: 'Everyday work', about: 'Research, email, documents, planning, errands. Taskdesk keeps folders, code and model details out of your way.' },
  // i18n-ignore (English keys, translated where they show)
  { id: 'dev', key: '2', title: 'Software development', about: 'Agents work in your repositories: folders and branches on every task, the terminal, code changes and model details.' },
];
/** The answers of the "Should agents use apps on this computer?" screen. */
const COMPUTER: { on: boolean; key: string; title: string; about: string }[] = [
  // i18n-ignore (English keys, translated where they show)
  { on: false, key: '1', title: 'Not now', about: 'Agents work in their own browser and with their own tools. Nothing on this computer asks for a permission. You can turn it on later in Settings › Features.' },
  // i18n-ignore (English keys, translated where they show)
  { on: true, key: '2', title: 'Yes, let agents use apps here', about: 'For apps without a website. Agents click and type in the background with Cua Driver, never with your mouse. The next screen shows the two macOS permissions it needs.' },
];
/** The answers of the "Where should your agents run?" screen (first start in the desktop app on its own computer). */
// A server is what we recommend (agents keep working while this computer sleeps, the phone reaches them): both server
// answers carry the "Recommended" badge.
const WHERE: { id: 'join' | 'new' | 'here'; key: string; title: string; about: string; rec?: boolean }[] = [
  // i18n-ignore (English keys, translated where they show)
  { id: 'join', key: '1', rec: true, title: 'On my Taskdesk server', about: 'You already set one up. Paste the join code its setup gave you, and Taskdesk opens on the server. Its own setup goes on there.' },
  // i18n-ignore (English keys, translated where they show)
  { id: 'new', key: '2', rec: true, title: 'On a new server', about: 'Rent a server at a cloud provider and paste one block into it. Taskdesk follows the install and joins it by itself. No SSH needed.' },
  // i18n-ignore (English keys, translated where they show)
  { id: 'here', key: '3', title: 'On this computer', about: 'Agents run here while this computer is on. You can still join a server later with File › Change Server.' },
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
  // The steps the server's tour knows (server/onboarding.ts). The 'where' screen is this desktop app's own, not one of them.
  const tr = useT();
  const tn = useTN();
  const [setup, setSetup] = useState<SetupInfo | null>(null);
  // On a server the first run has the import screen after the model (not a server step, this app's own).
  const STEPS = useMemo(() => (firstRun ? (setup?.mode === 'server' ? withImport(FIRST_RUN) : FIRST_RUN) : TOUR), [firstRun, setup?.mode]);
  // First start in the desktop app on its own computer (not a server, not the private window): ask first where agents
  // run, so someone who just set up a server pastes its code at once instead of going through this computer's setup.
  const askWhere = firstRun && !!serverApp()?.joinServer && setup?.mode !== 'server' && !setup?.private;
  const SCREENS = useMemo<Screen[]>(() => (askWhere ? ['where', ...STEPS] : STEPS), [askWhere, STEPS]);
  // First start: go on where the tour was before a restart (macOS reopens the app after some permissions).
  // The import screen is only known once the setup info is in, so resume against the list that has it.
  const store = typeof localStorage === 'undefined' ? null : localStorage;
  const [screen, setScreen] = useState<Screen>(() => (firstRun ? resumeScreen(withImport(FIRST_RUN), store) : SCREENS[0]));
  useEffect(() => {
    if (firstRun) keepScreen(screen, store);
  }, [firstRun, screen, store]);
  const [name, setName] = useState('');
  // The import screen's own keys (S, 1–9, ⌘↵): every key passes the tour first.
  const importKeys = useRef<((e: KeyboardEvent) => boolean) | null>(null);
  const bindImportKeys = useCallback((fn: ((e: KeyboardEvent) => boolean) | null) => void (importKeys.current = fn), []);
  // The import screen's one primary button: "Import and continue" while parts are ticked, else "Continue".
  const [importCtl, setImportCtl] = useState<ImportControls | null>(null);
  // The 'where' screen: the pick, the pasted join code, and what went wrong with it.
  const [where, setWhere] = useState<'join' | 'new' | 'here' | null>(null);
  const [code, setCode] = useState('');
  const [joinErr, setJoinErr] = useState('');
  const [joiningNow, setJoiningNow] = useState(false);
  // The tour's state on the server (server/onboarding.ts, first start only): an outside agent can do or skip a step
  // there (POST /api/onboarding), and the open tour follows it. `remote` false: an older server without it (local storage only).
  const remote = useRef<boolean | null>(null);
  const last = useRef<OnboardingState | null>(null);
  // The server's mark of the screen shown, as it was when the screen opened: only a new mark by an agent moves the tour.
  const base = useRef<{ screen: Screen; mark: string } | null>(null);
  // The screen is gone from this tour (the 'where' screen, once it turned out to be a server's tour): on to the
  // server's first open step, else the first screen.
  useEffect(() => {
    if (SCREENS.includes(screen)) return;
    const at = last.current?.current;
    setScreen(at && (SCREENS as string[]).includes(at) ? (at as Screen) : SCREENS[0]);
  }, [SCREENS, screen]);
  const markOf = (st: OnboardingState | null, s: Screen) => {
    const m = st?.steps.find((x) => x.id === s);
    return m ? `${m.state}:${m.at ?? ''}` : '';
  };
  useEffect(() => {
    base.current = { screen, mark: markOf(last.current, screen) };
  }, [screen]);
  /** Records the person's done or skip on the server (the step's effect runs there too; it is the same as the app's). */
  const record = useCallback((step: Screen, action: 'done' | 'skip', value?: unknown) => {
    // 'import' is this app's own screen, not a step of the server's tour.
    if (!firstRun || remote.current === false || step === 'ready' || step === 'import') return;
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
      const at = (st.current && (STEPS as string[]).includes(st.current) ? st.current : null) as Screen | null;
      if (start) {
        // The import screen is not a server step: resumed on it, stay while the server's next step is the one after it.
        // (The full server list: the setup info, and with it SCREENS' import screen, may not be in yet.)
        const withIt = withImport(FIRST_RUN);
        const onImport = cur === 'import' && at === withIt[withIt.indexOf('import') + 1];
        // The 'where' question comes first: the server's tour goes on once the person picked this computer.
        if (at && cur !== 'where' && !onImport) setScreen(at);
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
      .onboardingSteps(STEPS)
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
  }, [firstRun, STEPS, store]);
  const pickWhere = useCallback(
    (w: 'join' | 'new' | 'here') => {
      setWhere(w);
      setJoinErr('');
      if (w === 'new') void serverApp()?.setupServer?.();
      if (w !== 'here') return;
      // This computer: on to the server's first open step (a restart may have done some), else the next screen.
      const at = last.current?.current;
      if (at && (STEPS as string[]).includes(at)) setScreen(at as Screen);
      else go();
    },
    [go, STEPS],
  );
  const joinNow = useCallback(() => {
    const c = code.trim();
    const join = serverApp()?.joinServer;
    if (!c || !join || joiningNow) return;
    setJoiningNow(true);
    setJoinErr('');
    join(c)
      .then((r) => {
        // On success the app starts again on the server; this page goes away with it.
        if (!r.ok) setJoinErr(r.error || tr('That did not work. Copy the join code again.'));
      })
      .catch((e: unknown) => setJoinErr(String((e as Error)?.message || e)))
      .finally(() => setJoiningNow(false));
  }, [code, joiningNow, tr]);
  const back = useCallback(() => {
    setScreen((s) => {
      const i = SCREENS.indexOf(s);
      const to = SCREENS[i - 1] === 'access' && cu === false ? i - 2 : i - 1;
      return SCREENS[Math.max(0, to)];
    });
  }, [SCREENS, cu]);
  const importBtn = tourButton({ ticked: importCtl?.ticked ?? 0, busy: importCtl?.busy ?? false, results: importCtl?.results ?? null });
  const importPrimary = useCallback(() => {
    if (importBtn.action === 'import') importCtl?.run();
    else if (importBtn.action === 'next') next();
  }, [importBtn.action, importCtl, next]);

  // Every key belongs to the tour while it is open: nothing reaches the app behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen === 'model' && connecting && !ready) return;
      if (screen === 'github' && ghTerm) return;
      e.stopPropagation();
      if (screen === 'import' && importKeys.current?.(e)) {
        e.preventDefault();
        return;
      }
      if (screen === 'import' && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        importPrimary();
        return;
      }
      // Skip: ⌘S on the name screen (its field takes letters), S on the other screens without a skip key of their own.
      if (screen === 'hello' && modKey(e) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        skip();
        return;
      }
      if (screen === 'where' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // The join code's field has its own Enter (join) and Esc (back to the choice).
        if (isTyping(e)) {
          if (e.key === 'Escape') {
            e.preventDefault();
            setWhere(null);
          }
          return;
        }
        const w = WHERE.find((x) => x.key === e.key);
        if (w) {
          e.preventDefault();
          pickWhere(w.id);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          return;
        }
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
  }, [screen, name, setup, ready, connecting, ghTerm, ghLogin, next, back, finish, end, toggleUse, confirmUse, server, cu, pickComputer, skip, importPrimary, pickWhere]);

  const first = (name.trim() || setup?.name || '').split(/\s+/)[0];

  return (
    <div className="tour">
      <div className="drag-strip" />
      <div className="tour-top">
        <span className="tour-brand">
          <svg className="tour-logo" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray="60.9 27.0" transform="rotate(-112 24 24)" /><circle cx="11.1" cy="18.5" r="4.5" fill="var(--live)" /></svg> Taskdesk
        </span>
        <span className="tour-dots" aria-label={tr('Step {n} of {total}', { n: SCREENS.indexOf(screen) + 1, total: SCREENS.length })}>
          {SCREENS.map((s) => (
            <span key={s} className={`tour-dot ${s === screen ? 'on' : SCREENS.indexOf(s) < SCREENS.indexOf(screen) ? 'done' : ''}`} />
          ))}
        </span>
        <button type="button" className="tour-skip" onClick={end} title={tr('Skip the tour (esc)')}>
          {tr('Skip tour')} <kbd>esc</kbd>
        </button>
      </div>

      <div className={`tour-body ${screen === 'practice' ? 'wide' : ''}`} key={screen}>
        {screen === 'where' && setup && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('Welcome')}</p>
            <h1>{tr('Where should your agents run?')}</h1>
            <p className="tour-lede">{tr('A Taskdesk server keeps agents working while this computer sleeps, and you reach them from your phone too. We recommend a server. Or start right here on this computer.')}</p>
            <div className="tour-uses stack" role="radiogroup" aria-label={tr('Where should your agents run?')}>
              {WHERE.filter((w) => w.id !== 'new' || serverApp()?.setupServer).map((w) => (
                <button
                  key={w.key}
                  type="button"
                  role="radio"
                  aria-checked={where === w.id}
                  className={`tour-use ${where === w.id ? 'on' : ''}`}
                  onClick={() => pickWhere(w.id)}
                  title={`${tr(w.title)} (${w.key})`}
                >
                  <kbd>{w.key}</kbd>
                  <b>
                    {tr(w.title)}
                    {w.rec && <span className="tm-rec">{tr('Recommended')}</span>}
                  </b>
                  <span>{tr(w.about)}</span>
                </button>
              ))}
            </div>
            {where === 'join' && (
              <form
                className="tour-join"
                onSubmit={(e) => {
                  e.preventDefault();
                  joinNow();
                }}
              >
                <label className="tour-field">
                  <span>{tr('Your server’s join code')}</span>
                  <input
                    autoFocus
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value);
                      setJoinErr('');
                    }}
                    placeholder="taskdesk://join?…"
                    spellCheck={false}
                    autoComplete="off"
                    disabled={joiningNow}
                  />
                </label>
                {joinErr && <p className="tm-note err">{joinErr}</p>}
                <p className="tour-note">{tr('The server’s setup showed it at the end (also in the SSH login message). Lost it? Make a new one in the server’s Settings › Taskdesk network. On a tailnet its https address works too.')}</p>
                <Footer onNext={joinNow} onBack={() => setWhere(null)} backKey="esc" label={joiningNow ? tr('Joining…') : tr('Join')} busy={!code.trim() || joiningNow} />
              </form>
            )}
            {where === 'new' && <p className="tour-note">{tr('The setup page opened. Cancel there brings you back to this choice.')}</p>}
          </section>
        )}

        {screen === 'hello' && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('Welcome')}</p>
            <h1>{first ? tr('Hi {name}. Let’s get you set up.', { name: first }) : tr('Hi. Let’s get you set up.')}</h1>
            <p className="tour-lede">
              {tr('Give an AI assistant a job, like researching a question, planning a project, or working on code. Taskdesk lets it work in the background and brings you back in when it has a result or needs a decision.')}
            </p>
            <label className="tour-field">
              <span>{tr('What should your agents call you?')}</span>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Your first name')} maxLength={40} />
            </label>
            <p className="tour-note">{tr('Your assistant will use this name when it talks to you.')}</p>
            <Footer onNext={next} onBack={askWhere ? back : undefined} onSkip={skip} skipKey="⌘S" skipTip={tr('Skip: keep the name Taskdesk has (⌘S)')} />
          </section>
        )}

        {screen === 'use' && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('Your work')}</p>
            <h1>{tr('How will you use Taskdesk?')}</h1>
            <p className="tour-lede">{tr('Taskdesk shows what fits your work. You can change it any time in Settings › Features.')}</p>
            <div className="tour-uses" role="group" aria-label={tr('How will you use Taskdesk?')}>
              {USES.map((u) => (
                <button
                  key={u.key}
                  type="button"
                  role="checkbox"
                  aria-checked={uses[u.id]}
                  className={`tour-use ${uses[u.id] ? 'on' : ''}`}
                  onClick={() => toggleUse(u.id)}
                  title={`${tr(u.title)} (${u.key})`}
                >
                  <kbd>{u.key}</kbd>
                  <b>{tr(u.title)}</b>
                  <span>{tr(u.about)}</span>
                  <i className="tour-box" aria-hidden>
                    {uses[u.id] && <I.check />}
                  </i>
                </button>
              ))}
            </div>
            <div className="tour-foot">
              <button type="button" className="btn ghost" onClick={back}>
                {tr('Back')} <kbd>←</kbd>
              </button>
              <span className="tour-foot-right">
                <button type="button" className="btn ghost" onClick={skip} title={tr('Skip: Taskdesk picks what to show by itself (S)')}>
                  {tr('Skip')} <kbd>S</kbd>
                </button>
                <button type="button" className="btn primary" disabled={!useTicked} onClick={confirmUse}>
                  {tr('Next##step')} <kbd>↵</kbd>
                </button>
              </span>
            </div>
          </section>
        )}

        {screen === 'computer' && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('This computer')}</p>
            <h1>{tr('Should agents use apps on this computer?')}</h1>
            <p className="tour-lede">{tr('Most tasks need no apps on your computer. Say yes only if agents should work in apps here, for example a desktop app without a website.')}</p>
            <div className="tour-uses" role="radiogroup" aria-label={tr('Should agents use apps on this computer?')}>
              {COMPUTER.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={cu === c.on}
                  className={`tour-use ${cu === c.on ? 'on' : ''}`}
                  onClick={() => pickComputer(c.on)}
                  title={`${tr(c.title)} (${c.key})`}
                >
                  <kbd>{c.key}</kbd>
                  <b>{tr(c.title)}</b>
                  <span>{tr(c.about)}</span>
                </button>
              ))}
            </div>
            <div className="tour-foot">
              <button type="button" className="btn ghost" onClick={back}>
                {tr('Back')} <kbd>←</kbd>
              </button>
              <span className="tour-wait">{tr('Pick one to go on')}</span>
            </div>
          </section>
        )}

        {screen === 'access' && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('Computer use')}</p>
            <h1>{tr('Allow computer use on this computer.')}</h1>
            <p className="tour-lede">
              {tr('macOS asks for two permissions for Cua Driver, the helper agents use for apps. Press Allow: a window walks you through both, and the tick turns on by itself.')}
            </p>
            <AllowMac only="computer" />
            <Footer onNext={next} onBack={back} onSkip={skip} skipTip={tr('Skip: allow it later in System Settings (S)')} />
          </section>
        )}

        {screen === 'model' && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('Agent connection')}</p>
            <h1>{ready ? tr('Your agents can think.') : tr('Connect the model your agents use.')}</h1>
            <p className="tour-lede">
              {ready
                ? tr('That is all Taskdesk needs from you now. Next GitHub (optional) and the shortcuts, then an agent sets up the rest with you.')
                : tr('Each task is an agent session. Pick the account it thinks with and connect it right here. The agent then sets up the rest with you.')}
            </p>
            {!setup ? (
              <p className="muted">{tr('Checking…')}</p>
            ) : (
              ready && (
                <ul className="tour-checks">
                  {(setup.models?.which ?? [setup.login?.email ?? 'Claude']).map((m) => (
                    <Check key={m} ok label={m} detail={m === 'Claude' && setup.login ? [setup.login.email, setup.login.plan].filter(Boolean).join(' · ') : tr('Ready')} fix="" />
                  ))}
                </ul>
              )
            )}
            {setup && !ready && (
              <>
                <ConnectModel server={server} shared={isMultiplayer()} admin={admin} claudeInstalled={!!setup.claude} onKeys={setConnecting} onBack={back} onConnected={load} />
                {!server && joinServerApp() && (
                  <p className="tm-note">
                    {tr('Have a Taskdesk server? Its agents run there, with the server’s model accounts: join it with the link its setup gave you (taskdesk://join?…).')}{' '}
                    <button type="button" className="btn sm" onClick={() => void joinServerApp()?.()} data-tip={tr("Paste your server's join link · J")}>
                      {tr('Join your server')} <kbd>J</kbd>
                    </button>
                  </p>
                )}
              </>
            )}
            {ready ? (
              <Footer onNext={next} onBack={back} />
            ) : (
              <div className="tour-foot">
                {connecting && <Button variant="ghost" onClick={back}>{tr('Back')}</Button>}
                <button type="button" className="btn ghost" onClick={skip} title={tr('Connect later: it stays on the setup checklist (S)')}>
                  {tr('Connect later')} <kbd>S</kbd>
                </button>
              </div>
            )}
          </section>
        )}

        {screen === 'import' && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('Your computer')}</p>
            <h1>{tr('Bring your setup along.')}</h1>
            <p className="tour-lede">{tr('Connectors, keys, memory and rules from your computer, so agents here work as they do there. Logins are not copied. Later: Settings › Your computer.')}</p>
            <div className="import-list">
              <ImportComputer bindKeys={bindImportKeys} serverHost={location.hostname} onControls={setImportCtl} />
            </div>
            <div className="tour-foot">
              <button type="button" className="btn ghost" onClick={back}>
                {tr('Back')} <kbd>←</kbd>
              </button>
              <Button variant="primary" disabled={importBtn.action === 'wait'} onClick={importPrimary}>
                {importBtn.label} {importBtn.keys && <kbd>{importBtn.keys}</kbd>}
              </Button>
            </div>
          </section>
        )}

        {screen === 'github' && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('GitHub · optional')}</p>
            <h1>{ghLogin ? tr('GitHub is connected.') : tr('Connect GitHub.')}</h1>
            <p className="tour-lede">
              {ghLogin
                ? tr('Bug reports work now. Agents should code for you too? Pick the repositories they may work in, only those. You can change them any time.')
                : tr('Signing in is all bug reports need: when something breaks, an agent opens the issue for you. Agents should code for you too? Then you pick the repositories they may work in, only those. Not on GitHub? Skip it.')}
            </p>
            <ConnectGithub onKeys={setGhTerm} onLogin={setGhLogin} />
            {ghLogin ? (
              <Footer onNext={next} onBack={back} />
            ) : (
              <div className="tour-foot">
                <button type="button" className="btn ghost" onClick={back}>
                  {tr('Back')} <kbd>←</kbd>
                </button>
                <button type="button" className="btn" onClick={skipGithub} title={tr('Skip for now: it stays on the setup checklist (S)')}>
                  {tr('Skip for now')} <kbd>S</kbd>
                </button>
              </div>
            )}
          </section>
        )}

        {screen === 'practice' && <Practice onDone={next} onSkip={skip} onEnd={end} />}

        {screen === 'ready' && (
          <section className="tour-card">
            <p className="tour-eyebrow">{tr('You’re ready')}</p>
            <h1>{first ? tr('Nice work, {name}. Now a real one.', { name: first }) : tr('Nice work. Now a real one.')}</h1>
            <p className="tour-lede">{tr('A few things that help in the first days:')}</p>
            <ul className="tour-tips">
              <li>
                <b>{tr('Write tasks like you would to a colleague.')}</b> {tr('What you want, where, and how you know it is done. The agent asks if something is unclear.')}
              </li>
              {server ? (
                <li>
                  {tn("{b1} on the server and show you screenshots and videos. {b2} shows your AI account and your connectors; {key} shows each account's usage.", { b1: <b>{tr('Agents test in headless browsers')}</b>, b2: <b>{tr('Bottom left')}</b>, key: <kbd>⇧A</kbd> })}
                </li>
              ) : (
                <>
                  <li>
                    {inElectron && setup?.chrome !== false
                      ? tn('{b} shows your AI account, the Chrome profile and your connectors. {key} shows the usage that is left.', { b: <b>{tr('Bottom left')}</b>, key: <kbd>⇧A</kbd> })
                      : tn('{b} shows your AI account and your connectors. {key} shows the usage that is left.', { b: <b>{tr('Bottom left')}</b>, key: <kbd>⇧A</kbd> })}
                  </li>
                </>
              )}
              <li>
                <b>{tr('Forgot a key?')}</b> {tn('{help} lists all of them, {palette} finds every command, also this tour again.', { help: <kbd>?</kbd>, palette: <kbd>⌘K</kbd> })}
              </li>
            </ul>
            <div className="tour-cta">
              <button type="button" className="btn primary lg" onClick={() => finish('task')}>
                <I.plus /> {tr('Start your first task')} <kbd>C</kbd>
              </button>
              <button type="button" className="btn ghost" onClick={() => finish('none')}>
                {tr('Look around first')} <kbd>esc</kbd>
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}


function Footer({ onNext, onBack, onSkip, skipKey = 'S', skipTip, label, backKey = '←', busy = false }: { onNext: () => void; onBack?: () => void; onSkip?: () => void; skipKey?: string; skipTip?: string; label?: string; backKey?: string; busy?: boolean }) {
  const tr = useT();
  return (
    <div className="tour-foot">
      {onBack ? (
        <button type="button" className="btn ghost" onClick={onBack}>
          {tr('Back')} <kbd>{backKey}</kbd>
        </button>
      ) : (
        <span />
      )}
      <span className="tour-foot-right">
        {onSkip && (
          <button type="button" className="btn ghost" onClick={onSkip} title={skipTip ?? tr('Skip this step ({key})', { key: skipKey })}>
            {tr('Skip')} <kbd>{skipKey}</kbd>
          </button>
        )}
        <button type="button" className="btn primary" onClick={onNext} disabled={busy}>
          {label ?? tr('Continue')} <kbd>↵</kbd>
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
    // i18n-ignore
    title: 'Fix the signup button on phones',
    folder: 'webshop',
    kind: 'ask',
    tab: 'input',
    // i18n-ignore
    text: 'The button is cut off below 380 px. Should it take the full width on phones?',
    options: ['Yes, full width (Recommended)', 'No, keep it small and wrap the text'],
  },
  {
    id: 'b',
    // i18n-ignore
    title: 'Weekly bug report from Linear',
    folder: 'ops',
    kind: 'done',
    tab: 'input',
    // i18n-ignore
    text: 'Done. 14 new bugs this week, 3 urgent. The report is in docs/reports/week-46.md, and I posted the summary to the issue.',
  },
  {
    id: 'c',
    // i18n-ignore
    title: 'Update the pricing page copy',
    folder: 'website',
    kind: 'reply',
    tab: 'input',
    // i18n-ignore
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
  // i18n-ignore
  help: '? shows every shortcut. You do not need to learn them all today.',
  close2: '',
};

function Practice({ onDone, onSkip, onEnd }: { onDone: () => void; onSkip: () => void; onEnd: () => void }) {
  const tr = useT();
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
    say(tr('Sent. The agent goes on.'));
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
          say(tr('Answered. The agent goes on.'));
          break;
        case 'archive':
        case 'archive2':
          lastArchived.current = 'b';
          moveTo('b', 'archived');
          setSel(0);
          say(tr('Archived. Z to undo.'));
          break;
        case 'undo':
          if (lastArchived.current) moveTo(lastArchived.current, 'input');
          setSel(0);
          say(tr('Back in Needs you.'));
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
  }, [cur, composer, advance, more, onDone, onSkip, onEnd, tr]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = { input: tasks.filter((t) => t.tab === 'input').length, working: tasks.filter((t) => t.tab === 'working').length };
  const doneSteps = Math.min(step, STEPS.length);

  return (
    <div className="practice">
      <div className="coach">
        <p className="tour-eyebrow">
          {tr('Practice · {n} of {total}', { n: doneSteps, total: STEPS.length })}
        </p>
        <h1 className="coach-title">{tr('Your hands stay on the keyboard.')}</h1>
        <p className="tour-lede">{tr('This inbox is a demo with made-up tasks. Four keys get you through your day; every step waits for the real key, so your fingers learn it once.')}</p>
        <div className="coach-bar">
          <div style={{ width: `${(doneSteps / STEPS.length) * 100}%` }} />
        </div>
        {cur ? (
          <div className={`coach-step ${miss ? 'miss' : ''}`} key={`${cur.id}-${miss}`}>
            <div className="coach-say">{tr(cur.say)}</div>
            <div className="coach-keys">
              {cur.id === 'send' ? <span className="coach-or">{tr('type, then')}</span> : null}
              {cur.keys.map((k, i) => (
                <span key={k + i} className="coach-flow">
                  {i > 0 && <span className="coach-then">{cur.id === 'goto' ? tr('then') : '+'}</span>}
                  <kbd className="keycap">{k}</kbd>
                </span>
              ))}
            </div>
            {miss > 0 && <div className="coach-miss">{miss > 2 ? tr('Press {keys} on your keyboard.', { keys: cur.keys.join(cur.id === 'goto' ? tr(', then ') : ' + ') }) : tr('Not that one. Try again.')}</div>}
            {WHY[cur.id] && <p className="coach-why">{keyText(tr(WHY[cur.id]))}</p>}
          </div>
        ) : more ? (
          <div className="coach-step">
            <div className="coach-say">
              <I.check /> {tr('All keys done.')}
            </div>
          </div>
        ) : (
          <div className="coach-step">
            <div className="coach-say">
              <I.check /> {tr('That’s the basics: {keys}.', { keys: tr(BASIC_KEYS) })}
            </div>
            <p className="coach-why">{tr('Undo, reply, jumping between tabs and the list of all keys are optional. ? shows every key any time.')}</p>
            <div className="coach-choice">
              <button type="button" className="btn primary" onClick={onDone}>
                {tr('Continue')} <kbd>↵</kbd>
              </button>
              <button type="button" className="btn ghost" onClick={() => setMore(true)} title={tr('Learn the other keys too (M)')}>
                {tr('Learn more keys')} <kbd>M</kbd>
              </button>
            </div>
          </div>
        )}
        {cur && (
          <button type="button" className="btn ghost coach-skip" onClick={onSkip} title={tr('Skip the practice (S)')}>
            {tr('Skip practice')} <kbd>S</kbd>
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

      <div className="demo" aria-label={tr('Demo inbox')}>
        <div className="demo-side">
          <div className="demo-tabs">
            <span className={tab === 'input' ? 'on' : ''}>
              {tr('Needs you')} {counts.input > 0 && <b>{counts.input}</b>}
            </span>
            <span className={tab === 'working' ? 'on' : ''}>
              {tr('Working')} {counts.working > 0 && <i>{counts.working}</i>}
            </span>
            <span>{tr('Archive')}</span>
          </div>
          <div className="demo-list">
            {list.length === 0 && <div className="demo-empty">{tr('Nothing needs you.')}</div>}
            {list.map((t, i) => (
              <div key={t.id} className={`demo-row ${t === selected ? 'sel' : ''}`}>
                {t.tab === 'working' ? <span className="spin" /> : <span className={`mark ${t.kind === 'done' ? 'ring' : 'needs'}`} />}
                <span className="demo-row-text">
                  <span className="demo-row-title">{tr(t.title)}</span>
                  <span className="demo-row-meta">
                    {t.folder} · {t.tab === 'working' ? tr('working') : t.kind === 'ask' ? tr('question') : t.kind === 'done' ? tr('done') : tr('question')}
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
                <b>{tr(selected.title)}</b>
                <span className="muted">~/{selected.folder}</span>
              </div>
              <div className="demo-chat">
                <div className="demo-bubble">
                  {selected.kind === 'done' ? tr('Make the weekly report from our Linear bugs.') : selected.kind === 'ask' ? tr('The signup button breaks on small phones, fix it.') : tr('Make the pricing page copy shorter and clearer.')}
                </div>
                {selected.tab === 'working' ? (
                  <>
                    {answers[selected.id] && <div className="demo-bubble">{tr(answers[selected.id])}</div>}
                    <div className="demo-working">
                      <span className="spin" /> {tr('Working on it…')}
                    </div>
                  </>
                ) : (
                  <div className={`demo-card ${selected.kind}`}>
                    <div className="demo-card-k">{selected.kind === 'done' ? tr('Done') : tr('Question')}</div>
                    <div>{tr(selected.text)}</div>
                    {selected.options && (
                      <div className="demo-opts">
                        {selected.options.map((o, i) => (
                          <span key={o} className={`demo-opt ${cur?.id === 'option' && i === 0 ? 'hot' : ''}`}>
                            <kbd>{i + 1}</kbd> {tr(o)}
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
                    placeholder={tr('For example: $29 per month')}
                    rows={2}
                  />
                  <span className="hint">
                    <kbd>↵</kbd> {tr('send')}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="demo-empty big">{tr('Nothing needs you. Your agents have it.')}</div>
          )}
          {overlay === 'palette' && (
            <div className="demo-overlay">
              <div className="demo-pal">
                <div className="demo-pal-q">{tr('Type a command…')}</div>
                {[
                  ['New task', 'C'],
                  ['Remind me later…', 'H'],
                  ['Terminal in the task folder', 'T'],
                  ['AI models and providers…', '⇧A'],
                  ['Welcome tour', ''],
                ].map(([l, k]) => (
                  <div key={l} className="demo-pal-row">
                    <span>{tr(l)}</span>
                    {k && <kbd>{k}</kbd>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {overlay === 'help' && (
            <div className="demo-overlay">
              <div className="demo-pal">
                <div className="demo-pal-q">{tr('Keyboard')}</div>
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
                    <span>{tr(l)}</span>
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
