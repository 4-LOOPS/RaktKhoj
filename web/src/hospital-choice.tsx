// Choosing one of a city's hospitals. A big city has many, so past a few there is a search box,
// and only the first few, the matches and the chosen one are shown.
import { useId, useState } from "react";
import type { Lang } from "./donor-text";
import { findHospitals } from "./search";

const SHOWN = 9;

const TEXT = {
  en: {
    search: "Find a hospital",
    hint: (n: number) => `${n} hospitals in this city. Type part of a name to find one.`,
    found: (n: number) => (n === 1 ? "1 hospital found" : `${n} hospitals found`),
    none: "No hospital in this city matches. Try another part of the name.",
  },
  hi: {
    search: "अस्पताल खोजें",
    hint: (n: number) => `इस शहर में ${n} अस्पताल हैं। कोई ढूँढने के लिए उसके नाम का हिस्सा लिखें।`,
    found: (n: number) => (n === 1 ? "1 अस्पताल मिला" : `${n} अस्पताल मिले`),
    none: "इस शहर में कोई अस्पताल इससे मेल नहीं खाता। नाम का कोई और हिस्सा लिखकर देखें।",
  },
};

export function HospitalChoice({ hospitals, chosen, onChoose, legend, lang = "en" }: {
  hospitals: { id: string; name: string }[]; chosen: string; onChoose: (id: string) => void; legend: string; lang?: Lang;
}) {
  const t = TEXT[lang === "hi" ? "hi" : "en"];
  const [query, setQuery] = useState("");
  const id = useId();
  const many = hospitals.length > SHOWN;
  const matches = query.trim() ? findHospitals(hospitals, query) : hospitals.slice(0, SHOWN);
  const picked = hospitals.find((h) => h.id === chosen);
  const shown = picked && !matches.includes(picked) ? [picked, ...matches] : matches;
  return (
    <fieldset>
      <legend>{legend}</legend>
      {many && (
        <>
          <label className="field hospital-search" htmlFor={`${id}-q`}>{t.search}</label>
          <input id={`${id}-q`} className="hospital-search-box" type="search" value={query} autoComplete="off"
            aria-describedby={`${id}-n`} onChange={(e) => setQuery(e.target.value)} />
          <p id={`${id}-n`} className="quiet" aria-live="polite">
            {!query.trim() ? t.hint(hospitals.length) : matches.length ? t.found(matches.length) : t.none}
          </p>
        </>
      )}
      <div className="choices hospital-choices">
        {shown.map((h) => (
          <label key={h.id}><input type="radio" name="hospital" checked={chosen === h.id} onChange={() => onChoose(h.id)} /><span>{h.name}</span></label>
        ))}
      </div>
    </fieldset>
  );
}
