/**
 * HomeOps design tokens.
 *
 * Brand palette: "forest" (deep green) as the primary and "mint" (bright,
 * lively green) as the accent, with "sun" (warm yellow) for highlights and
 * warnings. `ube` and `mango` are kept as aliases of forest and mint so any
 * older class names still resolve.
 *
 * Rebuild CSS after changing classes:  npm run build:css
 * Or keep it rebuilding while you edit: npm run dev
 */
const forest = {
  50: "#EFF8F3",
  100: "#D8EFE2",
  200: "#B3DFC7",
  300: "#7FC8A3",
  400: "#4AAE7E",
  500: "#279263",
  600: "#1A774F",
  700: "#165F41",
  800: "#144C36",
  900: "#113E2D",
  950: "#08241A",
};

const mint = {
  50: "#EDFDF5",
  100: "#D2F9E6",
  200: "#A6F2CE",
  300: "#6BE5AE",
  400: "#3DD68C",
  500: "#1DBF72",
  600: "#12995B",
  700: "#0F7A4A",
};

const sun = {
  50: "#FFF9E8",
  100: "#FFF1C7",
  200: "#FFE494",
  300: "#FFD964",
  400: "#FFC93C",
  500: "#F2AE14",
  600: "#C98A00",
  700: "#9A6A00",
};

module.exports = {
  content: ["./index.html", "./assets/js/**/*.js"],
  safelist: [
    // built dynamically in openConfirmModal()
    "bg-rose-100", "text-rose-900", "bg-amber-100", "text-amber-900", "bg-forest-100", "text-forest-900",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', "system-ui", "sans-serif"],
        display: ['"Bricolage Grotesque Variable"', '"Plus Jakarta Sans Variable"', "system-ui", "sans-serif"],
      },
      colors: {
        forest,
        mint,
        sun,
        ube: forest, // alias kept for older markup
        mango: mint, // alias kept for older markup
        ink: "#0F241B",
        canvas: "#F1F6F2",
      },
      boxShadow: {
        "2xs": "0 1px 2px rgba(17, 62, 45, 0.05)",
        card: "0 1px 2px rgba(17, 62, 45, 0.04), 0 4px 16px -8px rgba(17, 62, 45, 0.10)",
        dock: "0 -1px 0 rgba(17, 62, 45, 0.06), 0 -12px 32px -16px rgba(17, 62, 45, 0.18)",
        fab: "0 10px 24px -8px rgba(22, 95, 65, 0.5)",
      },
    },
  },
  plugins: [],
};
