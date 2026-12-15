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
          DEFAULT: "#c96442",
          50: "#faf5f0",
          100: "#f5e6dc",
          200: "#e9c9b7",
          300: "#dca98f",
          400: "#d0875f",
          500: "#c96442",
          600: "#a84c36",
          700: "#8a3d2e",
          800: "#6f342a",
          900: "#5a2d26",
        },
        ink: {
          50: "#f8f7f5",
          100: "#efede8",
          200: "#e2dfd8",
          300: "#c9c4b9",
          400: "#a8a296",
          500: "#8b857a",
          600: "#6f6a61",
          700: "#58544d",
          800: "#3d3a35",
          900: "#262420",
        },
      },
      borderRadius: {
        xl: "0.75rem",
        "2xl": "1rem",
      },
      boxShadow: {
        soft: "0 1px 2px rgba(38,36,32,0.06), 0 4px 16px rgba(38,36,32,0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
