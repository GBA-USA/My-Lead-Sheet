import { useCallback, useEffect, useMemo, useState } from "react";
import { AccountSheet, googleReturn, useAccount, useOnline, usePreviewEntry } from "./account";
import { backupOff, backupOn, syncBackup, type BackupResult } from "./backup";
import { BandPlayMissing, BandSongNotes, SharedKeyControls, liveSource, useBandPlay } from "./band-play";
import { BandPage, BandsSheet, BandsTab, PlanGigScreen, type BandLanding } from "./bands";
import { goneWords, openDm, queueOwner, useInbox } from "./chat";
import { readPayload, type CodeScreen } from "./code-link";
import { landSyncCheck } from "./connection-setting";
import { OverflowMenu, SongControls, TextSizeButtons } from "./controls";
import { LearnedCues } from "./cues";
import { APP_NAME } from "./data-kinds";
import { LiveGigStrip, useBandFollow, useGigStage } from "./gig-live";
import { GigSongMissing, GigViewScreen } from "./gig-view";
import { GuestHome } from "./guest-home"; import { GuestPassSheet } from "./guest-pass";
import { SetlistGuestSheet } from "./setlist-guest"; import { isWalkInEnd, useGuestPhone } from "./guest-phone";
import { LiveButton, liveOffers } from "./live-return"; import { useAutoScroll, useScrolling, useStored, useWakeLock } from "./hooks";
import { LearnSong } from "./learn-sheet"; import { LiveExit } from "./live-exit";
import { SetlistList, SongBody, SongList } from "./library-lists";
import { useSendSong } from "./send-song";
import { LiveChordModeSwitch } from "./live-chord-mode-switch"; import { initialMetronomeBpm } from "./metronome";
import { MessagesScreen } from "./messages";
import { MissingPage } from "./missing-page"; import { NavMenu, screenLabel } from "./nav-menu";
import { useInvite } from "./pending-invite";
import { useMetronome } from "./metronome-view"; import { clampScrollPercent, displayKeyLabel } from "./music";
import type { PersonalDefaults } from "./personal-settings-model";
import { backHref, bandHref, messagesHref, navSection, parseHash, roomHref, screenHash, type Route } from "./route";
import { Room } from "./room"; import { READING_LINE, changeTempo, evenPlan, scrollMotion, toggleHold, type ScrollVersion, type Take } from "./scroll-timing";
import { ScrollSheet } from "./scroll-sheet";
import { FriendsSheet } from "./friends";
import { MySetlistCodeSheet, SetlistCopySheet } from "./setlist-code";
import { SettingsDoor, SettingsPanel } from "./settings";
import { LeadSheet } from "./sheet";
import type { Account } from "./sign-in-methods";
import { FOLDS, SongChromeRoom, SongChromeSlot, useSongChrome } from "./song-chrome";
import { SongEditors, type SongEdit } from "./song-editor-loader";
import { useSongPage } from "./song-page";
import { GigStageBar, stageSetOf, useGigTitle } from "./stage-bar"; import { metronomeId, notOwnSong, useHeldBandSongs, useMemberSong } from "./setlist-band-songs";
import { SongScales, useSongTextSize } from "./song-text-size";
import { loadLibrary, loadPersonal, loadSongData, localRef, madeHere, savePersonal, songByRef, withSongData } from "./storage";
import { TakeBar, useFollowTempo, VersionExit } from "./teach";
import { SongLine, type LineMenu } from "./version-line";
import type { Library, Setlist, SongData, SongRef } from "./types";

type MenuId = "shell" | LineMenu | null;

type SongDataByRef = Record<SongRef, SongData>;

/** Teach mode: the take while it plays, or Learn this song while it listens. What either taught goes into the song's draft. */
type Teaching = { take: Take } | { learning: true };

const BACKUP_EVERY_MS = 60_000;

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
  const [hash, setHash] = useState(() => window.location.hash);
  const [menu, setMenu] = useState<MenuId>(null);
  const [scrollSheet, setScrollSheet] = useState<false | "speed" | "learn">(false);
  // After a 401 (`ended`) the account's data stays on the phone as `owner`'s, but `me`, which signed-in requests go out as, is null until sign-in. With no signal too (`kept`) the band page reads this phone as `owner`, as with no 401.
  const { account, setAccount, checking, owner, ended, endSession, required, waiting } = useAccount(), me = ended ? null : (owner ?? null), signal = useOnline(), kept = ended && !signal, bandMe = kept ? (owner ?? null) : me;
  const [personal, setPersonal] = useStored(() => loadPersonal(owner ?? null), owner);
  const [accountOpen, setAccountOpen] = useState(() => googleReturn() !== null), offerSignIn = owner === null ? () => setAccountOpen(true) : undefined, [holdSheet, setHoldSheet] = useState(false);
  const [friends, setFriends] = useState<{ code?: string } | null>(null);
  const [bands, setBands] = useState<{ code?: string } | null>(null);
  const [landing, setLanding] = useState<BandLanding | null>(null);
  const [notice, setNotice] = useState("");
  const [setlistCode, setSetlistCode] = useState<Setlist | null>(null);
  const [setlistCopy, setSetlistCopy] = useState<{ code: string } | null>(null);
  const [guestPass, setGuestPass] = useState<string | null>(null);
  const { invite, dropInvite } = useInvite(), setlistInvite = readPayload(invite?.code ?? "")?.kind === "band-setlist" ? invite!.code : null, guest = useGuestPhone(owner === null), gigMe = owner ?? guest.me;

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
    const timer = setInterval(() => runBackup(document.visibilityState !== "visible"), BACKUP_EVERY_MS);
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
    window.addEventListener("hashchange", onHash); onHash();
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const under = screenHash(hash);
  const parsed = parseHash(under), guestHome = (guest.me !== null || guest.over !== null) && (parsed.name !== "gig" || (guest.me !== null && guest.passes.length === 0 && isWalkInEnd(guest.over))), route: Route = guestHome ? { name: "missing", from: "songs", link: false } : parsed;
  const inbox = useInbox(me, route.name, endSession);
  const gigRoute = route.name === "gig" ? route : null;
  const onStage = gigRoute !== null;
  // The session-ended sign-in opens by itself once there is a signal, after any gig or live screen; it closes when the signal drops.
  const liveRoute = route.name === "live" || route.name === "band-live", forced = ended && signal && !onStage && !liveRoute;
  // The wall (docs/PLAN-signin-guest.md 4.1): no account mark, no live guest pass, no guest invite waiting, and the server requires an account. Held on Checking… while the launch's answer is out.
  const walled = owner === null && required && guest.me === null && guestPass === null && readPayload(invite?.code ?? "")?.kind !== "guest";
  const bandsTab = navSection(route) === "bands" && !liveRoute;
  const entering = usePreviewEntry(bandsTab || (invite !== null && !setlistInvite), owner, checking, onAccount);
  const holding = entering && bandsTab;

  useEffect(() => {
    if (!invite || setlistInvite || checking || entering) return;
    if (!account && readPayload(invite.code)?.kind !== "guest") return setAccountOpen(true);
    if (accountOpen || holdSheet) return;
    dropInvite();
    landings[invite.screen](invite.code);
  }, [invite, account, checking, entering, accountOpen, holdSheet]);

  const back = backHref(route);
  const play = useBandPlay(route, owner, { mine: library.setlists, signal, ended, onEnded: endSession }), source = liveSource(library, useHeldBandSongs(owner ?? null), route, play);
  const { live, pack, position, following, gigSheet, sink, unread } = useGigStage({ me: onStage ? gigMe : (me ?? (guest.passes.length > 0 ? guest.me : null)), route: gigRoute, guest: guest.walkIn, personal, setPersonal }), offers = liveOffers(live.sessions, route);
  const stage = onStage || liveRoute ? stageSetOf(route, source.library, play, pack, position, source.held) : null;
  const stageCanMove = !gigRoute || position.canMove;
  const { song: activeSong, originals } = useMemberSong(route.name === "song" ? songByRef(library.songs, localRef(route.id)) : route.name === "band-song" ? play.song : stage?.song, owner, onStage, library.songs, songData);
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
    storedSongs: notOwn ? originals : stored.songs,
  };
  const { songVersion, draft, shownSong, shownLibrary, followed, setFollowed, teach, finishTake, discardTake, stopTake, retempo, setSongBpm, saveData } = useSongPage(activeSong ?? null, owner, personal, liveRoute, under, gigSheet, library, later);
  const Controls = songVersion.sharedKey ? SharedKeyControls : SongControls;
  const metronome = useMetronome(activeSong ? metronomeId(activeSong, onStage) : null, activeSong ? activeSong.tempo : null, {
    bpm: followed ?? draft?.bpm ?? null,
    setBpm: (bpm) => { setFollowed(null); songVersion.set({ bpm }); },
  });
  later.metronome = metronome;
  const gigTitle = useGigTitle(gigRoute ? stage : null, shownSong, draft?.semitones);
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

  // A setlist's code opens its own sheet, signed in or not. Sign in, opened from it, closes back to it.
  const guestSheet = setlistInvite && !checking && !accountOpen && !forced && !holdSheet ? <SetlistGuestSheet key={owner} code={setlistInvite} account={account} onMember={() => { dropInvite(); setBands({ code: setlistInvite }); }} onSignIn={() => setAccountOpen(true)} onSignedOut={endSession} onClose={dropInvite} /> : null, walling = walled && !setlistInvite;
  const sheet = guestSheet ?? (accountOpen || forced || walling || holdSheet ? (
    <AccountSheet key="account-sheet" account={account} backup={backup} invite={invite?.line} locked={forced || (walling && "wall")} onAccount={onAccount} onEnded={endSession} onCreated={walled ? () => setHoldSheet(true) : undefined}
      onClose={() => { if (forced || walling) return; setAccountOpen(false); setHoldSheet(false); if (!account && !setlistInvite) dropInvite(); }} />
  ) : null);
  // Walled, nothing of the app is on the page behind the sheet: no tab key or tap reaches it, and no data leaves the phone. A new account made on the wall holds the sheet open (holdSheet) for Create's last step, the nudge; its key keeps the same sheet when the wall gives way to the app.
  if (walled) return <div className="app" role="main">{waiting || !sheet ? <div className="bands-tab"><p className="bands-tab-note">Checking…</p></div> : sheet}</div>;
  return (
    <div className={onStage ? "app gig-stage" : "app"} role="main">
      <SongChromeSlot chrome={chrome} list={fold === "list"}>
        <header className={activeSong ? "shell-header song-header" : "shell-header"}>
          <NavMenu route={route} me={me} kept={kept} inbox={inbox} guest={guest.me !== null} live={offers}
            song={activeSong ? (gigTitle?.title ?? APP_NAME) : null} />
          {activeSong ? <TextSizeButtons {...text.steps} /> : null}
          {gigRoute ? gigRoute.index !== null && <LiveExit ended={live.strip?.key === "ended"} /> : activeSong ? (
            <OverflowMenu label="More" size="shell" open={menu === "shell"} onToggle={() => toggleMenu("shell")} onClose={closeMenu}
              onSongData={notOwn && !songVersion.keeps ? undefined : () => setEditing("timing")} {...(play.edit ? { onEdit: () => setEditing("chart") } : !notOwn && (route.name === "song" || route.name === "live") && madeHere(activeSong) ? { onEdit: () => setEditing("chart"), onDelete: () => setEditing("delete") } : {})}>
              {notOwn ? null : sendSong.item(activeSong, closeMenu)}
            </OverflowMenu>
          ) : null}
          <LiveButton offers={offers} /><SettingsDoor account={account} owner={owner} unread={onStage ? unread(inbox.chats, inbox.unread) : inbox.unread} />
          {activeSong && !onStage ? <SongLine key={activeSong.ref} state={songVersion} menu={menu} onToggleMenu={toggleMenu} onCloseMenu={closeMenu} /> : null}
        </header>
        {gigTitle?.keyLine}
        {following && activeSong && draft ? <LiveChordModeSwitch value={draft.notation} onChange={(notation) => songVersion.set({ notation })} /> : null}
        {activeSong && shownSong && draft && !onStage ? (
          <Controls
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

      <SongEditors editing={editing} song={activeSong} songs={later.storedSongs} userId={account?.userId ?? null} owner={owner} files={dropped} band={play.edit} onSongData={saveData} onTempo={retempo} onSignedOut={endSession} onSignIn={() => setAccountOpen(true)} onClose={() => setEditing(null)} />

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

      <div className="scroll" id="sheet-scroll" aria-label={screenLabel(route, guest.me !== null)} style={chrome.sheetStyle}>
        <SongChromeRoom chrome={chrome} />
        {performance.scrolling && learned && motion.kind === "learned" ? (
          <LearnedCues learned={learned} clock={clock} rate={motion.rate} metronomeOn={metronome.playing} />
        ) : null}
        {route.name === "songs" ? <SongScales scaleOf={text.scaleOf}><SongList songs={library.songs} userId={account?.userId ?? null} onEdit={setEditing} onSend={sendSong.onSend} onImport={account ? (f) => { if (editing && editing !== "import") return; setDropped(f); setEditing("import"); } : undefined} onSignIn={offerSignIn} /></SongScales> : null}
        {route.name === "missing" ? (guestHome ? <GuestHome passes={guest.passes} over={guest.over} account={owner !== null} onCreate={() => setAccountOpen(true)} /> : <MissingPage route={route} />) : null}
        {route.name === "setlists" ? <SetlistList setlists={library.setlists} songs={library.songs} onShowCode={account ? setSetlistCode : undefined} onSignIn={() => setAccountOpen(true)} userId={owner ?? null} mark={route.mark} /> : null}
        {holding ? <div className="bands-tab"><p className="bands-tab-note">Checking…</p></div> : null}
        {route.name === "bands" && !holding ? <BandsTab me={me} kept={kept} notice={notice} onNew={() => setBands({})} onSignIn={() => setAccountOpen(true)} onSignedOut={endSession} /> : null}
        {route.name === "band" && !holding ? (
          <BandPage key={`${owner}/${route.bandId}`} me={bandMe} bandId={route.bandId} section={route.section} invite={route.invite} landing={landing?.bandId === route.bandId ? landing : undefined}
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
        {!holding && (route.name === "live" || play.on || (gigRoute && gigRoute.index !== null)) ? (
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
          ) : play.on ? (
            <BandPlayMissing play={play} back={back ?? "#/bands"} onSignIn={() => setAccountOpen(true)} />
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
      {under !== hash ? <SettingsPanel account={account} chats={inbox.chats} quietBands={onStage && live.joined !== null} backup={backup} text={text} personal={personal} onPersonal={changePersonal} metronome={metronome}
        onAccount={() => setAccountOpen(true)} onFriends={() => setFriends({})} onMessages={() => (window.location.hash = messagesHref)} /> : null}
    </div>
  );
}
