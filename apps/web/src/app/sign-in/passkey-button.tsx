"use client";

import { ScanFace } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

// UI only: PR 2 wires this button to the passkey sign-in.
export function PasskeyButton() {
  const [notice, setNotice] = useState("");
  return (
    <>
      <Button size="lg" className="w-full" onClick={() => setNotice("Passkey sign-in isn't switched on yet.")}>
        <ScanFace className="size-5" aria-hidden />
        Sign in with Face ID / Touch ID
      </Button>
      <p role="status" className={notice ? "text-caption text-attention" : "sr-only"}>
        {notice}
      </p>
    </>
  );
}
