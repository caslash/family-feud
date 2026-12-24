import type { BaseView, Player, TeamId } from '@family-feud/types'

export const TEAMS: TeamId[] = ['home', 'away']

export const otherTeam = (team: TeamId): TeamId => (team === 'home' ? 'away' : 'home')

export const findPlayer = (view: BaseView, id: string | null | undefined): Player | undefined =>
  id ? TEAMS.flatMap((t) => view.teams[t].players).find((p) => p.id === id) : undefined

export const nameOf = (view: BaseView, id: string | null | undefined): string =>
  findPlayer(view, id)?.name ?? 'Nobody'

export const multiplierLabel = (multiplier: number): string | null =>
  multiplier === 2 ? 'Double points' : multiplier === 3 ? 'Triple points' : null
