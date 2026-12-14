import { useRef } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./components/ui/collapsible.tsx";
import { I } from "./icons.tsx";
import { useT } from "./i18n.ts";
import { SIDE_ROW_NAME, type SideRow } from "./sidehide.ts";
import { Button, IconButton } from "./ui.tsx";

/** The eye button on a sidebar row's hover: hides the row on this device (web/sidehide.ts, web/css/side-hide.css). */
export function SideHide({ name, onHide, className = "" }: { name: string; onHide: () => void; className?: string }) {
  const tr = useT();
  return (
    <IconButton size="sm" className={`side-hide ${className}`.trim()} onClick={onHide} label={tr("Hide {name} in the sidebar", { name })} tip={tr("Hide in the sidebar · ⌘K brings it back")}>
      <I.eyeOff />
    </IconButton>
  );
}

export function SideHiddenRows({ rows, onShow }: { rows: readonly SideRow[]; onShow: (row: SideRow) => void }) {
  const tr = useT();
  const trigger = useRef<HTMLButtonElement>(null);
  if (!rows.length) return null;

  return (
    <Collapsible className="side-hidden">
      <CollapsibleTrigger ref={trigger} className="side-item">
        <I.eyeOff />
        <span>{tr("Hidden rows")} ({rows.length})</span>
        <I.chevronDown />
      </CollapsibleTrigger>
      <CollapsibleContent asChild>
        <ul className="side-hidden-list">
          {rows.map((row) => {
            const name = tr(SIDE_ROW_NAME[row]);
            return (
              <li key={row}>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={tr("Show {name} in the sidebar", { name })}
                  onClick={() => {
                    trigger.current?.focus();
                    onShow(row);
                  }}
                >
                  <span>{name}</span>
                  {tr("Show")}
                </Button>
              </li>
            );
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
