import type { Route, TabName } from "./route";

const TAB_WORDS: Record<TabName, string> = { songs: "My Songs", setlists: "Setlists", bands: "Bands" };
/** A full 44 px tap target for each way back. */
const LINK_STYLE = { display: "inline-flex", alignItems: "center", minHeight: 44, minWidth: 44 } as const;

/**
 * The page for an address the app never writes (DataMuse B21, D2): it says so in plain words and links back to the tab
 * the address named, and to one other, so a bad link never drops the player on a list with no word.
 */
export function MissingPage({ route }: { route: Extract<Route, { name: "missing" }> }) {
  const ways: TabName[] = [route.from, route.from === "songs" ? "setlists" : "songs"];
  return (
    <div className="missing">
      <p>{route.link ? "That link isn't working. Ask for a fresh one." : "That page isn't here."}</p>
      <div style={{ display: "flex", flexWrap: "wrap", columnGap: 16 }}>
        {ways.map((tab) => (
          <a key={tab} href={`#/${tab}`} style={LINK_STYLE}>
            Back to {TAB_WORDS[tab]}
          </a>
        ))}
      </div>
    </div>
  );
}
