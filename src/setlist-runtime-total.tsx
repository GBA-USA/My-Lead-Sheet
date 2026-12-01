import { setlistRuntimeLabel } from "./setlist-builder-model";
import { songByRef } from "./storage";
import type { Song, SongRef } from "./types";

/** One-line running total for a setlist's song rows. */
export function SetlistRuntimeTotal({ refs, songs }: { refs: readonly SongRef[]; songs: Song[] }) {
  const label = setlistRuntimeLabel(refs, (ref) => songByRef(songs, ref as SongRef)?.officialRuntimeSec);
  if (!label) return null;
  return (
    <p className="setlist-runtime-total" role="status">
      {label}
    </p>
  );
}