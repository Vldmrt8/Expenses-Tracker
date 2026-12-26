/**
 * HomeOps design tokens: "Silver and Green".
 *
 * The colours themselves are CSS variables at the top of the "SILVER AND GREEN"
 * section in src/app.css. These scales keep the utility classes in step with
 * them: forest = green, mint = the bright accent, sun = warnings, rose =
 * problems, slate = the green-grey neutrals.
 *
 * Rebuild CSS after changing classes:  npm run build:css
 * Or keep it rebuilding while you edit: npm run dev
 */
const forest = { 50: "#edf1ef", 100: "#d5dcd8", 200: "#c3cdc8", 300: "#8fdcb8", 400: "#35b47e", 500: "#1f8f5c", 600: "#13734a", 700: "#13734a", 800: "#0f5e3c", 900: "#121a17", 950: "#0c1210" };
const mint = { 50: "#e9f6ef", 100: "#d6eee2", 200: "#b5e3cb", 300: "#8fdcb8", 400: "#4be0a0", 500: "#35b47e", 600: "#13734a", 700: "#0f5e3c" };
const sun = { 50: "#fbf3dc", 100: "#f8ebc8", 200: "#efdba0", 300: "#e6c46a", 400: "#d9a436", 500: "#c98a14", 600: "#a06a00", 700: "#855700" };
const rose = { 50: "#fbeeee", 100: "#f7dfdf", 200: "#edc2c3", 300: "#e09b9e", 400: "#d4585e", 500: "#c23a41", 600: "#b02a30", 700: "#93222a", 800: "#741a21" };
const slate = { 50: "#f3f6f4", 100: "#e3e9e6", 200: "#d5dcd8", 300: "#aab5af", 400: "#7d8a83", 500: "#48544e", 600: "#3c4741", 700: "#2c3632", 800: "#1d2622", 900: "#121a17" };

module.exports = {
  content: ["./index.html", "./assets/js/**/*.js"],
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
        rose,
        slate,
        ink: "var(--ink)",
        canvas: "var(--bg)",
        box: "var(--box)",
        well: "var(--well)",
      },
      boxShadow: {
        "2xs": "0 1px 2px rgba(12, 18, 16, 0.05)",
        card: "0 1px 2px rgba(12, 18, 16, 0.04), 0 4px 16px -8px rgba(12, 18, 16, 0.10)",
        dock: "0 -1px 0 rgba(12, 18, 16, 0.06), 0 -12px 32px -16px rgba(12, 18, 16, 0.18)",
        fab: "0 10px 24px -8px rgba(19, 115, 74, 0.5)",
      },
    },
  },
  plugins: [],
};
