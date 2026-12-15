// #696 M3: the approved faces are offered as WOFF2 first (public/d/fonts/v1, Latin + Vietnamese subsets of the same pinned fonts, hinting and
// every OpenType feature kept: 650-870 KB TTF -> ~105-110 KB). The original TTF stays as the fallback source; the pinned design files are untouched.
const FACES = { 'Lato-Regular': 1, 'Lato-Medium': 1, 'Lato-Semibold': 1, 'Lato-Bold': 1, 'GentiumPlus-Italic': 1 }
const SRC = /url\((\\?["'])([^"')\\]*\/)?([A-Za-z-]+)\.ttf\1\) format\(\1truetype\1\)/g
export function woff2First(text) {
  return text.replace(SRC, (all, q, dir, face) => FACES[face] ? `url(${q}/d/fonts/v1/${face}.woff2${q}) format(${q}woff2${q}),${all}` : all)
}
