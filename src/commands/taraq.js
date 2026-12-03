import { MAX_PLAYERS, MIN_PLAYERS, createLobby } from '../taraq/lobby.js';

export default {
  name: 'taraq',
  title: '🎲 Taraq Shuffle',
  usage: [
    ['taraq', 'Open a lobby and shuffle players into a random order; does not start Ludo'],
    ['taraq <max>', `Same, with a player limit (${MIN_PLAYERS}–${MAX_PLAYERS}), e.g. \`?taraq 8\``],
  ],

  async run(message, args) {
    let max = null;
    if (args[0]) {
      max = Number(args[0]);
      if (!Number.isInteger(max) || max < MIN_PLAYERS || max > MAX_PLAYERS) {
        return message.reply(`❌ The player limit must be a whole number from ${MIN_PLAYERS} to ${MAX_PLAYERS}. Example: \`?taraq 8\``);
      }
    }
    await createLobby(message, max ?? MAX_PLAYERS);
  },
};
