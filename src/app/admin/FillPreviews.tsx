"use client";

import { useEffect } from "react";

import { fillBrand, hasPlaceholders, type Brand } from "@/lib/brand";

/**
 * Email previews in the admin show the email as this venue will send it.
 * Templates hold placeholders for the venue's details (src/lib/brand.ts),
 * filled in at send time; this fills every preview on the page the same way,
 * including ones that change as you type (the email writer).
 */
export function FillPreviews({ brand }: { brand: Brand }) {
  useEffect(() => {
    const fill = () => {
      for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe[srcdoc]")) {
        const html = frame.getAttribute("srcdoc");
        if (html && hasPlaceholders(html)) frame.setAttribute("srcdoc", fillBrand(html, brand, { html: true }));
      }
    };
    fill();
    const watch = new MutationObserver(fill);
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["srcdoc"] });
    return () => watch.disconnect();
  }, [brand]);
  return null;
}
