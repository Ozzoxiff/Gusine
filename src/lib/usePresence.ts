import { useEffect, useState } from "react";

/**
 * Тримає елемент у DOM ще `exitMs` після show = false,
 * щоб встигла програтись анімація зникнення.
 *
 * mounted — чи рендерити елемент;
 * closing — елемент уже закривається (став data-state="closed").
 */
export function usePresence(show: boolean, exitMs = 180) {
  const [mounted, setMounted] = useState(show);

  // Показ: монтуємо одразу, ще в цьому ж рендері, без мигання
  if (show && !mounted) setMounted(true);

  useEffect(() => {
    if (show || !mounted) return;
    const t = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(t);
  }, [show, mounted, exitMs]);

  return { mounted, closing: mounted && !show };
}
