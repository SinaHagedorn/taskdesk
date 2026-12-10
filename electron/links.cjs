// Which links the desktop app hands to the operating system (shell.openExternal in main.cjs). Pure, tested in
// links.test.cjs. Only web pages and mail: a page's link to file:, smb:, a custom app scheme or javascript: could
// start a program or open a share, so it never reaches the system.

const EXTERNAL = new Set(['http:', 'https:', 'mailto:']);

/** May this address open in the person's default browser (or mail app)? */
function externalAllowed(url) {
  if (typeof url !== 'string') return false;
  try {
    return EXTERNAL.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

module.exports = { externalAllowed };
