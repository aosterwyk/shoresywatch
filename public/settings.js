const MIN_FLIGHTS = 1;
const MAX_FLIGHTS = 50;

/** The settings menu of the phone and tablet view. Returns a function to call with each update. */
export function settingsMenu() {
  const find = (id) => document.querySelector(`#${id}`);
  const dialog = find('settings');
  const result = find('result');
  const actions = [find('check-update'), find('restart')];
  let shown = null;
  let max = null;
  let saving = false;
  let restartingFrom = null;

  const draw = () => {
    find('max-flights').textContent = max ?? '-';
    find('fewer').disabled = max === null || max <= MIN_FLIGHTS;
    find('more').disabled = max === null || max >= MAX_FLIGHTS;
    for (const button of actions) button.disabled = restartingFrom !== null;
  };

  async function send(path, body = {}) {
    try {
      const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const reply = await response.json();
      result.textContent = reply.message;
      return { ok: response.ok, ...reply };
    } catch {
      result.textContent = 'Could not reach the app.';
      return { ok: false };
    }
  }

  /** Presses made while saving are sent once that save is done, so the last one wins. */
  async function change(step) {
    max = Math.min(MAX_FLIGHTS, Math.max(MIN_FLIGHTS, max + step));
    draw();
    if (saving) return;
    saving = true;
    let sent;
    do {
      sent = max;
      if (!(await send('/api/max-flights', { value: sent })).ok) {
        max = shown.settings.maxFlights;
        break;
      }
      shown.settings.maxFlights = sent;
    } while (sent !== max);
    saving = false;
    draw();
  }

  async function run(path, waiting) {
    for (const button of actions) button.disabled = true;
    result.textContent = waiting;
    const from = shown?.app.started;
    const reply = await send(path);
    if (reply.restarting) restartingFrom = from;
    draw();
  }

  find('open-settings').addEventListener('click', () => {
    if (restartingFrom === null) result.textContent = '';
    dialog.showModal();
  });
  find('fewer').addEventListener('click', () => change(-1));
  find('more').addEventListener('click', () => change(1));
  find('check-update').addEventListener('click', () => run('/api/update', 'Checking for updates...'));
  find('restart').addEventListener('click', () => run('/api/restart', 'Restarting...'));
  draw();

  return (state) => {
    shown = state;
    const { number, commit } = state.app;
    find('version').textContent = commit ? `${number} (${commit})` : number;
    if (!saving) max = state.settings.maxFlights;
    if (restartingFrom !== null && state.app.started !== restartingFrom) {
      restartingFrom = null;
      result.textContent = 'App restarted.';
    }
    draw();
  };
}
