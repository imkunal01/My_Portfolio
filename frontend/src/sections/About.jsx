import { useState, useRef, useEffect, useCallback } from "react";
import { motion as Motion, AnimatePresence } from "framer-motion";
import { ArrowUpRight, Check, CheckCheck, MessageSquarePlus, RotateCcw, Send, X } from "lucide-react";
import PromptBar from "../components/PromptBar";
import LatticeLoader from "../components/LatticeLoader";
import bnwPortrait from "../assets/BNW.png";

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
  const [visitorName, setVisitorName] = useState(() => loadSavedString(VISITOR_NAME_KEY));
  const [friendKey, setFriendKey] = useState(() => loadSavedString(FRIEND_KEY_STORAGE) || null);
  const [noteName, setNoteName] = useState(() => loadSavedString(VISITOR_NAME_KEY));
  const [noteContact, setNoteContact] = useState("");
  const [noteMessage, setNoteMessage] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [sessionId, setSessionId] = useState(getOrCreateSessionId);
  const scrollContainerRef = useRef(null);
  const controllerRef = useRef(null);
  const serverStateRef = useRef("waking");
  const loadingRef = useRef(false);

  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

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

  // Special friend gag for Raj / Raj Gupta: every 10s drop signature line
  useEffect(() => {
    if (friendKey !== "raj") return undefined;
    const id = setInterval(() => {
      if (document.visibilityState === "hidden" || loadingRef.current) return;
      setMessages((prev) => [
        ...prev,
        {
          id: `a_raj_${Date.now()}`,
          role: "assistant",
          content: "teri beheene ki ... buryaaa.....",
          time: formatMsgTime(),
        },
      ]);
    }, 10000);
    return () => clearInterval(id);
  }, [friendKey]);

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

  return (
    <section
      id="about"
      className="relative py-20 lg:py-28 px-6 sm:px-10 bg-[#040404] text-white border-t border-white/[0.06]"
    >
      <div className="max-w-4xl mx-auto">
        {/* Minimal Editorial Header */}
        <div className="mb-8 sm:mb-10">
          <div className="flex items-center gap-3.5">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.26em] text-white/60">
              ASK ME ANYTHING
            </span>
            <span className="w-16 h-[1px] bg-white/25" aria-hidden="true" />
          </div>
          <h2 className="mt-3 font-display text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-white">
            Got questions?{" "}
            <span className="text-white/55">Just text me directly.</span>
          </h2>
        </div>

        {/* Chat Container (overflow-visible so PromptBar popups never clip) */}
        <div className="rounded-2xl border border-white/[0.1] bg-[#0a0a0c] shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
          {/* Header Bar */}
          <div className="px-5 py-3.5 rounded-t-2xl border-b border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full overflow-hidden border border-white/20 bg-black shrink-0">
                <img
                  src={bnwPortrait}
                  alt="Kunal Dhangar"
                  className="w-full h-full object-cover object-top scale-125"
                />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-sm font-semibold text-white">
                    Kunal Dhangar
                  </span>
                  <AnimatePresence mode="wait">
                    {serverState === "online" ? (
                      <Motion.span
                        key="online"
                        initial={{ opacity: 0, scale: 0.92 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.92 }}
                        transition={{ duration: 0.25 }}
                        className="inline-flex items-center gap-1.5 font-mono text-[10px] text-emerald-400/90"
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
                        className="inline-flex items-center gap-1.5 font-mono text-[10px] text-amber-300/85"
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
                </div>
                <p className="font-mono text-[10.5px] text-white/45 mt-0.5">
                  {chatPhase === "typing"
                    ? "typing..."
                    : chatPhase === "waking"
                      ? WAKE_LABELS[wakeStep]
                      : serverState === "waking"
                        ? "grabbing my phone... say hi anytime"
                        : "Ask anything about me — English or Hinglish"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setNoteOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-mono text-[10px] uppercase tracking-wider transition-colors cursor-pointer ${
                  noteOpen
                    ? "bg-white text-black border-white"
                    : "bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.1] text-white/75 hover:text-white"
                }`}
              >
                {noteOpen ? <X size={11} /> : <MessageSquarePlus size={11} />}
                <span>{noteOpen ? "Back to chat" : "Leave a note"}</span>
              </button>

              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] font-mono text-[10px] uppercase tracking-wider text-white/65 hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw size={11} />
                  <span className="hidden sm:inline">Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Messages Stream */}
          <div
            ref={scrollContainerRef}
            className="h-[360px] sm:h-[410px] overflow-y-auto p-5 sm:p-6 space-y-4 custom-scrollbar"
          >
            {messages.map((msg) => {
              const isUser = msg.role === "user";

              return (
                <Motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25 }}
                  className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? "bg-white text-[#050505] font-medium rounded-br-sm"
                        : "bg-white/[0.05] border border-white/[0.08] text-white/90 rounded-bl-sm"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                    {(msg.time || (isUser && msg.status)) && (
                      <div
                        className={`mt-1.5 flex items-center gap-1 font-mono text-[10px] ${
                          isUser ? "justify-end text-black/45" : "justify-start text-white/35"
                        }`}
                      >
                        {msg.time && <span>{msg.time}</span>}
                        {isUser &&
                          (msg.status === "seen" ? (
                            <CheckCheck size={12} className="text-sky-600" aria-label="Seen" />
                          ) : msg.status === "delivered" ? (
                            <CheckCheck size={12} className="text-black/45" aria-label="Delivered" />
                          ) : (
                            <Check size={12} className="text-black/40" aria-label="Sent" />
                          ))}
                      </div>
                    )}
                  </div>

                  {!isUser && Array.isArray(msg.links) && msg.links.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {msg.links.map((link) => {
                        if (link.action === "open_note") {
                          return (
                            <button
                              key={link.label}
                              type="button"
                              onClick={() => setNoteOpen(true)}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[11px] text-white/80 hover:text-white transition-colors cursor-pointer"
                            >
                              <MessageSquarePlus size={11} />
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
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[11px] text-white/80 hover:text-white transition-colors"
                            >
                              <span>{link.label}</span>
                              <ArrowUpRight size={11} />
                            </a>
                          );
                        }
                        return (
                          <a
                            key={link.label}
                            href={link.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-mono text-[11px] text-white/80 hover:text-white transition-colors"
                          >
                            <span>{link.label}</span>
                            <ArrowUpRight size={11} />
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
              <div className="pt-1 flex flex-wrap gap-2">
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
                    className="px-3.5 py-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.11] border border-white/[0.1] hover:border-white/30 text-xs text-white/75 hover:text-white transition-all cursor-pointer"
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
                <div className="rounded-2xl rounded-bl-sm bg-white/[0.05] border border-white/[0.08] px-4 py-3 text-white/85">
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
                    fontSize={13}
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
                  className="rounded-2xl border border-white/[0.12] bg-white/[0.03] p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs sm:text-sm font-medium text-white/90">
                      Write your message here with your contact info — I&apos;ll read it later.
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={noteName}
                      onChange={(e) => setNoteName(e.target.value)}
                      placeholder="Your name (optional)"
                      maxLength={100}
                      className="w-full rounded-xl bg-black/40 border border-white/[0.1] focus:border-white/35 px-3.5 py-2 text-xs sm:text-sm text-white placeholder:text-white/35 outline-none transition-colors"
                    />
                    <input
                      type="text"
                      value={noteContact}
                      onChange={(e) => setNoteContact(e.target.value)}
                      placeholder="Email, phone, or LinkedIn/IG *"
                      required
                      maxLength={160}
                      className="w-full rounded-xl bg-black/40 border border-white/[0.1] focus:border-white/35 px-3.5 py-2 text-xs sm:text-sm text-white placeholder:text-white/35 outline-none transition-colors"
                    />
                  </div>

                  <textarea
                    rows={3}
                    value={noteMessage}
                    onChange={(e) => setNoteMessage(e.target.value)}
                    placeholder="Write your message for me here..."
                    required
                    maxLength={1500}
                    className="w-full rounded-xl bg-black/40 border border-white/[0.1] focus:border-white/35 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-white/35 outline-none resize-none transition-colors"
                  />

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setNoteOpen(false)}
                      className="px-4 py-2 rounded-full text-xs text-white/60 hover:text-white transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={noteSaving || !noteContact.trim() || !noteMessage.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-black hover:bg-neutral-200 disabled:bg-white/20 disabled:text-white/40 text-xs font-semibold transition-all cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Send size={12} />
                      <span>{noteSaving ? "Saving..." : "Send message"}</span>
                    </button>
                  </div>
                </Motion.form>
              )}
            </AnimatePresence>

            {errorMsg && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 font-mono text-xs text-amber-200/90">
                {errorMsg}
              </div>
            )}
          </div>

          {/* React Bits PromptBar Composer (Clean, no model/suggestion chrome) */}
          <div className="px-3 sm:px-5 pb-4 pt-2 border-t border-white/[0.06] bg-white/[0.015] rounded-b-2xl flex justify-center">
            <PromptBar
              placeholder="Ask me anything about me (English or Hinglish)..."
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
              width={860}
              radius={20}
              maxRows={5}
            />
          </div>
        </div>
      </div>
    </section>
  );
};

export default About;
