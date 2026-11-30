"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type Widget = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
  reset: (id: string) => void;
};

export const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

export default function Turnstile({ onToken, attempt }: {
  onToken: (token: string) => void;
  attempt: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string>(null);
  const [api, setApi] = useState<Widget>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!api || !container.current || !turnstileSiteKey) return;
    const id = api.render(container.current, {
      sitekey: turnstileSiteKey,
      action: "game_score",
      callback: (token: string) => { setFailed(false); onToken(token); },
      "expired-callback": () => onToken(""),
      "error-callback": () => { setFailed(true); onToken(""); },
      "response-field": false,
    });
    widget.current = id;
    return () => { widget.current = null; api.remove(id); onToken(""); };
  }, [api, onToken]);

  useEffect(() => {
    if (attempt && api && widget.current !== null) api.reset(widget.current);
  }, [api, attempt]);

  if (!turnstileSiteKey) return null;
  return (
    <div className="min-w-0 sm:col-span-2">
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={() => setApi((window as Window & { turnstile?: Widget }).turnstile)}
        onError={() => setFailed(true)} />
      <div ref={container} />
      {failed && <p role="status">Human verification is unavailable. Check that your browser allows Cloudflare Turnstile.</p>}
    </div>
  );
}
