// Where the service runs, for texts: "this Mac" on the Mac, "this server" in server mode (TASKDESK_MODE=server).
// App sets it once /api/setup answers; components read it while they render.
let server = false;
let hub = 'This computer';

export function setMode(mode: string | undefined, name?: string) {
  server = mode === 'server';
  hub = server ? name || 'This server' : 'This computer';
}
export const isServerMode = () => server;
/** "this Mac" / "this server" */
export const here = () => (server ? 'this server' : 'this computer');
/** "the Mac" / "the server" */
export const theHub = () => (server ? 'the server' : 'the computer');
/** "This Mac" / the server's name */
export const hubLabel = () => hub;
/** Where links open: the person's default browser on a computer, the server browser on a server (links.ts). */
export const linkTarget = () => (server ? 'the server browser' : 'your browser');
