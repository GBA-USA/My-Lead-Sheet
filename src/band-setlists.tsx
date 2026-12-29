import { useEffect, useRef, useState, type ComponentProps } from "react";
import { leftSetlistIds, unlinkRow } from "./band-add";
import { BandAssign } from "./band-assign";
import { plural } from "./band-library";
import type { BandSetlist } from "./band-library-model";
import { OFFLINE, type BandView } from "./bands-model";
import { HoldConfirm, HoldMenu, useHoldMenu, type HoldItem } from "./hold-menu";
import { useEscape, useStored } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import { holdSharedSetlists } from "./phone-db";
import { closeBandSetlist, openBandSetlist } from "./route";
import type { SharedSetlistsArea as Area } from "./shared-setlists";
import { ApiError } from "./sign-in-methods";
import { isBuiltInSetlist, isSavedLink, loadLibrary } from "./storage";
import { read } from "./within";
import "./band-setlists.css";

type AreaProps = ComponentProps<typeof Area>;

const WORDS = {
  empty: "No setlists yet.",
  offlineEmpty: "No setlists of this band are on this phone.",
  setlistGone: "That setlist isn't in the band any more.",
  notOnPhone: "That setlist isn't on this phone.",
  opening: "Opening this setlist…",
  notLoaded: "This setlist couldn't load. Check your connection and try again.",
  edit: "Edit",
  remove: "Remove from this band",
  ask: (name: string, band: string) => `Remove ${name} from ${band}? It stays in your Setlists.`,
  askLast: (name: string, band: string) => `Remove ${name} from ${band}? This deletes it for everyone in the band.`,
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
// eslint-disable-next-line react-refresh/only-export-components -- Delete for the band too in Mine is the same call as Remove here
export function removeWords(caught: unknown) {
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
  /** Opens the band's setlist with Edit on. */
  onEdit: () => void;
  /** Whether a setlist in Mine is this row, so removing it leaves that one. */
  inMine: boolean;
  onRemoved: () => void;
};

/** A row the server says this account may change: a tap opens it, and a hold, the menu key or a right-click offers Edit and Remove. */
function OwnRow({ onOpen, sharer, ...props }: MenuProps & { onOpen: () => void; sharer: string }) {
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
        <RowWords setlist={setlist} sharer={sharer} />
      </button>
      {open ? <RowMenu {...props} row={rowNode} close={close} dismiss={dismiss} /> : null}
    </li>
  );
}

function RowMenu({ setlist, bandId, bandName, onEdit, inMine, onRemoved, row, close, dismiss }: MenuProps & { row: () => HTMLElement | null; close: () => void; dismiss: () => void }) {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const items: HoldItem[] = [
    {
      label: WORDS.edit,
      onPick: () => {
        dismiss();
        onEdit();
      },
    },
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
      ask={(inMine ? WORDS.ask : WORDS.askLast)(setlist.name, bandName)}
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
  /** The setlist the address opens. */
  openId?: string;
  offline: boolean;
  /** The server holds this row, newer than the page's or new to it. */
  onSaved: (row: BandSetlist) => void;
  /** Reads the band's library again. True once that read landed. */
  onChanged?: () => Promise<boolean>;
};

/**
 * The band page's Setlists section: the band's setlists in server order, each showing its name, song count and updated
 * date, and opening at its own address on tap. An address naming a setlist that is not here shows the list and says so,
 * once a read sent after it was opened has answered. Online rows are held on the phone so offline opens show them under the offline note. The band's creator also adds their own setlists here. Edit and Remove follow the row's
 * own `canEdit`, the server's answer, on every phone and with no signal.
 */
export function BandSetlists({ me, bandId, bandName, setlists, openId, offline, onSaved, onChanged }: BandSetlistsProps) {
  const [notice, setNotice] = useState("");
  const [own] = useStored(loadLibrary);
  const band = useBandView(bandId, setlists, offline);
  const created = band?.created === true;
  // With no signal the band view is unknown. Only a creator may change a row here, so one says who sees + Add setlist.
  const mayAdd = created || (offline && setlists.some((setlist) => setlist.canEdit));

  useEffect(() => {
    if (!offline && bandName) holdSharedSetlists(me, bandId, bandName, setlists).catch(() => {});
  }, [me, bandId, bandName, offline, setlists]);

  const opened = setlists.find((setlist) => setlist.setlistId === openId);
  const missing = openId && !opened ? openId : null;
  /** The missing setlist a read asked for, and whether that read answered. */
  const [asked, setAsked] = useState<{ id: string; answered: boolean } | null>(null);
  useEffect(() => {
    if (!missing || offline || !onChanged) return;
    let live = true;
    onChanged().then((answered) => live && setAsked({ id: missing, answered }));
    return () => {
      live = false;
    };
  }, [missing, offline]);
  const missingWords = !missing ? "" : offline ? WORDS.notOnPhone : asked?.id !== missing ? "" : asked.answered ? WORDS.setlistGone : OFFLINE;

  // Judged by ids only: a setlist another account left on this phone is not this one's to show or add.
  const left = leftSetlistIds();
  const mine = own.setlists.filter((item) => !isSavedLink(item) && !left.has(item.id));
  const sharerOf = (setlist: BandSetlist) =>
    !band?.createdBy || setlist.sharedBy === band.createdBy ? "" : (band.members.find((member) => member.userId === setlist.sharedBy)?.name ?? WORDS.gone);

  if (opened) {
    return (
      <SharedSetlistsArea
        userId={me}
        rows={[]}
        friends={[]}
        songs={[]}
        ready
        judged
        offline={offline}
        query=""
        mark={null}
        open={{ kind: "band", row: { bandId, bandName, setlist: opened } }}
        onOpen={() => {}}
        onClose={() => {
          closeBandSetlist(bandId);
          void onChanged?.();
        }}
        onSaved={onSaved}
        onChanged={() => void onChanged?.()}
      />
    );
  }

  return (
    <>
      {offline ? <p className="account-note">{OFFLINE}</p> : null}
      {missingWords ? (
        <p className="account-note band-setlist-missing" role="status">
          {missingWords}
        </p>
      ) : null}
      {setlists.length === 0 ? <p className="account-note band-setlists-empty">{offline ? WORDS.offlineEmpty : WORDS.empty}</p> : null}
      {mayAdd ? (
        <BandAssign
          me={me}
          bandId={bandId}
          bandName={bandName}
          mine={mine.filter((item) => !isBuiltInSetlist(item.id))}
          songs={own.songs}
          offline={offline}
          onOpen={() => setNotice("")}
          onAdded={(words) => {
            setNotice(words);
            void onChanged?.();
          }}
          onCreated={(row) => {
            onSaved(row);
            openBandSetlist(bandId, row.setlistId, true);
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
            const open = (edit = false) => {
              setNotice("");
              openBandSetlist(bandId, setlist.setlistId, edit);
            };
            if (!setlist.canEdit) return <PlainRow key={setlist.setlistId} setlist={setlist} sharer={sharerOf(setlist)} onOpen={() => open()} />;
            return (
              <OwnRow
                key={setlist.setlistId}
                setlist={setlist}
                bandId={bandId}
                bandName={bandName}
                sharer={sharerOf(setlist)}
                onOpen={() => open()}
                onEdit={() => open(true)}
                inMine={mine.some((item) => item.band?.setlistId === setlist.setlistId)}
                onRemoved={() => {
                  setNotice(WORDS.removed(setlist.name));
                  unlinkRow(me, setlist.setlistId);
                  void onChanged?.();
                }}
              />
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
