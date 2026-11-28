"use client";

export default function BotId() {
  // Turnstile is configured only for Cloudflare previews/production. The
  // server remains fail-closed when the public sitekey is unset.
  const sitekey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!sitekey) return null;
  return (
    <div
      className="cf-turnstile"
      data-sitekey={sitekey}
      data-action="game_score"
      data-response-field-name="cf-turnstile-response"
    />
  );
}
