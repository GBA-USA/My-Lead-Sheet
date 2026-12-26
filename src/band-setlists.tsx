import { useEffect, useState, type ComponentProps } from "react";
import { plural } from "./band-library";
import type { BandSetlist } from "./band-library-model";
import { OFFLINE } from "./bands-model";
import { useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import { holdSharedSetlists, type SharedSetlist } from "./phone-db";
import type { SharedSetlistsArea as Area } from "./shared-setlists";
import "./band-setlists.css";

type AreaProps = ComponentProps<typeof Area>;

const WORDS = {
  empty: "No setlists yet.",
  offlineEmpty: "No setlists of this band are on this phone.",
  opening: "Opening this setlist…",
  notLoaded: "This setlist couldn't load. Check your connection and try again.",
};

const SharedSetlistsArea = lazySheet<AreaProps>(
  () => import("./shared-setlists").then((module) => module.SharedSetlistsArea),
  (props) => <OpenNote open={props.open} onClose={props.onClose} failed />,
  (props) => <OpenNote open={props.open} onClose={props.onClose} failed={false} />,
);

function OpenNote({ open, onClose, failed }: Pick<AreaProps, "open" | "onClose"> & { failed: boolean }) {
  useEscape(onClose);
  return (
    <div className="shared-setlist-open">
      <div className="band-setlist-view">
        <div className="band-setlist-top">
          <h3>{open?.kind === "band" ? open.row.setlist.name : open?.setlist.name}</h3>
        </div>
        <p className={failed ? "account-error" : "account-note"} role={failed ? "alert" : "status"}>
          {failed ? WORDS.notLoaded : WORDS.opening}
        </p>
        <div className="account-row">
          <button type="button" className="account-link" onClick={onClose}>
            Back
          </button>
        </div>
      </div>
    </div>
  );
}

/** The date a band setlist was last updated, as " · updated Dec 24" (or with the year when it is not this year). */
function updatedLabel(at: number, now = new Date()): string {
  if (!Number.isFinite(at) || at <= 0) return "";
  const date = new Date(at);
  const sameYear = date.getFullYear() === now.getFullYear();
  const formatted = date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
  return ` · updated ${formatted}`;
}

export type BandSetlistsProps = {
  me: string;
  bandId: string;
  bandName: string;
  setlists: BandSetlist[];
  offline: boolean;
  onChanged?: () => void;
};

/**
 * The band page's Setlists section: the band's setlists in server order, each showing its name, song count and updated
 * date, and opening SharedSetlistsArea's read-only view on tap. Online rows are held on the phone so offline opens
 * show them under the offline note.
 */
export function BandSetlists({ me, bandId, bandName, setlists, offline, onChanged }: BandSetlistsProps) {
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (!offline && bandName) holdSharedSetlists(me, bandId, bandName, setlists).catch(() => {});
  }, [me, bandId, bandName, offline, setlists]);

  const rows: SharedSetlist[] = setlists.map((setlist) => ({ bandId, bandName, setlist }));
  const openRow = openId ? rows.find((row) => row.setlist.setlistId === openId) ?? null : null;

  if (openRow) {
    return (
      <SharedSetlistsArea
        userId={me}
        rows={rows}
        friends={[]}
        songs={[]}
        ready
        judged
        offline={offline}
        query=""
        mark={null}
        open={{ kind: "band", row: openRow }}
        onOpen={() => {}}
        onClose={() => {
          setOpenId(null);
          onChanged?.();
        }}
        onChanged={onChanged}
      />
    );
  }

  return (
    <>
      {offline ? <p className="account-note">{OFFLINE}</p> : null}
      {setlists.length === 0 ? (
        <p className="account-note band-setlists-empty">{offline ? WORDS.offlineEmpty : WORDS.empty}</p>
      ) : (
        <ul className="band-setlists">
          {setlists.map((setlist) => (
            <li key={setlist.setlistId}>
              <button
                type="button"
                className="band-setlist-row"
                data-setlist={setlist.setlistId}
                data-name={setlist.name}
                onClick={() => setOpenId(setlist.setlistId)}
              >
                <span className="band-setlist-name">{setlist.name}</span>
                <span className="band-setlist-meta">
                  {plural(setlist.songIds.length, "song")}
                  {updatedLabel(setlist.updatedAt || setlist.sharedAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
