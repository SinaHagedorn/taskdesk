// Publish in a widget page's full screen, like Conductor's: the person's own click makes the page public (anyone
// with the link opens it, no Taskdesk needed), every version gets its own link, and Unpublish deletes them all.
// Shown only where the server has published pages set up (server/publish.ts, scripts/server/pages.sh).
import { useEffect, useState } from "react";
import { api, type PublishedPage } from "./api.ts";
import { I } from "./icons.tsx";
import { Button, IconButton } from "./ui/parts.tsx";

export function PublishButton({ taskId, title, event }: { taskId: string; title: string; event: string }) {
  const [available, setAvailable] = useState(false);
  const [page, setPage] = useState<PublishedPage | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    let live = true;
    api.published(taskId).then(
      (r) => {
        if (!live) return;
        setAvailable(r.available);
        setPage(r.pages.find((p) => p.title === title) ?? null);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [taskId, title]);
  if (!available) return null;
  const mine = page?.versions.find((v) => v.event === event);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await f();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const publish = () =>
    run(async () => {
      const r = await api.publish(taskId, event);
      setPage(r);
    });
  const unpublish = () =>
    run(async () => {
      if (page) await api.unpublish(page.key);
      setPage(null);
      setSure(false);
    });
  const copy = (url: string, what: string) => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(""), 1500);
    });
  };
  return (
    <span className="wdg-pub-wrap">
      <Button size="sm" variant={page ? "outline" : "primary"} onClick={() => setOpen((o) => !o)} aria-expanded={open} tip={page ? "Published · anyone with the link can open it" : "Publish: a public link to this page"}>
        {page ? "Published" : "Publish"}
      </Button>
      {open && (
        <section className="wdg-pub" aria-label="Publish">
          {!page ? (
            <>
              <p>Publishing makes this page public. Anyone with the link can open it.</p>
              <Button size="sm" variant="primary" disabled={busy} onClick={publish}>
                {busy ? "Making it public…" : "Make public"}
              </Button>
            </>
          ) : sure ? (
            <>
              <p>Unpublish? Its link stops working and every published version is deleted.</p>
              <div className="wdg-pub-row">
                <Button size="sm" onClick={() => setSure(false)}>Cancel</Button>
                <Button size="sm" variant="danger" disabled={busy} onClick={unpublish}>
                  {busy ? "Unpublishing…" : "Unpublish"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>Public: anyone with the link can open it.</p>
              <div className="wdg-pub-link">
                <a href={page.url} target="_blank" rel="noreferrer">{page.url}</a>
                <IconButton size="sm" label="Copy link" onClick={() => copy(page.url, "latest")}>
                  {copied === "latest" ? <I.check /> : <I.copy />}
                </IconButton>
              </div>
              {mine ? (
                <Button size="sm" onClick={() => copy(mine.url, "version")}>
                  {copied === "version" ? "Copied" : `Copy link to version ${mine.n}`}
                </Button>
              ) : (
                <Button size="sm" variant="primary" disabled={busy} onClick={publish}>
                  {busy ? "Making it public…" : "Make this version public"}
                </Button>
              )}
              <div className="wdg-pub-row">
                <span className="wdg-pub-n">{page.versions.length === 1 ? "1 version" : `${page.versions.length} versions`}</span>
                <Button size="sm" variant="ghost" onClick={() => setSure(true)}>Unpublish</Button>
              </div>
            </>
          )}
          {error && <p className="wdg-pub-err">{error}</p>}
        </section>
      )}
    </span>
  );
}
