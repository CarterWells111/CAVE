// Only for newly generated assistant prose. Never pass records, evidence,
// user turns, journal drafts or memory proposals through this formatter.
export function directAddress(text: string, nickname?: string): string {
  if (!/[妳您]/u.test(text)) return text;
  // A one-character nickname can also occur as a pronoun later in the sentence.
  const single = nickname === "妳" || nickname === "您";
  const name = single ? undefined : nickname;
  const salutation = single && text.startsWith(nickname) && /[，,、！!：:\s]/u.test(text.charAt(1));
  const quotes = /^[ \t]*>[^\n]*|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|《[^》]*》|"[^"]*"|'[^']*'|`[^`]*`/gmu;
  const format = (prose: string) => name
    ? prose.split(name).map(part => part.replace(/[妳您]/gu, "你")).join(name)
    : prose.replace(/[妳您]/gu, "你");
  let output = salutation ? text.charAt(0) : "";
  let offset = output.length;
  for (const quote of text.matchAll(quotes)) {
    output += format(text.slice(offset, quote.index)) + quote[0];
    offset = quote.index + quote[0].length;
  }
  return output + format(text.slice(offset));
}
