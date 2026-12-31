import type { Config } from "tailwindcss";

// The palette lives in app/blood.css as plain colors, so opacity modifiers
// such as bg-muted/50 are mixed here.
function token(name: string) {
  return (({ opacityValue }: { opacityValue?: string }) =>
    opacityValue === undefined || opacityValue.startsWith("var(")
      ? `var(--${name})`
      : `color-mix(in srgb, var(--${name}) calc(${opacityValue} * 100%), transparent)`) as unknown as string;
}

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./contexts/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    // Flat plates: no rounded corners and no shadows. "full" is for spinners.
    borderRadius: { none: "0", full: "9999px" },
    boxShadow: { none: "none" },
    extend: {
      fontFamily: {
        sans: ["var(--font-ui)"],
        mono: ["var(--font-ui)"],
        cond: ["var(--font-cond)"],
        poster: ["var(--font-poster)"],
        mail: ["var(--font-mail)"],
      },
      colors: {
        border: token("border"),
        input: token("input"),
        ring: token("ring"),
        background: token("background"),
        foreground: token("foreground"),
        ink: { DEFAULT: token("ink"), text: token("ink-text"), letter: token("ink-letter") },
        plate: { DEFAULT: token("plate"), 2: token("plate-2") },
        line: token("line"),
        success: token("success"),
        warning: token("warning"),
        primary: { DEFAULT: token("primary"), foreground: token("primary-foreground") },
        secondary: { DEFAULT: token("secondary"), foreground: token("secondary-foreground") },
        destructive: { DEFAULT: token("destructive"), foreground: token("destructive-foreground") },
        muted: { DEFAULT: token("muted"), foreground: token("muted-foreground") },
        accent: { DEFAULT: token("accent"), foreground: token("accent-foreground") },
        popover: { DEFAULT: token("popover"), foreground: token("popover-foreground") },
        card: { DEFAULT: token("card"), foreground: token("card-foreground") },
      },
      // Ink used as text needs more contrast than ink used as a plate.
      textColor: { primary: { DEFAULT: token("ink-text"), foreground: token("primary-foreground") } },
    },
  },
  plugins: [],
};

export default config;
