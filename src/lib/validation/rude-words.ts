/**
 * Finds rude words in Malay, English and Malaysian slang (Manglish, Hokkien, Cantonese, Tamil).
 * Used for names today; reports and announcements can use it later. It only checks text.
 *
 * It sees through simple tricks:
 * - capital letters and accents: "BÒDOH"
 * - numbers and symbols for letters: "b0d0h", "5ial", "c1bai", "1ancau"
 * - repeated letters: "bodohhh"
 * - dots inside a word ("bo.doh"), and single letters with gaps ("b o d o h", "b.o.d.o.h", "b-o-d-o-h")
 *
 * It matches whole words only, so a real name that just contains the letters ("Babington") is fine.
 * Words that are also real names are left out on purpose (for example "Lan Jiao", a Chinese name,
 * and the surname "Barua"). No list catches everything: someone can always invent a new spelling.
 */

// Whole words, written as people normally spell them.
// Note for later: "babi" (pig, wild boar) and "anjing" (dog) are also normal words in reports.
const WORDS = new Set([
  // Malay
  "babi", "bodoh", "bangang", "bengap", "bongok", "bahlul", "sial", "celaka", "cilaka", "keparat", "bangsat",
  "pukimak", "puki", "kimak", "pantat", "butoh", "jubur", "lancau", "sundal", "lahanat", "anjing",
  "tetek", "pepek", "kontol", "memek", "ngentot",
  // English
  "fuck", "shit", "bullshit", "bitch", "bastard", "asshole", "arsehole", "cunt", "whore", "slut",
  "dickhead", "wanker", "twat", "pussy", "retard", "nigger", "nigga", "faggot",
  // Hokkien, Cantonese and Manglish
  "cibai", "chibai", "cheebai", "lanjiao", "lanjiau", "kanina", "kaninabu", "kanasai", "nabeh", "pukinabu", "hamsup", "pokkai",
  // Tamil, as written in English letters
  "pundek", "punda", "pundai", "thevidiya", "thevdiya", "koothi",
]);

// Two-word phrases.
const PHRASES = new Set(["haram jadah", "anak haram"]);

// So strong, and never part of a real name, that they are found even inside longer words ("motherf...").
const INSIDE_WORDS = ["fuck"];

// Numbers and symbols that people use in place of letters. "1" is tried as both "i" and "l".
const LOOK_ALIKE: Record<string, string> = { "0": "o", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s", "!": "i" };

/** Lower case, no accents, look-alikes replaced, and gaps inside words removed. */
function normalise(text: string, one: "i" | "l"): string {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "") // accents: "ò" becomes "o"
      .toLowerCase()
      .replace(/[0134578@$!]/g, (c) => (c === "1" ? one : (LOOK_ALIKE[c] ?? c)))
      // A dot, underscore or star between letters: "bo.doh" becomes "bodoh".
      .replace(/(?<=[a-z])[._*]+(?=[a-z])/g, "")
      // Three or more single letters with gaps: "b o d o h" becomes "bodoh".
      // Normal words next to each other ("Lim Bo Doh") are never joined.
      .replace(/(?<![a-z])[a-z](?:[\s._*-]+[a-z](?![a-z])){2,}/g, (run) => run.replace(/[\s._*-]+/g, ""))
  );
}

/** Runs of the same letter shortened to two, or to one: "bodohhh" becomes "bodohh" and "bodoh". */
function spellings(word: string): string[] {
  return [word, word.replace(/([a-z])\1{2,}/g, "$1$1"), word.replace(/([a-z])\1+/g, "$1")];
}

function isRude(word: string): boolean {
  return spellings(word).some((w) => WORDS.has(w) || INSIDE_WORDS.some((part) => w.includes(part)));
}

function findIn(text: string): boolean {
  const words = text.split(/[^a-z]+/).filter(Boolean);
  if (words.some(isRude)) return true;
  const short = words.map((w) => w.replace(/([a-z])\1+/g, "$1"));
  return short.some((w, i) => i + 1 < short.length && PHRASES.has(`${w} ${short[i + 1]}`));
}

/** True when the text has a rude word from the lists above. */
export function hasRudeWord(text: string): boolean {
  return findIn(normalise(text, "i")) || findIn(normalise(text, "l"));
}
