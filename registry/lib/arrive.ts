"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

const subscribeNothing = () => () => {};

/**
 * Lets a chart's marks arrive once, when it is first scrolled into view: put the ref on the chart
 * and `data-arriving` on it while `arriving` is true, and give the marks `motion-arrive`. A chart
 * already on screen when the page loads was seen before this ran, so it stays put rather than
 * flicker; one that mounts later, or sits below the fold, arrives. It never replays on new data.
 */
export function useArrive<T extends Element>(enabled = true) {
  const ref = useRef<T>(null);
  const [arriving, setArriving] = useState(false);
  // Only true for the render that hydrates server HTML, which the reader may already have seen.
  const hydrating = useSyncExternalStore(
    subscribeNothing,
    () => false,
    () => true,
  );
  const fromServer = useRef(hydrating);

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the chart first mounts
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !enabled || typeof IntersectionObserver === "undefined") return;
    const box = element.getBoundingClientRect();
    const inView = box.bottom > 0 && box.top < window.innerHeight;
    if (inView && fromServer.current) return;
    setArriving(true);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        // A frame first, so the waiting state is painted and the arrival has somewhere to start from.
        requestAnimationFrame(() => setArriving(false));
        observer.disconnect();
      },
      { threshold: 0.15 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, arriving };
}
