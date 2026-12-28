import { useEffect, useState } from "react";
import { DotsIcon, Menu } from "./controls";
import { useEscape } from "./hooks";
import { bandMenuHref, type Route } from "./route";
import { api } from "./sign-in-methods";

export function bandHeaderRows(input: {
  routeName: string;
  bandId: string | null;
  role: "creator" | "admin" | "member" | null;
  created: boolean;
  guest: boolean;
}) {
  if (input.routeName !== "band" || !input.bandId || input.guest || input.role === null) return [];
  const id = input.bandId;
  return input.created
    ? [
        { label: "Members" as const, href: bandMenuHref(id, "members") },
        { label: "Invite" as const, href: bandMenuHref(id, "invite") },
      ]
    : [{ label: "Members" as const, href: bandMenuHref(id, "members") }];
}

export function BandHeaderMenu({ route, me, guest }: { route: Route; me: string | null; guest: boolean }) {
  const bandId = route.name === "band" ? route.bandId : null;
  const [band, setBand] = useState<{ bandId: string; created?: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useEscape(close);
  useEffect(() => {
    setOpen(false);
    if (!bandId || !me || guest) return setBand(null);
    api<{ bands?: { bandId: string; created?: boolean }[] }>("/api/bands").then((reply) => {
      setBand(reply.bands?.find((entry) => entry.bandId === bandId) ?? null);
    }, () => {});
  }, [bandId, me, guest]);

  const rows = bandHeaderRows({
    routeName: route.name,
    bandId,
    role: band ? "member" : null,
    created: band?.created === true,
    guest,
  });
  if (!rows.length) return null;
  return (
    <Menu button={<DotsIcon />} label="Band menu" className="icon-btn" open={open} onToggle={() => setOpen(!open)} onClose={close}>
      {rows.map((row) => (
        <a key={row.label} role="menuitem" href={row.href} onClick={close}>
          {row.label}
        </a>
      ))}
    </Menu>
  );
}
