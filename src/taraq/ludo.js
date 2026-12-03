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
const MAX_POINTS = 10;
const games = new Map();

const button = (action, label, emoji, style, disabled = false) =>
  new ButtonBuilder().setCustomId(`taraq:${action}`).setLabel(label).setEmoji(emoji).setStyle(style).setDisabled(disabled);

function activePlayers(game) {
  return game.players.filter((player) => !player.jailed);
}

function currentPlayer(game) {
  return game.players[game.currentIndex];
}

function minimumRemoval(game) {
  return Math.max(1, game.pendingRoll.value - (MAX_POINTS - currentPlayer(game).points));
}

function targetChoices(game, type) {
  if (type === 'jail') return activePlayers(game).filter((p) => p.id !== currentPlayer(game).id && p.points <= Math.min(6, game.pendingRoll.face));
  if (type === 'remove') return activePlayers(game).filter((p) => p.id !== currentPlayer(game).id && p.points >= minimumRemoval(game));
  return game.players.filter((p) => p.jailed && p.jailedByRoll === game.pendingRoll.face);
}

function rollFace(game, player) {
  player.rollCount ??= 0;
  player.usefulRolls ??= 0;
  let face = randomInt(1, 7);
  const others = activePlayers(game).filter((other) => other.id !== player.id);
  if (others.length) {
    const playerRate = player.rollCount ? player.usefulRolls / player.rollCount : 0;
    const otherRate = others.reduce((sum, other) => sum + (other.rollCount ? other.usefulRolls / other.rollCount : 0), 0) / others.length;
    if (playerRate < otherRate && face < 5) face = randomInt(5, 7);
    else if (playerRate > otherRate && face >= 5) face = randomInt(1, 5);
  }
  player.rollCount++;
  if (face >= 5) player.usefulRolls++;
  return face;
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
    jail: `jailed player(s) and kept ${result.kept} remaining points`,
    remove: `removed ${result.value} points from a player and kept ${result.kept} leftover points`,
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
      ? `Shuffled order is ready. **<@${game.players[0].id}>** starts the match.\n\nThere is one die. The active player presses **Roll Dice** and gets one random result from 1 to 6. The bot balances 5/6 rolls across active players to prevent one player getting all the useful rolls. Rolls 1–4 pass the turn; 5 is worth 5 points and 6 is worth 10 points. Scores cannot exceed 10. On a 5 or 6, jail active players with up to the roll face in points (maximum 6); unused roll value is added to your score, up to the 10-point cap. A jailed player opens with the matching roll face.\n\n${playerLines(game)}`
      : game.stage === 'finished'
        ? `**Winner:** ${game.winnerId ? `<@${game.winnerId}>` : 'No winner'}\n\nThe match ends as soon as only one player is not jailed. Jailed players do not wait for rescue after the match ends.\n\n${playerLines(game)}`
        : game.stage === 'action'
          ? `**Turn ${game.turn} • <@${currentPlayer(game).id}> rolled ${game.pendingRoll.face}**\nChoose one action:\n• Keep **${game.pendingRoll.value}** points (score cap: **${MAX_POINTS}**)\n• Jail active players with up to **${Math.min(6, game.pendingRoll.face)}** points; unused roll value goes to you\n• Remove **1–${game.pendingRoll.value}** points from an opponent\n• Open any number of players jailed by a **${game.pendingRoll.face}**\n\n${playerLines(game)}`
          : game.stage === 'amount'
            ? `**Turn ${game.turn} • <@${currentPlayer(game).id}>**\nChoose how many points to remove from <@${game.pendingAction.selectedTargetId}>. Any unused part of the roll goes to your score, up to ${MAX_POINTS} total.\n\n${playerLines(game)}`
            : game.stage === 'target'
            ? `**Turn ${game.turn} • <@${currentPlayer(game).id}>**\nChoose the target${game.pendingAction.type === 'remove' ? '' : 's'} for the **${game.pendingAction.type}** action below.\n\n${playerLines(game)}`
            : `**Turn ${game.turn} • <@${currentPlayer(game).id}>**\nPress **Roll Dice** to roll one random face. You do not choose the result. Rolls 1–4 pass the turn; 5 or 6 gives you action buttons.\n\n${lastTurnLine(game.lastResult)}${playerLines(game)}`)
    .setImage('attachment://taraq-ludo-board.png')
    .setFooter({ text: `5 = 5 points / jail up to 5 • 6 = 10 points / jail up to 6 • Match ${game.stage === 'finished' ? 'complete' : 'in progress'}` });

  let components = [];
  const activeIndicator = game.stage === 'finished' ? null : row(
    button('ludo_turn_indicator', `${currentPlayer(game)?.name ?? 'Player'}'s Round`, '🟢', ButtonStyle.Success).setDisabled(true),
  );
  if (game.stage === 'waiting') {
    components = [activeIndicator, row(button('ludo_start', 'Start Game', '▶️', ButtonStyle.Success))];
  } else if (game.stage === 'rolling') {
    components = [activeIndicator, row(button('ludo_roll', 'Roll Dice', '🎲', ButtonStyle.Primary))];
  } else if (game.stage === 'action') {
    const face = game.pendingRoll.face;
    const value = game.pendingRoll.value;
    const actor = currentPlayer(game);
    const jailTargets = targetChoices(game, 'jail');
    const removeTargets = targetChoices(game, 'remove');
    const prisoners = targetChoices(game, 'open');
    const keepDisabled = actor.points + value > MAX_POINTS;
    const forceActionNote = keepDisabled
      ? `\n\n⚠️ Your score is **${actor.points}/${MAX_POINTS}**. Keeping ${value} would exceed the ${MAX_POINTS}-point limit, so choose **Jail Players** or **Remove Points**.`
      : '';
    embed.setDescription(`${embed.data.description}${forceActionNote}`);
    components = [
      activeIndicator,
      row(
        button('ludo_bank', `Keep ${value} Points`, '💰', ButtonStyle.Success, keepDisabled),
        button('ludo_jail', 'Jail Players', '🔒', ButtonStyle.Danger, !jailTargets.length),
        button('ludo_remove', `Remove 1–${value} Points`, '➖', ButtonStyle.Secondary, !removeTargets.length),
        button('ludo_open', 'Open Players', '🔓', ButtonStyle.Primary, !prisoners.length),
      ),
    ];
  } else if (game.stage === 'amount') {
    const target = game.players.find((player) => player.id === game.pendingAction.selectedTargetId);
    const minAmount = minimumRemoval(game);
    const maxAmount = Math.min(game.pendingRoll.value, target?.points ?? 0);
    const menu = new StringSelectMenuBuilder()
      .setCustomId('taraq:ludo_remove_amount')
      .setPlaceholder(`Choose ${minAmount}–${maxAmount} points to remove`)
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(Array.from({ length: Math.max(0, maxAmount - minAmount + 1) }, (_, index) => {
        const amount = minAmount + index;
        return { label: `${amount} point${amount === 1 ? '' : 's'}`, value: String(amount) };
      }));
    components = [
      activeIndicator,
      row(menu),
      row(button('ludo_cancel_amount', 'Back to Players', '↩️', ButtonStyle.Secondary)),
    ];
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
      activeIndicator,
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
      rollCount: 0,
      usefulRolls: 0,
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

async function applyAction(message, game, type, targetIds = [], removalAmount = null) {
  const actor = currentPlayer(game);
  const { face, value } = game.pendingRoll;
  if (type === 'bank') {
    actor.points = Math.min(MAX_POINTS, actor.points + value);
  } else if (type === 'jail') {
    let jailCost = 0;
    const jailedIds = [];
    for (const id of targetIds) {
      const target = game.players.find((p) => p.id === id);
      if (target && !target.jailed && target.id !== actor.id && target.points <= Math.min(6, face) && jailCost + target.points <= value) {
        target.jailed = true;
        target.jailedByRoll = face;
        jailCost += target.points;
        jailedIds.push(target.id);
      }
    }
    targetIds = jailedIds;
    actor.points = Math.min(MAX_POINTS, actor.points + value - jailCost);
  } else if (type === 'remove') {
    const target = game.players.find((p) => p.id === targetIds[0] && !p.jailed && p.id !== actor.id);
    if (target) {
      const removed = Math.min(removalAmount ?? value, target.points);
      target.points -= removed;
      actor.points = Math.min(MAX_POINTS, actor.points + value - removed);
    }
  } else if (type === 'open') {
    for (const id of targetIds) {
      const target = game.players.find((p) => p.id === id && p.jailed && p.jailedByRoll === face);
      if (!target) continue;
      target.jailed = false;
      target.jailedByRoll = null;
    }
  }
  game.lastResult = {
    ...game.lastResult,
    action: type,
    value: type === 'remove' ? removalAmount : value,
    kept: type === 'remove' ? value - removalAmount : type === 'jail' ? value - targetIds.reduce((sum, id) => sum + (game.players.find((player) => player.id === id)?.points ?? 0), 0) : 0,
    targetIds,
  };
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
    await i.reply(ephemeral('⌛ This Taraq Ludo match has ended or the bot restarted. Start a new `?trq` game.'));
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

  if (action === 'ludo_remove_amount' && i.isStringSelectMenu()) {
    if (game.stage !== 'amount' || game.pendingAction?.actorId !== i.user.id) {
      return i.reply(ephemeral('The point removal selection is no longer active.'));
    }
    const target = targetChoices(game, 'remove').find((player) => player.id === game.pendingAction.selectedTargetId);
    const amount = Number(i.values[0]);
    const minimum = minimumRemoval(game);
    const maximum = Math.min(game.pendingRoll.value, target?.points ?? 0);
    if (!target || !Number.isInteger(amount) || amount < minimum || amount > maximum) {
      return i.reply(ephemeral('Choose a valid removal amount for this player.'));
    }
    game.busy = true;
    try {
      await i.deferUpdate();
      await applyAction(i.message, game, 'remove', [target.id], amount);
    } finally {
      game.busy = false;
    }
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
    if (type === 'jail') {
      const jailCost = selected.reduce((sum, id) => sum + (game.players.find((player) => player.id === id)?.points ?? 0), 0);
      if (jailCost > game.pendingRoll.value) {
        return i.reply(ephemeral(`Those players need ${jailCost} points to jail, but this roll is worth ${game.pendingRoll.value}. Select fewer players; the unused points are kept.`));
      }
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
    if (type === 'remove') {
      game.pendingAction.selectedTargetId = selected[0];
      game.stage = 'amount';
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

  if (action === 'ludo_cancel_amount') {
    if (game.stage !== 'amount') return i.reply(ephemeral('There is no removal amount to go back from.'));
    delete game.pendingAction.selectedTargetId;
    game.pendingAction.page = 0;
    game.stage = 'target';
    await i.update(await gameView(game));
    return true;
  }

  if (action === 'ludo_roll') {
    if (game.stage !== 'rolling') return i.reply(ephemeral('Finish the current dice action first.'));
    game.busy = true;
    try {
      await i.deferUpdate();
      const player = currentPlayer(game);
      const face = rollFace(game, player);
      game.face = face;
      game.lastResult = { playerId: player.id, face };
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
    if (currentPlayer(game).points + game.pendingRoll.value > MAX_POINTS) {
      return i.reply(ephemeral(`Keeping those points would exceed the ${MAX_POINTS}-point limit. Choose **Jail Players** or **Remove Points**.`));
    }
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
    const candidates = targetChoices(game, type);
    if (!candidates.length) return i.reply(ephemeral('There are no valid players for that action right now.'));
    actionMenu(game, type);
    await i.update(await gameView(game));
    return true;
  }

  await i.reply(ephemeral('Unknown Ludo action.'));
  return true;
}
