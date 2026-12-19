import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AccountSheet, googleReturn, useAccount, useOnline, usePreviewEntry } from "./account";
import { backupOff, backupOn, syncBackup, type BackupResult } from "./backup";
import { BandPlayMissing, useBandPlay } from "./band-setlist-view";
import { BandPage, BandsSheet, BandsTab, PlanGigScreen, type BandLanding } from "./bands";
import { goneWords, openDm, queueOwner, useInbox } from "./chat";
import { readPayload, type CodeScreen } from "./code-link";
import { landSyncCheck } from "./connection-setting";
import { BackIcon, OverflowMenu, SongControls, TextSizeButtons } from "./controls";
import { LearnedCues } from "./cues";
import { APP_NAME } from "./data-kinds";
import { LiveGigStrip, useBandFollow, useGigStage } from "./gig-live";
import { GigSongMissing, GigViewScreen } from "./gig-view";
import { GuestHome } from "./guest-home"; import { GuestPassSheet } from "./guest-pass"; import { useGuestPhone } from "./guest-phone";
import { useAutoScroll, useScrolling, useStored, useWakeLock } from "./hooks";
import { LearnSong } from "./learn-sheet";
import { SetlistList, SongBody, SongList, Tabs } from "./library-lists";
import { useSendSong } from "./send-song";
import { initialMetronomeBpm } from "./metronome";
import { MessagesScreen } from "./messages";
import { MissingPage } from "./missing-page";
import { useInvite } from "./pending-invite";
import { useMetronome } from "./metronome-view";
import { clampScrollPercent, displayKeyLabel } from "./music";
import type { PersonalDefaults } from "./personal-settings-model";
import { backHref, bandHref, messagesHref, parseHash, roomHref, screenHash, type Route, type TabName } from "./route";
import { Room } from "./room";
import { READING_LINE, changeTempo, evenPlan, scrollMotion, toggleHold, type ScrollVersion, type Take } from "./scroll-timing";
import { ScrollSheet } from "./scroll-sheet";
import { FriendsSheet } from "./friends";
import { MySetlistCodeSheet, SetlistCopySheet } from "./setlist-code";
import { SettingsDoor, SettingsPanel } from "./settings";
import { useShareFollow } from "./share-sync";
import { LeadSheet } from "./sheet";
import type { Account } from "./sign-in-methods";
import { FOLDS, SongChromeRoom, SongChromeSlot, useSongChrome } from "./song-chrome";
import { SongEditors, type SongEdit } from "./song-editor-loader";
import { BandSongNotes } from "./song-notes";
import { useSongPage } from "./song-page";
import { GigStageBar, stageSetOf } from "./stage-bar"; import { notOwnSong, useHeldBandSongs } from "./setlist-band-songs";
import { SongScales, useSongTextSize } from "./song-text-size";
import { loadLibrary, loadPersonal, loadSongData, localRef, madeHere, savePersonal, songByRef, tempoText, withSongData } from "./storage";
import { TakeBar, useFollowTempo, VersionExit } from "./teach";
import { SongLine, type LineMenu } from "./version-line";
import type { Library, Setlist, SongData, SongRef } from "./types";

type MenuId = "shell" | LineMenu | null;

type SongDataByRef = Record<SongRef, SongData>;

/** Teach mode: the take while it plays, or Learn this song while it listens. What either taught goes into the song's draft. */
type Teaching = { take: Take } | { learning: true };

const BACKUP_EVERY_MS = 60_000;

const SCREEN_TITLES: Partial<Record<Route["name"], string>> = { messages: "Messages", room: "Messages" };

/** Below 390 px a gig sheet's title is the count alone ("10/12"), so it stays whole beside the door (CoS, 2026-11-29). */
const NARROW = "(max-width: 389px)";
const narrowQuery = () => (typeof matchMedia === "function" ? matchMedia(NARROW) : null);
const watchNarrow = (changed: () => void) => {
  const query = narrowQuery();
  query?.addEventListener?.("change", changed);
  return () => query?.removeEventListener?.("change", changed);
};
const isNarrow = () => narrowQuery()?.matches ?? false;

const loadAllSongData = (library: Library): SongDataByRef => Object.fromEntries(library.songs.map((song) => [song.ref, loadSongData(song.ref)]));

export function App() {
  const [stored] = useStored<Library>(loadLibrary);
  const [songData, setSongData] = useStored<SongDataByRef>(() => loadAllSongData(stored), stored);
  const library = useMemo<Library>(
    () => ({ ...stored, songs: stored.songs.map((song) => withSongData(song, songData[song.ref] ?? {})) }),
    [stored, songData],
  );
  const [editing, setEditing] = useState<SongEdit | null>(null);
  const [dropped, setDropped] = useState<File[]>([]);
  const [teaching, setTeaching] = useState<Teaching | null>(null);
  const narrow = useSyncExternalStore(watchNarrow, isNarrow, () => false);
  const [hash, setHash] = useState(() => window.location.hash);
  const [menu, setMenu] = useState<MenuId>(null);
  const [scrollSheet, setScrollSheet] = useState<false | "speed" | "learn">(false);
  // After a 401 (`ended`) the account's data stays on the phone as `owner`'s, but `me`, which signed-in requests go out as, is null until sign-in. With no signal too (`kept`) the band page reads this phone as `owner`, as with no 401.
  const { account, setAccount, checking, owner, ended, endSession, required, waiting } = useAccount(), me = ended ? null : (owner ?? null), signal = useOnline(), kept = ended && !signal, bandMe = kept ? (owner ?? null) : me;
  const [personal, setPersonal] = useStored(() => loadPersonal(owner ?? null), owner);
  const [holdSheet, setHoldSheet] = useState(false);
  const [accountOpen, setAccountOpen] = useState(() => googleReturn() !== null), offerSignIn = owner === null ? () => setAccountOpen(true) : undefined;
  const [friends, setFriends] = useState<{ code?: string } | null>(null);
  const [bands, setBands] = useState<{ code?: string } | null>(null);
  const [landing, setLanding] = useState<BandLanding | null>(null);
  const [notice, setNotice] = useState("");
  const [setlistCode, setSetlistCode] = useState<Setlist | null>(null);
  const [setlistCopy, setSetlistCopy] = useState<{ code: string } | null>(null);
  const [guestPass, setGuestPass] = useState<string | null>(null);
  const { invite, dropInvite } = useInvite(), guest = useGuestPhone(owner === null), gigMe = owner ?? guest.me;

  useEffect(() => queueOwner(account?.userId ?? null), [account?.userId]);

  const landings: Record<CodeScreen, (code: string) => void> = {
    friends: (code) => setFriends({ code }),
    bands: (code) => setBands({ code }),
    gig: (code) => (readPayload(code)?.kind === "guest" ? setGuestPass(code) : setBands({ code })),
    connection: landSyncCheck,
    setlists: (code) => (readPayload(code)?.kind === "my-setlist" ? setSetlistCopy({ code }) : setBands({ code })),
  };

  const [backup, setBackup] = useState<BackupResult | null>(null);

  const runBackup = useCallback(async (onlyIfChanged = false, keepalive = false) => {
    const result = await syncBackup({ onlyIfChanged, keepalive });
    if (result.signedOut) endSession();
    setBackup(result);
    return result;
  }, []);

  useEffect(() => {
    runBackup();
    const stop = new AbortController();
    const timer = setInterval(() => runBackup(true), BACKUP_EVERY_MS);
    stop.signal.addEventListener("abort", () => clearInterval(timer));
    const onTurn = (event: Event) => (event.type === "visibilitychange" && document.visibilityState === "visible" ? runBackup() : runBackup(true, true));
    document.addEventListener("visibilitychange", onTurn, { signal: stop.signal });
    window.addEventListener("pagehide", onTurn, { signal: stop.signal });
    return () => stop.abort();
  }, [runBackup]);

  const onAccount = useCallback(
    (next: Account | null) => {
      setAccount(next);
      if (next) {
        backupOn(next.userId);
        runBackup();
      } else {
        backupOff();
        setBackup(null);
      }
    },
    [runBackup],
  );

  useEffect(() => {
    if (!window.location.hash) history.replaceState(null, "", "#/songs");
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const under = screenHash(hash);
  const parsed = parseHash(under), guestHome = guest.me !== null && parsed.name !== "gig", route: Route = guestHome ? { name: "missing", from: "songs", link: false } : parsed;
  const inbox = useInbox(me, route.name, endSession);
  const bandRoute = route.name === "band-song" || route.name === "band-live";
  const gigRoute = route.name === "gig" ? route : null;
  const onStage = gigRoute !== null;
  // The session-ended sign-in opens by itself once there is a signal, after any gig or live screen; it closes when the signal drops.
  const liveRoute = route.name === "live" || route.name === "band-live", forced = ended && signal && !onStage && !liveRoute;
  // The wall (docs/PLAN-signin-guest.md 4.1): no account mark, no live guest pass, no guest invite waiting, and the server requires an account. Held on Checking… while the launch's answer is out.
  const walled = owner === null && required && guest.me === null && guestPass === null && readPayload(invite?.code ?? "")?.kind !== "guest";
  const showTabs = !["live", "band-live", "gig", "messages", "room", "missing"].includes(route.name);
  const tab: TabName = route.name === "bands" || route.name === "band" || route.name === "band-song" || route.name === "band-plan" || route.name === "gig" ? "bands" : route.name === "setlists" || (route.name === "song" && route.from === "setlists") ? "setlists" : "songs";
  useShareFollow(me, stored, route.name === "setlists", runBackup);
  const entering = usePreviewEntry(tab === "bands" || invite !== null, owner, checking, onAccount);
  const holding = entering && tab === "bands";

  useEffect(() => {
    if (!invite || checking || entering) return;
    if (!account && readPayload(invite.code)?.kind !== "guest") return setAccountOpen(true);
    if (accountOpen || holdSheet) return;
    dropInvite();
    landings[invite.screen](invite.code);
  }, [invite, account, checking, entering, accountOpen, holdSheet]);

  const back = backHref(route) ?? (under === hash ? null : under);
  const play = useBandPlay(route, owner ?? null), held = useHeldBandSongs(owner ?? null);
  const { live, pack, position, following, sink, unread } = useGigStage({ me: onStage ? gigMe : me, route: gigRoute, personal, setPersonal });
  const stage = onStage || liveRoute ? stageSetOf(route, library, play, pack, position, held) : null;
  const stageCanMove = !gigRoute || position.canMove;
  const activeSong = route.name === "song" ? songByRef(library.songs, localRef(route.id)) : route.name === "band-song" ? play.song : stage?.song;
  const text = useSongTextSize(owner ?? null, activeSong?.ref ?? null, library.songs), notOwn = notOwnSong(route, library.songs, activeSong);

  const performance = useScrolling(activeSong?.ref ?? null);
  const later = {
    even: null as ReturnType<typeof evenPlan>,
    metronome: { bpm: null as number | null, setBpm: (_bpm: number | null) => {} },
    clock: { current: 0 },
    performance,
    setTeaching,
    setSongData,
    setEditing,
    storedSongs: stored.songs,
  };
  const { songVersion, draft, shownSong, shownLibrary, followed, setFollowed, teach, finishTake, discardTake, stopTake, retempo, setSongBpm, saveData } = useSongPage(activeSong ?? null, owner, personal, liveRoute, under, library, later);
  const metronome = useMetronome(activeSong?.id ?? null, activeSong ? activeSong.tempo : null, {
    bpm: followed ?? draft?.bpm ?? null,
    setBpm: (bpm) => { setFollowed(null); songVersion.set({ bpm }); },
  });
  later.metronome = metronome;
  const take = teaching && "take" in teaching ? teaching.take : null;
  const fold = FOLDS[route.name] ?? (activeSong ? "song" : undefined);
  const chrome = useSongChrome(walled ? null : fold === "song" ? (activeSong?.ref ?? null) : fold ? under : null, performance.scrolling, take != null, () => setMenu(null));
  const bandTiming = gigRoute && pack?.scrollWithLeader ? (pack.songs[position.index]?.bandTiming ?? null) : null;
  const playing: ScrollVersion | null = bandTiming ?? (draft?.plan ? { name: "", ...draft.plan, ...(draft.learned ? { learned: draft.learned } : {}) } : null);
  const learned = take ? undefined : playing?.learned;
  const even = shownSong ? evenPlan(shownSong) : null;
  later.even = even;
  // The metronome's speed against the plan's BPM scales the timed scroll, so a tempo change applies at once.
  const motion =
    shownSong && draft
      ? scrollMotion(shownSong, playing, take, metronome.bpm, draft.scrollPercent)
      : ({ kind: "pace", pxPerSec: 0 } as const);
  const clock = useAutoScroll(
    performance.scrolling && activeSong != null,
    motion,
    take ? "take" : playing ? `version ${JSON.stringify(bandTiming ?? draft?.plan)}` : `even ${shownSong?.officialRuntimeSec} ${shownSong?.tempo}`,
    (reason) => (take ? (reason === "end" ? finishTake(take) : stopTake(take)) : performance.stopScroll()),
    useBandFollow(following, sink, metronome, activeSong ?? null, performance),
  );
  later.clock = clock;
  useWakeLock();
  useFollowTempo(performance.scrolling && !take ? playing?.tempo : undefined, clock, setFollowed);

  useEffect(() => {
    if (!take || metronome.bpm == null) return;
    const next = changeTempo(take, clock.current, metronome.bpm);
    if (next !== take) setTeaching({ take: next });
  }, [metronome.bpm]);

  useEffect(() => {
    document.getElementById("sheet-scroll")?.scrollTo(0, 0);
    setMenu(null);
    setScrollSheet(false);
    // Import files closes itself on a change of page, asking first when rows are unsaved.
    setEditing((now) => (now === "import" ? now : null));
    setTeaching(null);
    if (route.name !== "bands" && route.name !== "messages") setNotice("");
    if (route.name !== "band") setLanding(null);
  }, [under]);

  useEffect(() => {
    document.title = activeSong ? `${activeSong.title} — ${APP_NAME}` : APP_NAME;
  }, [activeSong]);

  const closeMenu = () => setMenu(null);
  const toggleMenu = (id: Exclude<MenuId, null>) => setMenu((current) => (current === id ? null : id));

  const openRoom = (roomId: string) => {
    setFriends(null);
    setBands(null);
    setSetlistCopy(null);
    window.location.hash = roomHref(roomId);
  };
  const messageUser = (userId: string) => openDm(userId).then(openRoom);
  const sendSong = useSendSong(account, stored.songs, { friends: () => setFriends({}), chat: openRoom });
  const openBand = (next: BandLanding, replace = false) => {
    setBands(null);
    setLanding(next);
    window.location[replace ? "replace" : "assign"](bandHref(next.bandId, next.section, next.setlistId));
  };
  const gone = (to: string, words: string) => {
    setNotice(words);
    window.location.replace(to);
  };

  const changePersonal = (next: PersonalDefaults) => {
    setPersonal(next);
    return savePersonal(owner ?? null, next);
  };

  // A new account made on the wall keeps the sheet open (holdSheet) so Create ends on its last step, the add-a-password nudge. The key keeps the
  // same sheet when the wall gives way to the app: React matches a keyed child under the same root, so it is not remounted and its step is kept.
  const sheet = accountOpen || forced || walled || holdSheet ? (
    <AccountSheet key="account-sheet" account={account} backup={backup} invite={invite?.line} locked={forced || (walled && "wall")} onAccount={onAccount} onEnded={endSession}
      onCreated={walled ? () => setHoldSheet(true) : undefined}
      onClose={() => { if (forced || walled) return; setAccountOpen(false); setHoldSheet(false); if (!account) dropInvite(); }} />
  ) : null;
  // Walled, nothing of the app is on the page behind the sheet: no tab key or tap reaches it, and no data leaves the phone.
  if (walled) return <div className="app" role="main">{waiting ? <div className="bands-tab"><p className="bands-tab-note">Checking…</p></div> : sheet}</div>;
  return (
    <div className={onStage ? "app gig-stage" : "app"} role="main">
      <SongChromeSlot chrome={chrome} list={fold === "list"}>
        <header className={activeSong ? "shell-header song-header" : "shell-header"}>
          <button
            type="button"
            className="icon-btn"
            aria-label="Back"
            disabled={back === null}
            onClick={() => back && (window.location.hash = back)}
          >
            <BackIcon />
          </button>
          {activeSong ? (
            <p className="shell-title">{gigRoute && stage && shownSong && draft ? (narrow ? `${stage.index + 1}/${stage.count}` : `${stage.index + 1} of ${stage.count} · ${displayKeyLabel(shownSong, draft.semitones)} · ${tempoText(shownSong.tempo)}`) : APP_NAME}</p>
          ) : (
            <h1 className="shell-title">{SCREEN_TITLES[route.name] ?? APP_NAME}</h1>
          )}
          {activeSong ? <TextSizeButtons {...text.steps} /> : null}
          {activeSong ? (
            <OverflowMenu label="More" size="shell" open={menu === "shell"} onToggle={() => toggleMenu("shell")} onClose={closeMenu} onSongData={notOwn ? undefined : () => setEditing("timing")} {...(!notOwn && (route.name === "song" || route.name === "live") && madeHere(activeSong) ? { onEdit: () => setEditing("chart"), onDelete: () => setEditing("delete") } : {})}>
              {notOwn ? null : sendSong.item(activeSong, closeMenu)}
            </OverflowMenu>
          ) : null}
          <SettingsDoor account={account} owner={owner} unread={unread(inbox.chats, inbox.unread)} />
          {activeSong && !onStage ? <SongLine key={activeSong.ref} state={songVersion} menu={menu} onToggleMenu={toggleMenu} onCloseMenu={closeMenu} /> : null}
        </header>

        {showTabs ? <Tabs tab={tab} /> : null}

        {activeSong && shownSong && draft && !onStage ? (
          <SongControls
            keyLabel={displayKeyLabel(shownSong, draft.semitones)}
            onTransposeDown={() => songVersion.set((current) => ({ semitones: current.semitones - 1 }))}
            onTransposeUp={() => songVersion.set((current) => ({ semitones: current.semitones + 1 }))}
            onOriginalKey={() => songVersion.set({ semitones: personal.transpose })} onWrittenKey={() => songVersion.set({ semitones: 0 })} offDefault={personal.transpose % 12 !== 0 && (personal.transpose - draft.semitones) % 12 !== 0}
            notation={draft.notation}
            onNotation={(notation) => songVersion.set({ notation })}
            scrolling={performance.scrolling}
            onToggleScroll={() => (take ? stopTake(take) : performance.setScrolling((on) => !on))}
            onScrollSheet={() => { closeMenu(); setScrollSheet("speed"); }}
            onSend={route.name === "song" ? sendSong.onSend(activeSong) : undefined}
            take={
              take ? (
                <TakeBar
                  holding={take.holding}
                  bpm={metronome.bpm}
                  onHold={() => setTeaching({ take: toggleHold(take, clock.current) })}
                  onBpm={metronome.setBpm}
                  onDone={() => finishTake(take)}
                  onDiscard={discardTake}
                />
              ) : undefined
            }
          />
        ) : null}
      </SongChromeSlot>

      {activeSong && draft && scrollSheet ? (
        <ScrollSheet
          percent={draft.scrollPercent}
          onPercent={(next) => songVersion.set({ scrollPercent: clampScrollPercent(next) })}
          canTeach={even != null}
          onListen={route.name === "song" ? () => setTeaching({ learning: true }) : undefined}
          onTeach={teach}
          onBpm={setSongBpm} initial={scrollSheet}
          onClose={() => setScrollSheet(false)}
        />
      ) : null}

      {shownSong && teaching && "learning" in teaching ? (
        <LearnSong
          song={shownSong}
          original={withSongData(songByRef(stored.songs, shownSong.ref)!, {})}
          metronomeBpm={metronome.bpm}
          onSave={({ learned: heard, ...plan }, data) => {
            setTeaching(null);
            const retempo = data?.tempo != null && data.tempo !== shownSong.tempo ? { bpm: initialMetronomeBpm(data.tempo) } : {};
            songVersion.set({ plan, learned: heard, ...(data ? { data } : {}), ...retempo });
          }}
          onClose={() => setTeaching(null)}
        />
      ) : null}

      <SongEditors editing={editing} song={activeSong} songs={stored.songs} userId={account?.userId ?? null} owner={owner} files={dropped} onSongData={saveData} onTempo={retempo} onClose={() => setEditing(null)} />

      {sheet}

      {friends && account ? (
        <FriendsSheet
          account={account}
          code={friends.code}
          onMessage={messageUser}
          onSignedOut={() => { endSession(); setFriends(null); }}
          onClose={() => setFriends(null)}
        />
      ) : null}

      {bands && owner ? (
        <BandsSheet code={bands.code} onBand={openBand} onSetlistCopy={(code) => { setBands(null); setSetlistCopy({ code }); }} onGuestPass={(code) => { setBands(null); setGuestPass(code); }} onSignedOut={endSession} onClose={() => setBands(null)} />
      ) : null}
      {setlistCode && account ? <MySetlistCodeSheet key={account.userId} setlist={setlistCode} onSignedOut={endSession} onClose={() => setSetlistCode(null)} /> : null}
      {setlistCopy && account ? (
        <SetlistCopySheet code={setlistCopy.code} onChat={openRoom} onSignedOut={endSession} onClose={() => setSetlistCopy(null)} />
      ) : null}
      {guestPass ? <GuestPassSheet code={guestPass} guest={!account} onSignedOut={endSession} onClose={() => setGuestPass(null)} /> : null}
      {sendSong.sheet}<VersionExit state={songVersion} />
      <LiveGigStrip live={live} />

      <div
        className="scroll"
        id="sheet-scroll"
        role={showTabs ? "tabpanel" : undefined}
        aria-labelledby={showTabs ? `tab-${tab}` : undefined}
        style={chrome.sheetStyle}
      >
        <SongChromeRoom chrome={chrome} />
        {performance.scrolling && learned && motion.kind === "learned" ? (
          <LearnedCues learned={learned} clock={clock} rate={motion.rate} metronomeOn={metronome.playing} />
        ) : null}
        {route.name === "songs" ? <SongScales scaleOf={text.scaleOf}><SongList songs={library.songs} userId={account?.userId ?? null} onEdit={setEditing} onSend={sendSong.onSend} onImport={account ? (f) => { if (editing && editing !== "import") return; setDropped(f); setEditing("import"); } : undefined} onSignIn={offerSignIn} /></SongScales> : null}
        {route.name === "missing" ? (guestHome ? <GuestHome passes={guest.passes} over={guest.over} onCreate={() => setAccountOpen(true)} /> : <MissingPage route={route} />) : null}
        {route.name === "setlists" ? <SetlistList setlists={library.setlists} songs={library.songs} onShowCode={account ? setSetlistCode : undefined} onSignIn={() => setAccountOpen(true)} userId={owner ?? null} mark={route.mark} /> : null}
        {holding ? <div className="bands-tab"><p className="bands-tab-note">Checking…</p></div> : null}
        {route.name === "bands" && !holding ? <BandsTab me={me} kept={kept} notice={notice} onNew={() => setBands({})} onSignIn={() => setAccountOpen(true)} onSignedOut={endSession} /> : null}
        {route.name === "band" && !holding ? (
          <BandPage key={`${owner}/${route.bandId}`} me={bandMe} bandId={route.bandId} section={route.section} landing={landing?.bandId === route.bandId ? landing : undefined}
            inbox={inbox} onMessage={messageUser} onSignIn={() => setAccountOpen(true)} onSignedOut={endSession} onGone={(words) => gone("#/bands", words)} />
        ) : null}
        {route.name === "band-plan" && !holding ? <PlanGigScreen key={`${owner}/${route.bandId}/${route.gigId}`} me={me} checking={checking} bandId={route.bandId} gigId={route.gigId} setlistId={route.setlistId} onSignIn={() => setAccountOpen(true)} onSignedOut={endSession} onDone={(next) => openBand(next, true)} /> : null}
        {route.name === "messages" || (route.name === "room" && !me) ? <MessagesScreen me={me} inbox={inbox} notice={notice} onSignIn={() => setAccountOpen(true)} /> : null}
        {route.name === "room" && me ? (
          <Room key={`${owner}/${route.roomId}`} me={me} roomId={route.roomId} entry={inbox.chats?.find((c) => c.roomId === route.roomId)} onEntry={inbox.change} onGone={(error) => gone(messagesHref, goneWords(route.roomId, error))} onSignedOut={endSession} />
        ) : null}
        {route.name === "song" ? (
          <SongBody
            library={shownLibrary}
            songRef={localRef(route.id)}
            scale={text.scale}
            semitones={draft?.semitones ?? 0}
            notation={draft?.notation ?? "notes"}
            metronome={metronome}
            onPaste={(paste) => setEditing({ paste })} onLearn={() => setScrollSheet("learn")} onBpm={setSongBpm} edit={!songVersion.locked && !teaching ? { onOpen: performance.stopScroll, onCommit: (chart) => songVersion.set({ chart }) } : undefined}
          />
        ) : null}
        {gigRoute && gigRoute.index === null && !holding ? (
          <GigViewScreen key={`${gigMe}/${gigRoute.gigId}`} me={gigMe} bandId={gigRoute.bandId} gigId={gigRoute.gigId} pack={pack} position={position} onSignIn={() => setAccountOpen(true)} onSignedOut={endSession} />
        ) : null}
        {!holding && (route.name === "live" || bandRoute || (gigRoute && gigRoute.index !== null)) ? (
          shownSong ? (
            <LeadSheet
              notes={<BandSongNotes route={route} me={owner ?? null} pack={pack} />}
              song={shownSong}
              scale={text.scale}
              semitones={draft?.semitones ?? 0}
              notation={draft?.notation ?? "notes"}
              metronome={metronome}
            />
          ) : gigRoute ? (
            <GigSongMissing bandId={gigRoute.bandId} gigId={gigRoute.gigId} pack={pack} />
          ) : bandRoute ? (
            <BandPlayMissing play={play} back={back ?? "#/bands"} />
          ) : (
            <div className="missing">
              <p>{stage?.count === 0 ? "This setlist is empty." : "That setlist isn't in this library."}</p>
              <a href="#/setlists">Back to Setlists</a>
            </div>
          )
        ) : null}
        {/* Room below the sheet, so a learned version can bring the chart's end up to the reading line. */}
        {learned ? <div style={{ height: `calc(100% - ${READING_LINE}px)` }} /> : null}
      </div>

      {stage && stage.count > 0 && (activeSong || stageCanMove) ? (
        <GigStageBar gig={following && owner ? { session: following.session, me: owner, names: live.names } : null} set={stage} canMove={stageCanMove} bpm={metronome.bpm} song={activeSong ?? null} text={text.steps}
          scroll={activeSong ? { on: performance.scrolling, toggle: () => (take ? stopTake(take) : performance.setScrolling((on) => !on)) } : undefined} />
      ) : null}
      {under !== hash ? <SettingsPanel account={account} backup={backup} text={text} personal={personal} onPersonal={changePersonal} metronome={metronome}
        onAccount={() => setAccountOpen(true)} onFriends={() => setFriends({})} onMessages={() => (window.location.hash = messagesHref)} /> : null}
    </div>
  );
}
