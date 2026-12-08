import { useEffect, useRef, useState } from "react";
import { formatNumber } from "@/lib/format";

const DURATION_MS = 1800;
/** Fast at first, slowing down as it reaches the number. */
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * A number that counts up from 0 when it scrolls into view (once per page visit).
 *
 * The page is built with the final number in it, so search engines, screen readers and
 * visitors without JavaScript always get the real figure. Visitors who prefer reduced
 * motion see the final number straight away.
 */
export function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    setShown(0);
    setAnimating(true);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / DURATION_MS);
          setShown(Math.round(value * easeOutCubic(t)));
          if (t < 1) frame = requestAnimationFrame(tick);
          else setAnimating(false);
        };
        frame = requestAnimationFrame(tick);
      },
      // Start once a good part of the number is on screen.
      { threshold: 0.6 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      setShown(value);
      setAnimating(false);
    };
  }, [value]);

  return (
    <span ref={ref} className="tabular-nums">
      {/* Screen readers get the real number, not every step of the count. */}
      <span aria-hidden={animating}>{formatNumber(shown)}</span>
      {animating && <span className="sr-only">{formatNumber(value)}</span>}
    </span>
  );
}
