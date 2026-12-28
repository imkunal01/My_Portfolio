import { useState, useRef, useEffect, useCallback } from "react";
import { motion as Motion, AnimatePresence, useInView } from "framer-motion";
import {
  ArrowLeft,
  ArrowUpRight,
  BatteryCharging,
  Bell,
  Check,
  CheckCheck,
  ChevronDown,
  FileText,
  FolderGit2,
  Github,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  RotateCcw,
  Send,
  Signal,
  Smartphone,
  Volume2,
  VolumeX,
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

const ENV_RAG_URL = (import.meta.env.VITE_RAG_URL || "").trim().replace(/\/+$/, "");
const IS_LOCAL_ORIGIN =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
const RAG_URL = ENV_RAG_URL || (IS_LOCAL_ORIGIN ? "http://localhost:8000" : "");

const runWithAudioCtx = (audioCtxRef, playFn, allowResumeWait = false) => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === "running") {
      playFn(ctx);
      return true;
    }
    if (ctx.state === "suspended") {
      const p = ctx.resume();
      if (allowResumeWait) {
        p.then(() => {
          if (ctx.state === "running") playFn(ctx);
        }).catch(() => { });
        return true;
      }
      p.catch(() => { });
    }
    return false;
  } catch {
    return false;
  }
};

const scheduleTone = (ctx, { start, dur, peak, freqStart, freqEnd }) => {
  const now = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd && freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(freqEnd, now + Math.min(0.04, dur * 0.5));
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peak, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.02);
};

// Android OS push notification two-tone bell chime
const playAndroidNotificationChime = (audioCtxRef) =>
  runWithAudioCtx(audioCtxRef, (ctx) => {
    scheduleTone(ctx, { start: 0, dur: 0.14, peak: 0.055, freqStart: 1174.66 });
    scheduleTone(ctx, { start: 0.095, dur: 0.24, peak: 0.065, freqStart: 1760.0 });
  });

// WhatsApp-style incoming in-chat message tune (crisp double liquid pop)
const playChatMessageTune = (audioCtxRef, allowResumeWait = true) =>
  runWithAudioCtx(
    audioCtxRef,
    (ctx) => {
      scheduleTone(ctx, { start: 0, dur: 0.095, peak: 0.06, freqStart: 659.25, freqEnd: 783.99 });
      scheduleTone(ctx, { start: 0.085, dur: 0.17, peak: 0.075, freqStart: 987.77, freqEnd: 1174.66 });
    },
    allowResumeWait
  );

// Subtle WhatsApp-style outgoing send pop
const playChatSendPop = (audioCtxRef) =>
  runWithAudioCtx(
    audioCtxRef,
    (ctx) => {
      scheduleTone(ctx, { start: 0, dur: 0.065, peak: 0.032, freqStart: 420, freqEnd: 540 });
    },
    true
  );

const REMINDER_LINES = [
  "Ayy online ho? Check my phone & say hi , wanna talk?",
  "Psst... check my phone, ek msg bheja hai..",
  "I'm online right now check my phone & ask me anything 😄",
  "Still scrolling? Phone's open if you wanna talk about my work",
  "Got a question or just wanna say hi? Check the phone & text me",
];

const pickCheckInLine = (visitorName, previousLine) => {
  const pool = [...REMINDER_LINES];
  if (visitorName && visitorName.trim()) {
    const clean = visitorName.trim().split(/\s+/)[0];
    pool.unshift(
      `Holla ${clean}, check my phone wanna talk or catch up?`,
      `Ayy ${clean}, still browsing? Text me on my phone if you wanna chat 😄`
    );
  }
  const choices = pool.filter((line) => line !== previousLine);
  return choices[Math.floor(Math.random() * choices.length)] || REMINDER_LINES[0];
};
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
  { label: "Ask me anything about me", query: "Tell me about yourself and what you're into" },
  { label: "Write a message for Kunal", openNote: true },
];

const INITIAL_MESSAGE = {
  id: "intro",
  role: "assistant",
  content:
    "Hii, Kunal here."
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
  const [shadeOpen, setShadeOpen] = useState(false);
  const [notifVisible, setNotifVisible] = useState(false);
  const [notifBuzz, setNotifBuzz] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [unreadCount, setUnreadCount] = useState(1);
  const [floatingPing, setFloatingPing] = useState("");
  const [reminderPreview, setReminderPreview] = useState("");
  const [remindersDismissed, setRemindersDismissed] = useState(false);
  const [phoneClock, setPhoneClock] = useState(formatPhoneClock);
  const [visitorName, setVisitorName] = useState(() => loadSavedString(VISITOR_NAME_KEY));
  const [friendKey, setFriendKey] = useState(() => loadSavedString(FRIEND_KEY_STORAGE) || null);
  const [noteName, setNoteName] = useState(() => loadSavedString(VISITOR_NAME_KEY));
  const [noteContact, setNoteContact] = useState("");
  const [noteMessage, setNoteMessage] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [sessionId, setSessionId] = useState(getOrCreateSessionId);
  const sectionRef = useRef(null);
  const screenRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const controllerRef = useRef(null);
  const serverStateRef = useRef("waking");
  const audioCtxRef = useRef(null);
  const pendingChimeRef = useRef(false);
  const soundMutedRef = useRef(false);
  const appOpenRef = useRef(false);
  const notifVisibleRef = useRef(false);
  const shadeOpenRef = useRef(false);
  const visitorNameRef = useRef("");
  const isPhoneCurrentlyVisibleRef = useRef(false);
  const scrollNotifFiredRef = useRef(false);
  const reminderCountRef = useRef(0);
  const lastReminderRef = useRef("");
  const swipeStartRef = useRef(null);
  const isPhoneInView = useInView(sectionRef, { once: true, amount: 0.25 });
  const isPhoneCurrentlyVisible = useInView(sectionRef, { amount: 0.25 });

  useEffect(() => {
    soundMutedRef.current = soundMuted;
  }, [soundMuted]);

  useEffect(() => {
    appOpenRef.current = appOpen;
  }, [appOpen]);

  useEffect(() => {
    notifVisibleRef.current = notifVisible;
  }, [notifVisible]);

  useEffect(() => {
    shadeOpenRef.current = shadeOpen;
  }, [shadeOpen]);

  useEffect(() => {
    visitorNameRef.current = visitorName;
  }, [visitorName]);

  useEffect(() => {
    isPhoneCurrentlyVisibleRef.current = isPhoneCurrentlyVisible;
    if (isPhoneCurrentlyVisible && floatingPing) {
      setFloatingPing("");
    }
  }, [isPhoneCurrentlyVisible, floatingPing]);

  // Silently unlock Web Audio on first user interaction anywhere on the page
  useEffect(() => {
    const unlock = () => {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === "suspended") {
          audioCtxRef.current.resume().then(() => {
            if (pendingChimeRef.current && !soundMutedRef.current) {
              pendingChimeRef.current = false;
              playAndroidNotificationChime(audioCtxRef);
            }
          }).catch(() => { });
        } else if (pendingChimeRef.current && !soundMutedRef.current) {
          pendingChimeRef.current = false;
          playAndroidNotificationChime(audioCtxRef);
        }
      } catch {
        // Ignore audio unlock restrictions
      }
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setPhoneClock(formatPhoneClock()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isPhoneInView || scrollNotifFiredRef.current || appOpen) return undefined;
    let buzzStopTimer = null;
    const timer = setTimeout(() => {
      scrollNotifFiredRef.current = true;
      setNotifVisible(true);
      setNotifBuzz(true);
      buzzStopTimer = setTimeout(() => setNotifBuzz(false), 680);
      if (!soundMutedRef.current) {
        const played = playAndroidNotificationChime(audioCtxRef);
        if (!played) pendingChimeRef.current = true;
      }
    }, 360);
    return () => {
      clearTimeout(timer);
      if (buzzStopTimer) clearTimeout(buzzStopTimer);
    };
  }, [isPhoneInView, appOpen]);

  // Slide heads-up toast up and dismiss after ~4.5s into the notification panel
  useEffect(() => {
    if (!notifVisible || shadeOpen) return undefined;
    const hideTimer = setTimeout(() => {
      setNotifVisible(false);
    }, 4500);
    return () => clearTimeout(hideTimer);
  }, [notifVisible, shadeOpen]);

  // At random intervals, gently check in on the online visitor reminding them to check the phone & talk
  useEffect(() => {
    if (appOpen || loading || remindersDismissed || messages.length > 1) {
      return undefined;
    }

    let canceled = false;
    let nextTimer = null;
    let autoHideTimer = null;
    let buzzStopTimer = null;

    const scheduleNext = () => {
      if (canceled || reminderCountRef.current >= 4) return;
      const isFirst = reminderCountRef.current === 0;
      const delay = isFirst
        ? 14000 + Math.random() * 10000 // 14-24s on first check-in
        : 26000 + Math.random() * 22000; // 26-48s for follow-ups

      nextTimer = setTimeout(() => {
        if (canceled) return;
        if (document.hidden || notifVisibleRef.current || shadeOpenRef.current || appOpenRef.current) {
          scheduleNext();
          return;
        }

        reminderCountRef.current += 1;
        const nextLine = pickCheckInLine(visitorNameRef.current, lastReminderRef.current);
        lastReminderRef.current = nextLine;
        setReminderPreview(nextLine);
        setUnreadCount((c) => Math.max(1, c));

        if (isPhoneCurrentlyVisibleRef.current) {
          // Visitor is already viewing the phone section -> buzz & push directly on phone screen
          setNotifVisible(true);
          setNotifBuzz(true);
          buzzStopTimer = setTimeout(() => setNotifBuzz(false), 680);
          if (!soundMutedRef.current && audioCtxRef.current?.state === "running") {
            playAndroidNotificationChime(audioCtxRef);
          }
        } else {
          // Visitor is elsewhere on the page -> show floating Kunal's Phone check-in toast
          setFloatingPing(nextLine);
          if (autoHideTimer) clearTimeout(autoHideTimer);
          autoHideTimer = setTimeout(() => setFloatingPing(""), 7500);
          if (!soundMutedRef.current && audioCtxRef.current?.state === "running") {
            playChatMessageTune(audioCtxRef, false);
          }
        }

        scheduleNext();
      }, delay);
    };

    scheduleNext();

    return () => {
      canceled = true;
      if (nextTimer) clearTimeout(nextTimer);
      if (autoHideTimer) clearTimeout(autoHideTimer);
      if (buzzStopTimer) clearTimeout(buzzStopTimer);
    };
  }, [appOpen, loading, remindersDismissed, messages.length]);

  const openChatApp = useCallback((withNote = false) => {
    scrollNotifFiredRef.current = true;
    setAppOpen(true);
    setShadeOpen(false);
    setNotifVisible(false);
    setFloatingPing("");
    setUnreadCount(0);
    pendingChimeRef.current = false;
    if (withNote) setNoteOpen(true);
  }, []);

  const jumpToPhoneAndChat = useCallback(() => {
    openChatApp(false);
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [openChatApp]);

  const handleScreenPointerDown = (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("input, textarea")) return;
    const rect = screenRef.current?.getBoundingClientRect();
    const relY = rect ? e.clientY - rect.top : 0;
    swipeStartRef.current = {
      y: e.clientY,
      x: e.clientX,
      inTopZone: relY <= 86,
      startedInsideChatScroll: Boolean(e.target.closest(".custom-scrollbar")),
    };
  };

  const handleScreenPointerMove = (e) => {
    const start = swipeStartRef.current;
    if (!start) return;
    const dy = e.clientY - start.y;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) > Math.abs(dy)) return;

    if (!shadeOpen && dy > 26) {
      if (start.inTopZone || (!appOpen && !start.startedInsideChatScroll)) {
        swipeStartRef.current = null;
        setNotifVisible(false);
        setShadeOpen(true);
      }
    } else if (shadeOpen && dy < -26) {
      swipeStartRef.current = null;
      setShadeOpen(false);
    }
  };

  const clearSwipeTrack = () => {
    swipeStartRef.current = null;
  };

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

  // Silently wake the Render RAG service as soon as the page loads (only when configured)
  useEffect(() => {
    if (!RAG_URL) {
      setServerState("offline");
      return undefined;
    }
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
          await waitWithSignal(4500, ac.signal).catch(() => { });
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
    if (!RAG_URL || messages.length > 1 || serverState === "offline") return undefined;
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
      .catch(() => { });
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
    if (!RAG_URL) {
      setErrorMsg("Chat service URL (VITE_RAG_URL) is not configured yet.");
      return;
    }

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
    if (!soundMutedRef.current) {
      playChatSendPop(audioCtxRef);
    }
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

        if (appOpenRef.current) {
          if (!soundMutedRef.current) {
            playChatMessageTune(audioCtxRef);
          }
        } else {
          setUnreadCount((c) => c + 1);
          setNotifVisible(true);
          if (!soundMutedRef.current) {
            playAndroidNotificationChime(audioCtxRef);
          }
        }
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
    if (!RAG_URL) {
      setErrorMsg("Chat service URL (VITE_RAG_URL) is not configured yet.");
      return;
    }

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
      if (!soundMutedRef.current) {
        playChatMessageTune(audioCtxRef);
      }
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
    reminderCountRef.current = 0;
    setRemindersDismissed(false);
    setReminderPreview("");
  };

  const showStarterChips = messages.length === 1 && !loading && !noteOpen;
  const latestPreview =
    messages.length > 1
      ? messages[messages.length - 1]?.content
      : reminderPreview || "Hello, Kunal Here!";

  const presenceBadge = (
    <AnimatePresence mode="wait">
      {serverState === "online" ? (
        <Motion.span
          key="online"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.92 }}
          transition={{ duration: 0.25 }}
          className="inline-flex items-center gap-1.5 font-sans text-[11px] font-medium text-emerald-400/95"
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
          className="inline-flex items-center gap-1.5 font-sans text-[11px] font-medium text-amber-300/90"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping" />
          Coming online
        </Motion.span>
      ) : (
        <Motion.span
          key="away"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="inline-flex items-center gap-1.5 font-sans text-[11px] text-white/50"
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
            <div className="flex items-center gap-3">
              <span className="font-sans text-[13px] font-medium text-white/60">
                Ask me anything
              </span>
              <span className="w-12 h-[1px] bg-white/20" aria-hidden="true" />
            </div>
            <h2 className="mt-3 font-display text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-white">
              Got questions?{" "}
              <span className="text-white/55">Just text my phone.</span>
            </h2>
            <p className="mt-4 text-sm sm:text-[15px] text-white/65 leading-relaxed">
              Tap the incoming message or the <span className="text-white/95 font-medium">Kunal</span> app icon on the phone screen to jump straight into chat, English or Hinglish.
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
                    <span className="font-display text-[15px] font-semibold text-white">
                      Kunal&apos;s Phone
                    </span>
                    {presenceBadge}
                  </div>
                  <p className="font-sans text-xs text-white/50 mt-0.5">
                    {visitorName
                      ? `Remembering you as ${visitorName}`
                      : appOpen
                        ? "Chat open, tap back inside to view home screen"
                        : unreadCount > 0
                          ? notifVisible
                            ? "New message received · tap banner to open"
                            : "1 unread message · pull down top bar"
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
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-black hover:bg-neutral-200 font-sans text-xs font-semibold transition-colors cursor-pointer"
                >
                  <MessageCircle size={13} />
                  <span>Open Chat App</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setAppOpen(false)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] font-sans text-xs font-medium text-white transition-colors cursor-pointer"
                >
                  <ArrowLeft size={13} />
                  <span>Home Screen</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openChatApp(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.1] font-sans text-xs font-medium text-white/85 hover:text-white transition-colors cursor-pointer"
              >
                <MessageSquarePlus size={13} />
                <span>Leave a note</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !soundMuted;
                  setSoundMuted(next);
                  if (!next) playAndroidNotificationChime(audioCtxRef);
                }}
                aria-label={soundMuted ? "Unmute notification sound" : "Mute notification sound"}
                title={soundMuted ? "Unmute chime" : "Notification sound on (tap to test/mute)"}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.1] text-white/70 hover:text-white transition-colors cursor-pointer"
              >
                {soundMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
            </div>
          </div>
        </div>

        {/* Right Interactive Android Phone Chassis (Proportional, tall slim 9:19.5 flagship) */}
        <div className="lg:col-span-7 flex justify-center">
          <Motion.div
            animate={
              notifBuzz
                ? {
                  x: [0, -3, 3, -2, 2, -1, 0],
                  rotate: [0, -0.6, 0.6, -0.35, 0.35, 0],
                }
                : { x: 0, rotate: 0 }
            }
            transition={{ duration: 0.55, ease: "easeInOut" }}
            className="relative w-full max-w-[328px] sm:max-w-[348px]"
          >
            {/* Realistic Android side hardware buttons */}
            <span
              aria-hidden="true"
              className="hidden sm:block absolute -right-[2.5px] top-28 w-[2.5px] h-14 rounded-r bg-zinc-600/80"
            />
            <span
              aria-hidden="true"
              className="hidden sm:block absolute -right-[2.5px] top-46 w-[2.5px] h-9 rounded-r bg-zinc-600/80"
            />

            {/* Titanium Gunmetal Outer Bezel */}
            <div className="rounded-[42px] p-[6px] sm:p-[7px] bg-gradient-to-b from-zinc-600/50 via-zinc-900 to-zinc-800/80 shadow-[0_32px_90px_rgba(0,0,0,0.9)] border border-white/15">
              {/* Inner AMOLED Display */}
              <div
                ref={screenRef}
                onPointerDown={handleScreenPointerDown}
                onPointerMove={handleScreenPointerMove}
                onPointerUp={clearSwipeTrack}
                onPointerCancel={clearSwipeTrack}
                className="relative rounded-[35px] bg-[#060608] border border-white/[0.08] overflow-hidden flex flex-col h-[650px] sm:h-[700px]"
              >
                {/* Ambient Monochrome Wallpaper Glow */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(144,91,255,0.12),transparent_52%),radial-gradient(circle_at_80%_80%,rgba(255,255,255,0.04),transparent_48%)]"
                />

                {/* Persistent Android Top Status Bar + Punch-hole Camera (Tap or pull down for notifications) */}
                <button
                  type="button"
                  onClick={() => {
                    setNotifVisible(false);
                    setShadeOpen((v) => !v);
                  }}
                  aria-expanded={shadeOpen}
                  aria-label={shadeOpen ? "Close notification panel" : "Pull down notification panel"}
                  title={shadeOpen ? "Close notification panel" : "Tap or swipe down for notification panel"}
                  className="relative z-40 w-full px-5 pt-2.5 pb-1.5 flex items-center justify-between text-[11px] font-sans tabular-nums text-white/85 shrink-0 select-none touch-none hover:bg-white/[0.04] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 min-w-[68px]">
                    <span className="font-semibold tracking-tight">{phoneClock}</span>
                    {unreadCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full bg-white/15 text-[9.5px] font-medium text-white">
                        <MessageCircle size={9} className="text-emerald-400" />
                        <span>{unreadCount}</span>
                      </span>
                    )}
                  </div>

                  {/* Android Front Punch-hole Camera */}
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full bg-black ring-1 ring-white/15 shadow-inner"
                  />

                  <div className="flex items-center gap-1 text-white/75 min-w-[68px] justify-end">
                    <Signal size={10} />
                    <Wifi size={10} />
                    <BatteryCharging size={12} className="text-emerald-400/85" />
                  </div>
                </button>

                {/* Floating Android Heads-up Toast (Slides down on scroll, auto-dismisses UP after ~4.5s) */}
                <AnimatePresence>
                  {notifVisible && !shadeOpen && !appOpen && (
                    <Motion.div
                      drag="y"
                      dragConstraints={{ top: -84, bottom: 0 }}
                      dragElastic={0.18}
                      onDragEnd={(_, info) => {
                        if (info.offset.y < -18 || info.velocity.y < -140) {
                          setNotifVisible(false);
                        }
                      }}
                      initial={{ opacity: 0, y: -76, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -88, scale: 0.94 }}
                      transition={{ duration: 0.34, ease: [0.32, 0.72, 0, 1] }}
                      className="absolute top-10 inset-x-3 z-20"
                    >
                      <Motion.button
                        type="button"
                        onClick={() => openChatApp(false)}
                        whileHover={{ scale: 1.015 }}
                        whileTap={{ scale: 0.985 }}
                        className="w-full text-left rounded-[18px] bg-[#141418]/95 backdrop-blur-xl border border-white/15 hover:border-white/30 p-3 shadow-[0_14px_36px_rgba(0,0,0,0.75)] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <div className="flex items-center gap-1.5">
                            <span className="w-3.5 h-3.5 rounded bg-white text-black grid place-items-center">
                              <MessageCircle size={9} />
                            </span>
                            <span className="font-sans text-[10.5px] text-white/65">
                              Kunal Chat · now
                            </span>
                          </div>
                          <span className="font-sans text-[10.5px] font-medium text-emerald-400">
                            Tap to reply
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
                            <p className="text-xs font-semibold text-white">Kunal Dhangar</p>
                            <p className="text-[11.5px] text-white/75 line-clamp-2 leading-snug mt-0.5">
                              {latestPreview}
                            </p>
                          </div>
                        </div>
                      </Motion.button>
                    </Motion.div>
                  )}
                </AnimatePresence>

                {/* Dropped-down Android Notification Panel / Shade */}
                <AnimatePresence>
                  {shadeOpen && (
                    <Motion.div
                      key="android-shade"
                      initial={{ y: "-100%", opacity: 0.85 }}
                      animate={{ y: 0, opacity: 1 }}
                      exit={{ y: "-100%", opacity: 0.85 }}
                      transition={{ type: "spring", stiffness: 360, damping: 34, mass: 0.85 }}
                      className="absolute inset-0 z-30 pt-11 px-3.5 pb-3 bg-[#08080c]/95 backdrop-blur-2xl flex flex-col justify-between"
                    >
                      <div className="space-y-3.5 min-h-0 overflow-y-auto custom-scrollbar pr-0.5">
                        {/* Shade Clock + Date + Close */}
                        <div className="flex items-center justify-between px-1 pt-1">
                          <div>
                            <span className="font-display text-2xl font-semibold tabular-nums text-white">
                              {phoneClock}
                            </span>
                            <span className="ml-2 font-sans text-xs text-white/55">
                              {formatPhoneDate()}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShadeOpen(false)}
                            aria-label="Close notification panel"
                            className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.15] grid place-items-center text-white/75 hover:text-white transition-colors cursor-pointer"
                          >
                            <X size={13} />
                          </button>
                        </div>

                        {/* Quick Settings Tiles */}
                        <div className="grid grid-cols-2 gap-2">
                          <div
                            className={`rounded-2xl px-3 py-2.5 border flex items-center gap-2.5 ${serverState === "online"
                              ? "bg-emerald-500/15 border-emerald-400/25 text-white"
                              : "bg-white/[0.06] border-white/[0.08] text-white/80"
                              }`}
                          >
                            <span className="w-7 h-7 rounded-full bg-white/10 grid place-items-center shrink-0">
                              <Wifi
                                size={13}
                                className={serverState === "online" ? "text-emerald-400" : "text-white/70"}
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold leading-tight truncate">Kunal Live</p>
                              <p className="text-[10px] text-white/60 leading-tight truncate">
                                {serverState === "online"
                                  ? "Online"
                                  : serverState === "waking"
                                    ? "Waking up"
                                    : "Standby"}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              const next = !soundMuted;
                              setSoundMuted(next);
                              if (!next) playAndroidNotificationChime(audioCtxRef);
                            }}
                            className={`rounded-2xl px-3 py-2.5 border flex items-center gap-2.5 text-left transition-colors cursor-pointer ${!soundMuted
                              ? "bg-white text-black border-white"
                              : "bg-white/[0.06] hover:bg-white/[0.1] border-white/[0.08] text-white/80"
                              }`}
                          >
                            <span
                              className={`w-7 h-7 rounded-full grid place-items-center shrink-0 ${!soundMuted ? "bg-black/10 text-black" : "bg-white/10 text-white/70"
                                }`}
                            >
                              {soundMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                            </span>
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold leading-tight truncate">Sound</p>
                              <p
                                className={`text-[10px] leading-tight truncate ${!soundMuted ? "text-black/65" : "text-white/55"
                                  }`}
                              >
                                {soundMuted ? "Muted" : "Chime on"}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => openChatApp(true)}
                            className="rounded-2xl px-3 py-2.5 border bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-white/85 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                          >
                            <span className="w-7 h-7 rounded-full bg-white/10 grid place-items-center shrink-0">
                              <MessageSquarePlus size={13} />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold leading-tight truncate">Quick Note</p>
                              <p className="text-[10px] text-white/55 leading-tight truncate">Leave message</p>
                            </div>
                          </button>

                          <a
                            href="/Kunal_Resume_FSAI.pdf"
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-2xl px-3 py-2.5 border bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.08] text-white/85 flex items-center gap-2.5 text-left transition-colors"
                          >
                            <span className="w-7 h-7 rounded-full bg-white/10 grid place-items-center shrink-0">
                              <FileText size={13} />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold leading-tight truncate">Resume</p>
                              <p className="text-[10px] text-white/55 leading-tight truncate">Open PDF</p>
                            </div>
                          </a>
                        </div>

                        {/* Notifications List */}
                        <div className="pt-1 space-y-2">
                          <div className="flex items-center justify-between px-1">
                            <span className="font-sans text-[11px] font-medium text-white/55">
                              Notifications
                            </span>
                            {unreadCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setUnreadCount(0);
                                  setNotifVisible(false);
                                }}
                                className="font-sans text-[11px] font-medium text-white/60 hover:text-white transition-colors cursor-pointer"
                              >
                                Clear all
                              </button>
                            )}
                          </div>

                          {unreadCount > 0 ? (
                            <Motion.button
                              type="button"
                              onClick={() => openChatApp(false)}
                              whileHover={{ scale: 1.01 }}
                              whileTap={{ scale: 0.985 }}
                              className="w-full text-left rounded-[18px] bg-white/[0.08] hover:bg-white/[0.13] border border-white/15 hover:border-white/30 p-3 shadow-lg transition-colors cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <div className="flex items-center gap-1.5">
                                  <span className="w-3.5 h-3.5 rounded bg-white text-black grid place-items-center">
                                    <MessageCircle size={9} />
                                  </span>
                                  <span className="font-sans text-[10.5px] text-white/65">
                                    Kunal Chat · now
                                  </span>
                                </div>
                                <span className="font-sans text-[10.5px] font-medium text-emerald-400">
                                  Tap to open
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-full overflow-hidden border border-white/20 bg-black shrink-0">
                                  <img
                                    src={bnwPortrait}
                                    alt="Kunal message"
                                    className="w-full h-full object-cover object-top scale-125"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-white">Kunal Dhangar</p>
                                  <p className="text-[11.5px] text-white/80 line-clamp-2 leading-snug mt-0.5">
                                    {latestPreview}
                                  </p>
                                </div>
                              </div>
                            </Motion.button>
                          ) : (
                            <div className="rounded-[18px] border border-white/[0.07] bg-white/[0.03] px-4 py-5 text-center space-y-2.5">
                              <Bell size={18} className="mx-auto text-white/30" />
                              <p className="text-xs text-white/55">No unread notifications</p>
                              <button
                                type="button"
                                onClick={() => openChatApp(false)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-[11px] font-medium text-white transition-colors cursor-pointer"
                              >
                                <MessageCircle size={11} />
                                <span>Open Kunal Chat</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bottom Drag/Tap Pill to Close Notification Panel */}
                      <button
                        type="button"
                        onClick={() => setShadeOpen(false)}
                        aria-label="Close notification panel"
                        className="pt-2 pb-0.5 flex flex-col items-center gap-1 text-white/40 hover:text-white/75 transition-colors cursor-pointer shrink-0"
                      >
                        <span className="w-16 h-1 rounded-full bg-white/35" />
                      </button>
                    </Motion.div>
                  )}
                </AnimatePresence>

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
                      {/* Top Pull-down Affordance + Clock Widget */}
                      <div className="space-y-3">
                        <div className="flex justify-center min-h-[26px] items-center">
                          {unreadCount > 0 && !notifVisible && !shadeOpen ? (
                            <button
                              type="button"
                              onClick={() => setShadeOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-[10.5px] font-sans text-white/75 hover:text-white transition-all cursor-pointer"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              <span>Pull down for notification</span>
                              <ChevronDown size={11} className="text-white/60 animate-bounce" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setShadeOpen(true)}
                              aria-label="Open notification panel"
                              className="w-10 h-1 rounded-full bg-white/15 hover:bg-white/35 transition-colors cursor-pointer"
                            />
                          )}
                        </div>

                        {/* Clean Android Lock/Home Clock & Presence Widget */}
                        <div className="px-2 pt-3 pb-0.5 text-center">
                          <div className="font-display text-4xl font-semibold tracking-tight tabular-nums text-white/95">
                            {phoneClock}
                          </div>
                          <p className="mt-0.5 font-sans text-[11px] font-medium text-white/50">
                            {formatPhoneDate()} · India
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
                            <p className="font-sans text-[11px] text-white/50 truncate">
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
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-sans text-[11px] font-medium transition-colors cursor-pointer ${noteOpen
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
                                className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${isUser
                                  ? "bg-white text-[#050505] font-medium rounded-br-sm"
                                  : "bg-white/[0.06] border border-white/[0.08] text-white/90 rounded-bl-sm"
                                  }`}
                              >
                                <p className="whitespace-pre-wrap">{msg.content}</p>
                                {(msg.time || (isUser && msg.status)) && (
                                  <div
                                    className={`mt-1 flex items-center gap-1 font-sans tabular-nums text-[10px] ${isUser ? "justify-end text-black/45" : "justify-start text-white/40"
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
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-sans text-[11px] font-medium text-white/85 hover:text-white transition-colors cursor-pointer"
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
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-sans text-[11px] font-medium text-white/85 hover:text-white transition-colors"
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
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] font-sans text-[11px] font-medium text-white/85 hover:text-white transition-colors"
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
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 font-sans text-xs text-amber-200/90">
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
                            width={326}
                            radius={18}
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
          </Motion.div>
        </div>
      </div>

      {/* Site-wide Floating Check-In Reminder when visitor is elsewhere on the page */}
      <AnimatePresence>
        {floatingPing && !appOpen && (
          <Motion.div
            initial={{ opacity: 0, y: 24, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 340, damping: 28 }}
            className="fixed bottom-6 left-5 sm:left-8 z-50 w-[min(328px,calc(100vw-2.5rem))]"
          >
            <div className="relative rounded-[20px] bg-[#0c0c10]/95 backdrop-blur-xl border border-white/15 hover:border-white/30 shadow-[0_22px_55px_rgba(0,0,0,0.88)] overflow-hidden transition-colors">
              <button
                type="button"
                onClick={() => {
                  setFloatingPing("");
                  setRemindersDismissed(true);
                }}
                aria-label="Dismiss reminder"
                className="absolute top-2.5 right-2.5 z-10 w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] grid place-items-center text-white/55 hover:text-white transition-colors cursor-pointer"
              >
                <X size={11} />
              </button>

              <button
                type="button"
                onClick={jumpToPhoneAndChat}
                className="w-full text-left p-3.5 pr-9 cursor-pointer"
              >
                <div className="flex items-center gap-1.5 mb-2">
                  <Smartphone size={11} className="text-white/65" />
                  <span className="font-sans text-[10.5px] font-medium text-white/65">
                    Kunal&apos;s Phone
                  </span>
                  <span className="inline-flex items-center gap-1 font-sans text-[10.5px] text-emerald-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Online
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full overflow-hidden border border-white/20 bg-black shrink-0">
                    <img
                      src={bnwPortrait}
                      alt="Kunal Dhangar"
                      className="w-full h-full object-cover object-top scale-125"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-white/90 leading-snug line-clamp-2">
                      {floatingPing}
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1 font-sans text-[10.5px] font-medium text-emerald-400">
                      <span>Check phone &amp; talk</span>
                      <ArrowUpRight size={10} />
                    </p>
                  </div>
                </div>
              </button>
            </div>
          </Motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};

export default About;
