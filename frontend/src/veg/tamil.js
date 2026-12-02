// Type Tamil with English letters ("thakkaaLi" -> "தக்காளி"). Plain functions, so the keys can be tested without a screen.
//   a அ  aa/A ஆ  i இ  ee/ii/I ஈ  u உ  oo/uu/U ஊ  e எ  ae/E ஏ  ai ஐ  o ஒ  oa/O ஓ  au ஔ
//   k க  ng ங  s/ch ச  nj ஞ  t ட  N ண  th த  n ன  p ப  m ம  y ய  r ர  l ல  zh ழ  L ள  R ற  v/w வ  j ஜ  S/sh ஷ  h ஹ
// A consonant with no vowel after it gets the dot (pulli): "k" -> க், "ka" -> க, "kaa" -> கா.
const VOWELS = [
  ['au', 'ஔ', 'ௌ'], ['ai', 'ஐ', 'ை'], ['aa', 'ஆ', 'ா'], ['ae', 'ஏ', 'ே'], ['ee', 'ஈ', 'ீ'], ['ii', 'ஈ', 'ீ'], ['oo', 'ஊ', 'ூ'], ['uu', 'ஊ', 'ூ'], ['oa', 'ஓ', 'ோ'],
  ['A', 'ஆ', 'ா'], ['E', 'ஏ', 'ே'], ['I', 'ஈ', 'ீ'], ['U', 'ஊ', 'ூ'], ['O', 'ஓ', 'ோ'],
  ['a', 'அ', ''], ['i', 'இ', 'ி'], ['u', 'உ', 'ு'], ['e', 'எ', 'ெ'], ['o', 'ஒ', 'ொ'],
];
const CONSONANTS = {
  zh: 'ழ', sh: 'ஷ', ch: 'ச', th: 'த', dh: 'த', ndr: 'ன்ற', ng: 'ங', nj: 'ஞ', nh: 'ந',
  k: 'க', g: 'க', c: 'ச', s: 'ச', j: 'ஜ', t: 'ட', d: 'ட', N: 'ண', n: 'ன', p: 'ப', b: 'ப', m: 'ம', y: 'ய', r: 'ர', l: 'ல', L: 'ள', v: 'வ', w: 'வ', R: 'ற', h: 'ஹ', S: 'ஷ', f: 'ஃப',
};
const PULLI = '்';

const vowelAt = (s, i) => VOWELS.find(([k]) => s.startsWith(k, i));
const consonantAt = (s, i) => {
  if (s.startsWith('ndr', i)) return ['ndr', CONSONANTS.ndr];
  const two = s.slice(i, i + 2);
  if (CONSONANTS[two] && two.length === 2) return [two, CONSONANTS[two]];
  const one = s[i];
  return CONSONANTS[one] ? [one, CONSONANTS[one]] : null;
};

// English letters in, Tamil out. Anything that is not a letter below (digits, spaces, Tamil already typed) stays as it is.
export function toTamil(text) {
  const s = String(text || '');
  let out = '', i = 0, wordStart = true;
  while (i < s.length) {
    const c = consonantAt(s, i);
    if (c) {
      let [key, ta] = c;
      // n at the start of a word, or before th, is ந (ந்த, நா); anywhere else it is ன.
      if (key === 'n' && (wordStart || s.startsWith('th', i + 1))) ta = 'ந';
      i += key.length; out += ta;
      const v = vowelAt(s, i);
      // ng / nj before a vowel is ங்க / ஞ்ச (வெங்காயம், மஞ்சள்): the k / ch that follows is added.
      if (v && (key === 'ng' || key === 'nj')) out += PULLI + (key === 'ng' ? 'க' : 'ச');
      if (v) { out += v[2]; i += v[0].length; } else if (key !== 'ndr') out += PULLI;
      wordStart = false; continue;
    }
    const v = vowelAt(s, i);
    if (v) { out += v[1]; i += v[0].length; wordStart = false; continue; }
    out += s[i]; wordStart = /[\s\-/.,()]/.test(s[i]); i++;
  }
  return out;
}

// What the letter row on the screen shows: the key to press and the Tamil letter it makes.
export const TAMIL_HINT = 'a அ · aa ஆ · i இ · ee ஈ · u உ · oo ஊ · e எ · E ஏ · ai ஐ · o ஒ · O ஓ · k க · ng ங · s ச · nj ஞ · t ட · N ண · th த · n ந/ன · p ப · m ம · y ய · r ர · l ல · zh ழ · L ள · R ற · v வ';
