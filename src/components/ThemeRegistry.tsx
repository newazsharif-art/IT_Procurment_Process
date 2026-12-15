"use client";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v15-appRouter";
import { ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import { createAppTheme, type Mode } from "./theme";

const Ctx = createContext<{ mode: Mode; toggle: () => void }>({ mode: "light", toggle: () => {} });
export const useThemeMode = () => useContext(Ctx);

const KEY = "ipp_theme";

function persist(mode: Mode) {
  try { localStorage.setItem(KEY, mode); } catch {}
  document.cookie = `${KEY}=${mode}; path=/; max-age=31536000; samesite=lax`;
}

export default function ThemeRegistry({ initialMode, children }: { initialMode: Mode; children: React.ReactNode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  useEffect(() => {
    // The browser's remembered choice wins (localStorage), and the cookie lets the server render it next time.
    let stored: string | null = null;
    try { stored = localStorage.getItem(KEY); } catch {}
    if ((stored === "light" || stored === "dark") && stored !== mode) {
      setMode(stored);
      persist(stored);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const theme = useMemo(() => createAppTheme(mode), [mode]);
  const value = useMemo(() => ({
    mode,
    toggle: () => setMode((m) => { const n: Mode = m === "light" ? "dark" : "light"; persist(n); return n; }),
  }), [mode]);
  return (
    <AppRouterCacheProvider options={{ key: "mui" }}>
      <Ctx.Provider value={value}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          {children}
        </ThemeProvider>
      </Ctx.Provider>
    </AppRouterCacheProvider>
  );
}
