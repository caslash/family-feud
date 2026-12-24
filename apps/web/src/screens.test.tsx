import type { BaseView, HostView, PlayerView } from '@family-feud/types'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Host } from './Host'
import { Player } from './Player'

const game = vi.hoisted(() => ({ view: null as unknown, send: vi.fn() }))
vi.mock('./lib/useGame', () => ({
  useGame: () => ({ view: game.view, connected: true, error: null, send: game.send, clearError: () => {} }),
  useSecondsLeft: () => 12,
}))

const player = (id: string, name: string, teamId: 'home' | 'away') => ({ id, name, teamId, connected: true })
const base: BaseView = {
  roomCode: 'BCDF',
  phase: 'play',
  roundNumber: 1,
  multiplier: 1,
  teams: {
    home: { id: 'home', name: 'Reds', score: 0, players: [player('p1', 'Maya', 'home'), player('p2', 'Leo', 'home')], upNextId: 'p1' },
    away: { id: 'away', name: 'Blues', score: 0, players: [player('p3', 'Sam', 'away')], upNextId: 'p3' },
  },
  answeringTeam: 'home',
  controllingTeam: 'home',
  activePlayerId: 'p1',
  strikes: 1,
  bank: 40,
  lastAward: null,
  winner: null,
  settings: { targetScore: 300, fmSeconds: [30, 35], fmGoal: 200 },
  hostConnected: true,
  boardConnected: true,
  clock: null,
}

const hostView = (change: Partial<HostView> = {}): HostView => ({
  ...base,
  role: 'host',
  judge: 'ready',
  canStart: true,
  fastMoney: null,
  question: {
    prompt: 'Name a pet',
    answers: [
      { text: 'Dog', points: 40, revealed: true },
      { text: 'Cat', points: 30, revealed: false },
      { text: 'Fish', points: 10, revealed: false },
    ],
  },
  submission: {
    id: 1,
    playerId: 'p1',
    text: 'kitty',
    status: 'judged',
    suggestion: { slot: 1, source: 'ai', confidence: 'high' },
  },
  ...change,
})
const playerView = (change: Partial<PlayerView> = {}): PlayerView => ({
  ...base,
  role: 'player',
  me: player('p1', 'Maya', 'home'),
  prompt: 'Name a pet',
  canBuzz: false,
  canAnswer: false,
  canDecide: false,
  submittedText: null,
  fastMoney: null,
  ...change,
})

beforeEach(() => {
  game.send.mockReset()
  localStorage.clear()
  window.history.replaceState(null, '', '/?room=BCDF')
})

describe('host card', () => {
  it('highlights the suggestion and reveals it on confirm', () => {
    game.view = hostView()
    render(<Host initialCode="BCDF" />)
    expect(screen.getByRole('button', { name: /^2/, pressed: true })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reveal answer 2' }))
    expect(game.send).toHaveBeenCalledWith('HOST_REVEAL_ANSWER', { slotIndex: 1 })
  })

  it('only selects when an answer is tapped, so a stray thumb reveals nothing', () => {
    game.view = hostView()
    render(<Host initialCode="BCDF" />)
    fireEvent.click(screen.getByRole('button', { name: /^3/ }))
    expect(game.send).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Reveal answer 3' }))
    expect(game.send).toHaveBeenCalledWith('HOST_REVEAL_ANSWER', { slotIndex: 2 })
  })

  it('hides unrevealed answers except while the peek button is held', () => {
    game.view = hostView()
    const { container } = render(<Host initialCode="BCDF" />)
    expect(container).toHaveTextContent('Dog') // already on the TV
    expect(container).toHaveTextContent('Matches answer 2')
    expect(container).not.toHaveTextContent(/Cat|Fish/)
    fireEvent.pointerDown(screen.getByRole('button', { name: /Hold to peek/ }))
    expect(container).toHaveTextContent('Cat')
    fireEvent.pointerUp(window)
    expect(container).not.toHaveTextContent(/Cat|Fish/)
  })

  it('hides Fast Money answers too', () => {
    const blank = { text: null, slot: null, points: 0, duplicate: false, judging: false, suggestion: null, revealed: false }
    const unchecked = { ...blank, text: 'puppy', suggestion: { slot: null, source: 'none' as const, confidence: 'low' as const } }
    const entries = [{ ...blank, text: 'kitty', slot: 0, points: 40 }, unchecked, blank, blank, blank]
    const question = { prompt: 'Pet?', answers: [{ text: 'Cat', points: 40, revealed: false }] }
    game.view = hostView({
      phase: 'fmReview',
      fastMoney: { questions: Array(5).fill(question), playerIds: ['p1', 'p2'], turn: 0, entries: [entries, entries], total: 0, won: null },
    })
    const { container } = render(<Host initialCode="BCDF" />)
    expect(container).toHaveTextContent('Matches answer 1')
    fireEvent.click(screen.getByRole('button', { name: /puppy/ }))
    expect(container).toHaveTextContent('Not checked, peek and pick')
    expect(container).not.toHaveTextContent('Not on the board')
    expect(container).not.toHaveTextContent('Cat')
    fireEvent.pointerDown(screen.getByRole('button', { name: /Hold to peek/ }))
    expect(container).toHaveTextContent('Cat')
  })

  it('will not reveal an answer that is already up', () => {
    game.view = hostView({
      submission: { ...hostView().submission!, suggestion: { slot: 0, source: 'exact', confidence: 'high' } },
    })
    render(<Host initialCode="BCDF" />)
    expect(screen.getByText(/Already on the board as Dog/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pick an answer' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Strike' }))
    fireEvent.click(screen.getByRole('button', { name: 'Strike' })) // a double tap
    expect(game.send).toHaveBeenCalledExactlyOnceWith('HOST_STRIKE', undefined)
  })
})

describe('player phone', () => {
  it('buzzes on touch rather than release', () => {
    game.view = playerView({ canBuzz: true })
    render(<Player />)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Buzz!' }))
    expect(game.send).toHaveBeenCalledWith('BUZZ')
  })

  it('sends a typed answer', () => {
    game.view = playerView({ canAnswer: true })
    render(<Player />)
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: ' kitty ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    expect(game.send).toHaveBeenCalledWith('SUBMIT_ANSWER', { text: 'kitty' })
  })

  it('brings skipped Fast Money questions back at the end', () => {
    game.view = playerView({
      phase: 'fmAnswering',
      fastMoney: [
        { prompt: 'One', answered: false },
        { prompt: 'Two', answered: true },
        { prompt: 'Three', answered: false },
      ],
    })
    render(<Player />)
    const skip = () => fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    expect(screen.getByRole('heading', { name: 'One' })).toBeInTheDocument()
    skip()
    expect(screen.getByRole('heading', { name: 'Three' })).toBeInTheDocument()
    skip()
    expect(screen.getByRole('heading', { name: 'One' })).toBeInTheDocument()
  })
})
