import { deleteSection, getSection, setSection } from '../storage.js';

export const LIMITS = {
  maxNumber: 1_000_000_000,
  maxGuesses: 100,
  maxCooldown: 3600,
  winMessage: 500,
};

export const PLACEHOLDER_HELP = '{user} {username} {number} {guesses} {userguesses} {players} {time}';

export const DEFAULT_GTN = {
  enabled: false,
  channelId: null,
  min: 1,
  max: 1000,
  hints: true, // ⬆️ / ⬇️ reaction on wrong guesses
  oneReaction: true, // with hints on, react only ⬆️ / ⬇️ (no ❌) — faster in busy games
  hotCold: false, // 🔥 when a guess is very close
  deleteInvalid: false, // delete messages in the game channel that aren't numbers
  turnMode: false, // nobody can guess twice in a row
  guessLimit: 0, // guesses per member per round, 0 = unlimited
  cooldown: 0, // seconds a member waits between guesses
  autoRestart: true, // start a new round right after someone wins
  winMessage: '🎉 {user} guessed the number **{number}**!',
  winDm: '', // DM sent to the winner; empty = off
  winnerRoleId: null,
  winnerRoleLatestOnly: true, // only the latest winner keeps the role
  round: null, // { number, startedAt }
  lastWinnerId: null,
};

export function getGtn(guildId) {
  return getSection(guildId, 'gtn', DEFAULT_GTN);
}

export function updateGtn(guildId, patch) {
  const settings = { ...getGtn(guildId), ...patch };
  setSection(guildId, 'gtn', settings);
  return settings;
}

// ─── Leaderboard ────────────────────────────────────────────────────────────
// { rounds, users: { [userId]: { wins, guesses } } } — written once per round, when it's won.

const DEFAULT_STATS = { rounds: 0, users: {} };

export const getGtnStats = (guildId) => getSection(guildId, 'gtnStats', DEFAULT_STATS);

/** Adds one finished round: every player's guesses, plus a win for the winner. Returns the winner's totals. */
export function recordRound(guildId, winnerId, guessCounts) {
  const stats = getGtnStats(guildId);
  stats.rounds++;
  for (const [userId, guesses] of guessCounts) {
    const user = (stats.users[userId] ??= { wins: 0, guesses: 0 });
    user.guesses += guesses;
  }
  stats.users[winnerId].wins++;
  setSection(guildId, 'gtnStats', stats);
  return stats.users[winnerId];
}

/** Players sorted by wins, then by fewest guesses. */
export function leaderboard(guildId) {
  return Object.entries(getGtnStats(guildId).users)
    .map(([id, s]) => ({ id, ...s }))
    .filter((s) => s.wins > 0)
    .sort((a, b) => b.wins - a.wins || a.guesses - b.guesses);
}

export function resetGtnStats(guildId) {
  deleteSection(guildId, 'gtnStats');
}
