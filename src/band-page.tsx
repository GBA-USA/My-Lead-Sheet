import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { BandLibraryTab } from "./band-library";
import { songFromSent, type BandLibrary, type BandSetlist, type WireBandLibrary, type WireBandSong } from "./band-library-model";
import { BandSetlists } from "./band-setlists";
import { dropSetlists, holdSetlists } from "./band-setlist-view";
import { BandSettings } from "./band-settings";
import { OFFLINE, type BandView, type Member } from "./bands-model";
import { message, MESSAGES, SignInToBands, Status, unreachable, type BandLanding } from "./bands-sheet";
import type { Inbox } from "./chat";
import { ShowCode, shareLink, useCode } from "./codes";
import { downloadPack, packsOnPhone, settleEndedPacks, type GigPack } from "./gig-pack";
import { GigCard, newGigId, PastGigCard, planAgainHref } from "./gig-plan";
import type { GigList, GigView } from "./gig-plan-model";
import { HoldConfirm, HoldMenu, useHoldMenu, type HoldItem } from "./hold-menu";
import { useGigRefresh } from "./hooks";
import { publishBandName } from "./nav-title";
import { NextGigCard } from "./next-gig-card";
import { allOnPhone, clearBand, heldFor, holdBandSongs, sharedSetlistsOnPhone, type CachedBandSong, type SharedSetlist } from "./phone-db";
import { Room } from "./room";
import { BAND_MENU_SECTIONS, bandPlanHref, bandSongHref, gigHref, type BandSection } from "./route";
import { useShareView } from "./share-sync";
import { ApiError, api } from "./sign-in-methods";
import { read, READ_TIMEOUT_MS, within } from "./within";
import "./friends.css";

type PageView = { name: "band" } | { name: "invite" } | { name: "settings" };

const SECTION_LABELS: Record<BandSection, string> = { setlists: "Setlists", chat: "Chat", members: "Members", songs: "Songs", gigs: "Gigs" };
const MENU_SECTIONS_ATTR = BAND_MENU_SECTIONS.map((key) => SECTION_LABELS[key]).join(",");

/** What anyone other than the band's creator sees on Invite and Show as QR, with no request to the server. */
function askCreator(band: BandView): string {
  const creator = band.members.find((member) => member.creator || member.userId === band.createdBy);
  return creator
    ? `Only ${creator.name} can invite to this band. Ask them for the link.`
    : "The person who created this band is no longer in it, so it can't take new invites.";
}

const PACK_OFFLINE = "Can't download now · try on Wi-Fi";

/** Refusals that mean the page's band is out of date: another admin took this player's role, kept the last admin, or the member already left. */
const OUT_OF_DATE = new Set(["not-admin", "not-creator", "last-admin", "not-found"]);

/** The band page this phone last showed and to whom, so a page that opens for another account just after can tell it never knew this band. */
let lastShown: { bandId: string; me: string } | null = null;

/** `me` is the signed-in player, known from this phone while the server can't be reached; null when signed out. */
type PageProps = {
  me: string | null;
  bandId: string;
  section: BandSection;
  invite?: boolean;
  landing?: BandLanding;
  inbox: Inbox;
  onMessage: (userId: string) => Promise<void>;
  onSignIn: () => void;
  onSignedOut: () => void;
  onGone: (words: string) => void;
};

/**
 * One band's page at `#/band/:bandId`: lands on Setlists, with Chat and Members in the menu and Songs and Gigs still
 * reachable at their addresses. `onGone` lands on Bands with the words once the player is out.
 */
export function BandPage(props: PageProps) {
  return props.me ? <BandScreen {...props} me={props.me} /> : <SignInToBands onSignIn={props.onSignIn} />;
}

function BandScreen({ me, bandId, section, invite: openInvite, landing, inbox, onMessage, onSignedOut, onGone }: PageProps & { me: string }) {
  const titleId = useId();
  const [view, setView] = useState<PageView>(() => (openInvite ? { name: "invite" } : { name: "band" }));
  const [band, setBand] = useState<BandView | null>(null);
  const [library, setLibrary] = useState<BandLibrary | null>(null);
  const [rawSongs, setRawSongs] = useState<WireBandSong[] | null>(null);
  const [gigs, setGigs] = useState<GigView[] | null>(null);
  const [past, setPast] = useState<GigView[]>([]);
  const [packs, setPacks] = useState<Record<string, GigPack>>({});
  const [cached, setCached] = useState<CachedBandSong[] | null>(null);
  const [cachedSetlists, setCachedSetlists] = useState<SharedSetlist[] | null>(null);
  const [cachedAliases, setCachedAliases] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const resetAskId = useId();
  const resetRef = useRef<HTMLButtonElement>(null);
  const cancelResetRef = useRef<HTMLButtonElement>(null);
  const backToReset = useRef(false);
  useEffect(() => {
    if (confirming === "reset-link") cancelResetRef.current?.focus({ preventScroll: true });
    else if (backToReset.current) resetRef.current?.focus({ preventScroll: true });
    backToReset.current = false;
  }, [confirming]);
  const [inviteRound, setInviteRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(landing?.notice ?? "");
  const [error, setError] = useState("");
  /** The link names no band id the server takes (`400 bad-request`): the page says the band isn't there and offers Bands. */
  const [dead, setDead] = useState(false);
  const isAdmin = band?.role === "admin";
  const isCreator = band?.created === true;
  /** Only the band's creator asks for the invite code, since the server refuses anyone else. */
  const invite = useCode(isCreator ? { kind: "band", bandId } : null);

  const go = (next: PageView) => {
    setError("");
    setNotice("");
    setConfirming(null);
    setView(next);
  };

  const closeInvite = () => {
    go({ name: "band" });
    if (openInvite) window.location.replace(section === "setlists" ? `#/band/${bandId}` : `#/band/${bandId}?s=${section}`);
  };

  const prevInvite = useRef(openInvite);
  useEffect(() => {
    if (openInvite) setView({ name: "invite" });
    else if (prevInvite.current) setView((cur) => (cur.name === "invite" ? { name: "band" } : cur));
    prevInvite.current = openInvite;
  }, [openInvite]);

  /** False once the page is gone (Sign out, another account, another screen), so an answer that lands later changes nothing. */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  /**
   * Another account had this very band page open just before this one, as after Sign out on it: this account never knew the band here.
   * Once the band reads for this account it is a member, so a later not-a-member means it was removed and says so.
   */
  const stranger = useRef(lastShown !== null && lastShown.bandId === bandId && lastShown.me !== me);

  const left = useRef(false);
  const gone = async (words: string) => {
    if (left.current) return;
    left.current = true;
    dropSetlists(me, bandId);
    await clearBand(bandId).catch(() => {});
    onGone(words);
  };

  /** The band as the server holds it now; another admin can change this player's role while the page is open. */
  const reread = () =>
    read<BandView>("/api/bands/open", { bandId }).then((next) => {
      stranger.current = false;
      lastShown = { bandId, me };
      setBand(next);
      return next;
    });

  const failed = (caught: unknown) => {
    if (!alive.current) return;
    if (caught instanceof ApiError && caught.status === 401) return onSignedOut();
    // Words saying the player is out would be false for an account that only just arrived here, so it lands on Bands with none.
    if (caught instanceof ApiError && caught.reason === "not-a-member" && stranger.current) return void gone("");
    if (caught instanceof ApiError && (caught.reason === "not-a-member" || caught.reason === "no-band")) return void gone(MESSAGES[caught.reason]);
    if (caught instanceof ApiError && OUT_OF_DATE.has(caught.reason)) reread().catch(() => {});
    setError(message(caught));
  };

  /** With no signal the page shows the band songs, setlists and gig packs this phone holds, and the live sections say so. */
  const loaded = (caught: unknown) => {
    if (caught instanceof ApiError && caught.reason === "bad-request") return setDead(true);
    if (!unreachable(caught)) return failed(caught);
    const mine = heldFor(me) ? allOnPhone("bandSongs").catch(() => [] as CachedBandSong[]) : Promise.resolve([] as CachedBandSong[]);
    const heldSets = heldFor(me) ? sharedSetlistsOnPhone(me).catch(() => [] as SharedSetlist[]) : Promise.resolve([] as SharedSetlist[]);
    Promise.all([mine, heldSets]).then(
      ([all, sets]) => {
        const aliases: Record<string, string> = {};
        const songs: CachedBandSong[] = [];
        for (const item of all.filter((row) => row.bandId === bandId)) {
          if (item.aliasOf) aliases[item.songId] = item.aliasOf;
          else songs.push({ ...item, song: songFromSent(item.song) });
        }
        const bandSets = sets
          .filter((row) => row.bandId === bandId)
          .sort((a, b) => a.setlist.sharedAt - b.setlist.sharedAt || a.setlist.setlistId.localeCompare(b.setlist.setlistId));
        setCached(songs);
        setCachedSetlists(bandSets);
        setCachedAliases(aliases);
      },
      () => {
        setCached([]);
        setCachedSetlists([]);
      },
    );
    if (heldFor(me)) {
      allOnPhone("gigPacks").then(
        (all) =>
          setPacks(
            Object.fromEntries(
              all
                .filter((pack) => pack.gig.bandId === bandId)
                .map((pack) => [pack.gig.gigId, { ...pack, songs: pack.songs.map((s) => ({ ...s, song: songFromSent(s.song) })) }]),
            ),
          ),
        () => {},
      );
    }
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (caught) {
      failed(caught);
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  /** Library reads by the order sent. Only a later read that landed overtakes one, so a failed read never costs the rows an earlier one brings. */
  const libraryReads = useRef({ sent: 0, landed: 0 });
  const reloadLibrary = async () => {
    const seq = ++libraryReads.current.sent;
    const raw = await read<WireBandLibrary>("/api/bands/library", { bandId });
    if (seq < libraryReads.current.landed) return;
    libraryReads.current.landed = seq;
    const next: BandLibrary = { ...raw, songs: raw.songs.map((item) => ({ ...item, song: songFromSent(item.song) })) };
    setRawSongs(raw.songs);
    setLibrary(next);
    holdSetlists(me, bandId, next);
  };
  /** The page's own library read. It never rejects: a failure shows the offline view while no library has landed, and leaves the rows alone after. */
  const refreshLibrary = () =>
    reloadLibrary().catch((caught) => {
      if (libraryReads.current.landed === 0) loaded(caught);
    });

  /**
   * The band's gigs and the packs this phone holds for them, set together so a card never pairs a gig with a pack it lacks.
   * A pack still held for a gig that has ended is settled, so a chart kept only for that night leaves the phone.
   */
  const loadGigs = async () => {
    const { gigs: list, past: ended } = await read<GigList>("/api/bands/gig/list", { bandId });
    setPacks(await packsOnPhone(me, bandId, list.map((item) => item.gig.gigId)));
    setGigs(list);
    setPast(ended);
    settleEndedPacks(me, bandId, ended.map((item) => item.gig.gigId)).catch(() => {});
  };

  useEffect(() => {
    void refreshLibrary();
  }, []);
  /** The gigs on open and again while the page stays up, so a gig going live or ending reaches the card and Band status with no reload. */
  useGigRefresh((alive) => void loadGigs().catch((caught) => alive() && loaded(caught)), []);

  /** The band as it is now, on open (including &invite=1) and each time the page comes back from Invite, settings or a form, so Members shows who joined meanwhile. */
  useEffect(() => {
    if (view.name === "band" || !band) reread().catch(loaded);
  }, [view.name]);

  /** Back in view after the phone was put down, so a role or setlist changed meanwhile shows before a tap. */
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible") {
        reread().catch(() => {});
        void refreshLibrary();
      }
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  /** When a share-follow run finishes (e.g. after renaming a setlist in Mine), read the band library again. */
  const shareView = useShareView();
  const wasShareBusy = useRef(shareView.busy);
  useEffect(() => {
    const finished = wasShareBusy.current && !shareView.busy && shareView.owner === me;
    wasShareBusy.current = shareView.busy;
    if (finished) void refreshLibrary();
  }, [shareView.busy, shareView.owner, me]);

  const publishedName = band?.name ?? cached?.[0]?.bandName ?? cachedSetlists?.[0]?.bandName;
  useEffect(() => {
    if (publishedName) publishBandName(bandId, publishedName);
  }, [bandId, publishedName]);

  useEffect(() => {
    if (band && rawSongs) holdBandSongs(me, bandId, band.name, rawSongs, library?.aliases ?? {}).catch(() => {});
  }, [band?.name, rawSongs, library?.aliases]);

  /** A lineup phone fetches a pack it lacks, or one older than the plan, as soon as it sees the gig or a new plan. A failure waits for Get ready. */
  const planRevs = (gigs ?? []).map((item) => `${item.gig.gigId}:${item.packRev}:${item.gig.lineup.includes(me)}`).join();
  useEffect(() => {
    for (const item of gigs ?? []) {
      if (!item.gig.lineup.includes(me) || (packs[item.gig.gigId]?.packRev ?? 0) >= item.packRev) continue;
      downloadPack(me, bandId, item.gig.gigId).then(
        () => loadGigs(),
        () => {},
      );
    }
  }, [planRevs]);

  const getReady = (item: GigView) =>
    run(async () => {
      try {
        const pack = await within(downloadPack(me, bandId, item.gig.gigId), READ_TIMEOUT_MS);
        setPacks((held) => ({ ...held, [pack.gig.gigId]: pack }));
      } catch (caught) {
        if (!unreachable(caught)) throw caught;
        return setError(PACK_OFFLINE);
      }
      await loadGigs();
    });

  const planFrom = (setlistId: string | null) => (window.location.hash = bandPlanHref(bandId, newGigId(), setlistId));

  /** Gigs' Plan a gig and the card's Plan gig: the plan route, which opens on its Setlist step when no setlist is named. */
  const planFromTop = (setlistId?: string) => planFrom(setlistId ?? null);

  const change = (path: string, body: object, done?: string) =>
    run(async () => {
      setBand(await api<BandView>(path, body));
      if (done) setNotice(done);
    });

  /**
   * The link stops working once its maker is no longer the band's active creator, so Invite and Show as QR's Copy link
   * and Share link each ask the server whether this player still is. A share sheet has to open inside the tap (iOS), so
   * there the answer arrives just after it; a copy waits for it. With no signal the link this phone holds is sent.
   */
  const asCreator = (send: () => void, sheet: boolean) => {
    if (sheet) send();
    reread().then(
      (now) => {
        if (now.created) {
          if (!sheet) send();
          return;
        }
        closeInvite();
        setError(askCreator(now));
      },
      (caught) => {
        if (!unreachable(caught)) failed(caught);
        else if (!sheet) send();
      },
    );
  };

  const shareInvite = () => {
    setError("");
    setNotice("");
    if (!isCreator) return setError(band ? askCreator(band) : OFFLINE);
    if (!invite.shown) {
      setError(invite.problem ? message(invite.problem) : "Making the link. Try again in a moment.");
      return invite.retry();
    }
    const { link } = invite.shown;
    asCreator(() => void shareLink(link, `Join ${band?.name ?? "the band"}`).then((copied) => copied && setNotice("Link copied")), !!navigator.share);
  };

  const name = publishedName ?? "Band";
  const chatEntry = inbox.chats?.find((c) => c.roomId === bandId);
  const loading = <p className="account-note">Loading…</p>;
  const cannotReach = <p className="account-note">{OFFLINE}</p>;
  const backToBand = (
    <button type="button" className="account-link" onClick={closeInvite}>
      Back
    </button>
  );
  const backToBands = (
    <button type="button" className="account-secondary" onClick={() => window.location.replace("#/bands")}>
      Back to bands
    </button>
  );
  /** The band did not read (no signal, a server error or a refusal): read it again, with the library and gigs it lacks. */
  const tryAgain = (
    <button
      type="button"
      className="account-secondary"
      onClick={() => {
        setError("");
        reread().catch(loaded);
        if (!library) void refreshLibrary();
        if (!gigs) loadGigs().catch(loaded);
      }}
    >
      Try again
    </button>
  );

  const gigCards = (shown: BandView, list: GigView[]) =>
    list.map((item) => (
      <GigCard
        key={item.gig.gigId}
        view={item}
        band={shown}
        me={me}
        pack={packs[item.gig.gigId]}
        busy={busy}
        library={library}
        onGetReady={() => getReady(item)}
        onSong={(index) => (window.location.hash = gigHref(bandId, item.gig.gigId, index))}
        onChanged={loadGigs}
      />
    ));

  const members = (shown: BandView) => (
    <>
      <ul className="friends-list bands-members">
        {shown.members.map((member) => (
          <MemberRow
            key={member.userId}
            member={member}
            isCreator={member.creator === true || member.userId === shown.createdBy}
            mine={member.userId === me}
            isAdmin={isAdmin}
            bandId={bandId}
            busy={busy}
            confirming={confirming === member.userId}
            asking={confirming === `admin:${member.userId}`}
            onConfirm={() => setConfirming(member.userId)}
            onAsk={() => setConfirming(`admin:${member.userId}`)}
            onKeep={() => setConfirming(null)}
            onMessage={() => run(() => onMessage(member.userId))}
            onMakeAdmin={() => change("/api/bands/make-admin", { bandId, userId: member.userId }, MEMBER_MENU.nowAdmin(member.name))}
            onRemove={() => change("/api/bands/remove", { bandId, userId: member.userId }, MEMBER_MENU.removed(member.name))}
            onChanged={(next, words) => {
              setBand(next);
              setError("");
              setNotice(words);
            }}
            onFailed={failed}
          />
        ))}
      </ul>
      {isAdmin ? (
        <button type="button" className="account-secondary" onClick={() => go({ name: "settings" })}>
          Band settings
        </button>
      ) : null}
      {confirming === "leave" ? (
        <button
          type="button"
          className="account-secondary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api("/api/bands/leave", { bandId });
              await gone(`You left ${shown.name}.`);
            })
          }
        >
          Yes, leave {shown.name}
        </button>
      ) : (
        <button type="button" className="account-link" onClick={() => setConfirming("leave")}>
          Leave band
        </button>
      )}
    </>
  );

  const libraryTab = (shown: BandView) => (
    <BandLibraryTab
      band={shown}
      me={me}
      library={library}
      reload={reloadLibrary}
      busy={busy}
      run={run}
      notify={setNotice}
      onOpenSong={(item) => (window.location.hash = bandSongHref(bandId, item.songId))}
      onError={loaded}
    />
  );

  const offlineSongs = (
    <>
      {cannotReach}
      {cached && cached.length > 0 ? (
        <ul className="friends-list band-library-songs">
          {cached.map((item) => (
            <li key={item.songId}>
              <button type="button" className="band-library-row" onClick={() => (window.location.hash = bandSongHref(bandId, item.songId))}>
                <span className="band-library-name">{item.song.title}</span>
                <small>{item.song.artist}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="account-note">No songs of this band are on this phone.</p>
      )}
    </>
  );

  /** The band answered but its library read failed: shown under the offline view, not Loading for good. */
  const readLibraryAgain = (
    <button
      type="button"
      className="account-secondary"
      onClick={() => {
        setError("");
        void refreshLibrary();
      }}
    >
      Try again
    </button>
  );
  /** The gigs this phone can run with no signal: every pack it holds for this band whose gig is not over. */
  const held = Object.values(packs).filter((pack) => pack.gig.bandId === bandId && pack.gig.status !== "ended");
  const offlineSetlistItems: BandSetlist[] = (cachedSetlists ?? []).map((row) => row.setlist);
  const live = band ? library : null;
  const nextGigBlock =
    band && gigs ? (
      <NextGigCard
        band={band}
        me={me}
        gigs={gigs}
        packs={packs}
        library={library}
        busy={busy}
        onStart={(id) => (window.location.hash = gigHref(bandId, id))}
        onOpen={(id) => document.querySelector(`.gig-card[data-gig="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" })}
        onPlan={planFromTop}
      />
    ) : held.length > 0 ? (
      <section className="next-gig" aria-label="Gigs on this phone">
        {held.map((pack) => (
          <button key={pack.gig.gigId} type="button" className="account-primary" onClick={() => (window.location.hash = gigHref(bandId, pack.gig.gigId))}>
            Open {pack.gig.name}
          </button>
        ))}
      </section>
    ) : null;

  const sections: Record<BandSection, () => ReactNode> = {
    setlists: () =>
      band && !library && !cached ? (
        loading
      ) : (
        <>
          {/* One position with and without a signal: a second one would remount it and lose an open setlist's edits. */}
          <BandSetlists me={me} bandId={bandId} bandName={name} setlists={live?.setlists ?? offlineSetlistItems} offline={!live} onChanged={live ? refreshLibrary : undefined} />
          {band && !library ? readLibraryAgain : null}
        </>
      ),
    songs: () =>
      !band ? (
        offlineSongs
      ) : library || !cached ? (
        libraryTab(band)
      ) : (
        <>
          {offlineSongs}
          {readLibraryAgain}
        </>
      ),
    chat: () =>
      inbox.chats === null && !inbox.failed ? (
        loading
      ) : (
        <>
          {!band && cached ? cannotReach : null}
          <Room me={me} roomId={bandId} entry={chatEntry} inline band={{ members: band?.members ?? [], songs: library?.songs ?? cached, aliases: library?.aliases ?? cachedAliases, reload: reloadLibrary }} onEntry={inbox.change} onGone={failed} onSignedOut={onSignedOut} />
        </>
      ),
    gigs: () => (
      <>
        {nextGigBlock}
        {!band || !gigs ? (
          cached ? cannotReach : loading
        ) : (
          <>
            {gigs.length === 0 ? <p className="account-note">No gigs planned yet.</p> : gigCards(band, gigs)}
            {isAdmin ? (
              <button type="button" className="account-secondary" disabled={busy} onClick={() => planFromTop()}>
                Plan a gig
              </button>
            ) : null}
            {past.length > 0 ? (
              <>
                <h3 className="gig-past-head">Past</h3>
                {past.map((item) => (
                  <PastGigCard key={item.gig.gigId} view={item} band={band} onPlanAgain={isAdmin ? () => (window.location.hash = planAgainHref(me, item.gig)) : undefined} />
                ))}
              </>
            ) : null}
          </>
        )}
      </>
    ),
    members: () => (band ? members(band) : cannotReach),
  };

  const bodies: Record<PageView["name"], () => ReactNode> = {
    band: () => (
      <>
        <div className="band-status-slot" />
        <h3 className="band-section-head">{SECTION_LABELS[section]}</h3>
        {sections[section]()}
        {band ? null : tryAgain}
      </>
    ),
    invite: () =>
      band && !isCreator ? (
        <>
          <p className="account-note">{askCreator(band)}</p>
          {backToBand}
        </>
      ) : band ? (
        <>
          <ShowCode
            key={inviteRound}
            request={{ kind: "band", bandId }}
            words={`Join ${band.name}`}
            share
            gate={asCreator}
            onStopped={() => {
              invite.retry();
              closeInvite();
              setNotice("Code stopped. Nobody can use it now.");
            }}
            onError={failed}
          />
          <p className="account-note">Whoever scans this or opens the link can join after they sign in.</p>
          {/* Reset link breaks the link and QR the band already shared, so it asks first; Cancel and Yes put focus back on it. */}
          {isCreator && confirming === "reset-link" ? (
            <>
              <p className="account-note friends-notice" id={resetAskId}>
                Reset the link? The old link and QR stop working.
              </p>
              <button
                type="button"
                className="account-secondary"
                disabled={busy}
                aria-describedby={resetAskId}
                onClick={() => {
                  backToReset.current = true;
                  void run(async () => {
                    await api("/api/bands/reset-link", { bandId });
                    invite.retry();
                    setInviteRound((round) => round + 1);
                    setNotice("Link reset. Old codes and links don't work any more.");
                  });
                }}
              >
                Yes, reset
              </button>
              <button
                ref={cancelResetRef}
                type="button"
                className="account-link"
                aria-describedby={resetAskId}
                onClick={() => {
                  backToReset.current = true;
                  setConfirming(null);
                }}
              >
                Cancel
              </button>
            </>
          ) : isCreator ? (
            <button
              ref={resetRef}
              type="button"
              className="account-secondary"
              disabled={busy}
              onClick={() => setConfirming("reset-link")}
            >
              Reset link
            </button>
          ) : null}
          {backToBand}
        </>
      ) : (
        <>
          {cannotReach}
          {backToBand}
        </>
      ),
    settings: () =>
      band ? (
        <>
          <BandSettings band={band} busy={busy || !isAdmin} onScrollWithLeader={(on) => change("/api/bands/settings", { bandId, scrollWithLeader: on })} />
          {backToBand}
        </>
      ) : (
        loading
      ),
  };

  if (dead) {
    return (
      <section className="band-page" data-band={bandId} data-view={view.name}>
        <p className="account-note">{MESSAGES["no-band"]}</p>
        {backToBands}
      </section>
    );
  }
  if (!band && !cached) {
    return (
      <section className="band-page" data-band={bandId} data-view={view.name}>
        <Status notice={notice} error={error} />
        {error ? (
          <>
            {tryAgain}
            {backToBands}
          </>
        ) : (
          loading
        )}
      </section>
    );
  }
  return (
    <section className="band-page" data-band={bandId} data-view={view.name} data-section={section} data-sections={MENU_SECTIONS_ATTR} aria-labelledby={titleId}>
      <header className="band-page-top">
        <h2 id={titleId}>{name}</h2>
        <span className="band-invite">
          <button type="button" className="account-primary" onClick={shareInvite}>
            Invite
          </button>
          <button type="button" className="account-link" onClick={() => go({ name: "invite" })}>
            Show as QR
          </button>
        </span>
      </header>
      <Status notice={notice} error={error} />
      {bodies[view.name]()}
    </section>
  );
}

/** A Members row's hold menu, in the words the player sees. */
const MEMBER_MENU = {
  message: "Message",
  makeAdmin: "Make admin",
  removeAdmin: "Remove admin",
  removeFromBand: "Remove from band",
  removeAdminAsk: (name: string) => `Remove ${name} as admin?`,
  makeAdminAsk: (name: string) => `Make ${name} an admin? Admins can remove members and change band settings.`,
  yesMakeAdmin: "Yes, make admin",
  keep: "Keep",
  /**
   * A removed player gets back in only with a code made after the removal (worker/room-members.ts join), and Invite
   * hands out the same live code until it is reset (worker/codes.ts reuse), so the words point at Reset link.
   */
  removeAsk: (name: string) =>
    `Remove ${name} from the band? Their old invite link won't let them back in. To bring them back, reset the link under Show as QR and send the new one.`,
  removing: "Removing…",
  makingAdmin: "Making admin…",
  tryAgain: "Try again",
  nowAdmin: (name: string) => `${name} is now an admin.`,
  noLongerAdmin: (name: string) => `${name} is no longer an admin.`,
  removed: (name: string) => `Removed ${name}.`,
};

/**
 * A Members row's @handle, muted by `.friends-list small`: one line, cut with an ellipsis when the row is narrower. It
 * takes the room after the name, and wraps under it whole rather than shrinking to nothing beside long words.
 */
const HANDLE_LINE = { flex: "1 1 auto", minWidth: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

type MemberRowProps = {
  member: Member;
  isCreator: boolean;
  mine: boolean;
  isAdmin: boolean;
  bandId: string;
  busy: boolean;
  confirming: boolean;
  /** The row's Make admin is asking first. */
  asking: boolean;
  onConfirm: () => void;
  onAsk: () => void;
  onKeep: () => void;
  onMessage: () => void;
  onMakeAdmin: () => void;
  onRemove: () => void;
  onChanged: (band: BandView, words: string) => void;
  onFailed: (caught: unknown) => void;
};

/**
 * One Members row: the name, the player's @handle (so two players with one name can be told apart), Message, and for
 * an admin Make admin and Remove. Both ask first, in words beside the
 * answer: Make admin turns into the question with Yes, make admin and Keep (focus goes to Keep, and back to Make admin
 * after it); Remove turns into Yes, remove. A half-second hold anywhere on another player's row (src/hold-menu.tsx),
 * the menu key or a right-click opens the same choices as a menu; the lift after a hold fires none of the row's links,
 * and while the menu is open a tap on one only closes it. Your own row has no menu. The menu sits after the row's name
 * and links, so what they read is unchanged.
 */
function MemberRow(props: MemberRowProps) {
  const { member, isCreator, mine, isAdmin, busy, confirming, asking, onConfirm, onAsk, onKeep, onMessage, onMakeAdmin, onRemove } = props;
  const menu = useHoldMenu<HTMLLIElement>();
  const orClose = (action: () => void) => () => (menu.open ? menu.close() : action());
  const askId = useId();
  const keepRef = useRef<HTMLButtonElement>(null);
  const makeRef = useRef<HTMLButtonElement>(null);
  /** Set by Keep, so focus goes back to Make admin only after Keep, not when another row's choice ends this ask. */
  const backToMake = useRef(false);
  /** Asking stops if the server says the player is already an admin. */
  const asksAdmin = asking && member.role === "member";
  useEffect(() => {
    if (asksAdmin) keepRef.current?.focus({ preventScroll: true });
    else if (backToMake.current) makeRef.current?.focus({ preventScroll: true });
    backToMake.current = false;
  }, [asksAdmin]);
  const keep = () => {
    backToMake.current = true;
    onKeep();
  };
  const ask = asksAdmin ? MEMBER_MENU.makeAdminAsk(member.name) : confirming ? MEMBER_MENU.removeAsk(member.name) : "";
  // A list item takes no popup state; the row's own links are what a keyboard reaches, and the menu key there opens it.
  const held = mine ? {} : { ...menu.row, "aria-haspopup": undefined, "aria-expanded": undefined, ref: menu.setRow, tabIndex: -1, className: "hold-menu-anchor hold-menu-row" };
  return (
    <li {...held}>
      <span>
        {member.name}
        {member.role === "admin" ? <small>Admin</small> : null}
      </span>
      {isCreator ? (
        <>
          {" "}
          <small className="band-member-creator">Creator</small>{" "}
        </>
      ) : null}
      {member.handle ? <small style={HANDLE_LINE}>@{member.handle}</small> : null}
      {!mine ? (
        <button type="button" className="account-link" disabled={busy} onClick={orClose(onMessage)}>
          Message
        </button>
      ) : null}
      {isAdmin && !mine ? (
        <span className="friends-actions">
          {ask ? (
            <span className="friends-notice member-ask" id={askId}>
              {ask}
            </span>
          ) : null}
          {asksAdmin ? (
            <>
              <button type="button" className="account-secondary" disabled={busy} aria-describedby={askId} onClick={orClose(onMakeAdmin)}>
                {MEMBER_MENU.yesMakeAdmin}
              </button>
              <button
                ref={keepRef}
                type="button"
                className="account-link"
                aria-describedby={askId}
                onClick={() => (menu.open ? menu.close() : keep())}
              >
                {MEMBER_MENU.keep}
              </button>
            </>
          ) : member.role === "member" ? (
            <button ref={makeRef} type="button" className="account-link" disabled={busy} onClick={orClose(onAsk)}>
              {MEMBER_MENU.makeAdmin}
            </button>
          ) : null}
          {asksAdmin ? null : confirming ? (
            <button type="button" className="account-secondary" disabled={busy} aria-describedby={askId} onClick={orClose(onRemove)}>
              Yes, remove
            </button>
          ) : (
            <button type="button" className="account-link" onClick={orClose(onConfirm)}>
              Remove
            </button>
          )}
        </span>
      ) : null}
      {menu.open ? <MemberMenu {...props} row={menu.rowNode} close={menu.close} dismiss={menu.dismiss} /> : null}
    </li>
  );
}

/**
 * The open menu of a Members row; its steps start over each time it opens. Everyone gets Message; an admin also gets
 * Make admin or Remove admin, and Remove from band. All three ask first and go through `read()` (src/within.ts), so
 * no answer within READ_TIMEOUT_MS lets go of the request. Offline or no answer says why in plain words, the role stays,
 * and Try again sends once more. A refusal that means the page is out of date closes the menu, and the page says why and
 * reads the band again. The server decides who may; the menu only hides what it would refuse.
 */
function MemberMenu({
  member,
  isAdmin,
  bandId,
  onMessage,
  onChanged,
  onFailed,
  row,
  close,
  dismiss,
}: MemberRowProps & { row: () => HTMLElement | null; close: () => void; dismiss: () => void }) {
  const [step, setStep] = useState<"items" | "make-admin" | "remove-admin" | "remove">("items");
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const going = useRef(false);

  const items: HoldItem[] = [
    {
      label: MEMBER_MENU.message,
      onPick: () => {
        dismiss();
        onMessage();
      },
    },
    ...(isAdmin
      ? [
          member.role === "admin"
            ? { label: MEMBER_MENU.removeAdmin, onPick: () => setStep("remove-admin") }
            : { label: MEMBER_MENU.makeAdmin, onPick: () => setStep("make-admin") },
          { label: MEMBER_MENU.removeFromBand, danger: true, onPick: () => setStep("remove") },
        ]
      : []),
  ];

  /** One request at a time: a second tap before `sending` paints sends nothing. */
  const send = async (path: string, done: string) => {
    if (going.current) return;
    going.current = true;
    setSending(true);
    setProblem("");
    try {
      onChanged(await read<BandView>(path, { bandId, userId: member.userId }), done);
      close();
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 401 || caught.reason === "not-a-member" || caught.reason === "no-band")) {
        dismiss();
        return onFailed(caught);
      }
      if (caught instanceof ApiError && OUT_OF_DATE.has(caught.reason)) {
        close();
        return onFailed(caught);
      }
      setProblem(message(caught));
    } finally {
      going.current = false;
      setSending(false);
    }
  };
  const yes = (label: string, going = MEMBER_MENU.removing) => (sending ? going : problem ? MEMBER_MENU.tryAgain : label);

  const panel =
    step === "make-admin" ? (
      <HoldConfirm
        ask={MEMBER_MENU.makeAdminAsk(member.name)}
        yes={yes(MEMBER_MENU.yesMakeAdmin, MEMBER_MENU.makingAdmin)}
        busy={sending}
        problem={problem}
        onYes={() => void send("/api/bands/make-admin", MEMBER_MENU.nowAdmin(member.name))}
        onCancel={close}
      />
    ) : step === "remove-admin" ? (
      <HoldConfirm
        ask={MEMBER_MENU.removeAdminAsk(member.name)}
        yes={yes(MEMBER_MENU.removeAdmin)}
        busy={sending}
        problem={problem}
        onYes={() => void send("/api/bands/remove-admin", MEMBER_MENU.noLongerAdmin(member.name))}
        onCancel={close}
      />
    ) : step === "remove" ? (
      <HoldConfirm
        ask={MEMBER_MENU.removeAsk(member.name)}
        yes={yes(MEMBER_MENU.removeFromBand)}
        busy={sending}
        problem={problem}
        onYes={() => void send("/api/bands/remove", MEMBER_MENU.removed(member.name))}
        onCancel={close}
      />
    ) : undefined;

  return <HoldMenu label={member.name} items={items} panel={panel} row={row} onClose={close} />;
}
