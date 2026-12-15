import { createTheme, type Theme } from "@mui/material/styles";

export type Mode = "light" | "dark";

export interface M3Tokens {
  primary: string; onPrimary: string; primaryContainer: string; onPrimaryContainer: string;
  secondaryContainer: string; onSecondaryContainer: string;
  tertiaryContainer: string; onTertiaryContainer: string;
  background: string; surfaceContainerLow: string; surfaceContainer: string; surfaceContainerHigh: string;
  onSurface: string; onSurfaceVariant: string; outline: string; outlineVariant: string;
  error: string; errorContainer: string; onErrorContainer: string;
  successContainer: string; onSuccessContainer: string;
  warningContainer: string; onWarningContainer: string;
}

/** Section 6.3 tokens, seed #2459A8 */
export const TOKENS: Record<Mode, M3Tokens> = {
  light: {
    primary: "#2459A8", onPrimary: "#FFFFFF", primaryContainer: "#D7E2FF", onPrimaryContainer: "#001A41",
    secondaryContainer: "#DCE2F9", onSecondaryContainer: "#141B2C",
    tertiaryContainer: "#FBD7FC", onTertiaryContainer: "#2A1330",
    background: "#F9F9FF", surfaceContainerLow: "#F3F3FA", surfaceContainer: "#EDEDF4", surfaceContainerHigh: "#E7E8EE",
    onSurface: "#1A1B20", onSurfaceVariant: "#44474F", outline: "#74777F", outlineVariant: "#C4C6D0",
    error: "#BA1A1A", errorContainer: "#FFDAD6", onErrorContainer: "#410002",
    successContainer: "#B7F1BF", onSuccessContainer: "#00210B",
    warningContainer: "#FFDEA6", onWarningContainer: "#271900",
  },
  dark: {
    primary: "#ADC6FF", onPrimary: "#002E69", primaryContainer: "#0D4490", onPrimaryContainer: "#D7E2FF",
    secondaryContainer: "#3E4759", onSecondaryContainer: "#DCE2F9",
    tertiaryContainer: "#573E5C", onTertiaryContainer: "#FBD7FC",
    background: "#111318", surfaceContainerLow: "#191C20", surfaceContainer: "#1D2024", surfaceContainerHigh: "#282A2F",
    onSurface: "#E2E2E9", onSurfaceVariant: "#C4C6D0", outline: "#8E9099", outlineVariant: "#44474F",
    error: "#FFB4AB", errorContainer: "#93000A", onErrorContainer: "#FFDAD6",
    successContainer: "#005226", onSuccessContainer: "#B7F1BF",
    warningContainer: "#5C4300", onWarningContainer: "#FFDEA6",
  },
};

declare module "@mui/material/styles" {
  interface Palette { m3: M3Tokens }
  interface PaletteOptions { m3?: M3Tokens }
}

export function createAppTheme(mode: Mode): Theme {
  const t = TOKENS[mode];
  return createTheme({
    palette: {
      mode,
      m3: t,
      primary: { main: t.primary, contrastText: t.onPrimary },
      secondary: { main: mode === "light" ? "#575E71" : "#BFC6DC", contrastText: mode === "light" ? "#FFFFFF" : "#293041" },
      error: { main: t.error, contrastText: mode === "light" ? "#FFFFFF" : "#690005" },
      warning: { main: mode === "light" ? "#7C5800" : "#F5BD48" },
      success: { main: mode === "light" ? "#1B6D35" : "#9BD5A4" },
      background: { default: t.background, paper: t.surfaceContainerLow },
      text: { primary: t.onSurface, secondary: t.onSurfaceVariant },
      divider: t.outlineVariant,
    },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily: "var(--font-roboto), Roboto, system-ui, sans-serif",
      h1: { fontSize: 32, fontWeight: 400, lineHeight: "40px" },
      h2: { fontSize: 28, fontWeight: 400, lineHeight: "36px" },
      h3: { fontSize: 24, fontWeight: 400, lineHeight: "32px" },
      h4: { fontSize: 22, fontWeight: 400, lineHeight: "28px" },
      h5: { fontSize: 16, fontWeight: 500, lineHeight: "24px", letterSpacing: 0.15 },
      h6: { fontSize: 14, fontWeight: 500, lineHeight: "20px", letterSpacing: 0.1 },
      body1: { fontSize: 16, lineHeight: "24px", letterSpacing: 0.5 },
      body2: { fontSize: 14, lineHeight: "20px", letterSpacing: 0.25 },
      caption: { fontSize: 12, lineHeight: "16px", letterSpacing: 0.4 },
      button: { textTransform: "none", fontWeight: 500, fontSize: 14, letterSpacing: 0.1 },
      overline: { fontSize: 11, fontWeight: 500, letterSpacing: 0.5, lineHeight: "16px", textTransform: "none" },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: { backgroundColor: t.background },
          ":focus-visible": { outline: `3px solid ${t.primary}`, outlineOffset: 2 },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { borderRadius: 20, paddingInline: 24, minHeight: 40 }, text: { paddingInline: 12 } },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
      MuiCard: { defaultProps: { variant: "outlined" }, styleOverrides: { root: { borderColor: t.outlineVariant, backgroundColor: t.surfaceContainerLow, borderRadius: 12 } } },
      MuiChip: { styleOverrides: { root: { borderRadius: 8, fontWeight: 500 } } },
      MuiTextField: { defaultProps: { variant: "outlined", fullWidth: true } },
      MuiTableCell: { styleOverrides: { root: { borderColor: t.outlineVariant }, head: { color: t.onSurfaceVariant, fontWeight: 500 } } },
      MuiTab: { styleOverrides: { root: { textTransform: "none", fontWeight: 500 } } },
      MuiTooltip: { defaultProps: { arrow: true } },
    },
  });
}
