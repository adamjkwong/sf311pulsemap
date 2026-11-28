export type ColorSchemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "color-scheme";

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function getStoredScheme(): ColorSchemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") {
      return stored;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return "system";
}

export function resolveTheme(pref: ColorSchemePreference, systemTheme: ResolvedTheme): ResolvedTheme {
  return pref === "system" ? systemTheme : pref;
}

export function applyColorSchemeMeta(pref: ColorSchemePreference): void {
  if (typeof document === "undefined") return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const content = pref === "system" ? "light dark" : pref;
  if (meta) {
    meta.content = content;
  }
}

/**
 * Two-state header toggle per modern-web-guidance `dark-mode-toggle`:
 * - Flips to the opposite of the currently rendered scheme.
 * - If the target matches the current system preference, removes the stored override
 *   so the app returns to following the OS automatically.
 * - Never retroactively clears a stored override when the OS changes on its own.
 */
export function toggleColorScheme(): ColorSchemePreference {
  const system = getSystemTheme();
  const currentPref = getStoredScheme();
  const rendered = resolveTheme(currentPref, system);
  const target: ResolvedTheme = rendered === "dark" ? "light" : "dark";

  const nextPref: ColorSchemePreference = target === system ? "system" : target;

  try {
    if (nextPref === "system") {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, nextPref);
    }
  } catch {
    // Apply theme even if localStorage is blocked
  }

  applyColorSchemeMeta(nextPref);
  return nextPref;
}

export function storageKey(): string {
  return STORAGE_KEY;
}
