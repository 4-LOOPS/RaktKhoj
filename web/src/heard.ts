// Turns a spoken sentence in Hindi, Hinglish or English into request details.
// It never guesses: anything missing, unclear or said two ways is left empty for the person to choose.
export interface Heard { group: string | null; units: number | null; hours: number | null; hospitalId: string | null }

const words = (list: string) => list.split(" ");
const POSITIVE = new Set(words("positive positiv pozitive + +ve पॉजिटिव पाजिटिव पोजिटिव पॉजिटीव पॉसिटिव"));
const NEGATIVE = new Set(words("negative negativ negetive - -ve नेगेटिव नेगटिव निगेटिव नैगेटिव नेगेटिव्ह"));
const LETTERS: Record<string, string> = {
  a: "A", ए: "A", b: "B", bee: "B", बी: "B", ab: "AB", एबी: "AB", o: "O", oh: "O", ओ: "O",
};
const NUMBERS = [
  words("1 १ one ek एक"), words("2 २ two do दो"), words("3 ३ three teen tin तीन"),
  words("4 ४ four char chaar चार"), words("5 ५ five paanch panch पांच पाँच"), words("6 ६ six che chhe chhah छह छः छे छ"),
];
const UNIT = new Set(words("unit units yunit यूनिट युनिट यूनिट्स bottle bottles botal बोतल बोतलें bag bags बैग"));
const HOUR = new Set(words("hour hours hrs ghante ghanta ghanton घंटे घंटा घंटों घण्टे घण्टा"));
const DAY = new Set(words("day days din दिन दिनों"));
const URGENT = new Set(words("now urgent urgently immediately abhi turant jaldi अभी तुरंत तुरन्त जल्दी अर्जेंट"));
const TODAY = new Set(words("today tonight aaj aj आज"));
const TOMORROW = new Set(words("tomorrow kal कल"));
const LATER = new Set(words("parso parson परसों परसो"));
// The invented sample city's hospitals, said in English or Hindi.
const SAMPLE: Record<string, RegExp> = { city: /(^| )(city|सिटी)( |$)/, lakeside: /(^| )(lake ?side|लेक ?साइड|लेक ?साईड)( |$)/ };
const GENERIC = new Set(words("hospital hospitals medical college and institute institutes of for the memorial sir saint st research centre center super speciality multispeciality multi government govt general dr university trust"));

/** The same clean-up for what was said and for a hospital's name. */
const clean = (text: string) => text.toLowerCase().normalize("NFD").replace(/़/g, "").normalize("NFC") // same letter with or without a dot
  .replace(/[−–—]/g, "-").replace(/[.,!?;:।"'()]/g, " ");

const only = <T,>(found: T[]): T | null => (new Set(found).size === 1 ? found[0] : null);
const small = (word = "") => { const i = NUMBERS.findIndex((n) => n.includes(word)); return i < 0 ? null : i + 1; };
const number = (word = "") => small(word) ?? (/^\d{1,3}$/.test(word) ? Number(word) : null);

/** The words of a real hospital's name that tell it apart, such as "ganga ram" or "victoria": not common ones like "hospital". */
const special = (name: string) => clean(name).split(/\s+/).filter((w) => w.length >= 2 && !GENERIC.has(w));

/** Which hospital was named: the one with the longest run of its special words said together, in order,
 * starting from the first. So "Ganga Ram" is not also "Ram Manohar Lohia", and the "unit" of "two units" is not "Care Hospital Unit 2". */
function hospitalSaid(text: string, hospitals?: { id: string; name: string }[]) {
  const spoken = text.split(" ").filter((w) => w && !GENERIC.has(w));
  const run = (name: string[]) => {
    let best = 0;
    spoken.forEach((_, start) => { let k = 0; while (k < name.length && spoken[start + k] === name[k]) k++; best = Math.max(best, k); });
    return best;
  };
  if (!hospitals || hospitals.every((h) => h.id in SAMPLE && /^(City Hospital|Lakeside Clinic)$/.test(h.name))) {
    return only(Object.keys(SAMPLE).filter((id) => SAMPLE[id].test(text)));
  }
  const scored = hospitals.map((h) => {
    const words = special(h.name);
    return { id: h.id, score: words.length ? run(words) : 0 };
  }).filter((h) => h.score > 0);
  const best = Math.max(0, ...scored.map((h) => h.score));
  const top = scored.filter((h) => h.score === best);
  return top.length === 1 ? top[0].id : null;
}

/** `hospitals`: the demo city's hospitals. Without them, the sample city's. */
export function understand(speech: string, hospitals?: { id: string; name: string }[]): Heard {
  const text = clean(speech)
    .replace(/(^|\s)(ab|a|b|o)\s*([+-])(ve)?(?=\s|$)/g, "$1$2 $3 ") // B+, O-, AB +ve
    .replace(/(\d)([a-zऀ-ॿ])/g, "$1 $2") // 2unit
    .replace(/(^|\s)(a b|ए बी)(?=\s)/g, (_, gap) => `${gap}ab`)
    .replace(/\s+/g, " ").trim();
  const t = text.split(" ");

  const groups: string[] = [], units: (number | null)[] = [], hours: (number | null)[] = [];
  t.forEach((word, i) => {
    const sign = POSITIVE.has(word) ? "+" : NEGATIVE.has(word) ? "-" : "";
    if (sign) groups.push(LETTERS[t[i - 1]] ? LETTERS[t[i - 1]] + sign : "?");

    const n = number(t[i - 1]);
    const range = number(t[i - 2]) !== null; // "ek do unit" means one or two
    if (UNIT.has(word)) units.push(n !== null && !range && n >= 1 && n <= 6 ? n : null);
    // Round down to a time on the form, so blood is never asked for too late.
    if (HOUR.has(word)) hours.push(n === null || range ? null : [48, 24, 12, 6].find((h) => h <= n) ?? null);
    if (DAY.has(word) && n !== null) hours.push(range || n < 1 ? null : n === 1 ? 24 : 48);
    if (TODAY.has(word)) hours.push(6);
    if (LATER.has(word)) hours.push(48);
    if (TOMORROW.has(word)) hours.push(t[i - 1] === "after" && t[i - 2] === "day" ? 48 : 24);
  });
  // "Urgent" matters only when no other time was said.
  if (!hours.length && t.some((word) => URGENT.has(word))) hours.push(6);
  return {
    group: only(groups) === "?" ? null : only(groups),
    units: only(units),
    hours: only(hours),
    hospitalId: hospitalSaid(text, hospitals),
  };
}
