import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { songFromSent, type BandLibrary, type WireBandLibrary } from "./band-library-model";
import { OFFLINE, type BandView } from "./bands-model";
import { message, MESSAGES, SignInToBands, unreachable, type BandLanding } from "./bands-sheet";
import { DraftOffer, draftsIn, dropDraft, GigPlanForm, keepDraft, readDraft, type SendFailure } from "./gig-plan";
import { fitDraft, newDraft, planBody, type GigDraft, type GigView, type KeptDraft } from "./gig-plan-model";
import { GigSetlistPick } from "./gig-setlist-pick";
import { bandPlanHref } from "./route";
import { ApiError, api } from "./sign-in-methods";
import { READ_TIMEOUT_MS, read, within } from "./within";
import "./friends.css";

type PlanProps = {
  me: string | null;
  /** True while the app's launch /api/me is still out, so `me` may be the account it last saw, not the one signed in. */
  checking: boolean;
  bandId: string;
  gigId: string;
  setlistId: string | null;
  onSignIn: () => void;
  onSignedOut: () => void;
  onDone: (landing: BandLanding) => void;
};

/**
 * Plan gig at `#/band/:bandId/plan/:gigId?setlist=:setlistId`: the band read from the server on open, so a reload or a
 * link renders it, and the form for an admin. The gig id comes from the route, so a second Send after a lost reply
 * finds the gig already made. `onDone` returns to the band page, with the notice once the band has the gig.
 */
export function PlanGigScreen(props: PlanProps) {
  return props.me ? <PlanGig {...props} me={props.me} /> : <SignInToBands onSignIn={props.onSignIn} />;
}

/** What Plan gig opens on: the form from where it starts, or first the offer of another unsent plan for this band. */
type Opening = { name: "form"; start: GigDraft } | { name: "offer"; kept: KeptDraft };

const SEND_TIMEOUT_MS = 15_000;
const NO_BAND_SETLIST = "No setlist in this band yet. Share a setlist first.";
const STALE_TAB = "You're signed in as someone else in another tab. Reload to continue.";
/** Send to band's own words: here `not-allowed` can only mean the planner is no longer an admin. */
const SEND_WORDS: Record<string, string> = { "not-allowed": MESSAGES["not-admin"], "timed-out": "Taking too long. Try again." };
const sendWords = (error: unknown) => (error instanceof ApiError && error.status < 500 && SEND_WORDS[error.reason]) || message(error);

/**
 * What the open read ended in: nothing yet, the band for this account, or `stale`, another account's session on this
 * browser. The app asks /api/me once, at launch, so only a reload opens the screen for that account.
 */
type Load = null | "stale" | { band: BandView; library: BandLibrary; opening: Opening };

/**
 * Whether the Setlist step on this screen lists any of this account's own setlists under Mine. It is read from what the
 * step shows (`[data-group="mine"]`), so the screen never says the band has nothing to plan from beside a Mine list.
 */
function useShowsMine(screen: RefObject<HTMLElement | null>): boolean {
  const [mine, setMine] = useState(false);
  useLayoutEffect(() => {
    const node = screen.current;
    if (!node) return;
    const read = () => setMine(node.querySelector('.gig-setlist-pick [data-group="mine"]') !== null);
    read();
    const watch = new MutationObserver(read);
    watch.observe(node, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [screen]);
  return mine;
}

function PlanGig({ me, checking, bandId, gigId, setlistId, onSignedOut, onDone }: PlanProps & { me: string }) {
  const titleId = useId();
  const screen = useRef<HTMLElement>(null);
  const showsMine = useShowsMine(screen);
  const [loaded, setLoaded] = useState<Load>(null);
  /** A launch /api/me with no answer by the read limit no longer holds the stale-tab words back. */
  const [waited, setWaited] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<SendFailure | null>(null);

  const refused = (caught: unknown) => (caught instanceof ApiError && caught.status === 401 ? onSignedOut() : setProblem(caught));

  /** This gig's own kept plan opens as it was left; else another unsent plan for the band is offered; else a new form. */
  const openingFor = (band: BandView, library: BandLibrary): Opening => {
    const memberIds = band.members.map((member) => member.userId);
    const own = readDraft(me, gigId);
    if (own) return { name: "form", start: fitDraft(own.draft, memberIds) };
    const other = draftsIn(me, bandId).find((kept) => kept.gigId !== gigId && library.setlists.some((setlist) => setlist.setlistId === kept.setlistId));
    return other ? { name: "offer", kept: other } : { name: "form", start: newDraft(memberIds, me) };
  };

  /**
   * The app names the account it last saw until its own /api/me answers, and a tab not reloaded keeps that name. If
   * another account is signed in on this browser, no form is built from one account's drafts while another one's
   * session would send it. A failed /api/me (offline) keeps `me`. A load with no answer at all within the limit ends in
   * the offline words and Try again, never a guessed account.
   */
  useEffect(() => {
    setProblem(null);
    Promise.all([
      read<BandView>("/api/bands/open", { bandId }),
      read<WireBandLibrary>("/api/bands/library", { bandId }).then(
        (raw): BandLibrary => ({ ...raw, songs: raw.songs.map((item) => ({ ...item, song: songFromSent(item.song) })) }),
      ),
      read<{ account: { userId: string } | null }>("/api/me").then(
        (reply) => reply.account?.userId ?? me,
        (caught: unknown) => {
          if (caught instanceof ApiError && caught.reason === "timed-out") throw caught;
          return me;
        },
      ),
    ]).then(([band, library, signedIn]) => setLoaded(signedIn === me ? { band, library, opening: openingFor(band, library) } : "stale"), refused);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- PlanGigScreen is keyed by owner, band and gig, so bandId is fixed; refused is a new closure each render
  }, [round]);

  /**
   * Just after a reload `me` is the account the app last saw, and its launch /api/me may still be out. Its answer re-keys
   * this screen for the account signed in now, so `stale` waits for it, at most the read limit, then shows.
   */
  const holding = loaded === "stale" && checking && !waited;
  useEffect(() => {
    if (!holding) return;
    const timer = setTimeout(() => setWaited(true), READ_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [holding]);

  /** The form as typed, kept for this account and gig while it differs from a new one. */
  const keep = (draft: GigDraft, changed: boolean) => (changed ? keepDraft(me, { bandId, gigId, setlistId, savedAt: Date.now(), draft }) : dropDraft(me, gigId));

  /** A refusal can come from another account signed in on this browser since the tab opened, so ask once who is signed in now. */
  const failureOf = async (caught: unknown): Promise<SendFailure> => {
    const words = { words: sendWords(caught), reload: false };
    if (!(caught instanceof ApiError) || caught.status < 400 || caught.status >= 500) return words;
    const now = await read<{ account: { userId: string } | null }>("/api/me").then(
      (reply) => reply.account?.userId ?? null,
      () => me,
    );
    return now !== me ? { words: STALE_TAB, reload: true } : words;
  };

  /** Ends in the band page, the words beside Send, or Sign in. A retry sends the same gig id, so the band gets one gig. */
  const send = async (draft: GigDraft) => {
    setBusy(true);
    setFailure(null);
    try {
      const made = await within(api<GigView>("/api/bands/gig/plan", { bandId, setlistId, gigId, ...planBody(draft) }), SEND_TIMEOUT_MS);
      dropDraft(me, gigId);
      onDone({ bandId, section: "gigs", notice: `Sent ${made.gig.name} to the band.` });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) return onSignedOut();
      setFailure(await failureOf(caught));
      setBusy(false);
    }
  };

  /**
   * The Setlist step's pick: the gig points at that band setlist. A plan already typed for this gig keeps its fields and
   * now names the pick, so a reload opens the form from it. The screen is keyed by gig, so the route change keeps it.
   */
  const pick = (picked: string, fresh: BandLibrary) => {
    if (!loaded || loaded === "stale") return;
    setLoaded({ ...loaded, library: fresh });
    const own = readDraft(me, gigId);
    if (own) keepDraft(me, { ...own, setlistId: picked, savedAt: Date.now() });
    window.location.replace(bandPlanHref(bandId, gigId, picked));
  };

  const back = (
    <button type="button" className="account-link" onClick={() => onDone({ bandId })}>
      Back to the band
    </button>
  );
  const stop = (words: string, action?: ReactNode) => (
    <>
      <p className="account-note" role="alert">
        {words}
      </p>
      {action}
      {back}
    </>
  );
  const toSetlists = (
    <button type="button" className="account-primary" onClick={() => onDone({ bandId, section: "setlists" })}>
      Go to Setlists
    </button>
  );

  const body = () => {
    if (problem)
      return unreachable(problem)
        ? stop(OFFLINE, <button type="button" className="account-secondary" onClick={() => setRound((n) => n + 1)}>Try again</button>)
        : stop(message(problem));
    if (!loaded || holding) return <p className="account-note">Loading…</p>;
    if (loaded === "stale")
      return stop(STALE_TAB, <button type="button" className="account-secondary" onClick={() => location.reload()}>Reload</button>);
    const { band, library, opening } = loaded;
    if (band.role !== "admin") return stop(MESSAGES["not-admin"]);
    const setlist = setlistId ? library.setlists.find((item) => item.setlistId === setlistId) : undefined;
    if (!setlist)
      return (
        <>
          <GigSetlistPick
            me={me}
            bandId={bandId}
            bandName={band.name}
            created={band.created === true}
            library={library}
            gone={setlistId !== null}
            onPicked={(picked, fresh) => pick(picked, fresh)}
          />
          {library.setlists.length === 0 && band.created === true ? (
            <>
              {showsMine ? null : <p className="account-note">{NO_BAND_SETLIST}</p>}
              {toSetlists}
            </>
          ) : null}
          {setlistId !== null || (library.setlists.length === 0 && band.created !== true) ? back : null}
        </>
      );
    if (opening.name === "offer") {
      const { kept } = opening;
      return (
        <DraftOffer
          kept={kept}
          setlistName={library.setlists.find((item) => item.setlistId === kept.setlistId)?.name ?? setlist.name}
          onKeep={() => window.location.replace(bandPlanHref(bandId, kept.gigId, kept.setlistId))}
          onStartOver={() => {
            dropDraft(me, kept.gigId);
            setLoaded({ ...loaded, opening: { name: "form", start: newDraft(band.members.map((member) => member.userId), me) } });
          }}
        />
      );
    }
    return (
      <GigPlanForm
        band={band}
        me={me}
        setlistName={setlist.name}
        start={opening.start}
        busy={busy}
        failure={failure}
        onDraft={keep}
        onSend={send}
        onCancel={() => {
          dropDraft(me, gigId);
          onDone({ bandId });
        }}
      />
    );
  };

  return (
    <section ref={screen} className="band-page plan-gig" role="dialog" aria-labelledby={titleId} data-band={bandId} data-view="plan">
      <header className="band-page-top">
        <h2 id={titleId}>Plan gig</h2>
      </header>
      {body()}
    </section>
  );
}
