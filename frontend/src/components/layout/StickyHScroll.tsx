import React, { useCallback, useEffect, useRef, useState } from 'react';

// A horizontal scrollbar that stays pinned to the bottom of the screen for any
// wide table / scroll area that is taller than the screen. Without it you have
// to scroll all the way down to reach the table's own scrollbar. Works on every
// page: it watches the page for horizontally scrollable areas automatically.
type Bar = { left: number; width: number; scrollW: number };

const isScrollableX = (el: HTMLElement) => {
  const ox = getComputedStyle(el).overflowX;
  return (ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 2;
};

export const StickyHScroll: React.FC = () => {
  const [bar, setBar] = useState<Bar | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const lock = useRef(false);
  const raf = useRef(0);

  const recompute = useCallback(() => {
    const vh = window.innerHeight;
    let found: HTMLElement | null = null;
    document.querySelectorAll<HTMLElement>('.overflow-x-auto, .overflow-auto, .overflow-x-scroll, [data-hscroll]').forEach((el) => {
      if (found || !isScrollableX(el)) return;
      const r = el.getBoundingClientRect();
      // visible on screen, but its own bottom edge (where its scrollbar is) is below the screen
      if (r.width > 0 && r.top < vh - 80 && r.bottom > vh + 2) found = el;
    });

    if (targetRef.current !== found) {
      targetRef.current = found;
    }
    if (!found) {
      setBar((b) => (b ? null : b));
      return;
    }
    const r = (found as HTMLElement).getBoundingClientRect();
    const next: Bar = { left: Math.max(r.left, 0), width: Math.min(r.width, window.innerWidth - Math.max(r.left, 0)), scrollW: (found as HTMLElement).scrollWidth };
    setBar((b) => (b && b.left === next.left && b.width === next.width && b.scrollW === next.scrollW ? b : next));
  }, []);

  const schedule = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(recompute);
  }, [recompute]);

  useEffect(() => {
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    const timer = window.setInterval(schedule, 700);
    schedule();
    return () => {
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      mo.disconnect();
      window.clearInterval(timer);
      cancelAnimationFrame(raf.current);
    };
  }, [schedule]);

  // keep the pinned bar and the table scrolled together
  useEffect(() => {
    const t = targetRef.current;
    const b = barRef.current;
    if (!t || !b || !bar) return;
    b.scrollLeft = t.scrollLeft;
    const fromTable = () => {
      if (lock.current) return;
      lock.current = true;
      b.scrollLeft = t.scrollLeft;
      lock.current = false;
    };
    t.addEventListener('scroll', fromTable);
    return () => t.removeEventListener('scroll', fromTable);
  }, [bar]);

  if (!bar) return null;

  return (
    <div
      ref={barRef}
      onScroll={(e) => {
        if (lock.current || !targetRef.current) return;
        lock.current = true;
        targetRef.current.scrollLeft = (e.currentTarget as HTMLDivElement).scrollLeft;
        lock.current = false;
      }}
      style={{ position: 'fixed', bottom: 0, left: bar.left, width: bar.width, height: 16, overflowX: 'scroll', overflowY: 'hidden', zIndex: 45 }}
      className="bg-white/95 border-t border-neutral-200 shadow-[0_-2px_6px_rgba(0,0,0,0.06)]"
      aria-hidden
    >
      <div style={{ width: bar.scrollW, height: 1 }} />
    </div>
  );
};
