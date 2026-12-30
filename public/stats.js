import { airlineName } from './format.js';

const REFRESH_MS = 10_000;

/** The Stats tab. Returns a function to call on every frame while the tab is showing. */
export function statsView() {
  const find = (id) => document.querySelector(`#${id}`);
  let asked = 0;

  function fill(list, rows) {
    list.replaceChildren(...rows.map(([name, count]) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      const number = document.createElement('span');
      label.textContent = name;
      number.textContent = count;
      item.append(label, number);
      return item;
    }));
  }

  async function load() {
    try {
      const response = await fetch('/api/stats');
      if (!response.ok) return;
      const { since, airlines, types, noAirline } = await response.json();
      find('since').textContent = `Since ${new Date(since).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
      fill(find('top-airlines'), airlines.map((a) => [airlineName(a), a.count]));
      fill(find('top-types'), types.map((t) => [t.name, t.count]));
      find('no-airline').textContent = noAirline;
    } catch {
      // Asked again shortly; what is on screen stays.
    }
  }

  return () => {
    if (Date.now() - asked < REFRESH_MS) return;
    asked = Date.now();
    load();
  };
}
