import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Surfaces (OLED-dark slate ramp)
        bg: "rgb(var(--c-bg) / <alpha-value>)",
        surface: "rgb(var(--c-surface) / <alpha-value>)",
        "surface-2": "rgb(var(--c-surface-2) / <alpha-value>)",
        elevated: "rgb(var(--c-elevated) / <alpha-value>)",
        line: "rgb(var(--c-border) / <alpha-value>)",
        "line-soft": "rgb(var(--c-border-soft) / <alpha-value>)",
        // Text
        fg: "rgb(var(--c-fg) / <alpha-value>)",
        muted: "rgb(var(--c-fg-muted) / <alpha-value>)",
        subtle: "rgb(var(--c-fg-subtle) / <alpha-value>)",
        // Brand (electric violet) — identity
        brand: "rgb(var(--c-brand) / <alpha-value>)",
        "brand-hover": "rgb(var(--c-brand-hover) / <alpha-value>)",
        "brand-2": "rgb(var(--c-brand-2) / <alpha-value>)",
        "brand-soft": "rgb(var(--c-brand) / 0.14)",
        // Accent (green) — success / additions / run
        accent: "rgb(var(--c-accent) / <alpha-value>)",
        "accent-hover": "rgb(var(--c-accent-hover) / <alpha-value>)",
        "accent-soft": "rgb(var(--c-accent) / 0.12)",
        danger: "rgb(var(--c-danger) / <alpha-value>)",
        warning: "rgb(var(--c-warning) / <alpha-value>)",
        info: "rgb(var(--c-info) / <alpha-value>)",
        // Back-compat aliases
        background: "rgb(var(--c-bg) / <alpha-value>)",
        foreground: "rgb(var(--c-fg) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["var(--font-fira-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-fira-code)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        sm: "0 1px 2px rgba(0,0,0,0.4)",
        md: "0 4px 12px rgba(0,0,0,0.45)",
        lg: "0 10px 30px rgba(0,0,0,0.5)",
        glow: "0 0 0 1px rgba(139,92,246,0.4), 0 0 24px rgba(139,92,246,0.18)",
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem",
      },
    },
  },
  plugins: [],
};

export default config;
