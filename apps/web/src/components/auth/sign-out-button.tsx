"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  return (
    <div className="flex flex-col items-center gap-1">
      <Button
        variant="ghost"
        className="text-muted-foreground"
        onClick={async () => {
          setNotice("");
          const result = await authClient.signOut().catch(() => ({ error: true }));
          if (result.error) {
            setNotice("Couldn't sign out. Try again.");
            return;
          }
          router.replace("/sign-in");
          router.refresh();
        }}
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
