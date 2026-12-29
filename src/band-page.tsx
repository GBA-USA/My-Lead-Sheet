import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { BandInviteSheet } from "./band-invite";
import { BandLibraryTab } from "./band-library";
import { songFromSent, type BandLibrary, type BandSetlist, type WireBandLibrary, type WireBandSong } from "./band-library-model";
import { linkedRows, settleBand } from "./band-add";
import { BandSetlists } from "./band-setlists";
import { dropSetlists, holdSetlists, LiveBanner } from "./band-play";
import { BandSettings } from "./band-settings";
import { OFFLINE, type BandView, type Member } from "./bands-model";
import { message, MESSAGES, SignInToBands, Status, unreachable, type BandLanding } from "./bands-sheet";
import type { Inbox } from "./chat";
import { downloadPack, packsOnPhone, settleEndedPacks, type GigPack } from "./gig-pack";
import { GigCard, newGigId, PastGigCard, planAgainHref } from "./gig-plan";
import type { GigList, GigView } from "./gig-plan-model";
import { HoldConfirm, HoldMenu, useHoldMenu, type HoldItem } from "./hold-menu";
import { useEscape, useGigRefresh } from "./hooks";
import { publishBandName } from "./nav-title";
import { NextGigCard } from "./next-gig-card";
import { allOnPhone, clearBand, heldFor, holdBandSongs, sharedSetlistsOnPhone, type CachedBandSong, type SharedSetlist } from "./phone-db";
import { Room } from "./room";
import { BAND_MENU_SECTIONS, bandMenuHref, bandPlanHref, bandSongHref, closeBandSettings, gigHref, openBandSettings, parseHash, type BandSection } from "./route";
import { ApiError, api } from "./sign-in-methods";
import { read, READ_TIMEOUT_MS, within } from "./within";
import "./friends.css";
// Kept last: higher up, this import reorders the main chunk and costs 0.7 KB gzipped.
import { DotsIcon } from "./controls";

type PageView = { name: "band" } | { name: "settings" };

const SECTION_LABELS: Record<BandSection, string> = { setlists: "Setlists", chat: "Chat", members: "Members", songs: "Songs", gigs: "Gigs" };
const MENU_SECTIONS_ATTR = BAND_MENU_SECTIONS.map((key) => SECTION_LABELS[key]).join(",");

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

const OVERLAY_OPEN = '.nav-menu-btn[aria-expanded="true"], [aria-expanded="true"][aria-haspopup="menu"], [role="dialog"], [role="alertdialog"], .hold-menu';

/**
 * One band's page at `#/band/:bandId`: lands on Setlists, with Chat and Members in the menu and Songs and Gigs still
 * reachable at their addresses. `onGone` lands on Bands with the words once the player is out.
 */
export function BandPage(props: PageProps) {
  useEscape(() => {
    if (props.me || document.querySelector(OVERLAY_OPEN)) return;
    const route = parseHash(window.location.hash);
    if (route.name === "band" && route.settings) closeBandSettings(props.bandId);
    else if (props.section === "members") window.location.replace(bandMenuHref(props.bandId, "setlists"));
  });
  return props.me ? <BandScreen {...props} me={props.me} /> : <SignInToBands onSignIn={props.onSignIn} />;
}

function BandScreen({ me, bandId, section, invite: openInvite, landing, inbox, onMessage, onSignedOut, onGone }: PageProps & { me: string }) {
  const titleId = useId();
  const [shownSection, setShownSection] = useState<BandSection>(section);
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
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(landing?.notice ?? "");
  const [error, setError] = useState("");
  /** The link names no band id the server takes (`400 bad-request`): the page says the band isn't there and offers Bands. */
  const [dead, setDead] = useState(false);
  const isAdmin = band?.role === "admin";

  /** True when the invite sheet opened on top of this mounted band page (e.g. menu Invite), so closing pops back cleanly. */
  const pushedInvite = useRef(false);
  const prevInvite = useRef(Boolean(openInvite));
  useEffect(() => {
    const now = Boolean(openInvite);
    if (now && !prevInvite.current) pushedInvite.current = true;
    else if (!now) pushedInvite.current = false;
    prevInvite.current = now;
  }, [openInvite]);

  const rawHash = window.location.hash;
  const route = parseHash(rawHash);
  const view: PageView = route.name === "band" && route.settings ? { name: "settings" } : { name: "band" };
  const openSetlist = route.name === "band" ? route.setlistId : undefined;
  const isMenuInvite = Boolean(openInvite) && (rawHash.includes("?") ? new URLSearchParams(rawHash.slice(rawHash.indexOf("?") + 1)).get("s") === "invite" : false);
  const [prevOpenInvite, setPrevOpenInvite] = useState(Boolean(openInvite));
  if (!isMenuInvite && shownSection !== section) {
    setShownSection(section);
  }
  useEscape(() => {
    if (openInvite || document.querySelector(OVERLAY_OPEN)) return;
    if (view.name === "settings") closeBandSettings(bandId);
    else if (shownSection === "members") window.location.replace(bandMenuHref(bandId, "setlists"));
  });
  if (Boolean(openInvite) !== prevOpenInvite) {
    setPrevOpenInvite(Boolean(openInvite));
    if (openInvite) {
      setError("");
      setNotice("");
      setConfirming(null);
    }
  }

  const closeInvite = () => {
    if (pushedInvite.current) {
      pushedInvite.current = false;
      history.back();
    } else {
      window.location.replace(shownSection === "setlists" ? `#/band/${bandId}` : `#/band/${bandId}?s=${shownSection}`);
    }
  };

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
    const asked = linkedRows(me);
    const raw = await read<WireBandLibrary>("/api/bands/library", { bandId });
    if (seq < libraryReads.current.landed) return;
    libraryReads.current.landed = seq;
    for (const [setlistId, saved] of savedRows.current) if (seq > saved.sent) savedRows.current.delete(setlistId);
    const setlists = withSaved(raw.setlists);
    const next: BandLibrary = { ...raw, setlists, songs: raw.songs.map((item) => ({ ...item, song: songFromSent(item.song) })) };
    setRawSongs(raw.songs);
    shown.current = { ...next, wire: raw.songs };
    setLibrary(next);
    holdSetlists(me, bandId, next);
    if (!alive.current) return;
    const words = settleBand(me, { bandId, name: "this band" }, { ...raw, setlists }, asked);
    if (words) setNotice(words);
  };
  /** The page's own library read, true once it landed. It never rejects: a failure shows the offline view while no library has landed, and leaves the rows alone after. */
  const refreshLibrary = () =>
    reloadLibrary().then(
      () => true,
      (caught) => {
        if (libraryReads.current.landed === 0) loaded(caught);
        return false;
      },
    );

  /** The rows this page saved or made, each with the last read sent before it, so a read that left earlier and lands later never puts the older row back. */
  const savedRows = useRef(new Map<string, { row: BandSetlist; sent: number }>());
  const shown = useRef<(BandLibrary & { wire: WireBandLibrary["songs"] }) | null>(null);
  const withSaved = (setlists: BandSetlist[]) => {
    const saved = [...savedRows.current.values()].map(({ row }) => row);
    const rows = setlists.map((there) => saved.find((row) => row.setlistId === there.setlistId && row.rev >= there.rev) ?? there);
    return [...rows, ...saved.filter((row) => !setlists.some((there) => there.setlistId === row.setlistId))];
  };
  const onSaved = (row: BandSetlist) => {
    savedRows.current.set(row.setlistId, { row, sent: libraryReads.current.sent });
    if (!shown.current || !alive.current) return;
    shown.current = { ...shown.current, setlists: withSaved(shown.current.setlists) };
    setLibrary(shown.current);
    holdSetlists(me, bandId, shown.current);
    // Mine follows with no read. Nothing is unlinked here, since no read said a row is gone.
    settleBand(me, { bandId, name: "this band" }, { ...shown.current, songs: shown.current.wire }, new Set());
  };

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

  /** The band as it is now, on open (including invite) and each time the page comes back from Invite or settings, so Members shows who joined meanwhile. */
  useEffect(() => {
    if ((view.name === "band" && !openInvite) || !band) reread().catch(loaded);
  }, [view.name, openInvite]);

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

  const change = (path: string, body: object) => run(async () => setBand(await api<BandView>(path, body)));

  const name = publishedName ?? "Band";
  const chatEntry = inbox.chats?.find((c) => c.roomId === bandId);
  const loading = <p className="account-note">Loading…</p>;
  const cannotReach = <p className="account-note">{OFFLINE}</p>;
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
      {shown.createdBy === me || shown.members.some((m) => m.userId === me && m.creator) ? (
        <a className="account-secondary" href={bandMenuHref(bandId, "invite")}>
          Invite
        </a>
      ) : null}
      <ul className="friends-list bands-members">
        {shown.members.map((member) => (
          <MemberRow
            key={member.userId}
            member={member}
            isCreator={member.creator === true || member.userId === shown.createdBy}
            mine={member.userId === me}
            isAdmin={isAdmin}
            bandId={bandId}
            onMessage={() => run(() => onMessage(member.userId))}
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
        <button
          type="button"
          className="account-secondary"
          onClick={() => {
            setError("");
            setNotice("");
            setConfirming(null);
            openBandSettings(bandId);
          }}
        >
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
  const setlists = live?.setlists ?? offlineSetlistItems;
  /** Over an open setlist the banner tells of that setlist's sessions alone. Kept between renders, since the banner tells one read from the next by the list. */
  const reading = shownSection === "setlists" && setlists.some((row) => row.setlistId === openSetlist) ? openSetlist : undefined;
  const bannerGigs = useMemo(() => (reading && gigs ? gigs.filter(({ gig }) => gig.setlistId === reading) : gigs), [gigs, reading]);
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
          <BandSetlists me={me} bandId={bandId} bandName={name} setlists={setlists} openId={openSetlist} offline={!live} onSaved={onSaved} onChanged={live ? refreshLibrary : undefined} />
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
        <LiveBanner me={me} bandId={bandId} gigs={bannerGigs} reload={loadGigs} />
        <h3 className="band-section-head">{SECTION_LABELS[shownSection]}</h3>
        {sections[shownSection]()}
        {band ? null : tryAgain}
      </>
    ),
    settings: () =>
      band ? (
        <BandSettings band={band} busy={busy || !isAdmin} onScrollWithLeader={(on) => change("/api/bands/settings", { bandId, scrollWithLeader: on })} />
      ) : (
        loading
      ),
  };

  const retryBand = () => {
    setError("");
    reread().catch(loaded);
    if (!library) void refreshLibrary();
    if (!gigs) loadGigs().catch(loaded);
  };
  const inviteSheet = openInvite ? (
    <BandInviteSheet
      bandId={bandId}
      band={band}
      bandName={name}
      bandError={!band ? (error || (cached ? OFFLINE : "")) : ""}
      onRetryBand={retryBand}
      onReread={reread}
      onSignedOut={onSignedOut}
      onClose={closeInvite}
    />
  ) : null;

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
        {inviteSheet}
      </section>
    );
  }
  return (
    <section className="band-page" data-band={bandId} data-view={view.name} data-section={shownSection} data-sections={MENU_SECTIONS_ATTR} aria-labelledby={titleId}>
      <header className="band-page-top">
        <h2 id={titleId}>{name}</h2>
      </header>
      <Status notice={notice} error={error} />
      {bodies[view.name]()}
      {inviteSheet}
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
  /**
   * A removed player gets back in only with a code made after the removal (worker/room-members.ts join), and Invite
   * hands out the same live code until it is reset (worker/codes.ts reuse), so the words point at Reset link.
   */
  removeAsk: (name: string) =>
    `Remove ${name} from the band? Their old invite link won't let them back in. To bring them back, reset the link under Invite and send the new one.`,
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
  onMessage: () => void;
  onChanged: (band: BandView, words: string) => void;
  onFailed: (caught: unknown) => void;
};

type MemberAction = "message" | "make-admin" | "remove-admin" | "remove";

/** What a viewer may do to a row: the menu's choices, and whether the row has a ⋮ at all. The server decides again. */
// eslint-disable-next-line react-refresh/only-export-components -- the rule the row and its menu share
export function memberActions(isAdmin: boolean, mine: boolean, role: Member["role"]): MemberAction[] {
  if (mine) return [];
  return isAdmin ? ["message", role === "admin" ? "remove-admin" : "make-admin", "remove"] : ["message"];
}

/**
 * One Members row: the name, the player's @handle (so two players with one name can be told apart) and a ⋮ that opens
 * the row's menu. A half-second hold anywhere on the row (src/hold-menu.tsx), the menu key or a right-click opens the
 * same menu. Your own row has neither.
 */
function MemberRow(props: MemberRowProps) {
  const { member, isCreator, mine, isAdmin } = props;
  const menu = useHoldMenu<HTMLLIElement>();
  const dots = useRef<HTMLButtonElement>(null);
  /** Opened by the ⋮, so focus goes back there; a hold, the menu key or a right-click goes back to the row. */
  const [tapped, setTapped] = useState(false);
  const open = tapped || menu.open;
  const actions = memberActions(isAdmin, mine, member.role);
  const dismiss = () => {
    setTapped(false);
    menu.dismiss();
  };
  const close = () => {
    if (!tapped) return menu.close();
    dismiss();
    dots.current?.focus({ preventScroll: true });
  };
  // A list item takes no popup state; the ⋮ is what a keyboard reaches, and the menu key there opens the menu too.
  const held = actions.length ? { ...menu.row, "aria-haspopup": undefined, "aria-expanded": undefined, ref: menu.setRow, tabIndex: -1, className: "hold-menu-anchor hold-menu-row" } : {};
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
      {actions.length ? (
        <button
          ref={dots}
          type="button"
          className="icon-btn band-member-more"
          aria-label={`Actions for ${member.name}`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => (open ? close() : setTapped(true))}
        >
          <DotsIcon />
        </button>
      ) : null}
      {open ? <MemberMenu {...props} actions={actions} row={menu.rowNode} close={close} dismiss={dismiss} /> : null}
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
  bandId,
  onMessage,
  onChanged,
  onFailed,
  actions,
  row,
  close,
  dismiss,
}: MemberRowProps & { actions: MemberAction[]; row: () => HTMLElement | null; close: () => void; dismiss: () => void }) {
  const [step, setStep] = useState<"items" | "make-admin" | "remove-admin" | "remove">("items");
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const going = useRef(false);

  const choices: Record<MemberAction, HoldItem> = {
    message: {
      label: MEMBER_MENU.message,
      onPick: () => {
        dismiss();
        onMessage();
      },
    },
    "make-admin": { label: MEMBER_MENU.makeAdmin, onPick: () => setStep("make-admin") },
    "remove-admin": { label: MEMBER_MENU.removeAdmin, onPick: () => setStep("remove-admin") },
    remove: { label: MEMBER_MENU.removeFromBand, danger: true, onPick: () => setStep("remove") },
  };
  const items = actions.map((action) => choices[action]);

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
