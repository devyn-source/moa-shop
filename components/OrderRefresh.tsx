"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function OrderRefresh() {
  const router = useRouter();
  useEffect(() => {
    function refresh() {
      if (document.visibilityState === "visible" && navigator.onLine &&
          !document.activeElement?.matches("input,textarea,select") &&
          !Array.from(document.querySelectorAll("textarea")).some(el => el.value)) router.refresh();
    }
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return null;
}
