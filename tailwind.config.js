/** @type {import('tailwindcss').Config} */
module.exports = {
  // Most classes exist only in the HTML the views build (js/ui.js, js/views.js), so the scripts
  // must be scanned as well as the page: leaving one out purges the classes only it uses.
  content: ['./index.html', './js/*.js'],
  theme: {
    extend: {},
  },
  plugins: [],
};
