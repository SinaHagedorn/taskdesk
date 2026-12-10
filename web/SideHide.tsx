import { I } from "./icons.tsx";
import { useT } from "./i18n.ts";
import { IconButton } from "./ui.tsx";

/** The eye button on a sidebar row's hover: hides the row on this device (web/sidehide.ts, web/css/side-hide.css). */
export function SideHide({ name, onHide, className = "" }: { name: string; onHide: () => void; className?: string }) {
  const tr = useT();
  return (
    <IconButton size="sm" className={`side-hide ${className}`.trim()} onClick={onHide} label={tr("Hide {name} in the sidebar", { name })} tip={tr("Hide in the sidebar · ⌘K brings it back")}>
      <I.eyeOff />
    </IconButton>
  );
}
