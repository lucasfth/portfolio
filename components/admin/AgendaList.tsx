// Adapted from the event-list part of the free shadcnblocks.com block calendar1.
// See components/ui/NOTICE.md for provenance and licensing. The original rendered
// a month grid with Sheet-based event forms; this adapts the ordered list shape
// for the /admin calendar agenda, parsing time prefixes from string lines.

// Matches HH:MM optionally followed by (a single hyphen or en dash, with
// optional surrounding spaces)HH:MM, then optional rest. The first group is the
// whole time span exactly as written, so the rendered time keeps the original
// separator and spacing; groups 2 and 3 are the start and end times, validated
// separately.
const TIME_PATTERN = /^((\d{2}:\d{2})(?:\s*([-–])\s*(\d{2}:\d{2}))?)(?:\s+(.*))?$/;

// Hours 00-23 and minutes 00-59 are the only valid times; anything else is
// shown as the whole line, unchanged.
const validTime = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
};

export default function AgendaList({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;

  return (
    <ol className="space-y-2">
      {lines.map((line, i) => {
        const match = TIME_PATTERN.exec(line);
        if (match) {
          const [, time, start, , end, rest] = match;
          if (!validTime(start) || (end && !validTime(end))) {
            return (
              <li key={i} className="text-sm text-foreground/80">
                {line}
              </li>
            );
          }
          return (
            <li key={i} className="flex gap-3 text-sm">
              <span className="shrink-0 font-mono tabular-nums text-muted-foreground">{time}</span>
              {rest ? <span className="text-foreground/80">{rest}</span> : null}
            </li>
          );
        }
        return (
          <li key={i} className="text-sm text-foreground/80">
            {line}
          </li>
        );
      })}
    </ol>
  );
}
