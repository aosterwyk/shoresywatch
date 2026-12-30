import { maxFlights, saveSetting } from './config.js';
import { update } from './update.js';

/** True when systemd started this process, and so will start it again after it exits. */
export const supervised = () => process.platform === 'linux' && process.ppid === 1 && Boolean(process.env.INVOCATION_ID);

const RESTART_DELAY_MS = 500;

/**
 * The actions behind the settings menu. Each returns [HTTP status, reply],
 * and the reply's message is shown to whoever pressed the button.
 */
export function createControls({ root, config, canRestart = supervised(), exit = () => process.exit(0), pull = update }) {
  let updating = false;
  // Leave time for the reply to reach the browser.
  const restartSoon = () => setTimeout(exit, RESTART_DELAY_MS);

  return {
    restart() {
      if (!canRestart) return [409, { message: 'Not running as a service, so restart it by hand.' }];
      restartSoon();
      return [200, { message: 'Restarting...', restarting: true }];
    },

    async update() {
      if (updating) return [409, { message: 'Already checking for updates.' }];
      updating = true;
      try {
        let detail = '';
        const result = await pull(root, { asked: true, log: (line) => { detail = line; console.log(line); } });
        if (result === 'current') return [200, { message: 'Already up to date.' }];
        if (result === 'off') return [409, { message: 'Updates are turned off for this run.' }];
        if (result === 'not-git') return [409, { message: 'This copy was not set up with git, so it cannot update.' }];
        if (result === 'failed') return [502, { message: detail.replace('Auto-update failed, starting the current version', 'Update failed') }];
        if (!canRestart) return [200, { message: 'Updated. Restart the app by hand to use it.' }];
        restartSoon();
        return [200, { message: 'Updated. Restarting...', restarting: true }];
      } finally {
        updating = false;
      }
    },

    /** Takes effect at the next poll, and is kept in config.json. */
    setMaxFlights({ value } = {}) {
      try {
        maxFlights(value);
      } catch {
        return [400, { message: 'Choose a whole number from 1 to 50.' }];
      }
      try {
        saveSetting(root, 'maxFlights', value);
      } catch (err) {
        console.error(`Could not save config.json: ${err.message}`);
        return [500, { message: 'Could not save config.json.' }];
      }
      config.maxFlights = value;
      return [200, { message: `Showing up to ${value} aircraft.` }];
    },
  };
}
