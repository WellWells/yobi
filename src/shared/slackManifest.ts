const SLACK_BOT_SCOPES = [
  'app_mentions:read',
  'chat:write',
  'im:history',
  'im:read',
  'im:write',
  'users:read',
  'channels:read',
  'groups:read',
  'commands',
  'files:read',
  'files:write',
] as const;

const SLACK_BOT_EVENTS = ['app_mention', 'message.im'] as const;

export function slackAppManifest(name = 'Yobi', imageDescription = '/image compress | resize | convert'): string {
  return JSON.stringify({
    display_information: { name },
    features: {
      slash_commands: [{ command: '/image', description: imageDescription, usage_hint: 'compress 500KB | resize 1200x800 | convert webp | formats' }],
      app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      bot_user: { display_name: name, always_online: true },
    },
    oauth_config: { scopes: { bot: [...SLACK_BOT_SCOPES] } },
    settings: {
      event_subscriptions: { bot_events: [...SLACK_BOT_EVENTS] },
      interactivity: { is_enabled: true },
      org_deploy_enabled: false,
      socket_mode_enabled: true,
      token_rotation_enabled: false,
    },
  }, null, 2);
}
