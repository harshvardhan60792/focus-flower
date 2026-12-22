// Where the music files are served from. Default: /music/ (dev and preview read ./music/tracks).
// To host them elsewhere (e.g. a separate GitHub Pages repo holding a `tracks/` folder), set this URL, ending in "/",
// or build with VITE_MUSIC_BASE=https://you.github.io/focus-flower-music/
export const MUSIC_BASE = import.meta.env.VITE_MUSIC_BASE || import.meta.env.BASE_URL + 'music/';
