import { useEffect, useRef, useState, type ComponentProps } from "react";
import { BandAssign, BandSetlistBuilder } from "./band-assign";
import { plural } from "./band-library";
import type { BandSetlist } from "./band-library-model";
import { OFFLINE, type BandView } from "./bands-model";
import { HoldConfirm, HoldMenu, useHoldMenu, type HoldItem } from "./hold-menu";
import { useEscape, useStored } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import { holdSharedSetlists, type SharedSetlist } from "./phone-db";
import { useHeldBandSongs } from "./setlist-band-songs";
import { requestFollow } from "./share-sync";
import type { SharedSetlistsArea as Area } from "./shared-setlists";
import { ApiError } from "./sign-in-methods";
import { isBuiltInSetlist, isSavedLink, leftByOthers, LIBRARY_KEY, loadLibrary, ownLibraryItems, readRaw, SETLIST_ROW } from "./storage";
import { read } from "./within";
import "./band-setlists.css";

type AreaProps = ComponentProps<typeof Area>;

const WORDS = {
  empty: "No setlists yet.",
  offlineEmpty: "No setlists of this band are on this phone.",
  opening: "Opening this setlist…",
  notLoaded: "This setlist couldn't load. Check your connection and try again.",
  edit: "Edit",
  remove: "Remove from this band",
  ask: (name: string, band: string) => `Remove ${name} from ${band}? It stays in your Setlists.`,
  askLast: (name: string, band: string) => `Remove ${name} from ${band}? It isn't in your Setlists, so this deletes it.`,
  yes: "Yes, remove",
  removing: "Removing…",
  tryAgain: "Try again",
  removed: (name: string) => `Removed ${name}.`,
  signedOut: "You're signed out. Sign in and try again.",
  notYours: "Only the person who shared this can remove it.",
  removeFailed: "Couldn't remove it right now. Try again.",
  sharedBy: (name: string) => `Shared by ${name}`,
  gone: "someone who left the band",
};

/** Why a remove did not land. It goes through `read()`: no answer within its limit reads as no signal. */
function removeWords(caught: unknown) {
  if (!(caught instanceof ApiError)) return WORDS.removeFailed;
  if (caught.status === 401) return WORDS.signedOut;
  if (caught.status === 0 || caught.status >= 500) return OFFLINE;
  return caught.reason === "not-yours" ? WORDS.notYours : WORDS.removeFailed;
}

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

/**
 * The band view, for who created the band and what its members are called; the page passes neither. Read once as the
 * section opens. While that has not landed, each later read of the band's setlists tries again.
 */
function useBandView(bandId: string, setlists: BandSetlist[], offline: boolean): BandView | null {
  const [band, setBand] = useState<BandView | null>(null);
  const retry = band || offline ? null : setlists;
  useEffect(() => {
    if (!band) read<BandView>("/api/bands/open", { bandId }).then(setBand, () => {});
  }, [bandId, band, retry]);
  return band;
}

type RowProps = { setlist: BandSetlist; sharer: string; onOpen: () => void };

function RowWords({ setlist, sharer }: Omit<RowProps, "onOpen">) {
  return (
    <>
      <span className="band-setlist-name">{setlist.name}</span>
      <span className="band-setlist-meta">
        {plural(setlist.songIds.length, "song")}
        {updatedLabel(setlist.updatedAt || setlist.sharedAt)}
      </span>
      {sharer ? <span className="band-setlist-by">{WORDS.sharedBy(sharer)}</span> : null}
    </>
  );
}

function PlainRow({ setlist, sharer, onOpen }: RowProps) {
  return (
    <li>
      <button type="button" className="band-setlist-row" data-setlist={setlist.setlistId} data-name={setlist.name} onClick={onOpen}>
        <RowWords setlist={setlist} sharer={sharer} />
      </button>
    </li>
  );
}

type MenuProps = {
  setlist: BandSetlist;
  bandId: string;
  bandName: string;
  /** Opens the builder on the Mine copy; missing when this phone's Mine has none. */
  onEdit?: () => void;
  onRemoved: () => void;
};

/** The creator's own row: a tap opens it, and a hold, the menu key or a right-click offers Edit and Remove. */
function OwnRow({ onOpen, ...props }: MenuProps & { onOpen: () => void }) {
  const { setlist } = props;
  const { open, setRow, row, tap, rowNode, close, dismiss } = useHoldMenu<HTMLButtonElement>();
  return (
    <li className="hold-menu-anchor">
      <button
        ref={setRow}
        type="button"
        className="band-setlist-row hold-menu-row"
        data-setlist={setlist.setlistId}
        data-name={setlist.name}
        {...row}
        onClick={tap(onOpen)}
      >
        <RowWords setlist={setlist} sharer="" />
      </button>
      {open ? <RowMenu {...props} row={rowNode} close={close} dismiss={dismiss} /> : null}
    </li>
  );
}

function RowMenu({ setlist, bandId, bandName, onEdit, onRemoved, row, close, dismiss }: MenuProps & { row: () => HTMLElement | null; close: () => void; dismiss: () => void }) {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const items: HoldItem[] = [
    ...(onEdit
      ? [
          {
            label: WORDS.edit,
            onPick: () => {
              // Focus is back on the row first, so the builder returns it there.
              close();
              onEdit();
            },
          },
        ]
      : []),
    { label: WORDS.remove, danger: true, onPick: () => setAsking(true) },
  ];
  /** One run at a time: a second tap before `busy` paints sends nothing. A row already gone answers ok, so a retry after a lost reply is safe. */
  const remove = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem("");
    try {
      await read("/api/bands/library/unshare-setlist", { bandId, setlistId: setlist.setlistId });
      dismiss();
      onRemoved();
    } catch (caught) {
      setProblem(removeWords(caught));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const panel = asking ? (
    <HoldConfirm
      ask={(onEdit ? WORDS.ask : WORDS.askLast)(setlist.name, bandName)}
      yes={busy ? WORDS.removing : problem ? WORDS.tryAgain : WORDS.yes}
      busy={busy}
      problem={problem}
      onYes={() => void remove()}
      onCancel={close}
    />
  ) : undefined;
  return <HoldMenu label={setlist.name} items={items} panel={panel} row={row} onClose={close} />;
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
 * show them under the offline note. The band's creator also adds their own setlists here and takes them out again; the
 * server refuses both from anyone else.
 */
export function BandSetlists({ me, bandId, bandName, setlists, offline, onChanged }: BandSetlistsProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [own] = useStored(loadLibrary);
  const held = useHeldBandSongs(me);
  const band = useBandView(bandId, setlists, offline);
  const created = band?.created === true;

  useEffect(() => {
    if (!offline && bandName) holdSharedSetlists(me, bandId, bandName, setlists).catch(() => {});
  }, [me, bandId, bandName, offline, setlists]);

  const rows: SharedSetlist[] = setlists.map((setlist) => ({ bandId, bandName, setlist }));
  const openRow = openId ? rows.find((row) => row.setlist.setlistId === openId) ?? null : null;

  // Judged by ids only: a setlist another account left on this phone is not this one's to show, edit or add.
  const left = created ? leftByOthers(ownLibraryItems(readRaw(LIBRARY_KEY)), me) : new Map<string, string>();
  const mine = created ? own.setlists.filter((item) => !isSavedLink(item) && !left.has(`${SETLIST_ROW}.${item.id}`)) : [];
  const sharerOf = (setlist: BandSetlist) =>
    !band?.createdBy || setlist.sharedBy === band.createdBy ? "" : (band.members.find((member) => member.userId === setlist.sharedBy)?.name ?? WORDS.gone);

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
      {setlists.length === 0 ? <p className="account-note band-setlists-empty">{offline ? WORDS.offlineEmpty : WORDS.empty}</p> : null}
      {created ? (
        <BandAssign
          me={me}
          bandId={bandId}
          bandName={bandName}
          mine={mine.filter((item) => !isBuiltInSetlist(item.id))}
          songs={own.songs}
          held={held}
          rows={setlists}
          onOpen={() => setNotice("")}
          onAdded={(words) => {
            setNotice(words);
            onChanged?.();
          }}
        />
      ) : null}
      {notice ? (
        <p className="account-note band-setlists-notice" role="status">
          {notice}
        </p>
      ) : null}
      {setlists.length > 0 ? (
        <ul className="band-setlists">
          {setlists.map((setlist) => {
            const open = () => {
              setNotice("");
              setOpenId(setlist.setlistId);
            };
            if (!created || setlist.sharedBy !== me) return <PlainRow key={setlist.setlistId} setlist={setlist} sharer={sharerOf(setlist)} onOpen={open} />;
            const copy = mine.find((item) => item.id === setlist.localId);
            return (
              <OwnRow
                key={setlist.setlistId}
                setlist={setlist}
                bandId={bandId}
                bandName={bandName}
                onOpen={open}
                onEdit={copy ? () => setEditing(copy.id) : undefined}
                onRemoved={() => {
                  setNotice(WORDS.removed(setlist.name));
                  onChanged?.();
                  // Setlists' own "Shared with" words come from the follow, so it reads the bands again.
                  void requestFollow(me);
                }}
              />
            );
          })}
        </ul>
      ) : null}
      {editing !== null ? <BandSetlistBuilder target={{ kind: "edit", id: editing }} setlists={mine} songs={own.songs} held={held} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
