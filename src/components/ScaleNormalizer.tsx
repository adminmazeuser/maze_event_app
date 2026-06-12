"use client";

import { useEffect } from "react";

/**
 * Normalizes OS display scaling so the app looks consistent across machines.
 *
 * Background: Windows commonly ships at 125%/150% display scale while Linux is
 * at 100%. The browser exposes this as `devicePixelRatio` (e.g. 1.25 / 1.5),
 * which makes the whole UI render larger. This counteracts that by applying an
 * inverse CSS `zoom` to the document.
 *
 * IMPORTANT: a high devicePixelRatio can ALSO mean a genuine HiDPI/Retina
 * screen (ratio 2 or 3), where shrinking would be wrong. So we only compensate
 * for the fractional range typical of Windows desktop scaling (1 < ratio < 2)
 * and leave true HiDPI displays untouched.
 */
export function ScaleNormalizer() {
  useEffect(() => {
    const apply = () => {
      const ratio = window.devicePixelRatio || 1;
      // Only correct typical Windows fractional scaling; leave Retina alone.
      if (ratio > 1 && ratio < 2) {
        // `zoom` reflows layout and keeps text crisp (unlike transform: scale).
        (document.documentElement.style as CSSStyleDeclaration & {
          zoom?: string;
        }).zoom = String(1 / ratio);
      } else {
        (document.documentElement.style as CSSStyleDeclaration & {
          zoom?: string;
        }).zoom = "";
      }
    };

    apply();
    // devicePixelRatio can change if the window moves between monitors.
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, []);

  return null;
}
