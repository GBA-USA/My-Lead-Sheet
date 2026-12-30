import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { NEW_MESSAGE_ROWS, messageRowsDue, newMessageRows, newThreads, sortChats, withMessages, type ChatEntry, type ChatMessage } from "./chat-model";
import { dayLabel, dayOf } from "./room";
import { roomHref } from "./route";
import { api } from "./sign-in-methods";

const timeOf = (at: number, now: number) => (dayOf(at) === dayOf(now) ? new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : dayLabel(at, now));

/**
 * The first group in Settings while anything is unread: each new message as a link to its place in its thread. Reading
 * here marks nothing read. The room does that once it shows the message.
 */
export function NewMessages({ chats, quietBands }: { chats: ChatEntry[]; quietBands: boolean }) {
  const titleId = useId();
  const [fetched, setFetched] = useState<ReadonlyMap<string, ChatMessage[]>>(new Map());
  const asked = useRef(new Set<string>());
  const now = Date.now();
  const threads = newThreads(chats, now, quietBands);
  /** No row can come from an older thread than these, so no other is asked for. */
  const listed = sortChats(threads).slice(0, NEW_MESSAGE_ROWS);
  const keyOf = (c: ChatEntry) => `${c.roomId} ${c.lastSeq}`;

  useEffect(() => {
    for (const c of listed) {
      if (asked.current.has(keyOf(c))) continue;
      asked.current.add(keyOf(c));
      const answered = (messages: ChatMessage[]) => setFetched((have) => new Map(have).set(c.roomId, withMessages(have.get(c.roomId) ?? [], messages)));
      api<{ messages: ChatMessage[] }>("/api/chat/open", { roomId: c.roomId, after: c.lastReadSeq }).then((reply) => answered(reply.messages), () => answered([]));
    }
  }, [listed.map(keyOf).join()]);

  if (threads.length === 0) return null;
  // The group is as tall as it will be from the start, so the groups under it do not move as the messages load.
  const loading = listed.some((c) => !fetched.has(c.roomId));
  return (
    <section className="settings-group" aria-labelledby={titleId}>
      <h2 id={titleId}>New messages</h2>
      <div className="settings-rows new-messages" style={loading ? ({ "--rows": messageRowsDue(threads) } as CSSProperties) : undefined}>
        {newMessageRows(threads, fetched).map((row) => {
          const href = roomHref(row.roomId, row.seq);
          return (
            <a
              key={`${row.roomId} ${"more" in row ? "more" : row.seq}`}
              className={"more" in row ? "settings-row" : "settings-row new-message"}
              href={href}
              onClick={(event) => {
                // In place of the panel's own entry, so Back from the thread is the screen the panel was over.
                event.preventDefault();
                window.location.replace(href);
              }}
            >
              {"more" in row ? (
                `${row.more} more in ${row.thread}`
              ) : (
                <>
                  <span className="new-message-from">
                    <span>{row.from}</span>
                    {row.from === row.thread ? null : <span className="new-message-thread"> · {row.thread}</span>}
                  </span>
                  <time dateTime={new Date(row.at).toISOString()}>{timeOf(row.at, now)}</time>
                  <span className="new-message-words">{row.words}</span>
                </>
              )}
            </a>
          );
        })}
      </div>
    </section>
  );
}
