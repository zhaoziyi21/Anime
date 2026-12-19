import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#6E7F8F",
          50: "rgba(110,127,143,0.14)",
          100: "rgba(110,127,143,0.22)",
          200: "rgba(110,127,143,0.40)",
          300: "#A6B2BE",
          400: "#7E909F",
          500: "#6E7F8F",
          600: "#7E909F",
          700: "#8A99A8",
          800: "#BEC7CF",
          900: "#D8DEE4",
        },
        ink: {
          50: "#363230",
          100: "#3A3633",
          200: "#7D7368",
          300: "#8F8578",
          400: "#A89E90",
          500: "#C9C2B9",
          600: "#D8D2C8",
          700: "#EDE7E0",
          800: "#F5F1EA",
          900: "#FFFFFF",
        },
        // 语义色（深色下的半透明 tint，避免原亮色 -50 在暗底上刺眼）
        red: {
          50: "rgba(192,107,107,0.14)",
          100: "rgba(192,107,107,0.22)",
          200: "rgba(192,107,107,0.40)",
          500: "#C06B6B",
          600: "#D98B8B",
          700: "#E5A3A3",
        },
        emerald: {
          50: "rgba(111,162,135,0.14)",
          100: "rgba(111,162,135,0.22)",
          200: "rgba(111,162,135,0.40)",
          500: "#6FA287",
          600: "#8FB5A2",
          700: "#A9C7B8",
        },
        amber: {
          50: "rgba(201,154,90,0.14)",
          100: "rgba(201,154,90,0.22)",
          200: "rgba(201,154,90,0.40)",
          500: "#C99A5A",
          600: "#D9B283",
          700: "#E5C69A",
        },
        sky: {
          50: "rgba(126,156,184,0.14)",
          100: "rgba(126,156,184,0.22)",
          200: "rgba(126,156,184,0.40)",
          500: "#7E9CB8",
          600: "#9CB4CC",
          700: "#B7C8DA",
        },
        violet: {
          50: "rgba(138,127,141,0.14)",
          100: "rgba(138,127,141,0.22)",
          200: "rgba(138,127,141,0.40)",
          400: "#8A7F8D",
          500: "#8A7F8D",
          600: "#A79DA9",
          700: "#B8B0BA",
        },
        rose: {
          50: "rgba(192,107,107,0.14)",
          100: "rgba(192,107,107,0.22)",
          200: "rgba(192,107,107,0.40)",
          500: "#E5A0A0",
          600: "#EFB8B8",
        },
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      borderRadius: {
        xl: "0.75rem",
        "2xl": "1rem",
      },
      boxShadow: {
        soft: "3px 3px 0 0 #0a0908",
        "soft-lg": "5px 5px 0 0 #0a0908",
        md: "4px 4px 0 0 #0a0908",
      },
    },
  },
  plugins: [],
};

export default config;
