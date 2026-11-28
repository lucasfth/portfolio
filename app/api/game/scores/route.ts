import { submitScore } from "@/lib/game/submit-score";

export const runtime = "nodejs";

export function POST(request: Request) {
  return submitScore(request);
}
