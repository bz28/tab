"use client";

import { inSplitOrder } from "@/lib/people";

import { sessionFaces, useReviewSession } from "./review-session";
import { useTabView } from "./store";

/**
 * Your people in the faces' one order, wherever people are picked: the people you split with most first
 * (`splitOrder`, over your whole history), as To review's sitting froze it when there is one (`sessionFaces`), then
 * anyone it doesn't know yet (someone just added). One rule, so a face is in the same place on every screen. This
 * one orders a list read on screen (To review's cards, Add's "Who was this for?"); `useSittingOrder` orders a list a
 * sheet read on the server, already in split order (the Split sheet, the Link sheet's "Who is this?").
 */
export function useFaceOrder<P extends { id: string }>(people: readonly P[]): P[] {
  return useSittingOrder(people, useTabView().splitOrder);
}

/** `people` (in `order`, default the order given: the server's split order) as To review's sitting froze the faces. */
export function useSittingOrder<P extends { id: string }>(people: readonly P[], order: readonly string[] = people.map((p) => p.id)): P[] {
  const session = useReviewSession();
  return inSplitOrder(people, sessionFaces(session.faces, order));
}
