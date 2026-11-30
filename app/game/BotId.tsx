"use client";

import { BotIdClient } from "botid/client";

export default function BotId() {
  return <BotIdClient protect={[{ path: "/api/game/scores", method: "POST" }]} />;
}
