"use client";

import { useEffect } from "react";

// Last-resort boundary (WS3 R-1): catches failures in the ROOT layout
// itself, which src/app/error.tsx cannot reach. Must render its own
// <html>/<body> because the layout is what failed. Markup mirrors the
// branded error.tsx so the visitor sees the same store, not Next's
// unstyled crash page. The digest is shown so support can correlate
// the report with server logs.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[global-error]", error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#fff" }}>
        <main
          style={{
            minHeight: "70vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "4rem 1rem",
          }}
        >
          <div style={{ textAlign: "center", maxWidth: "28rem" }}>
            <div style={{ fontSize: "64px", lineHeight: 1, fontWeight: 900, color: "#0d9488" }}>
              Oops
            </div>
            <h1 style={{ marginTop: "0.5rem", fontSize: "1.5rem", fontWeight: 700, color: "#0f172a" }}>
              Something went wrong
            </h1>
            <p style={{ marginTop: "0.75rem", fontSize: "0.875rem", color: "#64748b", lineHeight: 1.6 }}>
              A temporary problem stopped this page from loading. Your orders and
              wallet are safe — try again in a moment.
            </p>
            {error?.digest ? (
              <p style={{ marginTop: "0.75rem", fontSize: "0.75rem", color: "#94a3b8" }}>
                Reference: {error.digest}
              </p>
            ) : null}
            <div style={{ marginTop: "1.75rem" }}>
              <button
                onClick={() => reset()}
                style={{
                  height: "2.75rem",
                  padding: "0 1.5rem",
                  borderRadius: "0.75rem",
                  border: "none",
                  background: "#0d9488",
                  color: "#fff",
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  cursor: "pointer",
                }}
              >
                Try again
              </button>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
