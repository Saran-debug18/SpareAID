import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        charcoal: "#171717",
        ink: "#0D0D0D",
        ivory: "#F3F0E8",
        safety: "#F26A21",
        "safety-ink": "#B3470F",
        "safety-deep": "#DE560F",
        steel: "#A8A69F",
      },
      fontFamily: {
        display: ["var(--font-display)", "Impact", "sans-serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      maxWidth: {
        shell: "1600px",
      },
      letterSpacing: {
        label: "0.22em",
        tightest: "-0.03em",
      },
      typography: {},
    },
  },
  plugins: [],
};

export default config;
