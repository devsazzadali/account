"use client";

import React from "react";
import { Store } from "lucide-react";

/** THE brand tile — the same mint-gradient mark the header renders
 *  (WS12-F2/F4: one logo everywhere). Any surface that shows the store
 *  mark uses this (or the admin-configured logo image); the old bolt
 *  tiles in the footer / admin shell are retired. */
export function BrandTile({
  size = 40,
  logoUrl,
  name,
  className = "",
}: {
  size?: number;
  logoUrl?: string | null;
  name?: string;
  className?: string;
}) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={name ?? ""}
        style={{ width: size, height: size }}
        className={`rounded-xl object-cover shadow-card ring-1 ring-slate-900/[0.06] ${className}`}
      />
    );
  }
  return (
    <span
      style={{ width: size, height: size }}
      className={`rounded-xl bg-gradient-to-br from-primary-500 to-teal-600 flex items-center justify-center shadow-cta shrink-0 ${className}`}
      aria-hidden
    >
      <Store style={{ width: size * 0.55, height: size * 0.55 }} className="text-white" />
    </span>
  );
}

/** Shared store-identity rendering (Storefront CMS). When the admin has
 *  not customized the store name/logo, every surface renders the original
 *  built-in wordmark exactly as designed; a custom name renders in full
 *  with its last word accented, and a custom logo replaces the icon tile. */
export const DEFAULT_STORE_NAME = "Account Store One";

export function splitStoreName(name: string): { head: string; tail: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { head: "", tail: name.trim() };
  return { head: parts.slice(0, -1).join(" "), tail: parts[parts.length - 1] };
}

export interface BrandInfo {
  name: string;
  logoUrl: string | null;
}

/** Wordmark text: built-in "Account*Store*" styling for the default name,
 *  otherwise the admin's full name with the last word accented. */
export function BrandWordmark({
  brand,
  accentClassName,
  builtin,
}: {
  brand?: BrandInfo;
  accentClassName: string;
  /** The exact built-in JSX for the default name on this surface. */
  builtin: React.ReactNode;
}) {
  if (!brand || brand.name === DEFAULT_STORE_NAME) return <>{builtin}</>;
  const { head, tail } = splitStoreName(brand.name);
  return (
    <>
      {head}
      {head ? " " : ""}
      <span className={accentClassName}>{tail}</span>
    </>
  );
}
