import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/features/**/*.{ts,tsx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#F7F8FA",
        surface: "#FFFFFF",
        subtle: "#F1F5F9",
        borderline: "#E8ECF2",
        ink: {
          DEFAULT: "#0F172A",
          secondary: "#64748B",
          muted: "#94A3B8",
        },
        brand: {
          DEFAULT: "#4F46E5",
          hover: "#4338CA",
          soft: "#EEF2FF",
        },
      },
      keyframes: {
        pop: { "0%": { transform: "scale(0)" }, "60%": { transform: "scale(1.3)" }, "100%": { transform: "scale(1)" } },
      },
      animation: {
        pop: "pop 300ms ease-out",
      },
      borderRadius: {
        card: "12px",
        modal: "16px",
      },
      boxShadow: {
        card: "0 1px 2px rgba(15, 23, 42, 0.04)",
        floating: "0 12px 32px -8px rgba(15, 23, 42, 0.14)",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
