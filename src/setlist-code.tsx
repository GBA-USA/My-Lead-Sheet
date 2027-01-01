import { useEffect, useId, useState, type ReactNode } from "react";
import { CHOICES, sent } from "./band-library";
import { songFromSent, type BandSetlist, type WireSong } from "./band-library-model";
import type { BandView } from "./bands-model";
import type { ChatMessage } from "./chat-model";
import { CODE_REFUSED } from "./code-link";
import { ShowCode } from "./codes";
import type { GigList } from "./gig-plan-model";
import { songYouHave } from "./search";
import { YouHaveIt } from "./search-box";
import { SEND_MESSAGES } from "./send-song";
import { stoppedCardIn } from "./send-song-model";
import { linkMark } from "./saved-links";
import { useEscape, useStored } from "./hooks";
import { MAX_CODE_SONGS, setlistCardIn, type CodeOffer, type SetlistCard as Card, type SetlistCopy } from "./setlist-code-model";
import type { ShareChoice } from "./share-rule";
import { ApiError, api } from "./sign-in-methods";
import { addOwnSetlist, addOwnSong, loadLibrary, songByRef } from "./storage";
import type { Setlist, Song, SongRef } from "./types";
import { read } from "./within";
import "./friends.css";
import "./band-library.css";

export const SETLIST_CODE_MESSAGES: Record<string, string> = {
  ...CODE_REFUSED,
  ...SEND_MESSAGES,
  "signed-out": "Sign in again to share setlists.",
  "not-in-band": "This setlist belongs to a band you're not in.",
  "not-a-setlist-code": "That isn't a setlist code.",
  "not-friends": "You can get a setlist copy only from a friend or a bandmate. Add them as a friend first.",
  yourself: "This is the code for your own setlist.",
  "not-found": SEND_MESSAGES.not_found,
  "too-large": "That is too much for one code. Tick fewer songs.",
};

export const setlistCodeMessage = (error: unknown) => {
  const reason = error instanceof ApiError ? (error.status >= 500 ? "offline" : error.reason) : "";
  return SETLIST_CODE_MESSAGES[reason] ?? "Something went wrong. Try again.";
};

const signedOut = (error: unknown) => error instanceof ApiError && error.status === 401;

export function CodeOfferButton({ offer, busy, onShow }: { offer: CodeOffer; busy?: boolean; onShow: () => void }) {
  if (offer === "none") return null;
  if (offer === "add-a-song") return <small className="setlist-code-empty">Add a song first</small>;
  return (
    <button type="button" className="account-secondary setlist-code-show" disabled={busy} onClick={onShow}>
      Show code
    </button>
  );
}

const RESET_WORDS = {
  reset: "Reset code",
  ask: "The printed code stops working. Guests already here stay.",
  keep: "Keep code",
  busy: "Resetting…",
  done: "Code reset. Show code gives the new one.",
  doneHere: "Code reset. The code above is the new one.",
  noAnswer: "No answer yet. Check your signal and try again.",
  refused: "Only the leader, the backup or a band admin can reset the code.",
};

const resetProblem = (error: unknown) => {
  const reason = error instanceof ApiError ? (error.status >= 500 ? "offline" : error.reason) : "";
  return reason === "offline" || reason === "timed-out" ? RESET_WORDS.noAnswer : reason === "not-allowed" ? RESET_WORDS.refused : setlistCodeMessage(error);
};

/** Stops every copy of a band setlist's code, after one question. A try whose answer was lost is safe to make again. `onReset` is for a screen that shows the code, to show the new one. */
export function ResetCode({ bandId, setlistId, onReset }: { bandId: string; setlistId: string; onReset?: () => void }) {
  const [step, setStep] = useState<"idle" | "asking" | "busy" | "done">("idle");
  const [problem, setProblem] = useState("");
  const reset = () => {
    setStep("busy");
    setProblem("");
    read("/api/bands/setlist-code/reset", { bandId, setlistId }).then(
      () => {
        setStep("done");
        onReset?.();
      },
      (caught) => {
        setStep("asking");
        setProblem(resetProblem(caught));
      },
    );
  };
  if (step === "idle" || step === "done")
    return (
      <>
        {step === "done" ? (
          <p className="account-note" role="status">
            {onReset ? RESET_WORDS.doneHere : RESET_WORDS.done}
          </p>
        ) : null}
        <button type="button" className="account-secondary" onClick={() => setStep("asking")}>
          {RESET_WORDS.reset}
        </button>
      </>
    );
  return (
    <div className="account-form" role="group" aria-label={RESET_WORDS.reset}>
      <p className="account-note">{RESET_WORDS.ask}</p>
      {problem ? (
        <p className="account-error" role="alert">
          {problem}
        </p>
      ) : null}
      <button type="button" className="account-primary" disabled={step === "busy"} onClick={reset}>
        {step === "busy" ? RESET_WORDS.busy : RESET_WORDS.reset}
      </button>
      <button type="button" className="account-secondary" disabled={step === "busy"} onClick={() => setStep("idle")}>
        {RESET_WORDS.keep}
      </button>
    </div>
  );
}

/**
 * Whether the server would reset this setlist's code for this player: a band admin, or whoever may end its Live session
 * now. A gig's plan keeps the leader it was planned with, so the guest list, which has the same rule, answers for the second.
 */
async function mayReset(bandId: string, setlistId: string): Promise<boolean> {
  const band = await read<BandView>("/api/bands/open", { bandId });
  if (band.role === "admin") return true;
  const { gigs } = await read<GigList>("/api/bands/gig/list", { bandId });
  const live = gigs.filter(({ gig }) => gig.status === "live" && gig.setlistId === setlistId);
  const answers = await Promise.all(live.map(({ gig }) => read("/api/bands/gig/guests", { bandId, gigId: gig.gigId }).then(() => true, () => false)));
  return answers.includes(true);
}

/** Show my code for a band setlist. It opens the setlist for a member, and lets anyone else follow it while it is Live. The server checks each time. */
export function BandSetlistCode({ bandId, bandName, setlist, onHide, onError }: { bandId: string; bandName: string; setlist: BandSetlist; onHide: () => void; onError: (error: unknown) => void }) {
  const [resets, setResets] = useState(0);
  const [may, setMay] = useState(false);
  useEffect(() => {
    let here = true;
    mayReset(bandId, setlist.setlistId).then((yes) => here && setMay(yes), () => {});
    return () => void (here = false);
  }, [bandId, setlist.setlistId]);
  return (
    <div className="account-form" data-band-code="">
      <p className="account-note">Bandmates open this setlist. Anyone else can follow along while you play it Live.</p>
      <ShowCode
        // A reset stops the code on screen too, so it is asked for again.
        key={resets}
        request={{ kind: "band-setlist", bandId, setlistId: setlist.setlistId }}
        words={`${setlist.name} · ${bandName}`}
        share
        onStopped={onHide}
        onError={onError}
      />
      {may ? <ResetCode bandId={bandId} setlistId={setlist.setlistId} onReset={() => setResets((n) => n + 1)} /> : null}
      <button type="button" className="account-link" onClick={onHide}>
        Hide code
      </button>
    </div>
  );
}

function Sheet({ title, className, onClose, children }: { title: string; className: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  useEscape(onClose);
  return (
    <div className="account-backdrop" onClick={onClose}>
      <section className={`account-sheet ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <header className="account-top">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="account-close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

/**
 * Show code for one of my setlists: tick the songs the friend gets, pick Private or Public, then the QR code. Every
 * song starts ticked except a Private copy, which can't be passed on. A refused or offline code goes back to the
 * ticks with the reason, so no QR from an earlier try stays on screen.
 */
export function MySetlistCodeSheet({ setlist, onSignedOut, onClose }: { setlist: Setlist; onSignedOut: () => void; onClose: () => void }) {
  const [songs] = useState(() => {
    const stored = loadLibrary().songs;
    return setlist.songRefs.flatMap((ref) => songByRef(stored, ref) ?? []);
  });
  const sendable = (ref: SongRef) => songs.find((song) => song.ref === ref)?.copy?.canSendOn !== false;
  const [ticked, setTicked] = useState(() => new Set(songs.filter((song) => sendable(song.ref)).map((song) => song.ref)));
  const [choice, setChoice] = useState<ShareChoice | null>(null);
  const [showing, setShowing] = useState(false);
  const [error, setError] = useState("");
  const picked = songs.filter((song) => ticked.has(song.ref));

  const toggle = (ref: SongRef) =>
    setTicked((current) => {
      const next = new Set(current);
      if (!next.delete(ref)) next.add(ref);
      return next;
    });

  const failed = (caught: unknown) => {
    if (signedOut(caught)) {
      onClose();
      return onSignedOut();
    }
    setShowing(false);
    setError(setlistCodeMessage(caught));
  };

  return (
    <Sheet title={setlist.name} className="setlist-code-sheet" onClose={onClose}>
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
      {showing && choice ? (
        <ShowCode
          request={{ kind: "my-setlist", choice, name: setlist.name, songs: picked.map((song) => ({ song: sent(song), copyId: song.copy?.id ?? null })), setlistCopyId: setlist.copy?.id ?? null }}
          words={`${setlist.name} · ${picked.length === 1 ? "1 song" : `${picked.length} songs`}`}
          share
          onStopped={() => setShowing(false)}
          onError={failed}
        />
      ) : (
        <>
          <p className="account-note">A friend who scans this gets a read-only link to the songs you tick. You can stop sharing it any time.</p>
          <ul className="friends-list setlist-code-songs">
            {songs.map((song) => (
              <li key={song.ref}>
                <label>
                  <input type="checkbox" checked={ticked.has(song.ref)} disabled={!sendable(song.ref)} onChange={() => toggle(song.ref)} /> {song.title}
                  {sendable(song.ref) ? null : <small> Shared with you privately</small>}
                </label>
              </li>
            ))}
          </ul>
          <div className="band-library-choices">
            {(Object.keys(CHOICES) as ShareChoice[]).map((key) => (
              <div key={key}>
                <button type="button" className="band-library-choice" aria-pressed={choice === key} onClick={() => setChoice(key)}>
                  {CHOICES[key].label}
                </button>
                <small>{CHOICES[key].line}</small>
              </div>
            ))}
          </div>
          {picked.length > MAX_CODE_SONGS ? <p className="account-note">Tick {MAX_CODE_SONGS} songs or fewer for one code.</p> : null}
          <button
            type="button"
            className="account-primary"
            disabled={choice === null || picked.length === 0 || picked.length > MAX_CODE_SONGS}
            onClick={() => {
              setError("");
              setShowing(true);
            }}
          >
            Show code
          </button>
        </>
      )}
    </Sheet>
  );
}

/** A landed setlist copy code: the server puts the copy in the DM with its owner, and the DM opens on it. */
export function SetlistCopySheet({ code, onChat, onSignedOut, onClose }: { code: string; onChat: (roomId: string) => void; onSignedOut: () => void; onClose: () => void }) {
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ roomId: string }>("/api/chat/setlist-code", { code }).then(
      (reply) => onChat(reply.roomId),
      (caught) => {
        if (!signedOut(caught)) return setError(setlistCodeMessage(caught));
        onClose();
        onSignedOut();
      },
    );
  }, [code]);
  return (
    <Sheet title="Setlist copy" className="setlist-copy-sheet" onClose={onClose}>
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : (
        <p className="account-note">Getting the setlist…</p>
      )}
      <button type="button" className="account-link" onClick={onClose}>
        Close
      </button>
    </Sheet>
  );
}

/** Keeps a setlist copy in My Songs and Setlists as read-only saved links. A song or setlist already kept under its copy id is not kept twice. */
function keepCopy(card: Card, copy: SetlistCopy, from: string): boolean {
  const library = loadLibrary();
  if (library.setlists.some((setlist) => setlist.copy?.id === card.copyId)) return true;
  const mark = (id: string) => linkMark({ id, canSendOn: copy.reshareable, from: { name: from } });
  const songIds: number[] = [];
  for (const item of copy.songs) {
    const id = library.songs.find((song) => song.copy?.id === item.copyId)?.id ?? addOwnSong({ ...item.song, copy: mark(item.copyId) });
    if (id === null) return false;
    songIds.push(id);
  }
  return addOwnSetlist({ name: copy.name, songIds, copy: mark(card.copyId) }) !== null;
}

/** A setlist copy in a DM. The friend who scanned the code gets the card and Save link; the owner sees a line saying what went. */
export function SetlistCard({ message, me }: { message: ChatMessage; me: string }) {
  const card = setlistCardIn(message.text);
  const [library] = useStored(loadLibrary);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState<{ copy: SetlistCopy; have: Song } | null>(null);
  const stopped = card ? null : stoppedCardIn(message.text);
  if (stopped) {
    return (
      <span className="chat-bubble song-card setlist-card song-card-stopped">
        <span className="song-card-title">📋 {stopped.title || "A setlist"}</span>
        <small>No longer shared</small>
      </span>
    );
  }
  if (!card) return <span className="chat-bubble">📋 A setlist</span>;
  if (message.fromId === me) return <span className="chat-bubble">📋 Shared a link to {card.name} ({card.titles.length === 1 ? "1 song" : `${card.titles.length} songs`})</span>;
  const held = library.setlists.some((setlist) => setlist.copy?.id === card.copyId);

  const keep = (copy: SetlistCopy) => {
    setAsking(null);
    if (!keepCopy(card, copy, message.fromName)) setNote(`This phone couldn't add ${card.name}.`);
  };

  const add = async () => {
    setBusy(true);
    try {
      const raw = await api<Omit<SetlistCopy, "songs"> & { songs: { song: WireSong; copyId: string }[] }>("/api/chat/setlist-copy", { copyId: card.copyId });
      const copy: SetlistCopy = { ...raw, songs: raw.songs.map((item) => ({ ...item, song: songFromSent(item.song) })) };
      const songs = loadLibrary().songs;
      const have = copy.songs.filter((item) => !songs.some((song) => song.copy?.id === item.copyId)).map((item) => songYouHave(songs, item.song)).find((hit) => hit !== undefined);
      if (have) setAsking({ copy, have });
      else keep(copy);
    } catch (caught) {
      setNote(setlistCodeMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="chat-bubble song-card setlist-card">
      <span className="song-card-title">
        📋 {card.name}
        {card.sharedAs === "private" ? (
          <span role="img" aria-label="Private" className="band-library-lock">
            🔒
          </span>
        ) : null}
      </span>
      <small>{card.titles.join(", ")}</small>
      {held ? (
        <small>Saved</small>
      ) : note ? (
        <small role="status">{note}</small>
      ) : asking ? (
        <YouHaveIt have={asking.have} onAdd={() => keep(asking.copy)} />
      ) : (
        <button type="button" className="account-secondary" disabled={busy} onClick={add}>
          Save link
        </button>
      )}
    </span>
  );
}
