"use client";

// AccountStoreOne — shared product-cover image (FIX-3, 2026-12-05, WS2-F1).
// Every surface that renders a product cover (catalogue cards, product
// hero, search results, checkout/order thumbnails, admin listings) uses
// this component so a missing or failed cover degrades identically
// everywhere: it swaps to the branded placeholder asset
// (/covers/placeholder.svg, verified present in public/) instead of a
// broken-image box, and the alt text is dropped once the placeholder is
// showing so raw alt text can never spill outside the card (the WS2-F1
// hero symptom). If even the placeholder fails, the <img> hides itself
// and the parent's background shows — never a broken glyph.

import React, { useState } from "react";

export const PRODUCT_PLACEHOLDER = "/covers/placeholder.svg";

interface ProductImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  loading?: "lazy" | "eager";
}

export function ProductImage({ src, alt, className, loading }: ProductImageProps) {
  // stage 0 = real cover · 1 = placeholder · 2 = give up (hide)
  const [stage, setStage] = useState(0);
  const effectiveSrc = stage === 0 && src ? src : PRODUCT_PLACEHOLDER;
  if (stage === 2) return null;
  return (
    <img
      src={effectiveSrc}
      alt={stage === 0 ? alt : ""}
      loading={loading}
      onError={() => setStage((s) => Math.min(s + 1, 2))}
      className={className}
    />
  );
}
