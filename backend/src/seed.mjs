// Invented people only. They are placed around the first hospital of the demo's city.
import { GROUPS, HOSPITALS, addDays, indiaDate, placeAt } from "./domain.mjs";

// name, group, sex, birth year, km, direction, days since last donation (null = never), extras
const STORY = [
  ["Asha", "B-", "F", 1994, 2.1, 40, 200],
  ["Ravi", "B-", "M", 1988, 3.4, 130, 140],
  ["Meera", "B-", "F", 1999, 4.6, 260, null],
  ["Imran", "B-", "M", 1991, 1.2, 310, 30],
  ["Kavita", "B-", "F", 1985, 2.8, 80, 300, { numberStatus: "bad" }],
  ["Joseph", "B-", "M", 1979, 3.9, 200, 400, { numberWorks: false }],
  ["Om", "B-", "M", 1996, 3.0, 10, 500, { missed: 3 }],
  ["Sunil", "B-", "M", 1983, 6.5, 170, 95],
  ["Farah", "B-", "F", 1997, 8.1, 300, 150],
  ["Deepa", "B-", "F", 1990, 7.2, 60, 260, { missed: 2 }],
  ["Lata", "B-", "F", 1992, 5.8, 220, 100],
  ["Arjun", "B-", "M", 2001, 14, 100, null],
  ["Nisha", "B-", "F", 1995, 19, 350, 210, { maxKm: 10 }],
  ["Harpreet", "B-", "M", 1987, 32, 240, 180],
  ["Zoya", "O-", "F", 1993, 2.5, 150, 190],
  ["Vikram", "O-", "M", 1980, 6.1, 20, 120],
  ["Anil", "O-", "M", 1998, 9.4, 280, null],
  ["Grace", "O-", "F", 1989, 16, 190, 45],
];

// Extra B+ donors, so that a Blood Bridge group has enough people.
const REGULAR = [
  ["Kunal", "B+", "M", 1990, 3.2, 75, 160], ["Sana", "B+", "F", 1996, 4.1, 190, 210],
  ["Dev", "B+", "M", 1986, 6.7, 330, null], ["Ritu", "B+", "F", 1993, 8.8, 120, 155],
];

const MORE = `Aarav Bhavna Chetan Divya Eshan Fatima Gopal Heena Ishaan Jaya Kabir Leela Manoj Neha
Omkar Pooja Qasim Rekha Sameer Sneha Tarun Uma Varun Wasim Yamini Zubin Amrit Bela Charu Dinesh
Ekta Firoz Gita Hari Indu Jatin Kiran Lokesh Maya Naveen Parul Rohit`.split(/\s+/);

// Two Bombay (Oh) donors, far away, who said they would travel for rare blood.
const RARE_DONORS = [
  ["Rustom", "Oh+", "M", 1984, 60, 45, 300, { maxKm: 300 }],
  ["Anahita", "Oh+", "F", 1991, 140, 200, null, { maxKm: 300 }],
];

/** Invented donors around the given hospital: the first hospital of the demo's city. */
export function sampleDonors(now, hospital = HOSPITALS[0]) {
  const today = indiaDate(now);
  const rows = [...STORY];
  MORE.forEach((name, i) => rows.push([
    name, GROUPS.filter((g) => g !== "B-" && g !== "O-")[i % 6], i % 2 ? "F" : "M", 1970 + ((i * 7) % 34),
    1 + ((i * 37) % 240) / 10, (i * 67) % 360, i % 5 === 0 ? 20 + i : i % 4 === 0 ? null : 130 + i * 5,
  ]));
  rows.push(...REGULAR, ...RARE_DONORS);
  return rows.map(([name, group, sex, birthYear, km, dir, days, extra], i) => ({
    id: `d${String(i + 1).padStart(2, "0")}`,
    name, group, sex, birthYear,
    ...placeAt(hospital, km, dir),
    maxKm: 50,
    weightOk: true,
    consent: true,
    lastDonation: days === null ? null : addDays(today, -days),
    numberStatus: "ok",
    numberWorks: true, // simulation only: a message to a false one fails
    missed: 0,
    openRequest: null,
    lastAskedAt: null,
    ...extra,
  }));
}
