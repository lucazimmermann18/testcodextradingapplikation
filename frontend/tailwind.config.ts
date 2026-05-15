import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: {
          950: "#030712",
          900: "#070b12",
          800: "#0d1420",
          700: "#142033",
        },
        profit: "#16c784",
        loss: "#ea3943",
      },
      boxShadow: {
        glow: "0 0 60px rgba(22, 199, 132, 0.12)",
      },
    },
  },
  plugins: [],
};

export default config;
