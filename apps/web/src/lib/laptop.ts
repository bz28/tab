"use client";

import { useSyncExternalStore } from "react";

/** A laptop-sized screen: where Tab puts a list beside its detail (Tailwind's `lg`). */
export const LAPTOP = "(min-width: 1024px)";

/** Whether the screen is laptop-sized right now (read at the moment, for a click). */
export const isLaptop = () => window.matchMedia(LAPTOP).matches;

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(LAPTOP);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** Whether the screen is laptop-sized, following it as it changes. A phone's answer on the server and while hydrating. */
export const useLaptop = () => useSyncExternalStore(subscribe, isLaptop, () => false);
