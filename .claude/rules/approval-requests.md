---
paths:
  - "server/taskapprovals.ts"
  - "server/handover.ts"
---

Approval requests (website logins, cards, 1Password changes, protected connectors, SMS codes, the Mac guard) never run out by time: each stays open until the person approves or denies it, also across a restart (a request holds no secret; an approval's secrets stay memory only and end with a restart), and closes when its task is archived, deleted (`server/taskapprovals.ts`, `watchTaskApprovals`, only the move into the archive: an archived workflow may still ask) or handed over (`handover.ts`), `endedBy: task`. A late decision messages the agent (the listeners in `tools.ts`). Asking again reuses the open request (logins per task + site, a new `rev`; the Mac guard's request takes the new command as a new `rev`, its Mac dialog is replaced and an approval of the old text is refused; a new card_fill replaces the open card request, and an approved card fills only the same amount and submit), at most 10 open per task (`MAX_OPEN_PER_TASK`, the oldest closes, `endedBy: replaced`), and `closeAtStart` closes requests of gone or archived tasks and of unpaired Macs. docs/logins.md "On-request vaults".
