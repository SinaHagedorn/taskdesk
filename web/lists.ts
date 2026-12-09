/**
 * Lists from the service. While the service restarts (a deploy, an update) a GET can answer 200 with an
 * empty or HTML body; `call` then gives `{}`. A list call must never hand that on: `{}.map` crashed the
 * whole window (issue #248). `asList` lets only a real array through and throws otherwise, so the
 * caller's `.catch` keeps what it showed before.
 */
export function asList<T>(value: unknown, what: string): T[] {
  // i18n-ignore: never shown, the caller's .catch keeps what it showed before
  if (!Array.isArray(value)) throw new Error(`The service sent no ${what}`);
  return value as T[];
}
