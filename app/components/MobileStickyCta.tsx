"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { trackEvent } from "@/app/lib/analytics";
import { noterOrigineInterne } from "@/app/reserver/entonnoir";
import { RESERVER_URL } from "@/app/components/BookingButton";

export function MobileStickyCta() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      // visible après 600 px de scroll (passé le hero)
      setVisible(window.scrollY > 600);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed bottom-3 left-20 right-3 z-40 lg:hidden"
        >
          <Link
            href={RESERVER_URL}
            onClick={() => {
              trackEvent("booking_click", { emplacement: "mobile_sticky" });
              noterOrigineInterne("mobile_sticky");
            }}
            className="flex items-center justify-center gap-2 rounded-full bg-[var(--color-ink)] px-6 py-4 text-sm font-medium tracking-wide text-[var(--color-bg-soft)] shadow-[0_15px_30px_-10px_rgba(44,58,46,0.55)] transition-all active:scale-[0.98]"
          >
            <span>Prendre rendez-vous</span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
