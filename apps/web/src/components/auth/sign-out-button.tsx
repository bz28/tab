"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  /** Never rejects: a sign-out that fails says so under the button. */
  const signOut = async () => {
    setNotice("");
    const result = await authClient.signOut().catch(() => ({ error: true }));
    if (result.error) {
      setNotice("Couldn't sign out. Try again.");
      return;
    }
    router.replace("/sign-in");
    router.refresh();
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <Button
        variant="ghost"
        className="text-muted-foreground"
        onClick={() => void signOut()}
      >
        <LogOut aria-hidden />
        Sign out
      </Button>
      {notice && (
        <p role="alert" className="text-caption text-attention">
          {notice}
        </p>
      )}
    </div>
  );
}
