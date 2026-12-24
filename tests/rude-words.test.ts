import { describe, expect, test } from "bun:test";
import { hasRudeWord } from "@/lib/validation/rude-words";

// This file has to name rude words to test the checker. It only checks text; it never shows it.

describe("hasRudeWord: finds rude words in Malay, English and Malaysian slang", () => {
  test.each([
    ["Ali Bodoh", "Malay"],
    ["Mat Sial", "Malay"],
    ["Haram Jadah", "a Malay two-word phrase"],
    ["Bitch Please", "English"],
    ["John Bastard", "English"],
    ["Cibai King", "Hokkien"],
    ["Ah Lanjiao", "Hokkien, written as one word"],
    ["Pundek", "Tamil"],
  ])("finds the word in %s (%s)", (text) => {
    expect(hasRudeWord(text)).toBe(true);
  });

  test.each([
    ["BODOH", "capital letters"],
    ["bòdoh", "an accent"],
    ["b0d0h", "numbers for letters"],
    ["5ial", "5 for s"],
    ["1ancau", "1 for l"],
    ["c1bai", "1 for i"],
    ["bodohhh", "repeated letters"],
    ["fuuuuck", "repeated letters (English)"],
    ["b.o.d.o.h", "dots between the letters"],
    ["b o d o h", "spaces between the letters"],
    ["b-o-d-o-h", "dashes between the letters"],
    ["bo.doh", "a dot inside the word"],
    ["Motherfucker", "a very strong English word inside a longer word"],
  ])("sees through %s (%s)", (text) => {
    expect(hasRudeWord(text)).toBe(true);
  });

  test.each([
    ["Siti Nur Aisyah binti Ahmad"],
    ["Muthu a/l Ramasamy"],
    ["Ahmad @ Mat Saman"],
    ["Mary D'Cruz"],
    ["Lim Bo Doh"], // real words next to each other are not joined together
    ["Lan Jiao"], // a real Chinese name (兰娇): only the joined slang word is blocked
    ["Babington"], // contains "babi", but only whole words count
    ["Scunthorpe"], // the classic false alarm for word filters
    ["Yoshitaka"], // contains "shit" inside a real name
    ["Dick Lee"], // a real name, so this word is not on the list
    ["陈伟明"],
    ["A. Rahman"],
  ])("allows the real name %s", (name) => {
    expect(hasRudeWord(name)).toBe(false);
  });
});
