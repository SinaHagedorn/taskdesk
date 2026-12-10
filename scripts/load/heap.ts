// How much heap the task list and the event lists take: node --expose-gc scripts/load/heap.ts (TASKDESK_DATA=/tmp/…).
if (!process.env.TASKDESK_DATA?.startsWith('/tmp/')) throw new Error('refusing: TASKDESK_DATA must be a /tmp folder');
const g = globalThis as { gc?: () => void };
const mb = () => (g.gc?.(), Math.round(process.memoryUsage().heapUsed / 1e6));
const base = mb();
const store = await import('../../server/store.ts');
const withTasks = mb();
for (const t of store.listTasks()) if (t.status !== 'archived') store.hasOpenCard(t.id);
const withOpenEvents = mb();
for (const t of store.listTasks()) store.hasOpenCard(t.id);
console.log(JSON.stringify({ base, withTasks, withOpenEvents, withAllEvents: mb() }));
