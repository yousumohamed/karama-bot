import { EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { BRAND_COLOR, PREFIX } from '../config.js';
import { fmt, roundInfo, rulesLines, startRound, stopGame } from '../gtn/game.js';
import { buildSetupPanel, leaderboardView, statsView } from '../gtn/panel.js';
import { getGtn, updateGtn } from '../gtn/settings.js';
import { channelWarning } from '../welcome/checks.js';
import { resolveMember, resolveTextChannel } from './args.js';

const NO_ADMIN = '❌ You need the **Manage Server** permission to use this.';

export default {
  name: 'gtn',
  aliases: ['guess'],
  title: '🔢 Guess The Number',
  usage: [
    ['gtn', 'Open the game setup panel'],
    ['gtn start [#channel]', 'Start the game (in a channel, or the one set in the panel)'],
    ['gtn stop', 'Stop the game and reveal the number'],
    ['gtn lb', 'Show the leaderboard'],
    ['gtn stats [@member]', 'Show your (or someone’s) wins and guesses'],
    ['gtn info', 'Show the current round: range, guesses so far, rules'],
  ],

  async run(message, args) {
    const { guild, member } = message;
    const sub = args.shift()?.toLowerCase();
    const isAdmin = member.permissions.has(PermissionFlagsBits.ManageGuild);

    switch (sub) {
      case undefined:
      case 'setup':
      case 'settings':
        if (!isAdmin) return message.reply(NO_ADMIN);
        return message.reply(buildSetupPanel(getGtn(guild.id)));

      case 'start': {
        if (!isAdmin) return message.reply(NO_ADMIN);
        if (args[0]) {
          const channel = resolveTextChannel(message, args[0]);
          if (!channel) return message.reply(`❌ I couldn’t find that channel. Example: \`${PREFIX}gtn start #guess\``);
          updateGtn(guild.id, { channelId: channel.id });
        }
        const { channelId } = getGtn(guild.id);
        if (!channelId) return message.reply(`❌ Tell me where to play: \`${PREFIX}gtn start #channel\``);
        await startRound(guild, { reason: `▶️ A new game was started by ${member}!` });
        const channel = guild.channels.cache.get(channelId);
        return message.reply(`✅ Game started in <#${channelId}>.${channel ? channelWarning(channel) : ''}`);
      }

      case 'stop':
      case 'end': {
        if (!isAdmin) return message.reply(NO_ADMIN);
        if (!getGtn(guild.id).enabled) return message.reply('ℹ️ The game isn’t running.');
        await stopGame(guild, member.id);
        return message.reply('⏹️ Game stopped.');
      }

      case 'lb':
      case 'leaderboard':
      case 'top':
        return message.reply(leaderboardView(guild));

      case 'stats':
      case 'me': {
        const target = (await resolveMember(message, args[0])) ?? member;
        return message.reply(statsView(guild, target));
      }

      case 'info':
      case 'round': {
        const info = roundInfo(guild.id);
        if (!info) return message.reply('ℹ️ No round is running right now.');
        const { settings } = info;
        const rules = rulesLines(settings);
        const embed = new EmbedBuilder()
          .setColor(BRAND_COLOR)
          .setTitle('🔢 Current Round')
          .setDescription(`Guess a number between **${fmt(settings.min)}** and **${fmt(settings.max)}** in <#${settings.channelId}>.`)
          .addFields(
            { name: '🎯 Guesses so far', value: fmt(info.guesses), inline: true },
            { name: '👥 Players', value: fmt(info.players), inline: true },
            { name: '⏱️ Running for', value: info.running, inline: true },
          );
        if (rules.length) embed.addFields({ name: 'Rules', value: rules.join('\n') });
        return message.reply({ embeds: [embed] });
      }

      default:
        return message.reply(`❓ Unknown option. Type \`${PREFIX}help gtn\` to see what \`${PREFIX}gtn\` can do.`);
    }
  },
};
