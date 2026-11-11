import { PermissionFlagsBits } from 'discord.js';
import { buildStatusMessage, setStatusSettings, UPDATE_MINUTES, updateStatusMessage } from '../status/status.js';
import { channelWarning } from '../welcome/checks.js';
import { resolveTextChannel } from './args.js';

const NO_ADMIN = '❌ You need the **Manage Server** permission to use this.';

export default {
  name: 'ping',
  aliases: ['status'],
  title: '📶 Bot Status',
  usage: [
    ['ping', 'Show the bot status'],
    ['ping #channel', `Post a new status message there every ${UPDATE_MINUTES} minutes`],
    ['ping off', 'Stop the automatic status posts'],
  ],

  async run(message, args) {
    const { guild, member, client } = message;
    const isAdmin = member.permissions.has(PermissionFlagsBits.ManageGuild);

    if (!args.length) return message.reply(await buildStatusMessage(client));

    if (args[0].toLowerCase() === 'off') {
      if (!isAdmin) return message.reply(NO_ADMIN);
      setStatusSettings(guild.id, { channelId: null });
      return message.reply('✅ Automatic status posts turned off. Old posts are left in the channel.');
    }

    const channel = resolveTextChannel(message, args[0]);
    if (!channel) return message.reply('❌ I couldn’t find that channel. Example: `?ping #bot-status`');
    if (!isAdmin) return message.reply(NO_ADMIN);

    setStatusSettings(guild.id, { channelId: channel.id });
    await updateStatusMessage(client, guild.id);
    return message.reply(`✅ Bot status posted in ${channel}. A new one will be posted every ${UPDATE_MINUTES} minutes.${channelWarning(channel)}`);
  },
};
