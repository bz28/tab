"use client";

import { inSplitOrder } from "@/lib/people";

import { sessionFaces, useReviewSession } from "./review-session";
import { useTabView } from "./store";

/**
 * Your people in the faces' one order, wherever people are picked (To review's cards, the Split sheet, Add's "Who
 * was this for?", "Who is this?" on money in and the Link sheet): the people you split with most first (`splitOrder`,
 * over your whole history), as To review's sitting froze it when there is one (`sessionFaces`), then anyone it
 * doesn't know yet (someone just added). One rule, so a face is in the same place on every screen.
 */
export function useFaceOrder<P extends { id: string }>(people: readonly P[]): P[] {
  const order = useTabView().splitOrder;
  const session = useReviewSession();
  return inSplitOrder(people, sessionFaces(session.faces, order));
}
