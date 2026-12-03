import { MAX_PLAYERS, MIN_PLAYERS, createLobby } from '../taraq/lobby.js';

export default {
  name: 'trq',
  title: '🎲 Taraq Ludo',
  usage: [
    ['trq', 'Open a lobby, shuffle the players, then start the Ludo dice game'],
    ['trq <max>', `Same, with a player limit (${MIN_PLAYERS}–${MAX_PLAYERS}), e.g. \`?trq 8\``],
  ],

  async run(message, args) {
    let max = null;
    if (args[0]) {
      max = Number(args[0]);
      if (!Number.isInteger(max) || max < MIN_PLAYERS || max > MAX_PLAYERS) {
        return message.reply(`❌ The player limit must be a whole number from ${MIN_PLAYERS} to ${MAX_PLAYERS}. Example: \`?trq 8\``);
      }
    }
    await createLobby(message, max ?? MAX_PLAYERS, { playLudo: true });
  },
};
