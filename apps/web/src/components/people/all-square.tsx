"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import { HeroMoney } from "@/components/money";
import { formatCents } from "@/lib/money";

/** How long the balance takes to count down: under a second, no confetti. */
const COUNT_MS = 600;

/**
 * "All square with Alex": shown on a person's card once what they owe is $0.00
 * after a payback. The first time you see it for that payment, the balance
 * counts down from what the payment covered to $0.00 and the check draws in;
 * after that, and for anyone who turned motion off, it just shows. The count is
 * display only, in whole cents with integer math.
 */
export function AllSquare({ first, from, paymentKey }: { first: string; from: number; paymentKey: string }) {
  const [shown, setShown] = useState(0);
  const [play, setPlay] = useState(false);
  // Hidden until it's decided whether to count, so $0.00 never flashes before the count starts.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const key = `tab:all-square:${paymentKey}`;
    const seen = window.localStorage.getItem(key) !== null;
    setReady(true);
    if (seen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.localStorage.setItem(key, "1");
      return;
    }
    setPlay(true);
    setShown(from);
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      // Ease-out on a whole-step scale (0..STEPS), so the cents stay integers.
      const STEPS = 1000;
      const t = Math.min(STEPS, Math.floor(((now - start) * STEPS) / COUNT_MS));
      const left = STEPS - t;
      setShown(Math.floor((from * left * left) / (STEPS * STEPS)));
      // Seen once it has played to the end (an interrupted count plays again next time).
      if (t < STEPS) frame = requestAnimationFrame(tick);
      else window.localStorage.setItem(key, "1");
    });
    return () => cancelAnimationFrame(frame);
  }, [from, paymentKey]);

  return (
    <div data-testid="all-square" className="flex flex-col items-center gap-2.5 pt-2 text-center">
      <span className={`flex size-18 items-center justify-center rounded-full bg-positive text-background ${play ? "animate-square-in" : ""}`}>
        <Check className={`size-9 ${play ? "[&_path]:animate-check-draw" : ""}`} strokeWidth={2.5} aria-hidden />
      </span>
      <h2 className="hero text-[2.125rem] leading-[1.05]">All square with {first}</h2>
      <p className="flex items-baseline gap-2.5" aria-label={`${formatCents(from)} owed, now ${formatCents(0)}`}>
        <span className="text-muted-foreground tabular-nums line-through">{formatCents(from)}</span>
        <span aria-hidden className="text-muted-foreground">
          →
        </span>
        <HeroMoney cents={shown} className={`text-[2.75rem] text-positive ${ready ? "" : "invisible"}`} />
      </p>
    </div>
  );
}
