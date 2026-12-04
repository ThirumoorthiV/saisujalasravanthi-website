import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

/**
 * A round "Back to top" button in the bottom-right corner. It appears once the footer
 * scrolls into view (the visitor has reached the end of the page) and hides again
 * when they scroll back up.
 */
export function BackToTop() {
  const [footerInView, setFooterInView] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // On short pages the footer is visible straight away; only offer the button once the
  // visitor has actually scrolled down.
  const visible = footerInView && scrolled;

  useEffect(() => {
    const footer = document.getElementById("site-footer");
    if (!footer || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => setFooterInView(entry.isIntersecting), { threshold: 0 });
    observer.observe(footer);
    const onScroll = () => setScrolled(window.scrollY > 300);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const toTop = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    // Move keyboard focus back to the top too, so Tab continues from the header.
    document.getElementById("top")?.focus({ preventScroll: true });
  };

  return (
    <button
      type="button"
      onClick={toTop}
      aria-label="Back to top"
      title="Back to top"
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      className={`fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-gold-500 text-maroon-900 shadow-lg ring-2 ring-white/80 transition-all duration-300 hover:-translate-y-0.5 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none sm:bottom-6 sm:right-6 ${
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"
      }`}
    >
      <ArrowUp size={22} strokeWidth={2.5} aria-hidden />
    </button>
  );
}
