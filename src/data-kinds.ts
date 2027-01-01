export type DataPlace = "phone" | "server";

/** A gig pack's key in the phone's `gigPacks` store (`mls-phone`): band id plus gig id, since two bands can hold gigs under one gig id. */
export const packKey = (bandId: string, gigId: string) => `${bandId}/${gigId}`;

export interface DataKind {
  /** The localStorage key (per-song keys add `.<song id>`), IndexedDB database, table name, or Durable Object storage key. */
  readonly key: string;
  readonly place: DataPlace;
  readonly what: string;
}

export const PRIVACY_HREF = "privacy.html";
export const APP_NAME = "Groovist";
/** Set once this phone has shown the Hold for more tip (src/hold-menu.tsx HoldTip). Here so scripts can seed it too. */
export const HOLD_TIP_KEY = "leadSheetsSeenHoldTip";
/** Set when the server ended this phone's sign-in on its own (src/account.tsx useAccount); backup waits while it is set (src/backup.ts). */
export const SESSION_ENDED_KEY = "leadSheetsSessionEnded";
/** Whether this server requires an account, as this phone last heard: "1" or "0" (src/account.tsx, docs/PLAN-signin-guest.md 4.2). */
export const ACCOUNT_REQUIRED_KEY = "leadSheetsAccountRequired";

/** The mailed code this phone is waiting for (src/account-email.tsx). Never the code itself or a password. */
export const EMAIL_CODE_KEY = "leadSheetsEmailCode";

export const DATA_KINDS: readonly DataKind[] = [
  { key: "leadSheetsLibraryV2", place: "phone", what: "Your songs and setlists, including any changes you make to them." },
  {
    key: "leadSheetsLibrary",
    place: "phone",
    what: "The earlier place your songs and setlists were stored, kept as it was for a page opened before the update and removed when the account on this phone changes.",
  },
  {
    key: "leadSheetsLibraryTaken",
    place: "phone",
    what: "Short fingerprints of songs and setlists already taken in from the earlier library key, so changes made in a still-open older tab are not added twice. Removed when the account on this phone changes.",
  },
  { key: "leadSheetsTheme", place: "phone", what: "The look you picked: stage, day, one of the two colorblind-safe looks, or high contrast." },
  { key: "leadSheetsTextScale", place: "phone", what: "The text size you picked for sheets." },
  { key: "mls-nudge-held", place: "phone", what: "For this tab only, your account id while the add-a-password step after making an account is open, so it shows again if the page redraws. Removed when you leave that step or close the sheet." },
  { key: "leadSheetsSongTextSize", place: "phone", what: "For each account on this phone, the text size you picked for each song. Never backed up." },
  {
    key: "leadSheetsPersonal",
    place: "phone",
    what: "For each account on this phone, the Chords and Transpose defaults you set in Settings, so each account opens songs its own way.",
  },
  { key: "leadSheetsScrollPercent", place: "phone", what: "The scroll speed you set for each song." },
  { key: "leadSheetsNotation", place: "phone", what: "Whether each song shows note names or Nashville numbers." },
  {
    key: "leadSheetsMetronome",
    place: "phone",
    what: "Your metronome settings: sound, the beat dot, whether the metronome starts with each song, the delay nudge for Bluetooth speakers, and the speaker delay set for this phone in Line up with the band, and whether you turned off the metronome clicks of the band on this phone. They stay on this phone; the choice for the band metronome is kept for each account.",
  },
  { key: "leadSheetsSongData", place: "phone", what: "The runtime, tempo and time signature you entered for each song." },
  {
    key: "leadSheetsScrollVersions",
    place: "phone",
    what: "The versions you saved of each song, and which one is in use: for each, its name, key, metronome speed, scroll speed, Notes or Nashville, the scroll timing you taught or learned (tap times, beat times, section times and chord names heard), and the words and chords of the chart if you changed them on the sheet. No sound is kept.",
  },
  {
    key: "leadSheetsSongDraft",
    place: "phone",
    what: "For each account on this phone, the changes you made to a song and have not saved yet: key, metronome speed, scroll speed, Notes or Nashville, a timing you taught or learned, and words and chords you changed on the sheet. Removed when you save them as your version or choose not to save them. Never backed up.",
  },
  {
    key: "leadSheetsEditDraft",
    place: "phone",
    what: "For each account on this phone, a change you made in Edit to one of your songs and have not saved yet: its title, artist, key, speed, time signature, chart text and key note, so a reload or leaving the song does not lose it. Removed when you save, cancel or discard it, or delete the song. Never backed up.",
  },
  {
    key: "leadSheetsGigDraft",
    place: "phone",
    what: "For each account on this phone, a gig or rehearsal plan you started and have not sent yet, with the band and setlist it is for: everything you typed or picked on the form. Removed when you send it or tap Cancel. Never backed up.",
  },
  {
    key: "leadSheetsSignedIn",
    place: "phone",
    what: "Which account this phone signed in to, so the app checks your account when it opens and, with no signal, keeps your settings and unsaved changes with that account. Tapping Sign out or deleting your account removes it. When your sign-in ends on its own (it expired, or you signed out everywhere from another phone), it stays, so your songs and changes stay with that account until you sign in again.",
  },
  {
    key: SESSION_ENDED_KEY,
    place: "phone",
    what: "Set when your sign-in ended on its own, so the app keeps your songs and changes on this phone, sends nothing to your backup and asks you to sign in once it has a signal. Removed when you sign in again or tap Sign out.",
  },
  {
    key: ACCOUNT_REQUIRED_KEY,
    place: "phone",
    what: "Whether this server asks everyone to sign in or create an account before using the app, as this phone last heard it: 1 or 0. Written once when the app first opens on this build, then each time the server answers. It holds no account and nothing about you.",
  },
  {
    key: EMAIL_CODE_KEY,
    place: "phone",
    what: "While a code we mailed you is waiting to be typed: the email address, whether it is to sign up, reset your password or add an email (and to which account), when it was sent, and a random ticket the code works with, so the app can ask for the code again if it reloads while you read your mail. It holds no code and no password. Removed when the code is used, when you go back or sign out, or, once 15 minutes have passed, when you next open the sign-in or account screen.",
  },
  {
    key: "leadSheetsPendingInvite",
    place: "phone",
    what: "A link you opened while signed out, such as a friend or band invite or a guest pass, with the time it arrived, kept so it can finish once you sign in or create an account, or, for a guest pass, so its sheet can open with no account. Removed when it is used or refused, when you close the sign-in screen, or after a day.",
  },
  {
    key: "leadSheetsGuest",
    place: "phone",
    what: "On a phone with no account that accepted a guest pass: a random guest id that labels the band data on this phone, the random claim key sent when you tap Join (the same key again if the answer was lost), and for each pass the band and gig, their names, when you accepted it, when it ends and which reminders you closed. It is not proof of who you are; a cookie the server set is. Each pass leaves when it ends or the band ends it, with its charts.",
  },
  {
    key: "leadSheetsBackupV2",
    place: "phone",
    what: "While you are signed in: which account this phone backs up to, and what it last sent and received, so it only sends changes. Removed when you sign out.",
  },
  {
    key: "leadSheetsBackup",
    place: "phone",
    what: "The earlier place your backup state was stored, kept as it was for a page opened before the update and removed when the account on this phone changes.",
  },
  {
    key: "leadSheetsLeftBy",
    place: "phone",
    what: "Which account left each of your songs, setlists and song settings on this phone when it signed out, so another account signing in here never backs them up as its own. Also notes the songs and setlists made on this phone before any account, until you move them into an account.",
  },
  {
    key: "leadSheetsSetAside",
    place: "phone",
    what: "For each account on this phone, its songs and song settings moved aside while the backup of another account used the same place, put back when that account signs in here again.",
  },
  { key: "leadSheetsLibraryMode", place: "phone", what: "Whether this server keeps My Songs per account, so My Songs shows only the songs of the account signed in." },
  { key: "leadSheetsConnection", place: "phone", what: "How this phone connects to the band outside a gig: Auto, Wi-Fi link, Over the internet or Server. In a gig the admin picks the route for everyone, and this stays as you set it." },
  {
    key: HOLD_TIP_KEY,
    place: "phone",
    what: "Whether this phone has shown the Hold for more tip above My Songs and Setlists, so it shows only once. It belongs to this phone, not to an account, and is never backed up.",
  },
  { key: "users", place: "server", what: "Your account: the name bandmates see, your handle (the name others find you by), when you joined, and a number that goes up when you sign out everywhere." },
  {
    key: "passkeys",
    place: "server",
    what: "One row per phone you sign in with Face ID or fingerprint: the passkey id and public key, a use counter, and when it was added and last used. Your face and fingerprint never leave your phone.",
  },
  { key: "backup_codes", place: "server", what: "Backup codes made by an older version of the app, kept only as one-way hashes. No new ones are made and none are read." },
  { key: "challenges", place: "server", what: "A random value for a sign-in in progress, with the name you typed and, when you add a way to sign in, a random id for the sign-in that asked. Deleted when you finish or after 5 minutes." },
  { key: "open_rooms", place: "server", what: "Which bands and chats you have opened since you last signed out everywhere, so signing out everywhere can close them." },
  { key: "room_closes", place: "server", what: "Rooms still to be told you signed out, deleted once each one is told." },
  {
    key: "revoked_sessions",
    place: "server",
    what: "After you sign out on one phone: a random id for the sign-in on that phone (never the cookie itself), so a copy of it stops working. Kept 90 days, then deleted.",
  },
  {
    key: "google_logins",
    place: "server",
    what: "If you connect Google: the account number Google uses for you, the email address it gave, and when it was connected and last used.",
  },
  {
    key: "passwords",
    place: "server",
    what: "If you make a password: a random salt and a one-way code made from what your phone worked out from your password. Your password itself never leaves your phone.",
  },
  {
    key: "password_misses",
    place: "server",
    what: "Each wrong password try, kept as one-way codes of the username typed and of the network address it came from, with the time, so waits can grow. A try stops counting after a day and is cleared out at the next wrong try.",
  },
  {
    key: "request_counts",
    place: "server",
    what: "How many new accounts, sign-in starts and password look-ups came from one network, and how many wrong passwords one username or one of your phones had in a day, kept under one-way codes so nobody can flood sign-in. Each count ends after 10 minutes to a day and is cleared out at the next one. When you sign out, your phone keeps a random id in the mls_device cookie for 90 days, signed by the server, so these limits never lock you out of a phone you already use.",
  },
  {
    key: "account_emails",
    place: "server",
    what: "If you sign up with an email address: the address and when you confirmed it, used to sign you in. The address also goes to Resend, the mail service that sends the codes. Nobody else in the app sees it. Deleted with your account.",
  },
  {
    key: "email_codes",
    place: "server",
    what: "While a code we mailed you is waiting to be typed: your email address, the code and the request it belongs to as one-way codes, how many wrong tries it had, and for a sign-up the name, username and one-way password code you gave. A code runs out after 15 minutes. It is deleted when it is used, after 5 wrong tries, or, once it has run out, when the next code is mailed.",
  },
  {
    key: "mail_sends",
    place: "server",
    what: "Each time a code is asked for, kept as one-way codes of the email address typed and of the network address it came from, with the time, so nobody can flood an inbox. A request stops counting after a day and is cleared out at the next one.",
  },
  {
    key: "codes",
    place: "server",
    what: "Each code or share link you make: its kind, who it adds or what it opens, when it ends, and whether you stopped it. Ended codes are cleared out when the next code is made.",
  },
  {
    key: "friendships",
    place: "server",
    what: "For each person you asked, who asked you, or you blocked: whether it is a request, a friendship or a block, who asked or blocked, and when it last changed.",
  },
  {
    key: "backup_items",
    place: "server",
    what: "Your backup, in a room only your account can open: the songs and setlists you added or changed, your saved versions, with their timing and any words and chords you changed on the sheet, the runtime, tempo and time signature you entered, the scroll speed and Notes or Nashville choice for each song, and your text size, plus the Screen on choice an older version of the app kept. Your phones sync it when you are signed in.",
  },
  {
    key: "backup_shape",
    place: "server",
    what: "In your backup room, a single mark set once a newer build of the app has synced your backup, so an older build cannot overwrite or remove songs it cannot read.",
  },
  { key: "session_floors", place: "server", what: "In each band or chat room, the oldest sign-in it still lets in for each person, after they signed out everywhere." },
  { key: "meta", place: "server", what: "For each band: its name, who made it and when, and whether Scroll with the leader is on." },
  {
    key: "members",
    place: "server",
    what: "For each band: everyone who joined, with the name bandmates see, whether they are an admin, whether they are still in the band, left or were removed, and when that last changed.",
  },
  { key: "band_rooms", place: "server", what: "Which bands you are in, so your Bands list can find them. A band you left or were removed from is dropped the next time the list loads." },
  {
    key: "band_songs",
    place: "server",
    what: "For each band: every song a member shared into it, as a copy of the whole chart, with who shared it, when, who last changed it, and a one-way code of the chart so a Private song is not passed on as if it were new.",
  },
  {
    key: "song_notes",
    place: "server",
    what: "For each band: every note an admin pinned to a band song, with the words, who wrote it, their name at the time, and when, and for a note that came in a band file, which band and note it came from so importing that file again adds it once. A deleted note is kept marked as deleted and never shown or exported. Notes stay in the band: they are never part of a chart or a share.",
  },
  { key: "band_setlists", place: "server", what: "For each band: every setlist a member shared into it, with its name, songs in order, tags, who shared it, and when it last changed." },
  {
    key: "shares",
    place: "server",
    what: "For every song or setlist copy, in the band or your own room that holds it: who it came from and whether it was shared Private or Public, so the server can refuse to pass on a Private copy.",
  },
  {
    key: "song_copies",
    place: "server",
    what: "In a room only your account can open: each band song you added to My Songs and each song a friend sent you, with a one-way code of its chart, so its Private or Public rule goes with your copy.",
  },
  {
    key: "setlist_sends",
    place: "server",
    what: "In a room only your account can open: each setlist copy code you made, with the setlist name and a copy of each song you ticked, so a friend who scans it gets those songs and nothing else.",
  },
  {
    key: "leadSheetsSentSongs",
    place: "phone",
    what: "For each account on this phone, which send of each song went to which friend last, so sending it again shows them an update. No chart is kept here.",
  },
  {
    key: "leadSheetsChatQueue",
    place: "phone",
    what: "Messages you wrote with no signal, kept until they are sent, each marked with the account that wrote it so nobody else signed in on this phone sends it. Each is removed as soon as the room confirms it.",
  },
  {
    key: "messages",
    place: "server",
    what: "In each band or DM room: every message posted, with who wrote it, their name at the time, the text, when it was sent, the id your phone gave it so a resend is stored once, what kind of message it is (words, a note from the app, or a song, setlist, gig or band song card), which song share, setlist, gig or band song a card points at, and in a band the ids of the members its words mention by name. A band song card holds only the title and artist of the song, never its chart. A song card holds the chart and only the timing versions and song data the sender ticked.",
  },
  {
    key: "mls-phone",
    place: "phone",
    what: "Copies of the songs in your bands, the setlists your bands share (each with the name of its band and of the bandmate who shared it, for Shared with me under Setlists), and the gig packs you downloaded: the setlist for the night with its charts, the band timing for those songs, and the gig secret that proves your phone is on the lineup. Each pack is kept under its band and its gig, so a gig of one band never replaces a gig of another. Kept so they open with no signal. Removed when you sign out, or when another account signs in on this phone. A pack that came with a guest pass also holds when the pass ends. It is deleted when the pass ends, even with no signal, and as soon as the phone hears that the band revoked the pass.",
  },
  {
    key: "syncHistory",
    place: "phone",
    what: "For each route (Wi-Fi link, Over the internet, Server) and each of the last 30 days: how steady the clock was, how long the slowest message took, how many timing changes came late, whether the tries to connect worked, and whether a gig, Test now or a test with a bandmate measured it. Kept for the sync rating under Settings, then Connection. It is about this phone and the route, never a Wi-Fi network name or a venue, and it stays when another account signs in.",
  },
  { key: "leadSheetsPhoneOwner", place: "phone", what: "Which account, or which guest on a phone with no account, the band data on this phone belongs to, so another account signing in here never sees it." },
  {
    key: "gigs",
    place: "server",
    what: "For each band: every gig and rehearsal planned, with its name and date, start and call times, venue, address and notes, the setlist and its song order at the time, who is playing, the leader and backup leader, the connection the admin picked, whether it is planned, live or over, and a number that changes the gig secret when the lineup changes.",
  },
  {
    key: "guest_passes",
    place: "server",
    what: "For each band: every guest pass for a gig, made by the admin or by someone outside the band scanning a setlist code during its Live session, with the name the admin gave it or the guest typed, who made the pass or the code, when it ends, whether it was revoked, which code opens it, the account or guest phone that first opened it, or the account the guest made while it was live, when it was accepted (the guest gets 7 days from then, or after a setlist code only until the session ends, 6 hours at most), a scrambled copy (a SHA-256 hash) of the one-time key a phone with no account accepted it with, so a retry after a lost answer finds the same guest, and whether the guest may see the band chat and the other setlists. A setlist code pass of a phone with no account is deleted the next time someone joins that band by a setlist code, once it ended over 8 days ago.",
  },
  {
    key: "guest_gigs",
    place: "server",
    what: "Which gigs the account or guest phone holds a guest pass for, so the phone can offer Join gig for them, and so the songs of a band that invited you as a guest are never passed on from your account. Following a Live session by its setlist code does not count as an invitation. For a guest phone this is deleted with its guest id.",
  },
  {
    key: "guests",
    place: "server",
    what: "For each phone that accepted a guest pass without an account: a random guest id, never an account, a number the guest cookie must match, when the first pass was accepted, and when the last pass it accepted ends. It is deleted the next time anyone joins a Live session by a setlist code, once that last pass ended over 8 days ago. The phone keeps the id in the mls_guest cookie, signed by the server so it cannot be changed or made up, for 8 days. It holds no name, email or password. Chat messages from a guest phone carry the name the admin gave the pass, or Guest. A name typed after scanning a setlist code is kept with the pass, for the people who can end the session to see.",
  },
  { key: "pack_receipts", place: "server", what: "For each gig: who on the lineup downloaded the gig to their phone, which version of it, and when, so the gig card can show Downloaded." },
  { key: "gig_ops", place: "server", what: "For each live gig: the id of each change the leader makes and when, so a change sent twice counts once. Nothing is written here until live gigs are built." },
  {
    key: "inbox",
    place: "server",
    what: "Your Messages list: for each band thread and DM, its name, the number and a one-line preview of the newest message, the last message you read, and until when you muted it.",
  },
  { key: "dm_index", place: "server", what: "For each pair of people who message each other, which room holds their one DM thread." },
  {
    key: "usage_minute",
    place: "server",
    what: "Per-minute counts of room connections and backup syncs, for each account by its account id and for everyone together, and of how often each guest pass code is opened, by the id of the code, used to cap how much the server relays. Counts from before the previous minute are deleted.",
  },
  {
    key: "paces",
    place: "server",
    what: "When you last sent chat messages in each room and friend requests, by your account id and the room id, only for the last minute of messages and the last hour of requests, used to slow down a flood. Older times are deleted.",
  },
  {
    key: "usage_day",
    place: "server",
    what: "Daily totals for the whole server: room connections, relayed messages, backup syncs, bytes sent, and times a request was turned away as busy or paused. No account is named. Kept 31 days.",
  },
  { key: "relay_switch", place: "server", what: "One admin switch that pauses the relay for everyone. It stays until an admin changes it." },
  {
    key: "held_handles",
    place: "server",
    what: "After an account is deleted: its handle (the name others find you by), the id of the deleted account, and when the 30-day hold ends, so no one else can take that handle until then. A hold that has ended is deleted the next time an account is deleted.",
  },
];
