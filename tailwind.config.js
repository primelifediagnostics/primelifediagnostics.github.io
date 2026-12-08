/** Tailwind v3 config. Rebuild assets/tailwind.css after adding new Tailwind classes:
 *    npx tailwindcss@3.4.17 -i src/tailwind.css -o assets/tailwind.css --minify
 */
module.exports = {
  content: ['./*.html', './*.js'],
  theme: { extend: {} },
  plugins: [],
};
