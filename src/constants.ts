export const PLATFORMS = ['linkedin', 'twitter', 'instagram', 'facebook', 'slack'] as const
export const TONES = ['professional', 'casual', 'inspirational', 'educational', 'promotional'] as const
export const LENGTHS = ['short', 'medium', 'long'] as const

/** Networks a social account can be on (SocialAccount::PLATFORMS). */
export const SOCIAL_NETWORKS = ['linkedin', 'twitter', 'facebook', 'instagram', 'threads', 'bluesky', 'youtube'] as const

/** Shown to the assistant wherever post text is written. */
export const MENTION_RULE =
  'To tag a person or company, find them with search_mentions, save them with create_mention, and put the token it returns, @[Name](mention:<id>), in the text. Each network gets its own form of the tag; networks that cannot link it get the plain name.'

/** Shown wherever a post can go to X. */
export const X_RULE =
  'Posting to X (twitter) needs the Team or Custom plan; on other plans the API refuses with an upgrade message, which you should pass on.'
