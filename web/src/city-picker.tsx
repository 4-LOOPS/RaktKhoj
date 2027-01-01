// The list of cities a demo can be set in: a search box, then the cities grouped by state.
import { useId, useState } from "react";
import type { City } from "./api";
import type { Lang } from "./donor-text";
import { findCities } from "./search";
import { START } from "./start-text";

export function CityPicker({ cities, lang, busy, onChoose }: { cities: City[]; lang: Lang; busy: boolean; onChoose: (id: string) => void }) {
  const t = START[lang];
  const hi = lang === "hi";
  const [query, setQuery] = useState("");
  const id = useId();
  const found = findCities(cities, query);
  const states = new Map<string, City[]>();
  for (const c of found) {
    const state = (hi ? c.stateHi : c.state) || c.state || "";
    const list = states.get(state);
    if (list) list.push(c);
    else states.set(state, [c]);
  }
  const { compare } = new Intl.Collator(hi ? "hi" : "en");
  const groups = [...states].sort(([a], [b]) => compare(a, b));
  const name = (c: City) => (hi ? c.hi : c.name);
  return (
    <>
      <label className="field city-search" htmlFor={`${id}-q`}>{t.findCity}</label>
      <input id={`${id}-q`} className="city-search-box" type="search" value={query} autoComplete="off" aria-describedby={`${id}-n`}
        onChange={(e) => setQuery(e.target.value)} />
      <p id={`${id}-n`} className="quiet" aria-live="polite">{found.length ? t.cityCount(found.length, groups.length) : t.noCity}</p>
      <div className="city-groups">
        {groups.map(([state, list]) => (
          <section key={state} className="city-group" aria-label={state}>
            {state && <h3>{state}</h3>}
            <div className="city-list">
              {list.sort((a, b) => compare(name(a), name(b))).map((c) => (
                <button key={c.id} className="btn" disabled={busy} onClick={() => onChoose(c.id)} lang={hi ? "hi" : "en"}>{name(c)}</button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
