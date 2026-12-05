// =============================================================================
// "Reduce visual effects": a per-device switch for weak GPUs. Saved in
// localStorage and mirrored as a class on <html>, which the CSS reads
// (`.reduce-effects` in globals.css) and an inline script in the root layout
// sets before the first paint, so a reload never flashes the effects.
// =============================================================================

export const REDUCE_EFFECTS_STORAGE_KEY = "yarg-reduce-effects";
export const REDUCE_EFFECTS_CLASS = "reduce-effects";

/** Runs in <head> before paint; must stay self-contained (no imports, no closures) */
export const REDUCE_EFFECTS_INIT_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(
  REDUCE_EFFECTS_STORAGE_KEY,
)})==="1")document.documentElement.classList.add(${JSON.stringify(
  REDUCE_EFFECTS_CLASS,
)})}catch(e){}`;

const listeners = new Set<() => void>();

export function subscribeReduceEffects(onChange: () => void): () => void {
  listeners.add(onChange);
  // Another tab changed it
  const onStorage = (e: StorageEvent) => {
    if (e.key !== REDUCE_EFFECTS_STORAGE_KEY) return;
    document.documentElement.classList.toggle(
      REDUCE_EFFECTS_CLASS,
      e.newValue === "1",
    );
    onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function getReduceEffects(): boolean {
  return document.documentElement.classList.contains(REDUCE_EFFECTS_CLASS);
}

export function setReduceEffects(reduce: boolean): void {
  document.documentElement.classList.toggle(REDUCE_EFFECTS_CLASS, reduce);
  try {
    if (reduce) localStorage.setItem(REDUCE_EFFECTS_STORAGE_KEY, "1");
    else localStorage.removeItem(REDUCE_EFFECTS_STORAGE_KEY);
  } catch {
    // private mode / storage disabled: still applies to this page
  }
  listeners.forEach((l) => l());
}
