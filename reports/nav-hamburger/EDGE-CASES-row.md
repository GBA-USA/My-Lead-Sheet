| Edge case | What happens | Where it is checked |
|---|---|---|
| Signed out, server open to everyone | ☰ works; Bands says "Sign in to see your bands." with a Sign in button; My Songs comes back | check:nav-hamburger N9 (signed out) |
| The wall (account required, no account) | No header, no ☰, no panel, no dim, no `[data-nav]` row on the page | check:nav-hamburger N9 (wall), check:signin-wall (wall count adds the menu) |
| Guest-pass phone | ☰ holds Guest pass (current on the guest home) and, on a gig sheet, Tonight's gig; never My Songs, Setlists or Bands. The Guest door reads "Guest" with no ☰ icon | check:nav-hamburger N8 (guest), check:guest-no-account 277 and 340 |
| Account switch on one phone | The menu is shut after the switch; band names are stored per account (`backupAccount()` + band id, memory only), so Sam never sees Pat's band name in the title | check:nav-hamburger N11 |
| Phone Back with the menu open | Shuts the menu and stays at the same address (one history entry, same URL) | check:nav-hamburger N5 |
| Menu closed twice fast (✕, the dim, Escape, or ✕ then the current row) | One Back only: the menu shuts and the screen stays, also on a song opened straight from a link; a second close is ignored until the first has finished | check:nav-hamburger N12 |
| Phone Back after a pick | Returns to the screen the menu was opened on (the pick replaces the menu's entry) | check:nav-hamburger N5 |
| Inline lyric edit, then ☰ | The tap on ☰ ends the edit and keeps the typed words; opening and shutting the menu asks no Save question; the first real route change asks once | check:nav-hamburger N7, N4 |
| Long band name (40 letters) at 344 px | Title on one line, cut with an ellipsis, full text in `title`; clear of ☰ and the door; no sideways scroll | check:nav-hamburger N10 |
| Band name not known yet (room list not loaded, or not a member) | Title reads "Groovist – Bands"; a band context row reads "Band" | check:nav-hamburger N11 (title falls back to Bands) |
| Messages (opened from Settings) | Rows are the three sections, no context row, none marked current; the phone's Back still returns to Settings | check:nav-hamburger N8 (Messages), check:settings-panel P15 (door from Messages) |
| Mistyped address (`#/no-such-page`, `#/setlists/nope`) | ☰ is there; the section the address came from is marked current and its row goes back there | check:nav-hamburger N3, check:routes 9a-9f |
| Folded song chrome | ☰ takes the folded bar's back cell; the panel and dim take no grid cell | check:ux-layout-fix (KEEP ☰), check:ux-collapse-everywhere (KEEP ☰) |
| Offline or slow network | The menu is local; it makes no request. The title falls back to the last name seen for this account, else Bands | not network-checked: no request to check |
| Double-tap, double-click or chord hold on the sheet while a take is running | The first press ends the take and nothing else opens. The next double-tap opens typing as usual | check:lyric-edit L7, L7b |
