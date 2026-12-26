/** Static Markdown copy for otherwise live pages, rendered by Blood at build time. */
export const bitcoinCopy = `## How donations work

Donations are optional and support the work published on this site. Use Bitcoin mainnet only, and choose your own amount. Before sending, review the destination address and the network fee in your own wallet.

The displayed address is fetched live from \`/api/bitcoin\`, so fetch a fresh value when you are ready to send rather than reusing a cached one. A new address is issued only once a confirmed payment is visible on the public Bitcoin blockchain, and previously issued addresses stay valid. If the endpoint answers HTTP 503, donations are temporarily unavailable; it is worth trying again later. Bitcoin transactions and amounts are public.`;

export const statsCopy = `## What is stored

- The page path, for example /blog/some-post.
- The referrer host when a link from another site is followed.
- The short browser time zone region, for example Copenhagen. Cloud hosts and agents often send nothing.
- Whether a submitted beacon has a bot-like user agent. This can be spoofed; crawlers that do not run JavaScript are not counted. Referrer hosts and time zone labels appear in the public lists on this page.
- A keyed IP hash that rotates at Copenhagen midnight, used to estimate daily unique network addresses, including bots. Shared networks can merge visitors; changing networks can count one person twice. No raw IP address is stored.

**No raw IP addresses or cookies. IP hashes are pseudonymous, not anonymous. Hosting and database providers process requests.**`;

export const gameIntroCopy = `Write one incident report. Each cleared rule reveals another, and every earlier rule stays live. The UTC clock changes the challenge every five minutes, and the anchor word changes every day.`;

export const gameAgentCopy = `Agents can play too. Read [the agent guide](/game.md) for the JSON API. Leaderboard entries require the browser bot check. Paid entries are closed. You can [donate](/bitcoin) separately.`;

export const gameRulesCopy = `One best score per nickname each UTC day. Higher rule count ranks first; time breaks ties.`;
