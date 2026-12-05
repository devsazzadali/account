"use client";

// AccountStoreOne — shared avatar image (FIX-3, 2026-12-05, WS16-F1 /
// PM-A5). Renders the avatar photo when the URL loads; an empty OR
// broken URL falls back to the branded initials tile — never the
// browser's broken-image glyph with a stray "Avatar" alt (the PM-A5
// admin-hero symptom). `className` sizes both states identically;
// `initialClassName` sizes the initial letter.

import React, { useState } from "react";

interface AvatarImageProps {
  src?: string | null;
  name?: string | null;
  className?: string;
  initialClassName?: string;
}

export function AvatarImage({ src, name, className = "", initialClassName = "" }: AvatarImageProps) {
  const [failed, setFailed] = useState(false);
  const initial = (name || "?").charAt(0).toUpperCase();
  if (!src || failed) {
    return (
      <div className={`${className} bg-primary-600 flex items-center justify-center`} aria-hidden>
        <span className={`text-white font-black uppercase ${initialClassName}`}>{initial}</span>
      </div>
    );
  }
  return <img src={src} alt="" className={className} onError={() => setFailed(true)} />;
}
