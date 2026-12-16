import { useState, useEffect } from "react";
import { motion as Motion, AnimatePresence } from "framer-motion";
import { useNavigate, useLocation } from "react-router-dom";
import {
  ArrowUpRight,
  Phone,
  LayoutGrid,
  Sun,
  Moon,
  Link as LinkIcon,
  Monitor,
  Heart,
} from "lucide-react";
import { personalInfo, moreLinks } from "../data/portfolio";
import { useTheme } from "./ThemeContext";
import CommandPalette from "./CommandPalette";

const primaryNav = [
  { name: "HOME", href: "#home" },
  { name: "ABOUT", href: "#about" },
  { name: "WORK", href: "#projects" },
];

const menuNavItems = [
  { name: "Home", href: "#home" },
  { name: "About", href: "#about" },
  { name: "Work", href: "#projects" },
  { name: "Skills", href: "#skills" },
  { name: "Testimonials", href: "#testimonials" },
  { name: "Contact", href: "#contact" },
  { name: "Blog", route: "/blog" },
];

const iconMap = {
  link: LinkIcon,
  monitor: Monitor,
  heart: Heart,
};

const Navbar = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("home");
  const [cmdOpen, setCmdOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { isDark, toggleTheme } = useTheme();

  /* ── Scroll spy ─────────────────────────────── */
  useEffect(() => {
    const handleScroll = () => {
      const ids = ["home", "about", "projects", "skills", "testimonials", "contact"];
      for (const id of [...ids].reverse()) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 160) {
          setActiveSection(id);
          break;
        }
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  /* ── Keyboard shortcuts (Ctrl/Cmd+K & Escape) ── */
  useEffect(() => {
    const handler = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMenuOpen(false);
        setCmdOpen((v) => !v);
      } else if (e.key === "Escape" && menuOpen) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [menuOpen]);

  /* ── Lock body scroll when menu is open ────── */
  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  const handleNavClick = (href) => {
    setMenuOpen(false);
    if (location.pathname !== "/") {
      navigate("/" + href);
    } else {
      const el = document.querySelector(href);
      if (el) el.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleRouteClick = (route) => {
    setMenuOpen(false);
    navigate(route);
  };

  const isActive = (href) => activeSection === href.replace("#", "");

  return (
    <>
      <nav
        className={`${
          menuOpen ? "fixed" : "absolute"
        } top-0 left-0 right-0 z-[70] bg-transparent`}
      >
        <div className="w-full px-6 sm:px-10 lg:px-[5.2%] h-16 lg:h-[76px] flex items-center justify-between">
          {/* ── Left: Brand + Hairline + Nav Links ── */}
          <div className="flex items-center">
            <a
              href="#home"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick("#home");
              }}
              className="font-display font-bold text-[19px] sm:text-[21px] tracking-tight text-white transition-colors"
            >
              {personalInfo.firstName}.
            </a>

            {/* Short horizontal hairline beside brand */}
            <span
              className="hidden md:block w-12 lg:w-16 h-[1px] ml-6 lg:ml-8 mr-7 lg:mr-10 bg-white/25"
              aria-hidden="true"
            />

            {/* Primary Nav Links (hidden cleanly while overlay menu is open) */}
            <div
              className={`hidden md:flex items-center gap-7 lg:gap-9 transition-opacity duration-200 ${
                menuOpen ? "opacity-0 pointer-events-none" : "opacity-100"
              }`}
            >
              {primaryNav.map((link) => {
                const active = location.pathname === "/" && isActive(link.href);
                return (
                  <a
                    key={link.name}
                    href={link.href}
                    onClick={(e) => {
                      e.preventDefault();
                      handleNavClick(link.href);
                    }}
                    className={`font-mono text-[10.5px] lg:text-[11px] uppercase tracking-[0.22em] transition-colors duration-200 ${
                      active ? "text-white/95" : "text-white/55 hover:text-white"
                    }`}
                  >
                    {link.name}
                  </a>
                );
              })}

              <button
                type="button"
                onClick={() => handleRouteClick("/blog")}
                className={`font-mono text-[10.5px] lg:text-[11px] uppercase tracking-[0.22em] transition-colors duration-200 cursor-pointer ${
                  location.pathname === "/blog"
                    ? "text-white/95"
                    : "text-white/55 hover:text-white"
                }`}
              >
                BLOG
              </button>
            </div>
          </div>

          {/* ── Right: Animated Hamburger ↔ Close Button ── */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            className="group relative w-9 h-9 -mr-2 flex items-center justify-center cursor-pointer"
          >
            <div className="relative w-[22px] h-[14px]">
              <Motion.span
                animate={
                  menuOpen
                    ? { top: "6px", rotate: 45 }
                    : { top: "0px", rotate: 0 }
                }
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="absolute left-0 right-0 h-[1.5px] origin-center bg-white/85 group-hover:bg-white transition-colors"
              />
              <Motion.span
                animate={
                  menuOpen
                    ? { opacity: 0, scaleX: 0 }
                    : { opacity: 1, scaleX: 1 }
                }
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="absolute left-0 right-0 top-[6px] h-[1.5px] origin-center bg-white/85 group-hover:bg-white transition-colors"
              />
              <Motion.span
                animate={
                  menuOpen
                    ? { top: "6px", rotate: -45 }
                    : { top: "12px", rotate: 0 }
                }
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="absolute left-0 right-0 h-[1.5px] origin-center bg-white/85 group-hover:bg-white transition-colors"
              />
            </div>
          </button>
        </div>
      </nav>

      {/* ── Animated Full-Screen Navigation Overlay ── */}
      <AnimatePresence>
        {menuOpen && (
          <Motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-[60] bg-[#060606]/95 backdrop-blur-2xl text-white overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label="Site navigation"
          >
            {/* Subtle radial ambient highlight */}
            <div
              className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(255,255,255,0.05),transparent_45%)]"
              aria-hidden="true"
            />

            <div className="relative min-h-full max-w-6xl mx-auto px-6 sm:px-10 pt-24 pb-12 lg:pt-28 lg:pb-16 flex flex-col justify-between gap-12">
              {/* Main Grid: Staggered Nav Links + Explore Cards */}
              <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-12 lg:gap-16 items-start">
                {/* Left Column: Staggered Section Links */}
                <div className="group/nav flex flex-col items-start gap-2 sm:gap-3">
                  {menuNavItems.map((item, i) => {
                    const active = item.route
                      ? location.pathname === item.route
                      : location.pathname === "/" && isActive(item.href);

                    return (
                      <Motion.button
                        type="button"
                        key={item.name}
                        onClick={() =>
                          item.route
                            ? handleRouteClick(item.route)
                            : handleNavClick(item.href)
                        }
                        initial={{ opacity: 0, y: 24 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 12 }}
                        transition={{
                          delay: 0.05 + i * 0.045,
                          duration: 0.38,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className={`group/item flex items-center gap-3.5 py-1 text-left transition-all duration-300 cursor-pointer group-hover/nav:text-white/30 hover:!text-white ${
                          active ? "text-white" : "text-white/75"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${
                            active
                              ? "bg-white scale-100"
                              : "bg-white/0 scale-0 group-hover/item:bg-white group-hover/item:scale-100"
                          }`}
                        />
                        <span className="font-display text-3xl sm:text-4xl lg:text-[2.85rem] font-semibold tracking-tight leading-tight group-hover/item:translate-x-1.5 transition-transform duration-300">
                          {item.name}
                        </span>
                        <ArrowUpRight
                          size={18}
                          className="opacity-0 -translate-x-1 translate-y-1 group-hover/item:opacity-80 group-hover/item:translate-x-0 group-hover/item:translate-y-0 transition-all duration-300"
                        />
                      </Motion.button>
                    );
                  })}
                </div>

                {/* Right Column: Visual Explore Cards & Quick Actions */}
                <Motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  transition={{ delay: 0.18, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                  className="flex flex-col gap-6"
                >
                  {/* Visual Cards (Guestbook, Bucket List, My Picks) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-2 gap-3">
                    {moreLinks.cards.map((card, idx) => (
                      <Motion.button
                        type="button"
                        key={card.name}
                        onClick={() => handleRouteClick(card.route || card.href)}
                        initial={{ opacity: 0, y: 16 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.22 + idx * 0.06, duration: 0.35 }}
                        className={`group/card relative overflow-hidden rounded-2xl border border-white/[0.08] hover:border-white/25 text-left cursor-pointer ${
                          idx === 2 ? "sm:col-span-1 lg:col-span-2 aspect-[16/7]" : "aspect-[4/3]"
                        }`}
                      >
                        <img
                          src={card.image}
                          alt={card.name}
                          className="w-full h-full object-cover grayscale group-hover/card:grayscale-0 group-hover/card:scale-105 transition-all duration-500"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/10" />
                        <div className="absolute bottom-0 left-0 right-0 p-3.5 flex items-end justify-between gap-2">
                          <div>
                            <h4 className="font-display text-sm font-semibold text-white">
                              {card.name}
                            </h4>
                            <p className="text-[11px] text-white/60 leading-snug mt-0.5">
                              {card.description}
                            </p>
                          </div>
                          <ArrowUpRight
                            size={14}
                            className="text-white/50 group-hover/card:text-white group-hover/card:translate-x-0.5 group-hover/card:-translate-y-0.5 transition-all shrink-0"
                          />
                        </div>
                      </Motion.button>
                    ))}
                  </div>

                  {/* Subtle Extra Links Row */}
                  <div className="flex flex-wrap items-center gap-2">
                    {moreLinks.items.map((item) => {
                      const Icon = iconMap[item.icon] || LinkIcon;
                      return (
                        <button
                          type="button"
                          key={item.name}
                          onClick={() => {
                            if (item.route) handleRouteClick(item.route);
                            else handleNavClick(item.href);
                          }}
                          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-white/70 hover:text-white transition-all cursor-pointer"
                        >
                          <Icon size={13} className="text-white/50" />
                          <span>{item.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Utility Buttons: Book a Call, Theme Toggle, Search */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/[0.08]">
                    <a
                      href="#contact"
                      onClick={(e) => {
                        e.preventDefault();
                        handleNavClick("#contact");
                      }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-black hover:bg-white/90 text-xs font-semibold transition-all"
                    >
                      <Phone size={13} />
                      <span>Book a Call</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setCmdOpen(true);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-white/75 hover:text-white transition-all cursor-pointer"
                    >
                      <LayoutGrid size={13} />
                      <span>Search</span>
                      <span className="text-[10px] text-white/40 font-mono">⌘K</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleTheme}
                      className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-white/75 hover:text-white transition-all cursor-pointer"
                      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
                    >
                      <AnimatePresence mode="wait" initial={false}>
                        <Motion.div
                          key={isDark ? "moon" : "sun"}
                          initial={{ y: -10, opacity: 0, rotate: -90 }}
                          animate={{ y: 0, opacity: 1, rotate: 0 }}
                          exit={{ y: 10, opacity: 0, rotate: 90 }}
                          transition={{ duration: 0.2 }}
                        >
                          {isDark ? <Sun size={15} /> : <Moon size={15} />}
                        </Motion.div>
                      </AnimatePresence>
                    </button>
                  </div>
                </Motion.div>
              </div>

              {/* Footer Contact & Socials */}
              <Motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.35, duration: 0.35 }}
                className="pt-6 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-4 text-xs font-mono text-white/45"
              >
                <a
                  href={personalInfo.social.email}
                  className="hover:text-white transition-colors"
                >
                  {personalInfo.email}
                </a>
                <div className="flex items-center gap-6 uppercase tracking-[0.18em] text-[10.5px]">
                  <a
                    href={personalInfo.social.github}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-white transition-colors"
                  >
                    GitHub
                  </a>
                  <a
                    href={personalInfo.social.linkedin}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-white transition-colors"
                  >
                    LinkedIn
                  </a>
                  <a
                    href={personalInfo.social.instagram}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-white transition-colors"
                  >
                    Instagram
                  </a>
                </div>
              </Motion.div>
            </div>
          </Motion.div>
        )}
      </AnimatePresence>

      {/* ── Command Palette ───────────────────── */}
      <CommandPalette isOpen={cmdOpen} onClose={() => setCmdOpen(false)} />
    </>
  );
};

export default Navbar;
