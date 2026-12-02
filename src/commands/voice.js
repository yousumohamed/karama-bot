import { PermissionFlagsBits } from 'discord.js';
import { PREFIX } from '../config.js';
import { leave, resolveVoiceChannel, stayIn, voiceProblem } from '../voice/stay.js';

const NO_ADMIN = '❌ You need the **Manage Server** permission to use this.';

export const join = {
  name: 'join',
  aliases: ['vc'],
  title: '🔊 Voice Channel',
  usage: [
    ['join', 'Join the voice channel you’re in and stay there 24/7'],
    ['join <channel>', 'Join a voice channel by name, ID or #mention, e.g. `?join General`'],
    ['leave', 'Leave the voice channel (the only way to make the bot leave)'],
  ],

  async run(message, args) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) return message.reply(NO_ADMIN);
    const text = args.join(' ');
    const channel = resolveVoiceChannel(message, text);
    if (!channel) {
      return message.reply(
        text
          ? `❌ I couldn’t find a voice channel called \`${text}\`.`
          : `❌ Join a voice channel first, or name one: \`${PREFIX}join General\``,
      );
    }
    const problem = voiceProblem(channel);
    if (problem) return message.reply(`❌ ${problem}`);

    stayIn(channel);
    return message.reply(`🔊 Joined ${channel}. I’ll stay there 24/7 and come back if I get disconnected. Use \`${PREFIX}leave\` to make me leave.`);
  },
};

export const leaveCommand = {
  name: 'leave',
  aliases: ['dc', 'disconnect'],
  hidden: true, // listed under ?join in ?help
  usage: [['leave', 'Leave the voice channel']],

  async run(message) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) return message.reply(NO_ADMIN);
    if (!leave(message.guild)) return message.reply('ℹ️ I’m not in a voice channel.');
    return message.reply(`👋 Left the voice channel. I won’t rejoin until someone uses \`${PREFIX}join\` again.`);
  },
};
