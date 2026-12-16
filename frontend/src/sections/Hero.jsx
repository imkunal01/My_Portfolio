import { useState, useEffect, useCallback, useRef } from "react";
import {
  motion as Motion,
  AnimatePresence,
  useReducedMotion,
  useMotionValue,
  useSpring,
} from "framer-motion";
import {
  ArrowDown,
  ArrowUpRight,
  FileText,
  X,
  Download,
  ExternalLink,
} from "lucide-react";
import { personalInfo } from "../data/portfolio";
import bnwPortrait from "../assets/BNW.png";

const EXPO_EASE = [0.16, 1, 0.3, 1];

/* ═══════════════════════ CV Modal ═══════════════════════ */
const CVModal = ({ isOpen, onClose }) => {
  const [cvUrl, setCvUrl] = useState("/Kunal_Resume_FSAI.pdf");
  const [downloadUrl, setDownloadUrl] = useState("/Kunal_Resume_FSAI.pdf");

  useEffect(() => {
    if (!isOpen) return;

    const backendUrl = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/+$/, "");
    fetch(`${backendUrl || ""}/api/settings/cv_url`)
      .then((res) => res.json())
      .then((data) => {
        if (data && data.value) {
          let view = data.value;
          if (view.startsWith("/api/")) {
            view = backendUrl ? `${backendUrl}${view}` : view;
          }
          setCvUrl(view);
          if (view.includes("/api/settings/cv/view")) {
            setDownloadUrl(
              view.replace("/api/settings/cv/view", "/api/settings/cv/download")
            );
          } else {
            setDownloadUrl(view);
          }
        }
      })
      .catch((err) => {
        console.error("Error fetching CV URL:", err);
        setCvUrl("/Kunal_Resume_FSAI.pdf");
        setDownloadUrl("/Kunal_Resume_FSAI.pdf");
      });

    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <Motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={onClose}
        >
          <Motion.div
            initial={{ scale: 0.94, opacity: 0, y: 16 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.94, opacity: 0, y: 16 }}
            transition={{ type: "spring", damping: 26, stiffness: 300 }}
            className="relative w-full max-w-5xl h-[90vh] bg-[#0b0b0d] border border-white/15 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-3.5 border-b border-white/10 bg-[#0b0b0d]/95 backdrop-blur-sm shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white">
                  <FileText size={16} />
                </div>
                <span className="text-white/90 text-sm font-semibold">
                  Resume &mdash; {personalInfo.name}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={cvUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 hover:bg-white/10 rounded-lg transition-colors text-white/70 hover:text-white text-xs font-medium"
                  title="Open Resume in new tab"
                >
                  <ExternalLink size={14} />
                  <span className="hidden sm:inline">Open in Tab</span>
                </a>
                <a
                  href={downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  download="Kunal_Resume_FSAI.pdf"
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-white hover:bg-white/90 text-black rounded-lg transition-colors text-xs font-semibold shadow-sm"
                  title="Download Resume"
                >
                  <Download size={14} />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close resume modal"
                  className="p-1.5 hover:bg-white/10 rounded-lg transition-colors text-white/60 hover:text-white ml-1 cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* PDF Viewer */}
            <div className="relative w-full flex-1 bg-black/40">
              <iframe
                src={`${cvUrl}#toolbar=1&navpanes=0&scrollbar=1`}
                className="w-full h-full"
                title="Resume PDF"
                style={{ border: "none" }}
              />
            </div>
          </Motion.div>
        </Motion.div>
      )}
    </AnimatePresence>
  );
};

/* ═══════════════════════════ Hero Component ═══════════════════════════ */
const Hero = () => {
  const prefersReducedMotion = useReducedMotion();
  const [isCVModalOpen, setIsCVModalOpen] = useState(false);
  const [isPortraitHovered, setIsPortraitHovered] = useState(false);
  const portraitZoneRef = useRef(null);

  // Dual-spring physics: crisp foreground depth + slower editorial film echo
  const rawParallaxX = useMotionValue(0);
  const rawParallaxY = useMotionValue(0);
  const rawEchoX = useMotionValue(0);
  const rawEchoY = useMotionValue(0);

  const parallaxX = useSpring(rawParallaxX, { stiffness: 110, damping: 24 });
  const parallaxY = useSpring(rawParallaxY, { stiffness: 110, damping: 24 });
  const echoX = useSpring(rawEchoX, { stiffness: 42, damping: 18 });
  const echoY = useSpring(rawEchoY, { stiffness: 42, damping: 18 });

  const updatePortraitPointer = useCallback(
    (e) => {
      const rect = portraitZoneRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      rawParallaxX.set(nx * 12);
      rawParallaxY.set(ny * 8);
      rawEchoX.set(-nx * 24);
      rawEchoY.set(-ny * 14);
    },
    [rawParallaxX, rawParallaxY, rawEchoX, rawEchoY]
  );

  const handlePortraitEnter = useCallback(
    (e) => {
      updatePortraitPointer(e);
      setIsPortraitHovered(true);
    },
    [updatePortraitPointer]
  );

  const handlePortraitLeave = useCallback(() => {
    setIsPortraitHovered(false);
    rawParallaxX.set(0);
    rawParallaxY.set(0);
    rawEchoX.set(0);
    rawEchoY.set(0);
  }, [rawParallaxX, rawParallaxY, rawEchoX, rawEchoY]);

  const closeCVModal = useCallback(() => {
    setIsCVModalOpen(false);
  }, []);

  const scrollToSection = (e, selector) => {
    e.preventDefault();
    const el = document.querySelector(selector);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <>
      <section
        id="home"
        className="relative w-full min-h-[100svh] lg:h-screen lg:min-h-[680px] lg:max-h-[1080px] overflow-hidden bg-[#040404] text-white select-none flex flex-col justify-end lg:justify-center"
      >
        {/* ═══════════ Layer 1: Architectural Backdrop & Live Orbital Frame ═══════════ */}
        <div
          className="pointer-events-none absolute inset-0 z-[2]"
          aria-hidden="true"
          style={{
            maskImage:
              "radial-gradient(ellipse 21% 44% at 69% 50%, transparent 52%, rgba(0,0,0,0.45) 75%, black 100%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 21% 44% at 69% 50%, transparent 52%, rgba(0,0,0,0.45) 75%, black 100%)",
          }}
        >
          {/* Subtle right-side ambient matte texture strip */}
          <div className="hidden lg:block absolute top-0 left-[73%] w-[16%] h-[56%] bg-gradient-to-b from-white/[0.03] via-white/[0.015] to-transparent">
            <div className="absolute inset-0 hero-grain opacity-[0.14]" />
          </div>

          {/* Giant thin orbital ring with subtle living rotation & hover focus response */}
          <div className="hidden sm:block absolute left-[68%] lg:left-[72.7%] top-[40%] lg:top-[46%] -translate-x-1/2 -translate-y-1/2 w-[78vw] sm:w-[58vw] lg:w-[min(43vw,78vh)] aspect-square">
            <Motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.94 }}
              animate={{
                opacity: 1,
                scale: isPortraitHovered && !prefersReducedMotion ? 1.03 : 1,
              }}
              transition={{ duration: 0.75, ease: EXPO_EASE }}
              className="w-full h-full relative"
            >
              <Motion.div
                animate={prefersReducedMotion ? undefined : { rotate: 360 }}
                transition={{
                  repeat: Infinity,
                  duration: 75,
                  ease: "linear",
                }}
                className={`w-full h-full rounded-full border transition-colors duration-500 relative ${
                  isPortraitHovered
                    ? "border-white/[0.28] shadow-[0_0_45px_rgba(255,255,255,0.06)]"
                    : "border-white/[0.13]"
                }`}
              >
                {/* Tiny subtle orbital dot traveling smoothly on the ring */}
                <span
                  className={`absolute -top-[3px] left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full transition-all duration-500 ${
                    isPortraitHovered
                      ? "bg-white shadow-[0_0_12px_#ffffff] scale-125"
                      : "bg-white/60 shadow-[0_0_8px_rgba(255,255,255,0.65)]"
                  }`}
                />
              </Motion.div>
            </Motion.div>
          </div>
        </div>

        {/* ═══════════ Layer 2: Architectural Grid Hairlines & Micro-Pulse ═══════════ */}
        <div className="pointer-events-none absolute inset-0 z-[3]" aria-hidden="true">
          {/* Left vertical margin hairline */}
          <Motion.div
            initial={prefersReducedMotion ? false : { scaleY: 0, opacity: 0 }}
            animate={{ scaleY: 1, opacity: 1 }}
            transition={{ duration: 1.25, delay: 0.2, ease: EXPO_EASE }}
            className="hidden sm:block absolute left-[3.1%] top-0 bottom-0 w-[1px] origin-top bg-gradient-to-b from-white/[0.05] via-white/[0.07] to-white/[0.16]"
          />

          {/* Horizontal hairline slicing between KUNAL and DHANGAR */}
          <Motion.div
            initial={prefersReducedMotion ? false : { scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{ duration: 1.15, delay: 0.4, ease: EXPO_EASE }}
            className="hidden lg:block absolute left-0 right-[42%] top-[48.2%] h-[1px] origin-left bg-gradient-to-r from-white/[0.07] via-white/[0.09] to-transparent"
          />

          {/* Bottom horizontal hairline emerging from crosshair */}
          <Motion.div
            initial={prefersReducedMotion ? false : { scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{ duration: 1.2, delay: 0.65, ease: EXPO_EASE }}
            className="hidden sm:block absolute left-[3.1%] right-[3.5%] bottom-[9.2%] h-[1px] origin-left bg-gradient-to-r from-white/[0.2] via-white/[0.08] to-transparent"
          />

          {/* Bottom-left architectural "+" crosshair with subtle ambient breath */}
          <Motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.75, ease: EXPO_EASE }}
            className="hidden sm:block absolute left-[3.1%] bottom-[9.2%] -translate-x-1/2 translate-y-1/2"
          >
            <Motion.div
              animate={
                prefersReducedMotion
                  ? undefined
                  : { opacity: [0.65, 1, 0.65] }
              }
              transition={{
                repeat: Infinity,
                duration: 4,
                ease: "easeInOut",
              }}
            >
              <span className="block w-12 h-[1px] bg-white/35" />
              <span className="block h-12 w-[1px] bg-white/35 -mt-[24.5px] mx-auto" />
            </Motion.div>
          </Motion.div>
        </div>

        {/* ═══════════ Layer 3: Natural Cropped B&W Portrait Emerging Slowly from Behind ═══════════ */}
        <div
          className="pointer-events-none absolute -top-[2.5%] bottom-0 left-[62%] sm:left-[66%] lg:left-[69.5%] -translate-x-[46.5%] h-[108%] aspect-[1672/941] z-[4]"
          aria-hidden="true"
        >
          {/* Long-exposure lagging echo layer visible subtly on hover */}
          {!prefersReducedMotion && (
            <Motion.div
              className="hidden lg:block absolute inset-0"
              style={{
                maskImage:
                  "linear-gradient(to right, transparent 0%, black 14%, black 88%, transparent 100%)",
                WebkitMaskImage:
                  "linear-gradient(to right, transparent 0%, black 14%, black 88%, transparent 100%)",
                x: echoX,
                y: echoY,
              }}
              animate={{
                opacity: isPortraitHovered ? 0.2 : 0,
                scale: isPortraitHovered ? 1.075 : 1,
              }}
              transition={{ duration: 0.75, ease: EXPO_EASE }}
            >
              <img
                src={bnwPortrait}
                alt=""
                className="w-full h-full object-cover object-top mix-blend-lighten blur-[2px]"
              />
            </Motion.div>
          )}

          <Motion.div
            className="relative w-full h-full"
            style={{
              maskImage:
                "linear-gradient(to right, transparent 0%, black 14%, black 88%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, black 14%, black 88%, transparent 100%)",
              x: prefersReducedMotion ? 0 : parallaxX,
              y: prefersReducedMotion ? 0 : parallaxY,
            }}
            animate={{
              scale: isPortraitHovered && !prefersReducedMotion ? 1.04 : 1,
              filter:
                isPortraitHovered && !prefersReducedMotion
                  ? "contrast(1.08) brightness(1.1)"
                  : "contrast(1) brightness(1)",
            }}
            transition={{ duration: 0.85, ease: EXPO_EASE }}
          >
            <Motion.img
              src={bnwPortrait}
              alt="Kunal Dhangar"
              initial={
                prefersReducedMotion
                  ? false
                  : {
                      opacity: 0,
                      scale: 0.87,
                      filter: "blur(12px) brightness(0.38)",
                    }
              }
              animate={{
                opacity: 0.95,
                scale: 1,
                filter: "blur(0px) brightness(1)",
              }}
              transition={{
                duration: 2.0,
                delay: 0.12,
                ease: EXPO_EASE,
              }}
              className="w-full h-full object-cover object-top mix-blend-lighten origin-center"
            />
          </Motion.div>

          {/* Mobile/Tablet bottom-only readability gradient scrim (keeps face unobstructed) */}
          <div className="lg:hidden absolute inset-0 bg-gradient-to-t from-[#040404] via-[#040404]/78 via-44% to-transparent" />
          {/* Bottom soft floor blend */}
          <div className="absolute bottom-0 inset-x-0 h-28 bg-gradient-to-t from-[#040404] via-[#040404]/60 to-transparent" />
        </div>

        {/* ═══════════ Invisible Hover Hit Zone for Portrait Depth (Desktop) ═══════════ */}
        <div
          ref={portraitZoneRef}
          onMouseEnter={handlePortraitEnter}
          onMouseMove={updatePortraitPointer}
          onMouseLeave={handlePortraitLeave}
          className="hidden lg:block absolute left-[48%] right-0 top-[76px] bottom-[70px] z-[5]"
          aria-hidden="true"
        />

        {/* ═══════════ Layer 4: Left Editorial Typography & Highlighted CTAs ═══════════ */}
        <div className="relative z-[6] w-full px-6 sm:px-10 lg:px-[5.2%] pt-28 pb-20 sm:pb-24 lg:pt-14 lg:pb-10">
          <div className="max-w-3xl lg:max-w-[58%]">
            {/* Eyebrow + Extending Horizontal Rule */}
            <div className="flex items-center">
              <Motion.span
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.18, ease: EXPO_EASE }}
                className="font-mono text-[9.5px] sm:text-[11px] uppercase tracking-[0.2em] sm:tracking-[0.26em] text-white/85 whitespace-nowrap"
              >
                AI Native Full-Stack Engineer
              </Motion.span>
              <Motion.span
                initial={prefersReducedMotion ? false : { scaleX: 0, opacity: 0 }}
                animate={{ scaleX: 1, opacity: 1 }}
                transition={{ duration: 1.0, delay: 0.36, ease: EXPO_EASE }}
                className="w-10 sm:w-28 lg:w-36 h-[1px] ml-3.5 sm:ml-4 origin-left bg-gradient-to-r from-white/55 via-white/30 to-white/10"
                aria-hidden="true"
              />
            </div>

            {/* Giant Display Name + Living Reticle */}
            <div className="relative mt-4 sm:mt-5">
              <h1 className="font-hero uppercase leading-[0.89] tracking-[0.025em] select-none">
                <span className="relative inline-block">
                  <Motion.span
                    initial={
                      prefersReducedMotion
                        ? false
                        : {
                            opacity: 0,
                            y: 40,
                            clipPath: "inset(100% -35% 0% 0%)",
                          }
                    }
                    animate={{
                      opacity: 1,
                      y: 0,
                      clipPath: "inset(0% -35% 0% 0%)",
                    }}
                    transition={{ duration: 1.05, delay: 0.28, ease: EXPO_EASE }}
                    className="block"
                  >
                    <span className="block origin-left lg:scale-x-[1.28] text-[clamp(4.4rem,13.5vw,11.2rem)] lg:text-[clamp(4.8rem,min(13vw,21.8vh),11.6rem)] bg-gradient-to-r from-[#f4f4f4] via-[#dddddd] to-[#8a8a8a] bg-clip-text text-transparent">
                      KUNAL
                    </span>
                  </Motion.span>

                  {/* Subtle technical reticle badge top-right of KUNAL with living pulse */}
                  <Motion.span
                    initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.5 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.7, delay: 0.78, ease: EXPO_EASE }}
                    className="hidden sm:flex items-center justify-center absolute left-[106%] lg:left-[136%] top-[2%] w-4 h-4 rounded-full border border-white/60 pointer-events-none"
                    aria-hidden="true"
                  >
                    <Motion.span
                      animate={
                        prefersReducedMotion
                          ? undefined
                          : { scale: [1, 1.3, 1], opacity: [0.65, 1, 0.65] }
                      }
                      transition={{
                        repeat: Infinity,
                        duration: 3.2,
                        ease: "easeInOut",
                      }}
                      className="w-[5px] h-[7px] rounded-full border border-white/85"
                    />
                  </Motion.span>
                </span>

                <Motion.span
                  initial={
                    prefersReducedMotion
                      ? false
                      : {
                          opacity: 0,
                          y: 44,
                          clipPath: "inset(100% -35% 0% 0%)",
                        }
                  }
                  animate={{
                    opacity: 1,
                    y: 0,
                    clipPath: "inset(0% -35% 0% 0%)",
                  }}
                  transition={{ duration: 1.1, delay: 0.42, ease: EXPO_EASE }}
                  className="block"
                >
                  <span className="block origin-left lg:scale-x-[1.28] text-[clamp(4.4rem,13.5vw,11.2rem)] lg:text-[clamp(4.8rem,min(13vw,21.8vh),11.6rem)] bg-gradient-to-r from-[#f4f4f4] via-[#d0d0d0] via-60% to-[#2d2d2d] bg-clip-text text-transparent">
                    DHANGAR
                  </span>
                </Motion.span>
              </h1>
            </div>

            {/* Bio Copy with Left Vertical Accent Bar */}
            <div className="mt-6 sm:mt-7 flex items-stretch gap-4">
              <Motion.span
                initial={prefersReducedMotion ? false : { scaleY: 0, opacity: 0 }}
                animate={{ scaleY: 1, opacity: 1 }}
                transition={{ duration: 0.7, delay: 0.62, ease: EXPO_EASE }}
                className="w-[2px] bg-white/85 shrink-0 my-0.5 origin-top"
                aria-hidden="true"
              />
              <Motion.p
                initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.85, delay: 0.68, ease: EXPO_EASE }}
                className="font-mono text-[12.5px] sm:text-[13.5px] leading-[1.65] text-white/75 tracking-[0.02em]"
              >
                Building digital experiences
                <br />
                with purpose and precision.
              </Motion.p>
            </div>

            {/* Highlighted Action Buttons Row: Explore My Work, Let's Connect, View My CV */}
            <Motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.85, delay: 0.84, ease: EXPO_EASE }}
              className="mt-7 sm:mt-9 flex flex-wrap items-center gap-3"
            >
              <a
                href="#projects"
                onClick={(e) => scrollToSection(e, "#projects")}
                className="group relative inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#050505] hover:bg-neutral-100 font-display text-xs sm:text-[13px] font-semibold tracking-wide shadow-[0_4px_24px_rgba(255,255,255,0.18)] hover:shadow-[0_6px_30px_rgba(255,255,255,0.3)] transition-all duration-300 active:scale-[0.97]"
              >
                <span>Explore My Work</span>
                <span className="w-5 h-5 rounded-full bg-black/10 flex items-center justify-center group-hover:bg-black/15 transition-colors">
                  <ArrowUpRight
                    size={12}
                    strokeWidth={2.2}
                    className="group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform duration-300"
                  />
                </span>
              </a>

              <a
                href="#contact"
                onClick={(e) => scrollToSection(e, "#contact")}
                className="group inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/20 hover:border-white/45 backdrop-blur-md font-display text-xs sm:text-[13px] font-medium tracking-wide text-white transition-all duration-300 active:scale-[0.97]"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-white/75 group-hover:bg-white group-hover:shadow-[0_0_8px_#fff] transition-all" />
                <span>Let&apos;s Connect</span>
              </a>

              <button
                type="button"
                onClick={() => setIsCVModalOpen(true)}
                className="group inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/[0.04] hover:bg-white/[0.12] border border-white/15 hover:border-white/40 backdrop-blur-md font-display text-xs sm:text-[13px] font-medium tracking-wide text-white/85 hover:text-white transition-all duration-300 cursor-pointer active:scale-[0.97]"
              >
                <FileText
                  size={13}
                  strokeWidth={1.8}
                  className="text-white/65 group-hover:text-white transition-colors"
                />
                <span>View My CV</span>
              </button>
            </Motion.div>
          </div>
        </div>

        {/* ═══════════ Layer 5: Active Right-Edge Vertical Scroller ═══════════ */}
        <Motion.a
          href="#about"
          onClick={(e) => scrollToSection(e, "#about")}
          aria-label="Scroll down to About section"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.92, ease: EXPO_EASE }}
          className="group hidden md:flex flex-col items-center absolute right-[2.3%] top-[44%] z-[7] cursor-pointer"
        >
          <Motion.span
            animate={
              prefersReducedMotion
                ? undefined
                : { scale: [1, 1.2, 1], opacity: [0.7, 1, 0.7] }
            }
            transition={{
              repeat: Infinity,
              duration: 2.6,
              ease: "easeInOut",
            }}
            className="w-[10px] h-[10px] rounded-full border border-white/85 group-hover:border-white group-hover:bg-white/25 transition-colors"
          />
          <span className="relative w-[1px] h-16 lg:h-20 bg-white/25 overflow-hidden">
            {/* Active traveling pulse sliding down the vertical track */}
            <Motion.span
              animate={
                prefersReducedMotion
                  ? undefined
                  : { y: ["-100%", "400%"], opacity: [0, 1, 0] }
              }
              transition={{
                repeat: Infinity,
                duration: 2.2,
                ease: "easeInOut",
              }}
              className="absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-transparent via-white to-transparent"
            />
          </span>
        </Motion.a>

        {/* ═══════════ Layer 6: Active Bottom-Right Scroll Cue ═══════════ */}
        <Motion.a
          href="#about"
          onClick={(e) => scrollToSection(e, "#about")}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.98, ease: EXPO_EASE }}
          className="group absolute bottom-[3.8%] right-6 sm:right-[4.5%] z-[7] inline-flex items-center gap-3.5 font-mono text-[9.5px] sm:text-[10px] uppercase tracking-[0.22em] text-white/75 hover:text-white transition-colors"
        >
          <span>SCROLL DOWN</span>
          <span className="relative w-8 sm:w-10 h-[1px] bg-white/25 overflow-hidden">
            {/* Active shimmer moving right along the scroll divider */}
            <Motion.span
              animate={
                prefersReducedMotion
                  ? undefined
                  : { x: ["-100%", "220%"] }
              }
              transition={{
                repeat: Infinity,
                duration: 2.4,
                ease: "easeInOut",
              }}
              className="absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-transparent via-white to-transparent"
            />
          </span>
          <Motion.span
            animate={
              prefersReducedMotion
                ? undefined
                : { y: [0, 4, 0] }
            }
            transition={{
              repeat: Infinity,
              duration: 2.0,
              ease: "easeInOut",
            }}
            className="inline-flex"
          >
            <ArrowDown
              size={13}
              strokeWidth={1.6}
              className="text-white/85 group-hover:text-white transition-colors"
            />
          </Motion.span>
        </Motion.a>
      </section>

      {/* CV Modal */}
      <CVModal isOpen={isCVModalOpen} onClose={closeCVModal} />
    </>
  );
};

export default Hero;
