// A cron line in plain words for the schedule pill, the Details panel and the work list (see cronText).
import { t, uiLocale } from './i18n.ts';

/** A cron line in plain words: "Every day at 8:00", "Every weekday at 9:00", "Every 20 min", "Monthly on the 1st at 9:00".
 *  `brief`: no minute offset for runs more often than daily ("Every hour", not "Hourly at :20"): only a day time shows its time.
 *  Anything it cannot say plainly comes back as the cron line itself. */
export function cronText(cron: string, brief = false) {
  const [mi, h, dom, mon, dow] = cron.trim().split(/\s+/);
  if (!mi || dow === undefined) return cron;
  const list = (f: string) => {
    if (!/^[\d,-]+$/.test(f)) return null;
    const out: number[] = [];
    for (const part of f.split(',')) {
      const [from, to = from] = part.split('-').map(Number);
      if (!(from <= to)) return null;
      for (let i = from; i <= to; i++) out.push(i);
    }
    return out;
  };
  const step = (f: string) => (/^\*\/\d+$/.test(f) ? Number(f.slice(2)) : null);
  const clock = (hh: number, mm = 0) => `${hh}:${String(mm).padStart(2, '0')}`;
  const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : xs.length === 2 ? t('{a} and {b}', { a: xs[0], b: xs[1] }) : t('{a} and {b}', { a: xs.slice(0, -1).join(', '), b: xs[xs.length - 1] }));
  const dayName = (d: number, style: 'long' | 'short') => new Intl.DateTimeFormat(uiLocale(), { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 7 + (d % 7))));
  const ordinal = (n: number) => ((uiLocale() ?? 'en').startsWith('de') ? `${n}.` : `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`);
  const monthDay = (m: number, d: number) => new Intl.DateTimeFormat(uiLocale(), { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, m - 1, d)));
  const wd = dow === '*' ? null : list(dow);
  if (dow !== '*' && !wd) return cron;
  const days = wd ? [...new Set(wd.map((d) => d % 7))].sort((x, y) => x - y) : null;
  const key = days?.join(',');
  // Which days, as a lead ("Every weekday") and as a tail (", weekdays").
  const lead = !days ? t('Every day') : key === '1,2,3,4,5' ? t('Every weekday') : key === '0,6' ? t('Every weekend day') : days.length === 1 ? t('Every {day}', { day: dayName(days[0], 'long') }) : and(days.map((d) => dayName(d, 'short')));
  const tail = !days ? '' : key === '1,2,3,4,5' ? `, ${t('weekdays')}` : key === '0,6' ? `, ${t('weekends')}` : `, ${and(days.map((d) => dayName(d, 'short')))}`;
  const m = list(mi);
  const everyMin = step(mi);
  const dated = dom !== '*' || mon !== '*';
  if (dated) {
    // Monthly, every few months, yearly: one day of the month, at a fixed time.
    const hs = list(h);
    const dd = list(dom);
    if (dow !== '*' || !m || m.length !== 1 || !hs || h.includes('-') || !dd || dd.length !== 1 || dom.includes('-')) return cron;
    const at = and(hs.map((x) => clock(x, m[0])));
    if (mon === '*') return t('Monthly on the {day} at {times}', { day: ordinal(dd[0]), times: at });
    const every = step(mon);
    if (every && !dom.includes(',')) return t('Every {n} months on the {day} at {times}', { n: every, day: ordinal(dd[0]), times: at });
    const mm = list(mon);
    if (mm?.length === 1 && !mon.includes('-')) return t('Every year on {date} at {times}', { date: monthDay(mm[0], dd[0]), times: at });
    return cron;
  }
  if (h === '*') {
    if (everyMin) return t('Every {n} min', { n: everyMin }) + tail;
    if (!m) return cron;
    const freq = m.length === 1 ? (m[0] === 0 || brief ? t('Every hour') : t('Hourly at :{min}', { min: String(m[0]).padStart(2, '0') })) : t('Every {n} min', { n: Math.round(60 / m.length) });
    return freq + tail;
  }
  const hStep = step(h);
  if (hStep && m?.length === 1) return t('Every {n} hours', { n: hStep }) + tail;
  if (/^\d+-\d+$/.test(h)) {
    // Only in a window of the day ("8:00–18:00").
    const [from, to] = h.split('-').map(Number);
    if (!(from <= to)) return cron;
    const freq = everyMin ? t('Every {n} min', { n: everyMin }) : m?.length === 1 ? t('Every hour') : null;
    return freq ? `${freq}, ${clock(from)}–${clock(to)}${tail}` : cron;
  }
  const hs = list(h);
  if (m?.length === 1 && hs) {
    const at = and(hs.map((x) => clock(x, m[0])));
    return t('{lead} at {times}', { lead, times: at });
  }
  return cron;
}
