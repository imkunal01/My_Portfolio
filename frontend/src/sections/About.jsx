import { useState, useRef, useEffect, useCallback } from "react";
import { motion as Motion, AnimatePresence, useInView } from "framer-motion";
import {
  ArrowLeft,
  ArrowUpRight,
  BatteryCharging,
  Check,
  CheckCheck,
  FileText,
  FolderGit2,
  Github,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  RotateCcw,
  Send,
  Signal,
  Wifi,
  X,
} from "lucide-react";
import PromptBar from "../components/PromptBar";
import LatticeLoader from "../components/LatticeLoader";
import bnwPortrait from "../assets/BNW.png";

const formatPhoneClock = () =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

const formatPhoneDate = () =>
  new Date().toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

const RAG_URL = (import.meta.env.VITE_RAG_URL || "http://localhost:8000").replace(/\/+$/, "");
const SESSION_KEY = "kunal_chat_session_id";
const MESSAGES_KEY = "kunal_chat_messages";
const VISITOR_NAME_KEY = "kunal_chat_visitor_name";
const FRIEND_KEY_STORAGE = "kunal_chat_friend_key";

const loadSavedString = (key) => {
  try {
    return window.localStorage.getItem(key) || "";
  } catch {
    return "";
  }
};

const formatMsgTime = () =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const createSessionId = () => `sess_${Math.random().toString(36).slice(2, 10)}`;

const getOrCreateSessionId = () => {
  try {
    const existing = window.localStorage.getItem(SESSION_KEY);
    if (existing && /^sess_[a-z0-9]+$/i.test(existing)) return existing;
    const next = createSessionId();
    window.localStorage.setItem(SESSION_KEY, next);
    return next;
  } catch {
    return createSessionId();
  }
};

const STARTER_CHIPS = [
  { label: "Ask me anything about me", query: "Tell me about yourself and what you're building right now" },
  { label: "Explain HireCompass in detail", query: "Explain HireCompass in detail" },
  { label: "Write a message for Kunal", openNote: true },
];

const INITIAL_MESSAGE = {
  id: "intro",
  role: "assistant",
  content:
    "Hii me Kunal 👋 Ask me anything about my work, projects, movies, or life (English ya Hinglish dono chalega 😄). Want me to reply personally? Drop a note with your contact info and I'll read it later.",
};

const loadSavedMessages = () => {
  try {
    const raw = window.localStorage.getItem(MESSAGES_KEY);
    if (!raw) return [INITIAL_MESSAGE];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [INITIAL_MESSAGE];
    const valid = parsed.filter(
      (m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string"
    );
    if (valid.length === 0) return [INITIAL_MESSAGE];
    return valid[0].id === "intro" ? valid : [INITIAL_MESSAGE, ...valid];
  } catch {
    return [INITIAL_MESSAGE];
  }
};

const computeTypingTargetMs = (replyText = "", isFollowUpBubble = false) => {
  const jitter = Math.floor(Math.random() * 200) - 100;
  if (isFollowUpBubble) {
    return Math.min(2200, Math.max(620, 400 + replyText.length * 14 + jitter));
  }
  return Math.min(3600, Math.max(900, 680 + replyText.length * 13 + jitter));
};

const WAKE_LABELS = ["coming online...", "opening chat...", "reading msg..."];

const waitWithSignal = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (ms <= 0) {
      resolve();
      return;
    }
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

const fetchWithWakeRetry = async (url, options, signal, maxAttempts = 4) => {
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    try {
      const res = await fetch(url, { ...options, signal });
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxAttempts - 1) {
        await waitWithSignal(2400, signal);
        continue;
      }
      return res;
    } catch (err) {
      if (err.name === "AbortError") throw err;
      lastErr = err;
      if (attempt < maxAttempts - 1) {
        await waitWithSignal(2400, signal);
        continue;
      }
    }
  }
  throw lastErr || new Error("Unable to reach chat server.");
};

const About = () => {
  const [messages, setMessages] = useState(loadSavedMessages);
  const [loading, setLoading] = useState(false);
  const [serverState, setServerState] = useState("waking"); // "waking" | "online" | "offline"
  const [wakeStep, setWakeStep] = useState(0);
  const [chatPhase, setChatPhase] = useState("idle"); // "idle" | "sent" | "waking" | "seen" | "typing"
  const [loaderStatus, setLoaderStatus] = useState("working");
  const [errorMsg, setErrorMsg] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [appOpen, setAppOpen] = useState(false);
  const [notifVisible, setNotifVisible] = useState(false);
  const [unreadCount, setUnreadCount] = useState(1);
  const [phoneClock, setPhoneClock] = useState(formatPhoneClock);
  const [visitorName, setVisitorName] = useState(() => loadSavedString(VISITOR_NAME_KEY));
  const [friendKey, setFriendKey] = useState(() => loadSavedString(FRIEND_KEY_STORAGE) || null);
  const [noteName, setNoteName] = useState(() => loadSavedString(VISITOR_NAME_KEY));
  const [noteContact, setNoteContact] = useState("");
  const [noteMessage, setNoteMessage] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [sessionId, setSessionId] = useState(getOrCreateSessionId);
  const sectionRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const controllerRef = useRef(null);
  const serverStateRef = useRef("waking");
  const isPhoneInView = useInView(sectionRef, { once: true, amount: 0.25 });

  useEffect(() => {
    const id = setInterval(() => setPhoneClock(formatPhoneClock()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isPhoneInView || appOpen) return undefined;
    const timer = setTimeout(() => setNotifVisible(true), 420);
    return () => clearTimeout(timer);
  }, [isPhoneInView, appOpen]);

  const openChatApp = useCallback((withNote = false) => {
    setAppOpen(true);
    setUnreadCount(0);
    if (withNote) setNoteOpen(true);
  }, []);

  useEffect(() => {
    try {
      if (visitorName) window.localStorage.setItem(VISITOR_NAME_KEY, visitorName);
      else window.localStorage.removeItem(VISITOR_NAME_KEY);

      if (friendKey) window.localStorage.setItem(FRIEND_KEY_STORAGE, friendKey);
      else window.localStorage.removeItem(FRIEND_KEY_STORAGE);
    } catch {
      // Ignore storage errors
    }
  }, [visitorName, friendKey]);

  useEffect(() => {
    serverStateRef.current = serverState;
  }, [serverState]);

  // Silently wake the Render RAG service as soon as the page loads
  useEffect(() => {
    let active = true;
    const ac = new AbortController();

    const prewarm = async () => {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        if (!active || serverStateRef.current === "online") return;
        try {
          const res = await fetch(`${RAG_URL}/healthz`, { signal: ac.signal });
          if (res.ok) {
            if (active) setServerState("online");
            return;
          }
        } catch (err) {
          if (err.name === "AbortError") return;
        }
        if (attempt < 5) {
          await waitWithSignal(4500, ac.signal).catch(() => {});
        }
      }
      if (active && serverStateRef.current !== "online") {
        setServerState("offline");
      }
    };

    prewarm();
    return () => {
      active = false;
      ac.abort();
    };
  }, []);

  // Cycle realistic status labels cleanly while waiting on a sleeping Render boot
  useEffect(() => {
    if (chatPhase !== "waking") {
      setWakeStep(0);
      return undefined;
    }
    const id = setInterval(() => {
      setWakeStep((s) => (s + 1) % WAKE_LABELS.length);
    }, 3200);
    return () => clearInterval(id);
  }, [chatPhase]);

  useEffect(() => {
    try {
      window.localStorage.setItem(MESSAGES_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [messages]);

  useEffect(() => {
    if (messages.length > 1 || serverState === "offline") return undefined;
    const ac = new AbortController();
    fetch(`${RAG_URL}/api/rag/history/${encodeURIComponent(sessionId)}`, { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        setServerState("online");
        if (data?.visitor_name) {
          setVisitorName((prev) => prev || data.visitor_name);
          setNoteName((prev) => prev || data.visitor_name);
        }
        if (data?.friend_key) {
          setFriendKey((prev) => prev || data.friend_key);
        }
        if (!data?.messages?.length) return;
        const hydrated = data.messages.map((turn, idx) => ({
          id: `h_${idx}_${turn.role}`,
          role: turn.role,
          content: turn.content,
        }));
        setMessages((prev) => (prev.length === 1 ? [INITIAL_MESSAGE, ...hydrated] : prev));
      })
      .catch(() => {});
    return () => ac.abort();
  }, [sessionId, serverState]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, loading, chatPhase, loaderStatus, noteOpen]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const hasSpeech =
    typeof window !== "undefined" &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const dictateOnce = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return Promise.resolve("");
    return new Promise((resolve) => {
      const recognition = new SpeechRecognition();
      recognition.lang = "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || "";
        resolve(transcript);
      };
      recognition.onerror = () => resolve("");
      recognition.onend = () => resolve("");
      recognition.start();
    });
  }, []);

  const sendMessage = async (rawText) => {
    const query = (rawText ?? "").trim();
    if (!query || loading) return;

    setErrorMsg("");
    setNoteOpen(false);

    const userMsgId = `u_${Date.now()}`;
    const userMsg = {
      id: userMsgId,
      role: "user",
      content: query,
      time: formatMsgTime(),
      status: "sent",
    };

    const historyPayload = messages
      .filter((m) => m.id !== "intro")
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    setLoaderStatus("working");
    setLoading(true);
    setChatPhase("sent");

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const startedAt = performance.now();

    try {
      const wasCold = serverStateRef.current !== "online";
      const fetchPromise = fetchWithWakeRetry(
        `${RAG_URL}/api/rag/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: query,
            session_id: sessionId,
            history: historyPayload,
            visitor_name: visitorName || undefined,
            friend_key: friendKey || undefined,
          }),
        },
        controller.signal,
        4
      );

      if (wasCold) {
        // Cold-start illusion: Sent -> Coming online / Delivered -> Seen -> Typing
        await waitWithSignal(650, controller.signal);
        setMessages((prev) =>
          prev.map((m) => (m.id === userMsgId ? { ...m, status: "delivered" } : m))
        );
        if (serverStateRef.current !== "online") {
          setChatPhase("waking");
        }
      } else {
        // Warm rhythm: Delivered -> Seen checkmarks -> brief pause -> "typing..."
        await waitWithSignal(220, controller.signal);
        setMessages((prev) =>
          prev.map((m) => (m.id === userMsgId ? { ...m, status: "seen" } : m))
        );
        setChatPhase("seen");

        await waitWithSignal(430, controller.signal);
        setChatPhase("typing");
      }

      const res = await fetchPromise;
      setServerState("online");

      if (wasCold) {
        setMessages((prev) =>
          prev.map((m) => (m.id === userMsgId ? { ...m, status: "seen" } : m))
        );
        setChatPhase("seen");
        await waitWithSignal(360, controller.signal);
        setChatPhase("typing");
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "Unable to send message right now.");
      }

      if (data.visitor_name) {
        setVisitorName(data.visitor_name);
        setNoteName(data.visitor_name);
      }
      if ("friend_key" in data) {
        setFriendKey(data.friend_key || null);
      }

      const rawBubbles =
        Array.isArray(data.messages) && data.messages.length > 0
          ? data.messages.filter((b) => typeof b === "string" && b.trim())
          : [data.reply || ""];
      const bubbles = rawBubbles.length > 0 ? rawBubbles : [data.reply || ""];
      const links = Array.isArray(data.links) ? data.links : [];

      for (let idx = 0; idx < bubbles.length; idx += 1) {
        const bubbleText = bubbles[idx];
        if (idx === 0) {
          const minTyping = wasCold ? 900 : computeTypingTargetMs(bubbleText, false);
          const elapsedMs = performance.now() - startedAt;
          const remainingMs = Math.max(0, minTyping - elapsedMs);
          await waitWithSignal(remainingMs, controller.signal);
        } else {
          setLoaderStatus("working");
          await waitWithSignal(computeTypingTargetMs(bubbleText, true), controller.signal);
        }

        const isLast = idx === bubbles.length - 1;
        if (isLast) {
          setLoaderStatus("done");
          await waitWithSignal(180, controller.signal);
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}_${idx}`,
            role: "assistant",
            content: bubbleText,
            time: formatMsgTime(),
            links: isLast ? links : [],
          },
        ]);
      }
    } catch (err) {
      if (err.name === "AbortError") {
        setErrorMsg("Stopped.");
      } else {
        setServerState("offline");
        const msg =
          err.message === "Failed to fetch"
            ? "Could not connect right now — server might still be waking up, try again in a moment."
            : err.message;
        setErrorMsg(msg);
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      setLoading(false);
      setChatPhase("idle");
    }
  };

  const handleSaveNote = async (e) => {
    e.preventDefault();
    if (!noteContact.trim() || !noteMessage.trim() || noteSaving) return;

    setErrorMsg("");
    setNoteSaving(true);

    try {
      const res = await fetchWithWakeRetry(
        `${RAG_URL}/api/rag/contact`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: noteName.trim() || "Visitor",
            contact: noteContact.trim(),
            message: noteMessage.trim(),
          }),
        },
        null,
        3
      );
      setServerState("online");

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "Could not save your message right now.");
      }

      const visitorNoteBubble = {
        id: `u_${Date.now()}`,
        role: "user",
        content: `${noteMessage.trim()}\n— ${noteName.trim() || "Visitor"} (${noteContact.trim()})`,
      };
      const confirmBubble = {
        id: `a_${Date.now() + 1}`,
        role: "assistant",
        content:
          data.reply ||
          "Got your message and contact info — I'll read it later and reach back out! 🙌",
      };

      setMessages((prev) => [...prev, visitorNoteBubble, confirmBubble]);
      setNoteName("");
      setNoteContact("");
      setNoteMessage("");
      setNoteOpen(false);
    } catch (err) {
      setErrorMsg(
        err.message === "Failed to fetch"
          ? "Chat server is offline right now — could not save your note."
          : err.message
      );
    } finally {
      setNoteSaving(false);
    }
  };

  const handleStop = () => {
    controllerRef.current?.abort();
    setLoading(false);
    setChatPhase("idle");
  };

  const handleReset = () => {
    controllerRef.current?.abort();
    setLoading(false);
    setChatPhase("idle");
    const nextSessionId = createSessionId();
    try {
      window.localStorage.setItem(SESSION_KEY, nextSessionId);
      window.localStorage.removeItem(MESSAGES_KEY);
      window.localStorage.removeItem(VISITOR_NAME_KEY);
      window.localStorage.removeItem(FRIEND_KEY_STORAGE);
    } catch {
      // Ignore storage errors
    }
    setSessionId(nextSessionId);
    setMessages([INITIAL_MESSAGE]);
    setVisitorName("");
    setFriendKey(null);
    setNoteName("");
    setErrorMsg("");
    setNoteOpen(false);
  };

  const showStarterChips = messages.length === 1 && !loading && !noteOpen;
  const latestPreview =
    messages.length > 1
      ? messages[messages.length - 1]?.content
      : "Hii me Kunal 👋 text me here — English ya Hinglish, ya drop a note!";

  const presenceBadge = (
    <AnimatePresence mode="wait">
      {serverState === "online" ? (
        <Motion.span
          key="online"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.92 }}
          transition={{ duration: 0.25 }}
          className="inline-flex items-center gap-1.5 font-mono text-[10px] text-emerald-400/95"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          Online
        </Motion.span>
      ) : serverState === "waking" ? (
        <Motion.span
          key="waking"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.92 }}
          transition={{ duration: 0.25 }}
          className="inline-flex items-center gap-1.5 font-mono text-[10px] text-amber-300/90"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping" />
          Coming online
        </Motion.span>
      ) : (
        <Motion.span
          key="away"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="inline-flex items-center gap-1.5 font-mono text-[10px] text-white/45"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-white/35" />
          Last seen recently
        </Motion.span>
      )}
    </AnimatePresence>
  );

  return (
    <section
      ref={sectionRef}
      id="about"
      className="relative py-20 lg:py-28 px-4 sm:px-10 bg-[#040404] text-white border-t border-white/[0.06]"
    >
      <div className="max-w-6xl mx-auto grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left Editorial Column */}
        <div className="lg:col-span-5 space-y-6">
          <div>
            <div className="flex items-center gap-3.5">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.26em] text-white/60">
                ASK ME ANYTHING
              </span>
              <span className="w-16 h-[1px] bg-white/25" aria-hidden="true" />
            </div>
            <h2 className="mt-3 font-display text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-white">
              Got questions?{" "}
              <span className="text-white/55">Just text my phone.</span>
            </h2>
            <p className="mt-4 text-sm sm:text-base text-white/60 leading-relaxed">
              Tap the incoming message or the <span className="text-white/90 font-medium">Kunal</span> app icon on the phone screen to jump straight into chat — English or Hinglish.
            </p>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-[#0a0a0c] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full overflow-hidden border border-white/20 bg-black shrink-0">
                  <img
                    src={bnwPortrait}
                    alt="Kunal Dhangar"
                    className="w-full h-full object-cover object-top scale-125"
                  />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-sm font-semibold text-white">
                      Kunal&apos;s Phone
                    </span>
                    {presenceBadge}
                  </div>
                  <p className="font-mono text-[11px] text-white/45 mt-0.5">
                    {visitorName
                      ? `Remembering you as ${visitorName}`
                      : appOpen
                        ? "Chat open — tap ← inside to view Android screen"
                        : unreadCount > 0
                          ? "1 new message notification waiting"
                          : "Tap app icon to resume chat"}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {!appOpen ? (
                <button
                  type="button"
                  onClick={() => openChatApp(false)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-black hover:bg-neutral-200 font-mono text-[11px] uppercase tracking-wider font-semibold transition-colors cursor-pointer"
                >
                  <MessageCircle size={13} />
                  <span>Open Chat App</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setAppOpen(false)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] font-mono text-[11px] uppercase tracking-wider text-white transition-colors cursor-pointer"
                >
                  <ArrowLeft size={13} />
                  <span>Home Screen</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openChatApp(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.1] font-mono text-[11px] uppercase tracking-wider text-white/80 hover:text-white transition-colors cursor-pointer"
              >
                <MessageSquarePlus size={13} />
                <span>Leave a note</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Interactive Android Phone Chassis (Sleek 9:19 flagship ratio) */}
        <div className="lg:col-span-7 flex justify-center">
          <div className="relative w-full max-w-[298px] sm:max-w-[312px]">
            {/* Realistic Android side hardware buttons */}
            <span
              aria-hidden="true"
              className="hidden sm:block absolute -right-[2.5px] top-24 w-[2.5px] h-12 rounded-r bg-zinc-600/80"
            />
            <span
              aria-hidden="true"
              className="hidden sm:block absolute -right-[2.5px] top-40 w-[2.5px] h-8 rounded-r bg-zinc-600/80"
            />

            {/* Titanium Gunmetal Outer Bezel */}
            <div className="rounded-[40px] p-[5px] sm:p-[6px] bg-gradient-to-b from-zinc-600/50 via-zinc-900 to-zinc-800/80 shadow-[0_28px_80px_rgba(0,0,0,0.88)] border border-white/15">
              {/* Inner AMOLED Display */}
              <div className="relative rounded-[34px] bg-[#060608] border border-white/[0.08] overflow-hidden flex flex-col h-[595px] sm:h-[630px]">
                {/* Ambient Monochrome Wallpaper Glow */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(144,91,255,0.12),transparent_52%),radial-gradient(circle_at_80%_80%,rgba(255,255,255,0.04),transparent_48%)]"
                />

                {/* Persistent Android Top Status Bar + Punch-hole Camera */}
                <div className="relative z-20 px-5 pt-2.5 pb-1.5 flex items-center justify-between text-[10px] font-mono text-white/85 shrink-0 select-none">
                  <div className="flex items-center gap-1.5 min-w-[50px]">
                    <span className="font-semibold tracking-tight">{phoneClock}</span>
                    {!appOpen && unreadCount > 0 && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    )}
                  </div>

                  {/* Android Front Punch-hole Camera */}
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full bg-black ring-1 ring-white/15 shadow-inner"
                  />

                  <div className="flex items-center gap-1 text-white/75 min-w-[50px] justify-end">
                    <Signal size={10} />
                    <Wifi size={10} />
                    <BatteryCharging size={12} className="text-emerald-400/85" />
                  </div>
                </div>

                {/* Screen Viewport: Android OS Homescreen <-> Chat App */}
                <AnimatePresence mode="wait">
                  {!appOpen ? (
                    <Motion.div
                      key="android-home"
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 1.04 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className="relative z-10 flex-1 flex flex-col justify-between px-3.5 pt-1.5 pb-2.5 min-h-0"
                    >
                      {/* Top Android Notification Area + Clock Widget */}
                      <div className="space-y-3">
                        {/* Android Heads-up Push Notification */}
                        <AnimatePresence>
                          {notifVisible && (
                            <Motion.button
                              type="button"
                              onClick={() => openChatApp(false)}
                              initial={{ opacity: 0, y: -20, scale: 0.95 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: -12, scale: 0.96 }}
                              whileHover={{ scale: 1.015 }}
                              whileTap={{ scale: 0.98 }}
                              transition={{ type: "spring", stiffness: 360, damping: 26 }}
                              className="w-full text-left rounded-[18px] bg-[#141418]/95 backdrop-blur-xl border border-white/15 hover:border-white/30 p-3 shadow-[0_12px_32px_rgba(0,0,0,0.65)] transition-colors cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="w-3.5 h-3.5 rounded bg-white text-black grid place-items-center">
                                    <MessageCircle size={9} />
                                  </span>
                                  <span className="font-mono text-[9.5px] text-white/65">
                                    Kunal Chat · now
                                  </span>
                                </div>
                                <span className="font-mono text-[9px] uppercase tracking-wider text-emerald-400">
                                  Tap
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-full overflow-hidden border border-white/20 bg-black shrink-0">
                                  <img
                                    src={bnwPortrait}
                                    alt="Kunal notification"
                                    className="w-full h-full object-cover object-top scale-125"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[11.5px] font-semibold text-white">
                                    Kunal Dhangar
                                  </p>
                                  <p className="text-[11px] text-white/75 line-clamp-2 leading-snug mt-0.5">
                                    {latestPreview}
                                  </p>
                                </div>
                              </div>
                            </Motion.button>
                          )}
                        </AnimatePresence>

                        {/* Clean Android Lock/Home Clock & Presence Widget */}
                        <div className="px-2 pt-2 pb-0.5 text-center">
                          <div className="font-display text-4xl font-semibold tracking-tight text-white/95">
                            {phoneClock}
                          </div>
                          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.2em] text-white/45">
                            {formatPhoneDate()} · INDIA
                          </p>
                          <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.09]">
                            {presenceBadge}
                          </div>
                        </div>

                        {/* Android App Grid */}
                        <div className="pt-3 px-1 grid grid-cols-4 gap-2.5">
                          {/* Primary Kunal Chat App Icon with Unread Badge */}
                          <Motion.button
                            type="button"
                            onClick={() => openChatApp(false)}
                            whileHover={{ y: -3, scale: 1.06 }}
                            whileTap={{ scale: 0.94 }}
                            className="group flex flex-col items-center gap-1.5 cursor-pointer"
                          >
                            <div className="relative w-12 h-12 rounded-[15px] p-[1.5px] bg-gradient-to-br from-white via-white/70 to-[#905bff] shadow-[0_8px_24px_rgba(144,91,255,0.28)] group-hover:shadow-[0_10px_28px_rgba(255,255,255,0.22)] transition-shadow">
                              <div className="w-full h-full rounded-[13px] overflow-hidden bg-black relative">
                                <img
                                  src={bnwPortrait}
                                  alt="Open Kunal Chat"
                                  className="w-full h-full object-cover object-top scale-125"
                                />
                                <span className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-white text-black grid place-items-center shadow">
                                  <MessageCircle size={8} />
                                </span>
                              </div>
                              {unreadCount > 0 && (
                                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-emerald-400 text-black font-mono text-[9px] font-bold grid place-items-center shadow-md ring-2 ring-[#060608]">
                                  {unreadCount}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-medium text-white/90">
                              Kunal
                            </span>
                          </Motion.button>

                          {/* Leave Note App Icon */}
                          <Motion.button
                            type="button"
                            onClick={() => openChatApp(true)}
                            whileHover={{ y: -3, scale: 1.06 }}
                            whileTap={{ scale: 0.94 }}
                            className="flex flex-col items-center gap-1.5 cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded-[15px] bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] grid place-items-center text-white transition-colors">
                              <MessageSquarePlus size={19} />
                            </div>
                            <span className="text-[10px] text-white/70">Note</span>
                          </Motion.button>

                          {/* Resume PDF App Icon */}
                          <Motion.a
                            href="/Kunal_Resume_FSAI.pdf"
                            target="_blank"
                            rel="noreferrer"
                            whileHover={{ y: -3, scale: 1.06 }}
                            whileTap={{ scale: 0.94 }}
                            className="flex flex-col items-center gap-1.5"
                          >
                            <div className="w-12 h-12 rounded-[15px] bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] grid place-items-center text-white transition-colors">
                              <FileText size={19} />
                            </div>
                            <span className="text-[10px] text-white/70">Resume</span>
                          </Motion.a>

                          {/* Projects Shortcut App Icon */}
                          <Motion.a
                            href="#projects"
                            onClick={(e) => {
                              e.preventDefault();
                              document.querySelector("#projects")?.scrollIntoView({ behavior: "smooth" });
                            }}
                            whileHover={{ y: -3, scale: 1.06 }}
                            whileTap={{ scale: 0.94 }}
                            className="flex flex-col items-center gap-1.5"
                          >
                            <div className="w-12 h-12 rounded-[15px] bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] grid place-items-center text-white transition-colors">
                              <FolderGit2 size={19} />
                            </div>
                            <span className="text-[10px] text-white/70">Projects</span>
                          </Motion.a>
                        </div>
                      </div>

                      {/* Bottom Android Dock + Gesture Pill */}
                      <div className="space-y-2.5">
                        <div className="rounded-[22px] bg-white/[0.05] border border-white/[0.09] backdrop-blur-md px-3 py-2 flex items-center justify-around">
                          <a
                            href="#contact"
                            onClick={(e) => {
                              e.preventDefault();
                              document.querySelector("#contact")?.scrollIntoView({ behavior: "smooth" });
                            }}
                            aria-label="Contact section"
                            className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] grid place-items-center text-white/80 hover:text-white transition-colors"
                          >
                            <Mail size={16} />
                          </a>
                          <button
                            type="button"
                            onClick={() => openChatApp(false)}
                            aria-label="Open Kunal Chat"
                            className="relative w-10 h-10 rounded-xl bg-white text-black hover:bg-neutral-200 grid place-items-center shadow transition-colors cursor-pointer"
                          >
                            <MessageCircle size={18} />
                            {unreadCount > 0 && (
                              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#060608]" />
                            )}
                          </button>
                          <a
                            href="https://github.com/imkunal01"
                            target="_blank"
                            rel="noreferrer"
                            aria-label="GitHub profile"
                            className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] grid place-items-center text-white/80 hover:text-white transition-colors"
                          >
                            <Github size={16} />
                          </a>
                        </div>
                        <button
                          type="button"
                          onClick={() => openChatApp(false)}
                          aria-label="Open Kunal Chat"
                          className="block mx-auto w-24 h-1 rounded-full bg-white/30 hover:bg-white/60 transition-colors cursor-pointer"
                        />
                      </div>
                    </Motion.div>
                  ) : (
                    <Motion.div
                      key="android-chat-app"
                      initial={{ opacity: 0, scale: 0.93, y: 16 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94, y: 12 }}
                      transition={{ type: "spring", stiffness: 320, damping: 28 }}
                      className="relative z-10 flex-1 flex flex-col min-h-0"
                    >
                      {/* In-App Header Bar */}
                      <div className="px-3.5 py-2.5 border-b border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-2 shrink-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => setAppOpen(false)}
                            aria-label="Back to phone home screen"
                            className="w-8 h-8 rounded-full hover:bg-white/[0.08] grid place-items-center text-white/75 hover:text-white transition-colors shrink-0 cursor-pointer"
                          >
                            <ArrowLeft size={16} />
                          </button>

                          <div className="w-8 h-8 rounded-full overflow-hidden border border-white/20 bg-black shrink-0">
                            <img
                              src={bnwPortrait}
                              alt="Kunal Dhangar"
                              className="w-full h-full object-cover object-top scale-125"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-display text-xs sm:text-sm font-semibold text-white truncate">
                                Kunal
                              </span>
                              {presenceBadge}
                            </div>
                            <p className="font-mono text-[9.5px] text-white/45 truncate">
                              {chatPhase === "typing"
                                ? "typing..."
                                : chatPhase === "waking"
                                  ? WAKE_LABELS[wakeStep]
                                  : serverState === "waking"
                                    ? "grabbing phone..."
                                    : "English · Hinglish"}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setNoteOpen((v) => !v)}
                            title={noteOpen ? "Back to chat" : "Leave a note"}
                            aria-label={noteOpen ? "Back to chat" : "Leave a note"}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border font-mono text-[9.5px] uppercase tracking-wider transition-colors cursor-pointer ${
                              noteOpen
                                ? "bg-white text-black border-white"
                                : "bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.1] text-white/75 hover:text-white"
                            }`}
                          >
                            {noteOpen ? <X size={11} /> : <MessageSquarePlus size={11} />}
                            <span>{noteOpen ? "Chat" : "Note"}</span>
                          </button>

                          {messages.length > 1 && (
                            <button
                              type="button"
                              onClick={handleReset}
                              title="Reset conversation"
                              aria-label="Reset conversation"
                              className="w-7 h-7 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] grid place-items-center text-white/65 hover:text-white transition-colors cursor-pointer"
                            >
                              <RotateCcw size={11} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Messages Stream */}
                      <div
                        ref={scrollContainerRef}
                        className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3.5 space-y-3 custom-scrollbar"
                      >
                        {messages.map((msg) => {
                          const isUser = msg.role === "user";

                          return (
                            <Motion.div
                              key={msg.id}
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.22 }}
                              className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                            >
                              <div
                                className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                                  isUser
                                    ? "bg-white text-[#050505] font-medium rounded-br-sm"
                                    : "bg-white/[0.06] border border-white/[0.08] text-white/90 rounded-bl-sm"
                                }`}
                              >
                                <p className="whitespace-pre-wrap">{msg.content}</p>
                                {(msg.time || (isUser && msg.status)) && (
                                  <div
                                    className={`mt-1 flex items-center gap-1 font-mono text-[9.5px] ${
                                      isUser ? "justify-end text-black/45" : "justify-start text-white/35"
                                    }`}
                                  >
                                    {msg.time && <span>{msg.time}</span>}
                                    {isUser &&
                                      (msg.status === "seen" ? (
                                        <CheckCheck size={11} className="text-sky-600" aria-label="Seen" />
                                      ) : msg.status === "delivered" ? (
                                        <CheckCheck size={11} className="text-black/45" aria-label="Delivered" />
                                      ) : (
                                        <Check size={11} className="text-black/40" aria-label="Sent" />
                                      ))}
                                  </div>
                                )}
                              </div>

                              {!isUser && Array.isArray(msg.links) && msg.links.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {msg.links.map((link) => {
                                    if (link.action === "open_note") {
                                      return (
                                        <button
                                          key={link.label}
                                          type="button"
                                          onClick={() => setNoteOpen(true)}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[10px] text-white/80 hover:text-white transition-colors cursor-pointer"
                                        >
                                          <MessageSquarePlus size={10} />
                                          <span>{link.label}</span>
                                        </button>
                                      );
                                    }
                                    if (!link.external && link.url?.startsWith("#")) {
                                      return (
                                        <a
                                          key={link.label}
                                          href={link.url}
                                          onClick={(e) => {
                                            e.preventDefault();
                                            document.querySelector(link.url)?.scrollIntoView({ behavior: "smooth" });
                                          }}
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[10px] text-white/80 hover:text-white transition-colors"
                                        >
                                          <span>{link.label}</span>
                                          <ArrowUpRight size={10} />
                                        </a>
                                      );
                                    }
                                    return (
                                      <a
                                        key={link.label}
                                        href={link.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[10px] text-white/80 hover:text-white transition-colors"
                                      >
                                        <span>{link.label}</span>
                                        <ArrowUpRight size={10} />
                                      </a>
                                    );
                                  })}
                                </div>
                              )}
                            </Motion.div>
                          );
                        })}

                        {/* Minimal starter prompts shown only before conversation begins */}
                        {showStarterChips && (
                          <div className="pt-1 flex flex-wrap gap-1.5">
                            {STARTER_CHIPS.map((chip) => (
                              <button
                                type="button"
                                key={chip.label}
                                onClick={() => {
                                  if (chip.openNote) {
                                    setNoteOpen(true);
                                  } else {
                                    sendMessage(chip.query);
                                  }
                                }}
                                className="px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.11] border border-white/[0.1] hover:border-white/30 text-[11px] text-white/75 hover:text-white transition-all cursor-pointer"
                              >
                                {chip.label}
                              </button>
                            ))}
                          </div>
                        )}

                        {loading && (chatPhase === "waking" || chatPhase === "typing") && (
                          <Motion.div
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.2 }}
                            className="flex items-start"
                          >
                            <div className="rounded-2xl rounded-bl-sm bg-white/[0.06] border border-white/[0.08] px-3.5 py-2.5 text-white/85">
                              <LatticeLoader
                                status={loaderStatus}
                                label={chatPhase === "waking" ? WAKE_LABELS[wakeStep] : "typing..."}
                                doneLabel="sent"
                                errorLabel="stopped"
                                pattern={chatPhase === "waking" ? "ripple" : "orbit"}
                                grid={3}
                                shape="round"
                                color={chatPhase === "waking" ? "#fcd34d" : "#fafafa"}
                                doneColor="#22c55e"
                                errorColor="#ef4444"
                                cellSize={5}
                                gap={2}
                                fontSize={12}
                                step={90}
                                idleOpacity={0.18}
                                glow={false}
                                showTimer={false}
                              />
                            </div>
                          </Motion.div>
                        )}

                        {/* Inline "Leave a message with contact info" form */}
                        <AnimatePresence>
                          {noteOpen && (
                            <Motion.form
                              initial={{ opacity: 0, y: 12 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: 8 }}
                              transition={{ duration: 0.22 }}
                              onSubmit={handleSaveNote}
                              className="rounded-2xl border border-white/[0.12] bg-white/[0.04] p-3.5 space-y-2.5"
                            >
                              <p className="text-xs font-medium text-white/90">
                                Write your message with your contact info — I&apos;ll read it later.
                              </p>

                              <input
                                type="text"
                                value={noteName}
                                onChange={(e) => setNoteName(e.target.value)}
                                placeholder="Your name (optional)"
                                maxLength={100}
                                className="w-full rounded-xl bg-black/40 border border-white/[0.1] focus:border-white/35 px-3 py-2 text-xs text-white placeholder:text-white/35 outline-none transition-colors"
                              />
                              <input
                                type="text"
                                value={noteContact}
                                onChange={(e) => setNoteContact(e.target.value)}
                                placeholder="Email, phone, or LinkedIn/IG *"
                                required
                                maxLength={160}
                                className="w-full rounded-xl bg-black/40 border border-white/[0.1] focus:border-white/35 px-3 py-2 text-xs text-white placeholder:text-white/35 outline-none transition-colors"
                              />
                              <textarea
                                rows={3}
                                value={noteMessage}
                                onChange={(e) => setNoteMessage(e.target.value)}
                                placeholder="Write your message for me here..."
                                required
                                maxLength={1500}
                                className="w-full rounded-xl bg-black/40 border border-white/[0.1] focus:border-white/35 px-3 py-2 text-xs text-white placeholder:text-white/35 outline-none resize-none transition-colors"
                              />

                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setNoteOpen(false)}
                                  className="px-3 py-1.5 rounded-full text-xs text-white/60 hover:text-white transition-colors cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={noteSaving || !noteContact.trim() || !noteMessage.trim()}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-black hover:bg-neutral-200 disabled:bg-white/20 disabled:text-white/40 text-xs font-semibold transition-all cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <Send size={11} />
                                  <span>{noteSaving ? "Saving..." : "Send"}</span>
                                </button>
                              </div>
                            </Motion.form>
                          )}
                        </AnimatePresence>

                        {errorMsg && (
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 font-mono text-[11px] text-amber-200/90">
                            {errorMsg}
                          </div>
                        )}
                      </div>

                      {/* Bottom PromptBar Composer + Android Gesture Handle */}
                      <div className="px-2 pt-1.5 pb-1 border-t border-white/[0.06] bg-white/[0.015] shrink-0">
                        <div className="flex justify-center">
                          <PromptBar
                            placeholder="Message Kunal..."
                            sources={[]}
                            commands={[]}
                            models={[]}
                            efforts={[]}
                            busy={loading}
                            onSend={sendMessage}
                            onStop={handleStop}
                            onDictate={hasSpeech ? dictateOnce : undefined}
                            background="#141417"
                            color="#fafafa"
                            menuBackground="#16161a"
                            sparkColor="#905bff"
                            sparkBoost={1}
                            width={296}
                            radius={16}
                            maxRows={4}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setAppOpen(false)}
                          aria-label="Go to phone home screen"
                          title="Back to phone home screen"
                          className="block mx-auto mt-1.5 mb-0.5 w-20 h-1 rounded-full bg-white/25 hover:bg-white/55 transition-colors cursor-pointer"
                        />
                      </div>
                    </Motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default About;
