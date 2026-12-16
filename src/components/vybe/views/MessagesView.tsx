"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { io, type Socket } from "socket.io-client";
import { toast } from "sonner";
import { Archive, ArchiveRestore, ArrowLeft, Ban, ChevronDown, ChevronUp, Send, MessageCircle, MapPin, Radio, RotateCcw, X } from "lucide-react";
import { Avatar } from "../Brand";
import { SignInPrompt, EmptyState, PageHeader, relativeTime, VybeImage } from "../bits";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useVybe } from "@/lib/store";
import { del, get, post, patch } from "@/lib/api";
import type { ConversationDTO, MessageDTO } from "@/lib/types";
import { cn } from "@/lib/utils";

// [R60-A/RV-W1] SSR-safe alias — the repo-wide pattern (9 precedents):
// useLayoutEffect on the client, plain useEffect on a server render, so a
// hypothetical SSR pass never trips React's useLayoutEffect warning.
const useIsoLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "/?XTransformPort=3003";

function newClientId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// GET /api/conversations/:id: partnerLastReadAt is a newer contract addition,
// so treat it as optional and default with ?? null (A4-15)
type ThreadResponse = {
  id: string;
  partner: ConversationDTO["partner"];
  experience: ConversationDTO["experience"];
  messages: MessageDTO[];
  partnerLastReadAt?: string | null;
  // [R60-A][B2] older-page metadata (additive envelope fields, optional-
  // tolerant): hasMore gates the "Load older messages" affordance and
  // oldestCursor is the `before` cursor for the next older page. Verified
  // against the route: `?before=<cursor>` returns the page strictly OLDER
  // than the cursor, ascending, plus these two fields.
  // [R62-D3] the cursor is now a composite "<createdAtISO>|<messageId>"
  // keyset (mirrors the notifications route fix): createdAt alone is not
  // unique, so same-millisecond rows were skippable/duplicable across pages.
  // The client stays cursor-OPAQUE — it only echoes the string into `?before=`
  // — so the type remains a plain string; the fallback below still tolerates
  // a bare ISO createdAt from older envelopes (the route accepts both).
  hasMore?: boolean;
  oldestCursor?: string | null;
  // [A4-M3/R64] archive/block envelope fields (additive, optional-tolerant):
  // archived = MY side's marker; blockedByMe = I blocked the partner. The
  // REVERSE direction (partner blocked me) never ships on the wire — privacy
  // by design: that sender instead meets the 403 on send attempt through the
  // existing error-path handling (socket ack ok:false -> HTTP fallback ->
  // toast + failed bubble).
  archived?: boolean;
  blockedByMe?: boolean;
};

// [R60-A] client-only optimistic extension of MessageDTO: pending/failed are
// transient bubble states and clientId mirrors the dedupe-safe send key the
// server already honors on both delivery paths. MessageDTO's shape is locked
// by tests/chat.test.ts, so the decorations live in this local structural
// subtype — every confirmed row stays a plain MessageDTO.
type ChatMessage = MessageDTO & {
  clientId?: string;
  pending?: boolean;
  failed?: boolean;
};

export function MessagesView({ conversationId }: { conversationId?: string }) {
  const user = useVybe((s) => s.user);
  const navigate = useVybe((s) => s.navigate);
  const setUnreadMessages = useVybe((s) => s.setUnreadMessages);
  const pendingConversationId = useVybe((s) => s.pendingConversationId);
  const setPendingConversationId = useVybe((s) => s.setPendingConversationId);
  // [A4-M3/R64] ONE array for both list sources (default + ?archived=true
  // drawer) keyed by the per-row `archived` flag — the optimistic archive
  // move becomes a flag flip and rollback the exact inverse (liveConvos /
  // archivedList derive below).
  const [convos, setConvos] = useState<ConversationDTO[] | null>(null);
  const [convosLoadError, setConvosLoadError] = useState(false);
  // [A4-M3/R64] archive drawer disclosure — collapsed by default (zero-noise;
  // no section at all when nothing is archived)
  const [archivedOpen, setArchivedOpen] = useState(false);
  // [A4-M3/R64] block state of the OPEN thread: only MY direction ships from
  // the server (blockedByMe); the partner-blocked-me case renders NOTHING
  // special here by design (see ThreadResponse above).
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [unblocking, setUnblocking] = useState(false);
  // block confirm (house AlertDialog destructive-confirm grammar, the
  // CommunitiesView leave / TripsView cancel family)
  const [blockDialogOpen, setBlockDialogOpen] = useState(false);
  const [blocking, setBlocking] = useState(false);
  // [R36/QA2-2] dead/unknown thread id: loadActive's catch previously only
  // toasted, then the pane rendered a fake empty thread with a live composer.
  // The server's message is stashed here and rendered as an inline error panel.
  const [threadError, setThreadError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(conversationId ?? null);
  // [R60-A] ChatMessage = MessageDTO + client-only optimistic decorations
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // thread fetch in flight: distinguishes "loading history" from a genuinely
  // empty thread so the pane never paints a fake "No messages yet" state
  const [threadLoading, setThreadLoading] = useState(false);
  const [partner, setPartner] = useState<ConversationDTO["partner"] | null>(null);
  const [experienceChip, setExperienceChip] = useState<ConversationDTO["experience"]>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const [connected, setConnected] = useState(false);
  const [socketFailed, setSocketFailed] = useState(false); // all reconnect attempts exhausted (A4-1)
  const [stalled, setStalled] = useState(false); // no socket for ~8s: say live updates are paused
  const [partnerLastReadAt, setPartnerLastReadAt] = useState<string | null>(null); // for "Seen" receipts (A4-15)
  // [R60-A] older-history pagination: hasOlder gates the affordance,
  // oldestCursor is the `before` cursor of the next older page, loading and
  // error drive the button's disabled and retryable states
  const [hasOlder, setHasOlder] = useState(false);
  const [oldestCursor, setOldestCursor] = useState<string | null>(null);
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderError, setOlderError] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  // [R5-C-1] monotonically increasing sequence for loadActive staleness checks
  const loadSeqRef = useRef(0);
  const typingTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  // live pointer to the active conversation for socket handlers (avoids resubscribing per switch)
  const activeIdRef = useRef<string | null>(activeId);
  // [F6] armed when the open conversation changes (also true initially, so a
  // deep-linked open jumps too): the autoscroll effect below then performs ONE
  // unconditional instant jump to the bottom — without it, opening a long
  // thread keeps the stale (usually top) scroll position because the
  // near-bottom guard skips the scroll
  const threadJumpPendingRef = useRef(true);
  useEffect(() => {
    if (activeIdRef.current !== activeId) threadJumpPendingRef.current = true;
    activeIdRef.current = activeId;
  }, [activeId]);

  // [R60-A] pagination / optimistic-send / live-seen plumbing:
  // scrollAnchorRef: {scrollTop, scrollHeight} recorded right before a history
  // prepend; the anchoring layout effect restores the viewport on that commit
  // so loading older messages never jumps the reader
  const scrollAnchorRef = useRef<{ scrollTop: number; scrollHeight: number } | null>(null);
  // suppressAutoscrollRef: one-shot flag set by the anchoring layout effect and
  // consumed by the autoscroll effect on the same commit (restore must win)
  const suppressAutoscrollRef = useRef(false);
  // olderInFlightRef: one older-page fetch at a time; also blocks the
  // event-driven seen refresh while pagination is in flight
  const olderInFlightRef = useRef(false);
  // messagesRef: mirror of the thread list for guards computed outside render
  const messagesRef = useRef<ChatMessage[]>(messages);
  // lastOwnIdRef: confirmed last-own-message id for the seen-refresh gate
  const lastOwnIdRef = useRef<string | null>(null);
  // seenRefreshTimer: debounce for the partnerLastReadAt metadata re-fetch
  const seenRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // [D-5/R62] debounce for the background-conversation list refresh: bursts of
  // socket messages for non-active threads collapse into ONE loadConvos()
  const convosRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // notification deep-link: auto-open the requested conversation once (D-19/C-21)
  useEffect(() => {
    if (pendingConversationId) {
      setActiveId(pendingConversationId);
      setPendingConversationId(null);
    }
  }, [pendingConversationId, setPendingConversationId]);

  // conversation list + real unread badge (server computes per-conversation unread counts)
  // [A4-M3/R64] TWO sources now ride this refresh: the default MY-side-
  // unarchived list and the ?archived=true drawer source, merged into ONE
  // array keyed by the per-row `archived` flag. A failed source keeps its
  // previously-loaded rows (the live list keeps the old retry-on-empty
  // contract, the drawer degrades to whatever it had), and the unread badge
  // still sums the LIVE rows only — archived threads leave the badge.
  const loadConvos = useCallback(async () => {
    if (!user) return;
    setConvosLoadError(false);
    // [R64/RV-F8] the live list and the ?archived=true drawer source are
    // independent reads — one Promise.all halves the refresh latency the
    // sequential chain used to add on every initial load, reconnect, and
    // debounced burst refresh. Error envelopes stay per-read exactly as
    // before: live failure flags the retry state, archived failure keeps the
    // drawer's already-loaded rows.
    const [liveRes, archivedRes] = await Promise.allSettled([
      get<ConversationDTO[]>("/api/conversations"),
      get<ConversationDTO[]>("/api/conversations?archived=true"),
    ]);
    const live: ConversationDTO[] | null =
      liveRes.status === "fulfilled" ? liveRes.value : null;
    if (liveRes.status === "rejected") setConvosLoadError(true);
    else setUnreadMessages(live!.reduce((s, c) => s + (c.unread || 0), 0));
    const archivedRows: ConversationDTO[] | null =
      archivedRes.status === "fulfilled" ? archivedRes.value : null;
    setConvos((prev) => {
      const prevLive = prev ? prev.filter((c) => !c.archived) : [];
      const prevArchived = prev ? prev.filter((c) => c.archived) : [];
      return [...(live ?? prevLive), ...(archivedRows ?? prevArchived)];
    });
  }, [user, setUnreadMessages]);

  useEffect(() => {
    loadConvos();
  }, [loadConvos]);

  // [A4-M3/R64] the per-row `archived` flag splits the unified array into the
  // default (live) list and the drawer source — one state array means the
  // optimistic archive move is a flag flip and rollback is the exact inverse
  const liveConvos = useMemo(() => (convos ?? []).filter((c) => !c.archived), [convos]);
  const archivedList = useMemo(() => (convos ?? []).filter((c) => !!c.archived), [convos]);

  useEffect(() => {
    if (conversationId) setActiveId(conversationId);
  }, [conversationId]);

  // [R60-A] keep the messages mirror current for out-of-render guards
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // [R60-A] live "Seen" receipts (event-driven only, no polling loop). The
  // locked socket DTO carries no read receipt, so (a) a partner reply into
  // the open thread is applied locally as a read-marker lower bound — they
  // demonstrably read everything above their message ("they replied ⇒ seen",
  // the standard client-only approximation; both timestamps are server-
  // generated so the ordering is clock-safe) — and (b) a debounced light GET
  // re-fetch pulls the authoritative partnerLastReadAt from the history
  // envelope (GET /api/conversations/:id exposes it cheaply). Fired only
  // while the thread is open with a confirmed last-own message and no
  // older-page load in flight; dropped if the thread switches mid-flight.
  // LIMIT, stated honestly: a partner silently reading without replying
  // emits no event this client can observe — a truly live receipt needs a
  // server-side read broadcast (out of scope for this client-only pack).
  const scheduleSeenRefresh = useCallback(() => {
    if (seenRefreshTimer.current) clearTimeout(seenRefreshTimer.current);
    seenRefreshTimer.current = setTimeout(async () => {
      seenRefreshTimer.current = null;
      const id = activeIdRef.current;
      if (!id || !lastOwnIdRef.current || olderInFlightRef.current) return;
      try {
        const data = await get<ThreadResponse>(`/api/conversations/${id}`);
        if (activeIdRef.current !== id) return; // thread switched mid-flight: drop
        const fetchedAt = data.partnerLastReadAt ?? null;
        if (!fetchedAt) return;
        // monotonic merge: a server marker older than the local reply-based
        // approximation never regresses what is already displayed
        setPartnerLastReadAt((prev) =>
          !prev || new Date(fetchedAt).getTime() > new Date(prev).getTime() ? fetchedAt : prev
        );
      } catch {
        /* transient: the next partner activity re-arms the refresh */
      }
    }, 1500);
  }, []);

  // [R62-D1] reconnect backfill: the 8s fallback poll only runs while
  // connected === false, so a dropout that regains the socket before the poll
  // arms would permanently miss every broadcast sent during the gap (the
  // "connect" handler previously only re-joined the room). On every
  // (re)connect the ACTIVE thread is merge-fetched with the poll fallback's
  // exact id-dedupe semantics, and the conversation list is refreshed so
  // previews/unread badges catch up too. Stale-response guard shared with
  // loadActive (seq capture + bump): a fetch racing a thread switch must not
  // paint the wrong thread.
  const backfillThread = useCallback(async (id: string) => {
    if (!user) return;
    const seq = ++loadSeqRef.current;
    try {
      const data = await get<ThreadResponse>(`/api/conversations/${id}`);
      if (seq !== loadSeqRef.current || activeIdRef.current !== id) return; // raced a thread switch: drop
      setPartner(data.partner);
      setExperienceChip(data.experience);
      // [A4-M3/R64] block banner stays honest across reconnect backfills — the
      // envelope is authoritative for THIS thread (id-guarded above)
      setBlockedByMe(!!data.blockedByMe);
      // monotonic merge: a server marker older than the local reply-based
      // approximation never regresses what is already displayed
      if (data.partnerLastReadAt) {
        const fetchedAt = data.partnerLastReadAt;
        setPartnerLastReadAt((prev) =>
          !prev || new Date(fetchedAt).getTime() > new Date(prev).getTime() ? fetchedAt : prev
        );
      }
      // merge by message id: never clobber optimistic/clientId-deduped sends
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const merged = [...prev, ...data.messages.filter((m) => !seen.has(m.id))];
        return merged.sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
      });
    } catch {
      /* transient: the socket is back — the next broadcast or poll fallback re-syncs */
    }
  }, [user]);

  // socket.io retries on its own; this only swaps the copy after ~8s offline
  useEffect(() => {
    if (connected) { setStalled(false); return; }
    const t = setTimeout(() => setStalled(true), 8000);
    return () => clearTimeout(t);
  }, [connected]);

  // socket lifecycle: connect ONCE per mount, join rooms as activeId changes (D-x)
  useEffect(() => {
    if (!user) return;
    const socket = io(SOCKET_URL, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 8,
      reconnectionDelay: 1500,
      // [R23] per-attempt connect timeout: socket.io's 20s default kept the
      // status parked on "Connecting…" for minutes before reconnect_failed.
      timeout: 8000,
    });
    socketRef.current = socket;
    // [R23] surface the offline banner in seconds, not minutes: after two
    // failed connect attempts (~16-20s worst case) show "Chat offline" + Retry
    // instead of an endless "Connecting…".
    let connectErrors = 0;
    socket.on("connect", () => {
      connectErrors = 0;
      setConnected(true);
      setSocketFailed(false);
      const current = activeIdRef.current;
      if (current) {
        socket.emit("join:conv", { conversationId: current });
        // [R62-D1] reconnect backfill: the rejoin alone left a gap — anything
        // broadcast while this socket was down (but after the poll armed) was
        // never fetched. Merge-fetch the open thread (id-dedupe, above) and
        // let the list refresh pick up previews/unread badges.
        void backfillThread(current);
        // [R62-D9] the thread is open and back in view: push a live read
        // receipt so the partner's "Seen" goes current without a re-fetch
        socket.emit("read", { conversationId: current });
      }
      // [R62-D1] conversations list too: previews/unread stay fresh after the gap
      void loadConvos();
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("connect_error", () => {
      connectErrors += 1;
      if (connectErrors >= 2) setSocketFailed(true);
    });
    socket.on("reconnect_failed", () => setSocketFailed(true)); // every attempt failed (A4-1)
    socket.on("auth:error", (d: { message: string }) => toast.error(d.message));
    socket.on("message:new", (msg: MessageDTO) => {
      const active = activeIdRef.current;
      const isForActive = msg.conversationId === active;
      if (isForActive) {
        setMessages((prev) => {
          // [R60-A] dedupe by id, extended for optimistic sends: an own echo
          // can be the confirmation of the single in-flight pending bubble
          // (the composer's `sending` gate caps it at one) — the locked
          // socket DTO carries no clientId, so the pending row is matched by
          // sender + body and swapped in place instead of double-rendering
          // beside its confirmation
          if (prev.some((m) => m.id === msg.id)) return prev;
          const pendingIdx = msg.senderId === user.id ? prev.findIndex((m) => m.pending) : -1;
          if (pendingIdx >= 0 && prev[pendingIdx].body === msg.body) {
            const next = [...prev];
            next[pendingIdx] = msg;
            return next;
          }
          return [...prev, msg];
        });
      }
      if (msg.senderId !== user.id) {
        if (isForActive) {
          // we're looking at this chat: clear its MESSAGE notifications + unread badge
          setPeerTyping(false);
          // [R62-D4] scoped mark-read: a bare {type:"MESSAGE"} used to consume
          // EVERY conversation's bell rows; notification rows carry their
          // deep-link, so pin the write to THIS thread's rows only
          patch<{ unread: number }>("/api/notifications", {
            type: "MESSAGE",
            link: `/conversations/${msg.conversationId}`,
          }).catch(() => {});
          setUnreadMessages(0);
          void loadConvos();
          // [R60-A] live "Seen": a partner reply proves they read everything
          // above it — apply its createdAt as a local lower bound on their
          // read marker and schedule the debounced authoritative re-fetch
          // (see scheduleSeenRefresh for the honest limits)
          setPartnerLastReadAt((prev) => {
            const t = new Date(msg.createdAt).getTime();
            return !prev || t > new Date(prev).getTime() ? msg.createdAt : prev;
          });
          scheduleSeenRefresh();
          // [R62-D9] the partner's message just landed in the open thread: the
          // user is looking at it — push the live read receipt (the service
          // broadcasts "read" back to the room, advancing the partner's Seen)
          socket.emit("read", { conversationId: msg.conversationId });
        } else {
          // message for a background conversation: bump the badge, never zero it (D-9)
          setUnreadMessages(useVybe.getState().unreadMessages + 1);
          // [R62-D5] background-conversation staleness: the list kept the stale
          // preview/unread until the next manual open — debounce a refresh
          // (bursts collapse into one call) so the row catches up live
          if (convosRefreshTimer.current) clearTimeout(convosRefreshTimer.current);
          convosRefreshTimer.current = setTimeout(() => {
            convosRefreshTimer.current = null;
            void loadConvos();
          }, 400);
        }
      }
    });
    socket.on("typing", ({ conversationId, userId, typing }: { conversationId: string; userId: string; typing: boolean }) => {
      if (conversationId === activeIdRef.current && userId !== user.id) setPeerTyping(typing);
    });
    // [R62-D9] live "Seen" receipt from the partner's "read" push: bump the
    // marker monotonically (same merge discipline as the reply-based
    // approximation above) — an out-of-order event can never regress it
    socket.on("read", ({ conversationId, userId, at }: { conversationId: string; userId: string; at: string }) => {
      if (conversationId !== activeIdRef.current || userId === user.id) return;
      setPartnerLastReadAt((prev) => {
        const t = new Date(at).getTime();
        return !prev || t > new Date(prev).getTime() ? at : prev;
      });
    });
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user, loadConvos, setUnreadMessages, scheduleSeenRefresh, backfillThread]);

  // join the newly-selected conversation without reconnecting
  useEffect(() => {
    const socket = socketRef.current;
    if (socket && socket.connected && activeId) {
      socket.emit("join:conv", { conversationId: activeId });
      // [R62-D9] opening the thread is itself a read: tell the room so the
      // partner's "Seen" receipt goes live (the HTTP GET's marker write and
      // the socket push advance the same DB column monotonically)
      socket.emit("read", { conversationId: activeId });
    }
  }, [activeId]);

  // load conversation history when switching
  const loadActive = useCallback(async () => {
    if (!activeId || !user) return;
    // [R5-C-1] stale-response guard: rapid conversation switches must not let
    // an older fetch resolve last and paint the wrong thread
    const seq = ++loadSeqRef.current;
    setThreadLoading(true);
    setThreadError(null);
    setPartnerLastReadAt(null); // don't leak the previous thread's read state (A4-15)
    setBlockedByMe(false); // [A4-M3/R64] same for the block state — no leak across threads
    try {
      const data = await get<ThreadResponse>(`/api/conversations/${activeId}`);
      if (seq !== loadSeqRef.current) return;
      setThreadLoading(false);
      setPartner(data.partner);
      setExperienceChip(data.experience);
      setMessages(data.messages);
      setPartnerLastReadAt(data.partnerLastReadAt ?? null);
      setBlockedByMe(!!data.blockedByMe); // [A4-M3/R64] banner + composer gate (my direction only)
      // [R60-A] seed the older-pages affordance from the newest page
      // (additive envelope fields; tolerate their absence)
      setHasOlder(!!data.hasMore);
      setOldestCursor(data.oldestCursor ?? data.messages[0]?.createdAt ?? null);
      setOlderError(false);
      setOlderLoading(false);
    } catch (e) {
      if (seq !== loadSeqRef.current) return;
      setThreadLoading(false);
      // [R36-REVIEW-W6] the inline threadError panel below is the failure
      // surface (retry + back-to-list); no redundant toast for the same event
      setThreadError(e instanceof Error ? e.message : "Could not load chat");
    }
  }, [activeId, user]);

  useEffect(() => { loadActive(); }, [loadActive]);

  // [R60-A] history pagination, on demand only (no auto-prefetch): fetch one
  // older page with `before=<oldestCursor>` (opaque composite keyset cursor)
  // and prepend
  // it, deduped by id, anchored so the viewport does not jump. A response
  // racing a thread switch is dropped via the same seq guard loadActive uses —
  // the seq is CAPTURED, never bumped here, so a load-more can never
  // invalidate an in-flight loadActive (only the reverse).
  const loadOlder = useCallback(async () => {
    const id = activeId;
    if (!id || !user || olderInFlightRef.current || !oldestCursor) return;
    olderInFlightRef.current = true;
    const seq = loadSeqRef.current;
    setOlderLoading(true);
    setOlderError(false);
    try {
      const data = await get<ThreadResponse>(
        `/api/conversations/${id}?before=${encodeURIComponent(oldestCursor)}`
      );
      if (seq !== loadSeqRef.current || activeIdRef.current !== id) return; // raced a thread switch: drop
      const known = new Set(messagesRef.current.map((m) => m.id));
      const fresh = data.messages.filter((m) => !known.has(m.id));
      if (fresh.length > 0) {
        // record the pre-prepend scroll geometry: the anchoring layout
        // effect restores it on the prepend commit (before paint)
        const container = bottomRef.current?.closest(".overflow-y-auto");
        if (container) {
          scrollAnchorRef.current = {
            scrollTop: container.scrollTop,
            scrollHeight: container.scrollHeight,
          };
        }
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const add = data.messages.filter((m) => !seen.has(m.id));
          return add.length > 0 ? [...add, ...prev] : prev;
        });
      }
      setHasOlder(!!data.hasMore);
      setOldestCursor(data.oldestCursor ?? data.messages[0]?.createdAt ?? null);
    } catch (e) {
      if (seq !== loadSeqRef.current || activeIdRef.current !== id) return; // stale: silent
      // retryable state: the affordance stays up with a retry label
      setOlderError(true);
      toast.error(e instanceof Error ? e.message : "Couldn't load older messages");
    } finally {
      olderInFlightRef.current = false;
      setOlderLoading(false);
    }
  }, [activeId, user, oldestCursor]);

  // polling fallback while the socket is offline: keeps the open thread fresh
  // every 8s; the interval is cleared automatically on reconnect (A4-1).
  // [R35-F1] the poll shares loadActive's stale-response guard: a conversation
  // switch (or a newer loadActive) started while this tick was in flight must
  // not paint the old thread's partner/messages into the now-active one.
  useEffect(() => {
    if (connected || !activeId || !user) return;
    const poll = async () => {
      const seq = ++loadSeqRef.current;
      try {
        const data = await get<ThreadResponse>(`/api/conversations/${activeId}`);
        if (seq !== loadSeqRef.current) return;
        setPartner(data.partner);
        setExperienceChip(data.experience);
        if (data.partnerLastReadAt !== undefined) {
          setPartnerLastReadAt(data.partnerLastReadAt ?? null);
        }
        // merge by message id: never clobber optimistic/clientId-deduped sends
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const merged = [...prev, ...data.messages.filter((m) => !seen.has(m.id))];
          return merged.sort(
            (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          );
        });
      } catch {
        /* transient: the next tick retries */
      }
    };
    const t = setInterval(poll, 8000);
    return () => clearInterval(t);
  }, [connected, activeId, user]);

  // after opening a chat the server marks it read → refresh badges/list
  useEffect(() => {
    if (!activeId) return;
    const t = setTimeout(() => void loadConvos(), 400);
    return () => clearTimeout(t);
  }, [activeId, loadConvos]);

  // [R60-A] scroll anchoring for prepended history: the pre-load scrollTop/
  // scrollHeight pair recorded by loadOlder is restored here synchronously
  // (before paint) so the viewport stays on the same message; the paired
  // autoscroll pass below is suppressed for this one commit (restore wins).
  useIsoLayoutEffect(() => {
    const anchor = scrollAnchorRef.current;
    if (!anchor) return;
    scrollAnchorRef.current = null;
    const el = bottomRef.current;
    const container = el?.closest(".overflow-y-auto");
    if (!container) return;
    container.scrollTop = anchor.scrollTop + (container.scrollHeight - anchor.scrollHeight);
    suppressAutoscrollRef.current = true;
  }, [messages]);

  useEffect(() => {
    // [R60-A] consume the one-shot flag from the anchoring layout effect:
    // the commit that restored an anchored prepend must not also run the
    // near-bottom autoscroll (they would fight over the viewport)
    if (suppressAutoscrollRef.current) {
      suppressAutoscrollRef.current = false;
      return;
    }
    const el = bottomRef.current;
    if (!el) return;
    const container = el.closest(".overflow-y-auto");
    // [F6] a freshly opened/switched thread renders at the stale scroll
    // position: jump to the newest message ONCE, unconditionally and instantly
    // (instant = no motion, so prefers-reduced-motion is respected); the
    // near-bottom guard below then stays in charge of live updates
    if (threadJumpPendingRef.current) {
      threadJumpPendingRef.current = false;
      if (container) container.scrollTop = container.scrollHeight;
      return;
    }
    // [R5-C-4] autoscroll only when the user is already near the bottom:
    // reading history must not be yanked down by incoming messages or the
    // peer-typing indicator toggling
    if (container) {
      const distance =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      if (distance > 160) return;
    }
    // [R36] container-scoped autoscroll. scrollIntoView() scrolls EVERY
    // scrollable ancestor — the chat pane AND the document. The Messages doc
    // is taller than the viewport (fixed dvh grid + footer), so every live
    // update yanked the whole page ~300px; scrolling only the pane keeps the
    // page put. Smooth normally, "auto" under prefers-reduced-motion.
    if (container) {
      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      container.scrollTo({
        top: container.scrollHeight,
        behavior: reduced ? "auto" : "smooth",
      });
    }
  }, [messages, peerTyping]);

  // [R60-A] pending→confirmed swap: replace the optimistic bubble by
  // clientId (or its synthetic id) with the server DTO; append only when no
  // matching row exists, and collapse any duplicate dto.id — idempotent
  // whichever of the socket echo / ack / HTTP fallback lands first or last.
  const confirmMessage = useCallback((clientId: string, dto: MessageDTO) => {
    setMessages((prev) => {
      const swapped = prev.map((m) =>
        m.pending && (m.clientId === clientId || m.id === `pending:${clientId}`) ? dto : m
      );
      const first = swapped.findIndex((m) => m.id === dto.id);
      if (first === -1) return [...swapped, dto];
      return swapped.filter((m, i) => m.id !== dto.id || i === first);
    });
  }, []);

  // [R60-A] retry a failed bubble via the HTTP path with the SAME clientId —
  // the server's clientId dedupe makes this safe even if the original
  // attempt actually landed after the error was shown (it returns the
  // existing row instead of creating a duplicate).
  const retryMessage = useCallback(
    async (failed: ChatMessage) => {
      const clientId = failed.clientId;
      if (!clientId || sending) return;
      setSending(true);
      setMessages((prev) =>
        prev.map((m) => (m.clientId === clientId && m.failed ? { ...m, failed: false, pending: true } : m))
      );
      try {
        const delivered = await post<MessageDTO>(
          `/api/conversations/${failed.conversationId}`,
          { body: failed.body, clientId }
        );
        // thread switched mid-retry: the row is gone from the pane — the
        // message itself is safe server-side and appears when that thread
        // is next opened; nothing to swap here
        if (activeIdRef.current === failed.conversationId) confirmMessage(clientId, delivered);
        void loadConvos();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Message failed to send");
        setMessages((prev) =>
          prev.map((m) => (m.clientId === clientId && m.pending ? { ...m, pending: false, failed: true } : m))
        );
      } finally {
        setSending(false);
      }
    },
    [sending, loadConvos, confirmMessage]
  );

  // [R60-A] dismiss a failed bubble: drops the local row only. Honest edge
  // (RV-N5): if the HTTP POST persisted server-side but its response was
  // lost, the server copy survives and reappears on the next open — correct
  // data, so nothing is undone here beyond the local row.
  const dismissMessage = useCallback((m: ChatMessage) => {
    setMessages((prev) => prev.filter((row) => row.id !== m.id));
  }, []);

  const sendMessage = async () => {
    const body = draft.trim();
    const id = activeId;
    // user self-guard: this closure is declared before the render-time
    // `if (!user)` early return, so narrowing does not carry in here.
    // [A4-M3/R64] blockedByMe is the belt to the disabled-composer suspenders:
    // no dispatch path (Enter, submit, retry) can fire while blocked.
    if (!body || !id || !user || sending || blockedByMe) return;
    setSending(true);
    setDraft("");
    // dedupe-safe id: the server returns the existing message for duplicate clientIds
    const clientId = newClientId();
    // [R60-A] optimistic pending bubble: appended immediately, replaced by
    // the server DTO on ack/HTTP success (matched by clientId) and marked
    // failed — with retry/dismiss affordances — when both paths fail. The
    // 5s-ack + HTTP-fallback delivery underneath is unchanged.
    setMessages((prev) => [
      ...prev,
      {
        id: `pending:${clientId}`,
        conversationId: id,
        senderId: user.id,
        body,
        createdAt: new Date().toISOString(),
        clientId,
        pending: true,
      },
    ]);
    try {
      const socket = socketRef.current;
      let delivered: MessageDTO | null = null;
      if (socket && socket.connected) {
        delivered = await new Promise<MessageDTO | null>((resolve) => {
          const timeout = setTimeout(() => resolve(null), 5000); // ack timeout → HTTP fallback
          socket.emit("message:send", { conversationId: id, body, clientId }, (ack: { ok: boolean; message: MessageDTO }) => {
            clearTimeout(timeout);
            if (ack?.ok && ack.message) resolve(ack.message);
            else resolve(null);
          });
        });
      }
      if (!delivered) {
        // HTTP fallback (also covers socket ack loss): same clientId keeps it dedupe-safe
        delivered = await post<MessageDTO>(`/api/conversations/${id}`, { body, clientId });
      }
      // thread switched mid-send: the row is gone from the pane — the
      // message itself is safe server-side and appears when that thread is
      // next opened (previously the DTO was appended into whatever pane
      // happened to be open, painting a foreign message into the wrong thread)
      if (activeIdRef.current === id) confirmMessage(clientId, delivered);
      void loadConvos();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Message failed to send");
      // [R60-A] the failed bubble keeps the text and owns retry/dismiss — the
      // draft is no longer restored (composer + bubble would carry the same
      // text twice and a re-send would double-render it)
      setMessages((prev) =>
        prev.map((m) => (m.clientId === clientId && m.pending ? { ...m, pending: false, failed: true } : m))
      );
    } finally {
      setSending(false);
    }
  };

  const onDraftChange = (v: string) => {
    setDraft(v);
    const socket = socketRef.current;
    if (socket && activeId) {
      socket.emit("typing", { conversationId: activeId, typing: v.length > 0 });
      if (typingTimeout.current) clearTimeout(typingTimeout.current);
      typingTimeout.current = setTimeout(() => {
        socket.emit("typing", { conversationId: activeId, typing: false });
      }, 2200);
    }
  };

  const startChat = async () => {
    if (!user) {
      // gated starter: after sign-in the user lands back on Messages (J1-2)
      useVybe.getState().requireAuth("Sign in to chat with hosts", () => navigate({ name: "messages" }));
      return;
    }
    // quick starter: message the first host, demo affordance
    toast("Open any experience and hit “Message” to chat with its host");
    navigate({ name: "discover" });
  };

  // stable selection handler: ConversationRow is memoized, so the callback
  // must hold one identity or every parent re-render defeats the row memo compare
  const selectConvo = useCallback((id: string) => {
    setActiveId(id);
    navigate({ name: "messages", id }, false);
  }, [navigate]);

  // [A4-M3/R64] archive/unarchive (PATCH /api/conversations/:id/archive) —
  // optimistic per-row flag flip (live list <-> drawer both derive from it),
  // rollback on failure is the EXACT inverse flip, sonner toast on both
  // paths; a quiet loadConvos() reconciles ordering + counts after success.
  // Stable identity for the memoized ConversationRow.
  const archiveConvo = useCallback(
    async (convo: ConversationDTO, archived: boolean) => {
      setConvos((prev) =>
        prev ? prev.map((c) => (c.id === convo.id ? { ...c, archived } : c)) : prev
      );
      try {
        await patch<{ archived: boolean }>(`/api/conversations/${convo.id}/archive`, {
          archived,
        });
        toast.success(archived ? "Conversation archived" : "Conversation restored");
        void loadConvos();
      } catch (e) {
        setConvos((prev) =>
          prev ? prev.map((c) => (c.id === convo.id ? { ...c, archived: !archived } : c)) : prev
        );
        toast.error(e instanceof Error ? e.message : "Could not update archive");
      }
    },
    [loadConvos]
  );

  // [A4-M3/R64] block the open thread's partner (POST /api/users/:id/block —
  // idempotent). On success the banner takes over (composer disabled). The
  // list refresh keeps previews/unread honest; the per-row blockedByMe DTO
  // field is currently banner-consumed only (thread state), not rendered on
  // rows — the refresh exists so a later row-level affordance would read
  // fresh data, and so archived/unarchive flips reconcile in the same pass.
  const blockPartner = useCallback(async () => {
    if (!partner || blocking) return;
    setBlocking(true);
    try {
      await post<{ blocked: boolean }>(`/api/users/${partner.id}/block`);
      setBlockedByMe(true);
      toast.success(`${partner.name} blocked — they can no longer message you`);
      void loadConvos();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not block this user");
    } finally {
      setBlocking(false);
      setBlockDialogOpen(false);
    }
  }, [partner, blocking, loadConvos]);

  // [A4-M3/R64] unblock (DELETE /api/users/:id/block — idempotent): the
  // banner clears and the composer re-enables immediately.
  const unblockPartner = useCallback(async () => {
    if (!partner || unblocking) return;
    setUnblocking(true);
    try {
      await del<{ blocked: boolean }>(`/api/users/${partner.id}/block`);
      setBlockedByMe(false);
      toast.success(`${partner.name} unblocked`);
      void loadConvos();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not unblock this user");
    } finally {
      setUnblocking(false);
    }
  }, [partner, unblocking, loadConvos]);

  useEffect(() => {
    return () => {
      if (typingTimeout.current) clearTimeout(typingTimeout.current);
      // [R60-A] drop any pending seen-refresh debounce on unmount
      if (seenRefreshTimer.current) clearTimeout(seenRefreshTimer.current);
      // [R62-D5] same for the background-conversation refresh debounce
      if (convosRefreshTimer.current) clearTimeout(convosRefreshTimer.current);
    };
  }, []);

  const grouped = useMemo(() => groupByDay(messages), [messages]);

  // the user's most recent own message: anchors the "Seen" receipt (A4-15).
  // [R60-A] pending/failed bubbles are excluded — nothing undelivered can
  // anchor the receipt.
  const lastOwnId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.senderId === user?.id && !m.pending && !m.failed) return m.id;
    }
    return null;
  }, [messages, user?.id]);

  // [R60-A] mirror for the event-driven seen-refresh gate (confirmed anchor)
  useEffect(() => {
    lastOwnIdRef.current = lastOwnId;
  }, [lastOwnId]);

  if (!user) {
    return (
      <SignInPrompt
        title="Your conversations"
        message="Sign in to message hosts, plan details, and coordinate with your crew in real time."
        continueAction={() => navigate({ name: "messages" })}
      />
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Messages"
        actions={
          <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Radio
              size={13}
              className={cn(
                connected
                  ? "text-success-strong"
                  : socketFailed
                    ? "text-destructive"
                    : "text-warning-strong"
              )}
            />
            {/* [R45-C5] healthy state is a dot only — the always-on
                "Real-time connected" caption competed with the H1; degraded
                states keep their label + Retry */}
            {connected && <span className="sr-only">Connected</span>}
            {!connected && (socketFailed ? "Chat offline" : stalled ? "Live updates paused · messages still send" : "Connecting…")}
            {!connected && socketFailed && (
              <button
                type="button"
                onClick={() => {
                  setSocketFailed(false);
                  socketRef.current?.connect(); // manual reconnection attempt (A4-1)
                }}
                className="rounded-full border border-input px-2.5 py-0.5 text-[11px] font-bold text-foreground transition hover:bg-muted"
              >
                Retry
              </button>
            )}
          </span>
        }
      />

      {/* [R36/QA3-5] h1→h3 skip fix: the page header renders the h1, this
          sr-only h2 re-levels the conversation list for AT users */}
      <h2 className="sr-only">Conversations</h2>

      {/* [C-F8] dvh: shrinks with iOS's dynamic toolbar so the composer stays reachable;
          the min height yields on small phones (min(520px, 100dvh-260px)) so the
          composer never lands under the fixed 56px bottom tab bar.
          [R37/F-5] the 13rem chrome reservation never included the tab bar, so
          below lg the grid bottom (and with it the composer row) ran ~4px under
          the bar's top edge — the below-lg base now reserves the bar (56px +
          4px clearance) on top of the lg+ math; min-h follows so small phones
          still floor at 520px and scroll. */}
      <div
        className={cn(
          "mt-4 grid gap-4 lg:h-[calc(100dvh-13.5rem)] lg:min-h-[min(520px,calc(100dvh-260px))] lg:grid-cols-[340px_1fr]",
          // [G33] below lg the inbox (no open thread) sizes to its content; an open thread keeps the fixed height
          activeId && "h-[calc(100dvh-17.25rem)] min-h-[min(520px,calc(100dvh-320px))]",
        )}
      >
        {/* conversation list */}
        <div className={cn("rounded-2xl border border-border bg-card overflow-hidden flex flex-col", activeId && "hidden lg:flex")}>
          <div className="vybe-scroll flex-1 overflow-y-auto">
            {!convos ? (
              <div className="p-4 space-y-3" role="status" aria-busy="true" aria-label="Loading conversations">
                {Array.from({ length: 4 }).map((_, i) => <div key={i} className="vybe-skeleton h-16 rounded-xl" />)}
              </div>
            ) : convosLoadError && liveConvos.length === 0 ? (
              // fetch failure: retry block instead of the empty state (A4-5).
              // [A4-M3/R64] the condition keys on the LIVE rows — a failed live
              // fetch shows the retry even when the drawer source (a separate
              // request) still has rows; previously-loaded live rows keep
              // rendering instead (the old convos.length===0 behavior, preserved)
              <div className="p-4">
                <EmptyState
                  icon={MessageCircle}
                  title="Couldn't load chats"
                  body="Check your connection and try again."
                  action={
                    <Button variant="outline" className="rounded-full" onClick={() => void loadConvos()}>
                      Retry
                    </Button>
                  }
                />
              </div>
            ) : convos.length === 0 ? (
              /* [R50] shared EmptyState (audit P2#9) — was a hand-rolled
                 icon+text block, the one view off the canonical empty-state
                 pattern; the CTA stays a flame Button in the action slot */
              <EmptyState
                icon={MessageCircle}
                title="No conversations yet"
                body="Message a host from any experience page."
                className="flex h-full flex-col items-center justify-center border-0 bg-transparent p-8 sm:p-8"
                action={
                  <Button variant="flame" className="mt-4 rounded-full" onClick={startChat}>
                    Discover experiences
                  </Button>
                }
              />
            ) : (
              <>
                {/* [A4-M3/R64] everything archived: honest quiet line instead
                    of the misleading "No conversations yet" CTA — the rows
                    live in the drawer below */}
                {liveConvos.length === 0 && (
                  <p className="px-4 py-3 text-xs font-semibold text-muted-foreground">
                    No active conversations
                    <span className="sr-only"> — all your conversations are archived</span>
                  </p>
                )}
                {liveConvos.map((c) => (
                  <ConversationRow key={c.id} convo={c} activeId={activeId} onSelect={selectConvo} onArchive={archiveConvo} />
                ))}
              </>
            )}
            {/* [A4-M3/R64] archive drawer (list bottom, outside the load-state
                chain so archived rows stay reachable even while the live area
                shows its retry state): the ?archived=true source behind a chevron
                disclosure (sr-only count context). Zero-noise rule: no section at
                all when nothing is archived. Rows reuse ConversationRow — the
                per-row flag flips the affordance to unarchive (ArchiveRestore)
                automatically. */}
            {convos && archivedList.length > 0 && (
              <div className="border-t border-border/60">
                <button
                  type="button"
                  onClick={() => setArchivedOpen((o) => !o)}
                  aria-expanded={archivedOpen}
                  aria-controls="archived-conversations"
                  className="flex w-full items-center gap-1.5 px-4 py-3 text-xs font-bold text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground"
                >
                  {archivedOpen ? (
                    <ChevronUp size={14} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={14} aria-hidden="true" />
                  )}
                  Archived ({archivedList.length})
                  <span className="sr-only">conversations</span>
                </button>
                <div id="archived-conversations" hidden={!archivedOpen}>
                  {archivedList.map((c) => (
                    <ConversationRow key={c.id} convo={c} activeId={activeId} onSelect={selectConvo} onArchive={archiveConvo} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* chat pane */}
        <div className={cn("flex min-h-0 flex-col rounded-2xl border border-border bg-card overflow-hidden", !activeId && "hidden lg:flex")}>
          {!activeId ? (
            <div className="grid h-full place-items-center p-8 text-center">
              <div>
                <MessageCircle size={40} className="mx-auto text-muted-foreground/40" />
                <h3 className="mt-3 font-display text-xl font-bold">Pick a conversation</h3>
                <p className="mt-1 max-w-xs text-sm text-muted-foreground">
                  Plan details and ask hosts anything.
                </p>
              </div>
            </div>
          ) : threadError ? (
            // [R36/QA2-2] unknown/dead thread id: inline error panel with retry
            // and back-to-list instead of a misleading empty thread + composer
            <div className="grid h-full place-items-center p-8 text-center">
              <EmptyState
                icon={MessageCircle}
                title="Couldn't open this chat"
                body={threadError}
                action={
                  <div className="flex flex-wrap justify-center gap-3">
                    <Button variant="outline" className="rounded-full" onClick={() => void loadActive()}>
                      Retry
                    </Button>
                    <Button
                      variant="ghost"
                      className="rounded-full"
                      onClick={() => {
                        // same replace-not-push navigation as the header back button (C-F7)
                        setActiveId(null);
                        navigate({ name: "messages" }, false);
                      }}
                    >
                      Back to chats
                    </Button>
                  </div>
                }
              />
            </div>
          ) : (
            <>
              {/* chat header */}
              {/* [R36] min-h-16 reserves the loaded height (avatar row) so the
                  pre-fetch 24px state can't collapse the header and shove the
                  messages region down 40px on every first thread open */}
              <div className="flex min-h-16 items-center gap-3 border-b border-border px-4 py-3">
                <button
                  onClick={() => {
                    // [C-F7] replace (not push) the hash too, so a reload doesn't reopen the closed thread
                    setActiveId(null);
                    navigate({ name: "messages" }, false);
                  }}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-muted lg:hidden"
                  aria-label="Back to list"
                >
                  <ArrowLeft size={16} className="rtl:rotate-180" />
                </button>
                {partner && (
                  <>
                    <Avatar name={partner.name} color={partner.avatarColor} size={40} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{partner.name}</p>
                      {experienceChip && (
                        <p className="truncate text-[11px] text-muted-foreground">{experienceChip.title}</p>
                      )}
                    </div>
                    {/* [A4-M3/R64] trailing controls group (the experience
                        chip's old ms-auto moved here): the block entry point
                        + the chip. The block button disappears entirely once
                        blocked — the banner then owns the state + Unblock.
                        44px hit area; the house destructive-confirm
                        (AlertDialog at the bottom of this view) guards it. */}
                    <div className="ms-auto flex shrink-0 items-center gap-1.5">
                      {!blockedByMe && (
                        <button
                          type="button"
                          onClick={() => setBlockDialogOpen(true)}
                          aria-label={`Block ${partner.name}`}
                          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-destructive"
                        >
                          <Ban size={16} aria-hidden="true" />
                        </button>
                      )}
                      {experienceChip && (
                        <button
                          onClick={() => navigate({ name: "experience", id: experienceChip.id })}
                          // [R23] visible on mobile too: icon-only there, full chip from sm up.
                          // Previously `hidden sm:flex` left no path from a thread back to the
                          // booked experience on the phone.
                          aria-label="View booked experience"
                          className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border px-3 text-xs font-bold transition hover:border-primary sm:min-h-9"
                        >
                          <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-lg">
                            <VybeImage
                              src={experienceChip.images?.[0] || "/img/hero-fallback.jpg"}
                              alt=""
                              className="h-7 w-7 rounded-lg"
                              sizes="28px"
                            />
                          </span>
                          <span className="hidden sm:inline">View experience</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* messages: live region so screen readers announce new messages */}
              <MessageList
                grouped={grouped}
                userId={user.id}
                lastOwnId={lastOwnId}
                partnerLastReadAt={partnerLastReadAt}
                peerTyping={peerTyping}
                threadLoading={threadLoading}
                hasMessages={messages.length > 0}
                bottomRef={bottomRef}
                hasOlder={hasOlder}
                olderLoading={olderLoading}
                olderError={olderError}
                onLoadOlder={loadOlder}
                sending={sending}
                onRetrySend={retryMessage}
                onDismissSend={dismissMessage}
              />

              {/* [A4-M3/R64] blocked banner — persistent ABOVE the composer
                  when I blocked this partner (my direction only; the reverse
                  NEVER renders: that sender instead meets the 403 on send
                  attempt through the existing error-path handling — socket
                  ack ok:false -> HTTP fallback -> toast + failed bubble).
                  Warning-banner grammar: bg-warning/10 + text-warning-strong
                  (BookingModal/HostDashboard family). */}
              {blockedByMe && partner && (
                <div role="status" className="border-t border-border bg-warning/10 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm font-semibold text-warning-strong">
                    <Ban size={15} className="shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">You blocked {partner.name}</span>
                    <Button
                      variant="outline"
                      className="min-h-11 rounded-full"
                      disabled={unblocking}
                      onClick={() => void unblockPartner()}
                    >
                      {unblocking ? "Unblocking…" : "Unblock"}
                    </Button>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-warning-strong/80">
                    You can't exchange messages until you unblock this user.
                  </p>
                </div>
              )}

              {/* composer */}
              <div className="border-t border-border p-3">
                <form
                  className="flex items-end gap-2"
                  onSubmit={(e) => { e.preventDefault(); sendMessage(); }}
                >
                  <Textarea
                    value={draft}
                    onChange={(e) => onDraftChange(e.target.value)}
                    onKeyDown={(e) => {
                      // [R62-D6] IME guard: Enter during composition CONFIRMS the
                      // candidate text (CJK/emoji pickers) — it must not send the
                      // draft mid-composition
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        sendMessage();
                      }
                    }}
                    rows={1}
                    // [R60-A] 2000-char cap mirrors the server contract: the
                    // socket path silently slices at 2000 while the HTTP
                    // fallback 422s above it — capping here reconciles both
                    maxLength={2000}
                    // [A4-M3/R64] disabled while blocked — the banner above is
                    // the explanation, the placeholder carries the short reason
                    disabled={blockedByMe}
                    placeholder={blockedByMe ? "Unblock to send messages" : "Write a message…"}
                    className={cn(
                      "max-h-32 min-h-0 flex-1 resize-none rounded-2xl border border-input bg-background px-4 py-3 text-sm outline-none transition focus:ring-2 focus:ring-primary/40",
                      blockedByMe && "opacity-60"
                    )}
                    aria-label="Message input"
                    aria-disabled={blockedByMe || undefined}
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim() || sending || blockedByMe}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-flame-gradient text-white transition hover:brightness-105 disabled:opacity-40"
                    aria-label="Send message"
                  >
                    <Send size={17} className="rtl:-scale-x-100" />
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>

      {/* [A4-M3/R64] block confirmation — the house destructive-confirm grammar
          (AlertDialog — the CommunitiesView leave / TripsView cancel family):
          blocking stops messaging BOTH directions (server-enforced on
          conversation-start + both send paths), so it earns a confirm. */}
      <AlertDialog open={blockDialogOpen} onOpenChange={setBlockDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Block {partner?.name ?? "this user"}?</AlertDialogTitle>
            <AlertDialogDescription>
              They won't be able to message you or start new conversations with you, and you
              won't be able to message them. You can unblock at any time from this chat.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void blockPartner()}>Block</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* [R59/C-9] memo split — socket events re-render only the affected region */
const ConversationRow = memo(function ConversationRow({
  convo,
  activeId,
  onSelect,
  onArchive,
}: {
  convo: ConversationDTO;
  activeId: string | null;
  onSelect: (id: string) => void;
  // [A4-M3/R64] stable identity (useCallback in the parent) — the row memo
  // compare must survive every parent re-render
  onArchive: (convo: ConversationDTO, archived: boolean) => void;
}) {
  // [A4-M3/R64] per-row archive state from the additive DTO flag
  const archived = !!convo.archived;
  return (
    // [A4-M3/R64] wrapper div: the row stays a button (select) and the
    // archive affordance is a SIBLING button (buttons cannot nest) — `group`
    // drives the affordance's hover/focus-within reveal, `relative` anchors it
    <div className="group relative border-b border-border/60">
      <button
        onClick={() => onSelect(convo.id)}
        aria-current={activeId === convo.id ? "true" : undefined}
        className={cn(
          "flex w-full items-center gap-3 ps-4 pe-14 py-3.5 lg:pe-4 text-start transition hover:bg-muted/60",
          activeId === convo.id && "bg-accent/50"
        )}
      >
        <div className="relative shrink-0">
          <Avatar name={convo.partner.name} color={convo.partner.avatarColor} size={44} />
          {convo.unread > 0 && (
            <span className="absolute -end-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-flame-gradient px-1 text-[11px] font-bold text-white">
              {convo.unread > 9 ? "9+" : convo.unread}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className={cn("truncate text-sm", convo.unread > 0 ? "font-extrabold" : "font-bold")}>{convo.partner.name}</p>
            <span className="shrink-0 text-[11px] text-muted-foreground">{relativeTime(convo.lastMessageAt)}</span>
          </div>
          <p className={cn("mt-0.5 truncate text-xs", convo.unread > 0 ? "font-semibold text-foreground/80" : "text-muted-foreground")}>
            {convo.experience && (
              <>
                <MapPin size={11} className="inline align-[-1.5px]" aria-hidden />{" "}
                {convo.experience.title} ·{" "}
              </>
            )}
            {convo.lastMessage || "Say hello"}
          </p>
        </div>
      </button>
      {/* [A4-M3/R64] archive/unarchive affordance — 44px hit area at the
          trailing edge, revealed on group hover/focus-within at lg+ (keyboard
          reach: it follows the row button in tab order, so Tab lands on it
          right after the row), faintly persistent below lg where there is no
          hover to reveal it. aria-pressed reflects the archived state and the
          icon flips Archive <-> ArchiveRestore. bg-card keeps it legible over
          the row's trailing text. */}
      <button
        type="button"
        onClick={() => onArchive(convo, !archived)}
        aria-pressed={archived}
        aria-label={
          archived
            ? `Unarchive conversation with ${convo.partner.name}`
            : `Archive conversation with ${convo.partner.name}`
        }
        className="absolute end-1.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-card text-muted-foreground opacity-70 transition-colors duration-150 hover:bg-muted hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
      >
        {archived ? (
          <ArchiveRestore size={16} aria-hidden="true" />
        ) : (
          <Archive size={16} aria-hidden="true" />
        )}
      </button>
    </div>
  );
});

/* [R59/C-9] memo split — socket events re-render only the affected region */
const MessageList = memo(function MessageList({
  grouped,
  userId,
  lastOwnId,
  partnerLastReadAt,
  peerTyping,
  threadLoading,
  hasMessages,
  bottomRef,
  hasOlder,
  olderLoading,
  olderError,
  onLoadOlder,
  sending,
  onRetrySend,
  onDismissSend,
}: {
  grouped: [string, ChatMessage[]][];
  userId: string;
  lastOwnId: string | null;
  partnerLastReadAt: string | null;
  peerTyping: boolean;
  threadLoading: boolean;
  hasMessages: boolean;
  bottomRef: RefObject<HTMLDivElement | null>;
  // [R60-A] history pagination + optimistic-send affordances
  hasOlder: boolean;
  olderLoading: boolean;
  olderError: boolean;
  onLoadOlder: () => void;
  sending: boolean;
  onRetrySend: (m: ChatMessage) => void;
  onDismissSend: (m: ChatMessage) => void;
}) {
  return (
    <div
      className="vybe-scroll flex-1 overflow-y-auto px-4 py-5"
      role="log"
      aria-live="polite"
      aria-label="Messages"
    >
      {!hasMessages && threadLoading && (
        // thread still fetching: skeleton bubbles, never a fake empty state
        <div className="mt-10 space-y-3" role="status" aria-busy="true" aria-label="Loading messages">
          <div className="flex justify-start">
            <div className="vybe-skeleton h-11 w-2/3 max-w-[78%] rounded-2xl" />
          </div>
          <div className="flex justify-end">
            <div className="vybe-skeleton h-11 w-1/2 max-w-[78%] rounded-2xl" />
          </div>
          <div className="flex justify-start">
            <div className="vybe-skeleton h-11 w-3/5 max-w-[78%] rounded-2xl" />
          </div>
        </div>
      )}
      {!hasMessages && !threadLoading && (
        <p className="mt-16 text-center text-sm text-muted-foreground">No messages yet. Say hello</p>
      )}
      {/* [R60-A] history pagination: quiet on-demand affordance at the top of
          the thread (GET /api/conversations/:id?before=<oldestCursor>); hidden
          when the server reports hasMore=false, disabled while a page is in
          flight, retryable after an error */}
      {hasOlder && hasMessages && !threadLoading && (
        <div className="flex justify-center pb-2">
          <button
            type="button"
            onClick={() => void onLoadOlder()}
            disabled={olderLoading}
            aria-busy={olderLoading || undefined}
            aria-label={
              olderLoading
                ? "Loading older messages"
                : olderError
                  ? "Load older messages — retry"
                  : "Load older messages"
            }
            className="min-h-11 rounded-full px-4 text-xs font-bold text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground disabled:opacity-60"
          >
            {olderLoading ? "Loading…" : olderError ? "Load older messages — retry" : "Load older messages"}
          </button>
        </div>
      )}
      {grouped.map(([day, msgs]) => (
        <div key={day}>
          <p className="my-3 text-center text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{day}</p>
          {msgs.map((m) => {
            const mine = m.senderId === userId;
            const seen =
              mine &&
              m.id === lastOwnId &&
              !!partnerLastReadAt &&
              new Date(partnerLastReadAt) >= new Date(m.createdAt);
            return (
              <div key={m.id} className={cn("mb-2 flex flex-col", mine ? "items-end" : "items-start")}>
                <div
                  className={cn(
                    "max-w-[78%] px-4 py-2.5 text-sm leading-relaxed",
                    mine ? "bubble-me bg-flame-gradient text-white" : "bubble-them bg-muted text-foreground",
                    // [R60-A] optimistic states: same bubble chrome, reduced
                    // opacity only — pending carries an sr-only "Sending…"
                    // label; failed gets its retry/dismiss row below
                    (m.pending || m.failed) && "opacity-60"
                  )}
                >
                  {m.body}
                  {/* [R45-C2] inline timestamp — was a full block
                      caption row on EVERY bubble (~18px × message);
                      "Seen" stays per-run below the last own message */}
                  <span className="ms-2 align-baseline text-[11px] leading-none opacity-60">
                    {new Date(m.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                  </span>
                  {m.pending && <span className="sr-only">Sending…</span>}
                </div>
                {seen && (
                  <span className="mt-0.5 text-end text-[11px] text-muted-foreground">Seen</span>
                )}
                {/* [R60-A] failed send: the bubble keeps the text; retry
                    re-POSTs via HTTP with the SAME clientId (dedupe-safe
                    server-side), dismiss drops the local row */}
                {m.failed && (
                  <div className="mt-0.5 flex items-center gap-1">
                    <span className="text-[11px] font-semibold text-destructive">Not delivered</span>
                    <button
                      type="button"
                      onClick={() => void onRetrySend(m)}
                      disabled={sending}
                      aria-label="Retry sending"
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground disabled:opacity-60"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissSend(m)}
                      aria-label="Dismiss failed message"
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {peerTyping && (
        <div className="mb-2 flex justify-start" aria-live="polite">
          <div className="bubble-them flex items-center gap-1.5 bg-muted px-4 py-3">
            <span className="sr-only">typing…</span>
            <span aria-hidden="true" className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: "0ms" }} />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: "150ms" }} />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: "300ms" }} />
            </span>
          </div>
        </div>
      )}
      <div ref={bottomRef} id="chat-scroll-end" />
    </div>
  );
});

function groupByDay(messages: ChatMessage[]): [string, ChatMessage[]][] {
  const map = new Map<string, ChatMessage[]>();
  for (const m of messages) {
    const key = new Date(m.createdAt).toLocaleDateString("en-US", {
      weekday: "long", month: "short", day: "numeric",
      ...(new Date(m.createdAt).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
    });
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(m);
  }
  return [...map.entries()];
}
