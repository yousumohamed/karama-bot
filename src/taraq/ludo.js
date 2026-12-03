import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } from 'discord.js';
import sharp from 'sharp';
import { ROOT, BRAND_COLOR } from '../config.js';
import { ephemeral, row } from '../ui.js';

const ASSET_DIR = path.join(ROOT, 'ludo');
const BACKGROUND = await readFile(path.join(ASSET_DIR, 'Ludo backround.png'));
const FACE_FILES = Object.fromEntries(
  await Promise.all(Array.from({ length: 6 }, async (_, i) => [i + 1, await readFile(path.join(ASSET_DIR, `${['one', 'two', 'three', 'four', 'five', 'six'][i]}.png`))])),
);
const TARGET_PAGE_SIZE = 25;
const games = new Map();

const button = (action, label, emoji, style, disabled = false) =>
  new ButtonBuilder().setCustomId(`taraq:${action}`).setLabel(label).setEmoji(emoji).setStyle(style).setDisabled(disabled);

function activePlayers(game) {
  return game.players.filter((player) => !player.jailed);
}

function currentPlayer(game) {
  return game.players[game.currentIndex];
}

function targetChoices(game, type) {
  if (type === 'jail') return activePlayers(game).filter((p) => p.id !== currentPlayer(game).id);
  if (type === 'remove') return activePlayers(game).filter((p) => p.id !== currentPlayer(game).id && p.points > 0);
  return game.players.filter((p) => p.jailed && p.jailedByRoll === game.pendingRoll.face);
}

const xmlEscape = (value) => String(value).replace(/[<>&"']/g, (char) => ({
  '<': '&lt;',
  '>': '&gt;',
  '&': '&amp;',
  '"': '&quot;',
  "'": '&apos;',
}[char]));

function setNextTurn(game) {
  const active = activePlayers(game);
  if (active.length <= 1) {
    finishGame(game, active[0]?.id ?? null);
    return;
  }
  let index = game.currentIndex;
  do {
    index = (index + 1) % game.players.length;
  } while (game.players[index].jailed);
  game.currentIndex = index;
  game.turn++;
}

function finishGame(game, winnerId) {
  game.stage = 'finished';
  game.winnerId = winnerId;
  game.pendingRoll = null;
  game.pendingAction = null;
}

async function boardImage(game) {
  const faceSize = 330;
  const die = await sharp(FACE_FILES[game.face]).resize(faceSize, faceSize, { fit: 'contain' }).png().toBuffer();
  const namedPlayer = game.stage === 'finished'
    ? game.players.find((player) => player.id === game.winnerId)
    : game.stage === 'waiting'
      ? game.players[0]
      : currentPlayer(game);
  const displayName = (namedPlayer?.name ?? 'Player').slice(0, 32);
  const role = game.stage === 'finished' ? 'WINNER' : game.stage === 'waiting' ? 'FIRST PLAYER' : 'CURRENT PLAYER';
  const fontSize = displayName.length > 20 ? 36 : 46;
  const nameBanner = Buffer.from(
    `<svg width="1080" height="955" xmlns="http://www.w3.org/2000/svg"><rect x="210" y="95" width="660" height="155" rx="28" fill="#12182b" fill-opacity="0.88"/><text x="540" y="148" text-anchor="middle" font-family="Arial,sans-serif" font-size="26" font-weight="700" letter-spacing="4" fill="#a8b5d1">${role}</text><text x="540" y="210" text-anchor="middle" font-family="Arial,sans-serif" font-size="${fontSize}" font-weight="700" fill="#ffffff">${xmlEscape(displayName)}</text></svg>`,
  );
  return sharp(BACKGROUND)
    .resize(1080, 955, { fit: 'cover' })
    .composite([
      { input: die, left: Math.round((1080 - faceSize) / 2), top: 330 },
      { input: nameBanner, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
}

function playerLines(game) {
  return game.players.map((player, i) => {
    const current = game.stage !== 'finished' && game.players[game.currentIndex]?.id === player.id;
    const status = player.jailed ? `🔒 jailed (needs ${player.jailedByRoll} to open)` : `${player.points} points`;
    return `${current ? '▶️ ' : ''}**${i + 1}.** <@${player.id}> — ${status}`;
  }).join('\n');
}

function lastTurnLine(result) {
  if (!result) return '';
  if (result.face < 5) return `Last turn: <@${result.playerId}> rolled **${result.face}** — no action, turn passed.\n\n`;
  const targets = result.targetIds?.length ? `: ${result.targetIds.map((id) => `<@${id}>`).join(', ')}` : '';
  const action = {
    bank: `kept ${result.value} points`,
    jail: 'jailed player(s)',
    remove: `removed ${result.value} points from a player`,
    open: 'opened a jailed player',
  }[result.action] ?? 'completed an action';
  return `Last turn: <@${result.playerId}> rolled **${result.face}** and ${action}${targets}.\n\n`;
}

async function gameView(game) {
  const image = await boardImage(game);
  const embed = new EmbedBuilder()
    .setColor(game.stage === 'finished' ? 0xf1c40f : BRAND_COLOR)
    .setTitle(game.stage === 'finished' ? '🏆 Taraq Ludo — Final Dashboard' : '🎲 Taraq Ludo')
    .setDescription(game.stage === 'waiting'
      ? `Shuffled order is ready. **<@${game.players[0].id}>** starts the match.\n\nThere is one die. The active player presses **Roll Dice** and gets one random result from 1 to 6. Rolls 1–4 pass the turn; 5 is worth 5 points and 6 is worth 10 points.\n\n${playerLines(game)}`
      : game.stage === 'finished'
        ? `**Winner:** ${game.winnerId ? `<@${game.winnerId}>` : 'No winner'}\n\nThe match ends as soon as only one player is not jailed. Jailed players do not wait for rescue after the match ends.\n\n${playerLines(game)}`
        : game.stage === 'action'
          ? `**Turn ${game.turn} • <@${currentPlayer(game).id}> rolled ${game.pendingRoll.face}**\nChoose one action:\n• Keep **${game.pendingRoll.value}** points\n• Jail any number of opponents\n• Remove **${game.pendingRoll.value}** points from an opponent\n• Open any number of players jailed by a **${game.pendingRoll.face}**\n\n${playerLines(game)}`
          : game.stage === 'target'
            ? `**Turn ${game.turn} • <@${currentPlayer(game).id}>**\nChoose the target${game.pendingAction.type === 'remove' ? '' : 's'} for the **${game.pendingAction.type}** action below.\n\n${playerLines(game)}`
            : `**Turn ${game.turn} • <@${currentPlayer(game).id}>**\nPress **Roll Dice** to roll one random face. You do not choose the result. Rolls 1–4 pass the turn; 5 or 6 gives you action buttons.\n\n${lastTurnLine(game.lastResult)}${playerLines(game)}`)
    .setImage('attachment://taraq-ludo-board.png')
    .setFooter({ text: `5 = 5 points / jail any number • 6 = 10 points / jail any number • Match ${game.stage === 'finished' ? 'complete' : 'in progress'}` });

  let components = [];
  if (game.stage === 'waiting') {
    components = [row(button('ludo_start', 'Start Game', '▶️', ButtonStyle.Success))];
  } else if (game.stage === 'rolling') {
    components = [row(button('ludo_roll', 'Roll Dice', '🎲', ButtonStyle.Primary))];
  } else if (game.stage === 'action') {
    const face = game.pendingRoll.face;
    const value = game.pendingRoll.value;
    const opponents = activePlayers(game).filter((p) => p.id !== currentPlayer(game).id);
    const prisoners = game.players.filter((p) => p.jailed && p.jailedByRoll === face);
    components = [row(
      button('ludo_bank', `Keep ${value} Points`, '💰', ButtonStyle.Success),
      button('ludo_jail', 'Jail Players', '🔒', ButtonStyle.Danger, !opponents.length),
      button('ludo_remove', `Remove ${value} Points`, '➖', ButtonStyle.Secondary, !opponents.some((p) => p.points > 0)),
      button('ludo_open', 'Open Players', '🔓', ButtonStyle.Primary, !prisoners.length),
    )];
  } else if (game.stage === 'target') {
    const action = game.pendingAction.type;
    const face = game.pendingRoll.face;
    const choices = targetChoices(game, action);
    const pageCount = Math.max(1, Math.ceil(choices.length / TARGET_PAGE_SIZE));
    const page = Math.min(game.pendingAction.page ?? 0, pageCount - 1);
    game.pendingAction.page = page;
    const pageChoices = choices.slice(page * TARGET_PAGE_SIZE, (page + 1) * TARGET_PAGE_SIZE);
    const multipleAllowed = action === 'open' || action === 'jail';
    const selectedOnPage = game.pendingAction.pageSelections?.[page] ?? [];
    const maxValues = multipleAllowed ? pageChoices.length : 1;
    const placeholder = action === 'jail'
      ? `Choose any number of opponents (${page + 1}/${pageCount})`
      : action === 'remove'
        ? `Choose a match player to remove points from (${page + 1}/${pageCount})`
        : `Choose jailed players to open with a ${face} (${page + 1}/${pageCount})`;
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`taraq:ludo_select_${action}`)
      .setPlaceholder(placeholder)
      .setMinValues(1)
      .setMaxValues(Math.max(1, maxValues))
      .addOptions(pageChoices.map((player) => ({
        label: player.name.slice(0, 100),
        value: player.id,
        description: player.jailed ? `Jailed • ${player.points} points` : `${player.points} points`,
        default: selectedOnPage.includes(player.id),
      })));
    const selectedCount = Object.values(game.pendingAction.pageSelections ?? {}).flat().length;
    const targetButtons = [
      button('ludo_page_prev', 'Previous Players', '⬅️', ButtonStyle.Secondary, page === 0),
      button('ludo_page_next', 'More Players', '➡️', ButtonStyle.Secondary, page >= pageCount - 1),
    ];
    if (multipleAllowed) {
      targetButtons.push(button('ludo_apply_targets', `Apply ${selectedCount} Selected`, '✅', ButtonStyle.Success, selectedCount === 0));
    }
    targetButtons.push(button('ludo_cancel_action', 'Back', '↩️', ButtonStyle.Secondary));
    components = [
      row(menu),
      row(...targetButtons),
    ];
  }

  return {
    embeds: [embed],
    components,
    files: [new AttachmentBuilder(image, { name: 'taraq-ludo-board.png' })],
    attachments: [],
    allowedMentions: { parse: [] },
  };
}

async function updateGameMessage(message, game) {
  if (game.stage === 'finished') games.delete(game.messageId);
  await message.edit(await gameView(game));
}

export async function createLudoGame(message, lobby, order) {
  const game = {
    messageId: message.id,
    hostId: lobby.hostId,
    hostName: lobby.hostName,
    players: order.map((id, index) => ({
      id,
      name: lobby.playerNames?.[id] ?? message.guild.members.cache.get(id)?.displayName ?? `Player ${index + 1}`,
      points: 0,
      jailed: false,
      jailedByRoll: null,
    })),
    currentIndex: 0,
    turn: 1,
    face: 1,
    stage: 'waiting',
    pendingRoll: null,
    pendingAction: null,
    busy: false,
  };
  games.set(message.id, game);
  await updateGameMessage(message, game);
}

function actionMenu(game, type) {
  game.pendingAction = { type, actorId: currentPlayer(game).id, page: 0, pageSelections: {} };
  game.stage = 'target';
}

async function applyAction(message, game, type, targetIds = []) {
  const actor = currentPlayer(game);
  const { face, value } = game.pendingRoll;
  if (type === 'bank') {
    actor.points += value;
  } else if (type === 'jail') {
    for (const id of targetIds) {
      const target = game.players.find((p) => p.id === id);
      if (target && !target.jailed && target.id !== actor.id) {
        target.jailed = true;
        target.jailedByRoll = face;
      }
    }
  } else if (type === 'remove') {
    const target = game.players.find((p) => p.id === targetIds[0] && !p.jailed && p.id !== actor.id);
    if (target) target.points = Math.max(0, target.points - value);
  } else if (type === 'open') {
    for (const id of targetIds) {
      const target = game.players.find((p) => p.id === id && p.jailed && p.jailedByRoll === face);
      if (!target) continue;
      target.jailed = false;
      target.jailedByRoll = null;
    }
  }
  game.lastResult = { ...game.lastResult, action: type, value, targetIds };
  game.pendingRoll = null;
  game.pendingAction = null;
  game.stage = 'rolling';
  setNextTurn(game);
  await updateGameMessage(message, game);
}

export async function handleLudoInteraction(i) {
  if (!i.isButton() && !i.isStringSelectMenu()) return false;
  const action = i.customId.split(':')[1];
  if (!action?.startsWith('ludo_')) return false;
  const game = games.get(i.message.id);
  if (!game) {
    await i.reply(ephemeral('⌛ This Taraq Ludo match has ended or the bot restarted. Start a new `?taraq` game.'));
    return true;
  }
  if (game.busy) {
    await i.reply(ephemeral('⏳ The dice are being rolled. Try again in a moment.'));
    return true;
  }

  if (action === 'ludo_start') {
    if (i.user.id !== game.players[0].id) {
      await i.reply(ephemeral(`Only the first player, <@${game.players[0].id}>, can start the game.`));
      return true;
    }
    if (game.stage !== 'waiting') {
      await i.reply(ephemeral('The Ludo game has already started.'));
      return true;
    }
    game.stage = 'rolling';
    await i.update(await gameView(game));
    return true;
  }

  if (i.user.id !== currentPlayer(game)?.id) {
    await i.reply(ephemeral(`It’s <@${currentPlayer(game)?.id}>'s turn.`));
    return true;
  }

  if (action === 'ludo_page_prev' || action === 'ludo_page_next') {
    if (game.stage !== 'target') return i.reply(ephemeral('There is no player list open right now.'));
    const choices = targetChoices(game, game.pendingAction.type);
    const pages = Math.max(1, Math.ceil(choices.length / TARGET_PAGE_SIZE));
    const currentPage = game.pendingAction.page ?? 0;
    const nextPage = Math.max(0, Math.min(pages - 1, currentPage + (action === 'ludo_page_next' ? 1 : -1)));
    if (game.pendingAction.pageSelections?.[currentPage]) {
      game.pendingAction.pageSelections[currentPage] = game.pendingAction.pageSelections[currentPage].filter((id) => choices.some((player) => player.id === id));
    }
    game.pendingAction.page = nextPage;
    await i.update(await gameView(game));
    return true;
  }

  if (action === 'ludo_apply_targets') {
    if (game.stage !== 'target' || game.pendingAction?.actorId !== i.user.id) {
      return i.reply(ephemeral('There is no target selection to apply.'));
    }
    const type = game.pendingAction.type;
    const selected = [...new Set(Object.values(game.pendingAction.pageSelections ?? {}).flat())]
      .filter((id) => targetChoices(game, type).some((player) => player.id === id));
    if (!selected.length) return i.reply(ephemeral('Select at least one match player first.'));
    game.busy = true;
    try {
      await i.deferUpdate();
      await applyAction(i.message, game, type, selected);
    } finally {
      game.busy = false;
    }
    return true;
  }

  if (action.startsWith('ludo_select_') && i.isStringSelectMenu()) {
    if (game.stage !== 'target' || game.pendingAction?.actorId !== i.user.id) {
      await i.reply(ephemeral('That action is no longer active.'));
      return true;
    }
    const type = game.pendingAction.type;
    const values = i.values;
    const valid = new Set(targetChoices(game, type).map((p) => p.id));
    const selected = values.filter((id) => valid.has(id));
    if (!selected.length) {
      await i.reply(ephemeral('Choose a valid player from this match.'));
      return true;
    }
    const multipleAllowed = type === 'open' || type === 'jail';
    if (multipleAllowed) {
      game.pendingAction.pageSelections ??= {};
      game.pendingAction.pageSelections[game.pendingAction.page ?? 0] = selected;
      await i.update(await gameView(game));
      return true;
    }
    game.busy = true;
    try {
      await i.deferUpdate();
      await applyAction(i.message, game, type, selected);
    } finally {
      game.busy = false;
    }
    return true;
  }

  if (action === 'ludo_cancel_action') {
    if (game.stage !== 'target') return i.reply(ephemeral('There is no target selection to cancel.'));
    game.pendingAction = null;
    game.stage = 'action';
    await i.update(await gameView(game));
    return true;
  }

  if (action === 'ludo_roll') {
    if (game.stage !== 'rolling') return i.reply(ephemeral('Finish the current dice action first.'));
    game.busy = true;
    try {
      await i.deferUpdate();
      const face = randomInt(1, 7);
      game.face = face;
      game.lastResult = { playerId: currentPlayer(game).id, face };
      if (face >= 5) {
        game.pendingRoll = { face, value: face === 5 ? 5 : 10 };
        game.stage = 'action';
      } else {
        setNextTurn(game);
      }
      await updateGameMessage(i.message, game);
    } finally {
      game.busy = false;
    }
    return true;
  }

  if (game.stage !== 'action' || !game.pendingRoll) {
    await i.reply(ephemeral('Press **Roll Dice** first.'));
    return true;
  }

  if (action === 'ludo_bank') {
    game.busy = true;
    try {
      await i.deferUpdate();
      await applyAction(i.message, game, 'bank');
    } finally {
      game.busy = false;
    }
    return true;
  }
  if (action === 'ludo_jail' || action === 'ludo_remove' || action === 'ludo_open') {
    const type = action.slice('ludo_'.length);
    const face = game.pendingRoll.face;
    const candidates = type === 'jail'
      ? activePlayers(game).filter((p) => p.id !== i.user.id)
      : type === 'remove'
        ? activePlayers(game).filter((p) => p.id !== i.user.id && p.points > 0)
        : game.players.filter((p) => p.jailed && p.jailedByRoll === face);
    if (!candidates.length) return i.reply(ephemeral('There are no valid players for that action right now.'));
    actionMenu(game, type);
    await i.update(await gameView(game));
    return true;
  }

  await i.reply(ephemeral('Unknown Ludo action.'));
  return true;
}
