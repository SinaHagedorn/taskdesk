export const SHIMMED: string[];
export function shimDir(dataDir?: string): string;
export function missingLine(name: string): string;
export function shimScript(name: string): string;
export function pathWithShims(PATH: string | undefined, dir: string): string;
export function cltPresent(run?: (cmd: string, args: string[], opts: object) => { status: number | null }): boolean;
export function writeShims(dir: string, names?: string[]): void;
export function ensureCltShims(opts?: { platform?: string; env?: Record<string, string | undefined>; dir?: string; present?: () => boolean }): string | null;
export function useCltShims(opts?: { platform?: string; env?: Record<string, string | undefined>; dir?: string; exists?: (p: string) => boolean }): string | null;
