"use client";

// Segment boundary for the storefront shell (WS3 R-2): a failing store
// page degrades inside the shell (header/footer stay) instead of tearing
// the whole app down. Implementation is the branded root boundary.
export { default } from "../error";
