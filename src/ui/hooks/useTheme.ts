import { useEffect } from 'preact/hooks';
import { configStore, type ThemePreference } from '@/lib/storage/store';

/** Resolve a stored preference to a concrete theme ('system' follows the OS). */
export function resolveTheme(pref: ThemePreference, prefersLight: boolean): 'dark' | 'light' {
  return pref === 'system' ? (prefersLight ? 'light' : 'dark') : pref;
}

/** Apply the saved theme to <html data-theme> and keep it in sync. */
export function useTheme(): void {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () =>
      void configStore.getUi().then((ui) => {
        const theme = resolveTheme(ui.theme, mq.matches);
        document.documentElement.setAttribute('data-theme', theme);
        // Mirror for the synchronous pre-render read in mount.ts (kills the theme flash).
        localStorage.setItem('copilot.theme', theme);
      });
    apply();
    mq.addEventListener('change', apply);
    const off = configStore.onChange((k) => {
      if (k === 'cfg.ui') apply();
    });
    return () => {
      mq.removeEventListener('change', apply);
      off();
    };
  }, []);
}
