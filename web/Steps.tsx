// The agent's step list (Claude Code's TaskCreate/TaskUpdate, rules in plan.ts): one line above the reply box while
// the agent works on an open step (a click shows them all), and the whole list in the details panel. Both only from
// two steps on. Only a working task spins: a step in progress of an idle task (waiting for the person, done, archived)
// is a still dot.
import { useState } from 'react';
import { I } from './icons.tsx';
import { useT } from './i18n.ts';
import { planHead, stepText, type PlanItem } from './plan.ts';

const OPEN_KEY = 'stepsOpen';

function Mark({ p, live }: { p: PlanItem; live: boolean }) {
  return (
    <span className={`step-mark ${p.status}${live ? '' : ' still'}`}>
      {p.status === 'completed' ? <I.check /> : p.status === 'in_progress' ? live ? <span className="spin sm" /> : <span className="step-dot" /> : null}
    </span>
  );
}

function StepRows({ plan, live }: { plan: PlanItem[]; live: boolean }) {
  return (
    <ol className="step-rows">
      {plan.map((p, i) => (
        <li key={`${p.id}-${i}`} className={p.status} data-testid="step">
          <Mark p={p} live={live} />
          <span className="step-text">{stepText(p)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Above the reply box while the agent works: "Step 2 of 4 · Writing the README", a click opens the whole list (kept
 *  per device). */
export function StepStrip({ plan }: { plan: PlanItem[] }) {
  const tr = useT();
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === '1');
  const { done, of, current, index } = planHead(plan);
  if (!current) return null;
  const toggle = () => {
    localStorage.setItem(OPEN_KEY, open ? '0' : '1');
    setOpen(!open);
  };
  return (
    <div className={`step-strip ${open ? 'open' : ''}`} data-testid="step-strip">
      <button type="button" className="step-head" aria-expanded={open} data-tip={open ? tr('Hide the steps') : tr('Show all steps')} onClick={toggle}>
        <Mark p={current} live />
        <span className="step-count">{tr('Step {n} of {of}', { n: index + 1, of })}</span>
        <span className="step-text">{stepText(current)}</span>
        <span className="step-done">{tr('{n} done', { n: done })}</span>
        <span className={`chev ${open ? 'down' : ''}`}>
          <I.chevron />
        </span>
      </button>
      {open && <StepRows plan={plan} live />}
    </div>
  );
}

/** The details panel's Steps section. */
export function StepsPanel({ plan, live }: { plan: PlanItem[]; live: boolean }) {
  const tr = useT();
  const { done, of } = planHead(plan);
  return (
    <section className="steps" data-testid="steps-panel">
      <h3>
        {tr('Steps')} <span className="pcount">{done === of ? tr('all done') : tr('{done} of {of} done', { done, of })}</span>
      </h3>
      <StepRows plan={plan} live={live} />
    </section>
  );
}
