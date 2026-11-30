import { fetchLeaderboard, isSetupError } from "@/lib/game/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store" };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const requestedDate = searchParams.get("date");
  const date = requestedDate ?? new Date().toISOString().slice(0, 10);
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (
    !DATE_PATTERN.test(date) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    return Response.json(
      { error: "invalid_date", message: "Use a real UTC date in YYYY-MM-DD form." },
      { status: 400, headers: HEADERS }
    );
  }

  try {
    const scores = await fetchLeaderboard(date);
    return Response.json(
      {
        date,
        scores: scores.map(({ displayNickname, level, elapsedMs, createdAt }) => ({
          displayNickname,
          level,
          elapsedMs,
          createdAt,
        })),
      },
      { headers: HEADERS }
    );
  } catch (error) {
    const setupError = isSetupError(error);
    return Response.json(
      {
        error: "leaderboard_unavailable",
        message: setupError
          ? "The leaderboard is not set up yet."
          : "Portfolio leaderboard is temporarily unavailable.",
      },
      { status: 503, headers: HEADERS }
    );
  }
}
