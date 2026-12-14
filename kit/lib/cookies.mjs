// The claude.ai login in a Chromium cookie database (the Claude desktop app's or a Chrome profile's):
// the rows for claude.ai, claude.com and anthropic.com, read and put back as SQL literals. Values stay
// encrypted as they are (each app has one key for all its accounts), so a saved login only goes back
// into the database it came from. Values are never decrypted or printed here.
import { spawnSync } from 'node:child_process'

// The domain itself or a subdomain of it ('claude.ai', '.claude.ai', 'www.claude.ai'), never a
// lookalike that merely ends the same way ('evilclaude.ai' is somebody else's site).
const HOSTS = `(${['claude.ai', 'claude.com', 'anthropic.com'].map(d => `host_key LIKE '${d}' OR host_key LIKE '%.${d}'`).join(' OR ')})`

/** Runs SQL through stdin (never in argv, where `ps` and error messages would show cookie values). */
function sql(db, query, { readonly = false } = {}) {
  const r = spawnSync('sqlite3', ['-bail', ...(readonly ? ['-readonly', `file:${db}?immutable=1`] : [db])], { input: query, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (r.status !== 0) {
    const why = (r.error?.message ?? r.stderr ?? '').split('\n')[0].replace(/X'[0-9A-Fa-f]*'/g, "X'…'").slice(0, 120)
    throw new Error(`sqlite3 failed on ${db.split('/').slice(-2).join('/')} (${why})`)
  }
  return r.stdout
}
const columns = db => sql(db, 'PRAGMA table_info(cookies)', { readonly: true }).split('\n').filter(Boolean).map(l => l.split('|')[1])

/** The claude.ai cookie rows: { columns, rows }. */
export function readCookies(db) {
  const cols = columns(db)
  // Each literal as hex, so the output is only [0-9A-F|]: sqlite3 from 3.50 on prints control characters as "^_"
  // (its -escape option, which older versions refuse), and a value with a line break would split its row.
  const select = cols.map(c => `hex(quote("${c}"))`).join(" || '|' || ")
  const rows = sql(db, `SELECT ${select} FROM cookies WHERE ${HOSTS}`, { readonly: true })
    .split('\n')
    .filter(Boolean)
    .map(l => l.trim().split('|').map(h => Buffer.from(h, 'hex').toString('utf8')))
  return { columns: cols, rows }
}

/** Replaces the claude.ai cookie rows (null or no rows: signed out). Nothing may have the database open. */
export function writeCookies(db, saved) {
  const cols = columns(db)
  const keep = saved ? saved.columns.map((c, i) => [c, i]).filter(([c]) => cols.includes(c)) : []
  const inserts = (saved?.rows ?? []).map(
    r => `INSERT OR REPLACE INTO cookies(${keep.map(([c]) => `"${c}"`).join(',')}) VALUES(${keep.map(([, i]) => r[i]).join(',')});`,
  )
  sql(db, `BEGIN; DELETE FROM cookies WHERE ${HOSTS}; ${inserts.join(' ')} COMMIT;`)
}

/** True when the rows hold a claude.ai session cookie. */
export const hasSession = saved => {
  const i = saved?.columns.indexOf('name') ?? -1
  return i >= 0 && saved.rows.some(r => /^'sessionKey/.test(r[i] ?? ''))
}
