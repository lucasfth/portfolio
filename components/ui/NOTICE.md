# `components/ui` and `components/admin` provenance

`components/ui/{card,badge,button,table,separator}.tsx` come from shadcn/ui and are
unmodified apart from the theme token substitutions described below.

`components/admin/StatsCard.tsx` and `components/admin/ListRow.tsx` are adapted from
the free shadcnblocks.com blocks **stats-card1** and **list2**. They remain subject
to <https://www.shadcnblocks.com/license> and are **not** covered by this
repository's Apache licence.

The adaptations drop the upstream demo content — the fabricated revenue figure,
change percentage and trend icon in stats-card1, and the icon tile, heading and
per-item "View project" button in list2 — because every value on `/admin` is read
from a live source.

`components/admin/SidebarNav.tsx`, `components/admin/ChartCard.tsx`,
`components/admin/DataTable.tsx` and `components/admin/AgendaList.tsx` are adapted
from the free shadcnblocks.com blocks **sidebar1**, **chart-card1**, **data-table1**
and **calendar1** respectively. They remain subject to
<https://www.shadcnblocks.com/license>.

The adaptations drop the upstream demo content — the fabricated navigation links,
area chart with hard-coded series, TanStack Table column definitions and month grid
with Sheet-based event form — because every value on `/admin` is read from a live
source. No new dependencies are added: `lucide-react` and the existing radix-ui
parts are already installed.

## Theme token substitutions in `components/ui`

This theme defines no `primary`, `primary-foreground`, `secondary`,
`secondary-foreground`, `destructive`, `popover` or `input` colour tokens, so the
upstream classes are rewritten onto tokens that exist:

| upstream | this theme |
| --- | --- |
| `primary` | `accent` |
| `primary-foreground` | `accent-foreground` |
| `secondary` | `muted` |
| `secondary-foreground` | `foreground` |
| `input` | `border` |
| `destructive` | `rose-400` |

`--color-accent` is a strong blue here, so neutral hover backgrounds use
`muted` with `text-foreground` rather than `accent`. `--radius-xl` is `2rem`, so
card, button and badge corners use `rounded-[var(--media-radius)]`. Exports and
`data-slot` attributes are unchanged.