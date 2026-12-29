"use client";

import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";

// Shows nothing from the error itself: its message could carry details that don't belong on screen.
export default function ScreenError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="pt-16">
      <ErrorState
        title="This screen didn't load"
        action={
          <Button variant="outline" onClick={reset}>
            Try again
          </Button>
        }
      >
        <p>Nothing you changed was lost. Try again in a moment.</p>
      </ErrorState>
    </div>
  );
}
