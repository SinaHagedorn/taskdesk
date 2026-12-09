// First import of the service (index.ts): on a Mac without Apple's Command Line Tools, git goes through a wrapper that
// never opens Apple's install dialog (kit/lib/cltshim.mjs says why). It runs before any other module, so nothing of the
// service can call /usr/bin/git first; every child (sessions, terminals, the kit, `git` calls) inherits the PATH.
import { ensureCltShims } from '../kit/lib/cltshim.mjs';

const dir = ensureCltShims();
if (dir) console.log(`Apple's Command Line Tools are not installed: git answers "not available yet" (${dir}) until they are`);
