import type { BoardSlot, BoardView, Cue, TeamId } from '@family-feud/types'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import './Board.css'
import { multiplierLabel, nameOf, TEAMS } from './lib/names'
import { playCue, unlockSound } from './lib/sound'
import { useGame, useSecondsLeft } from './lib/useGame'

interface SavedRoom {
  roomCode: string
  boardToken: string
}
const ROOM_KEY = 'feud:board'

const savedRoom = (): SavedRoom | null => {
  try {
    return JSON.parse(localStorage.getItem(ROOM_KEY) ?? 'null') as SavedRoom | null
  } catch {
    return null
  }
}

/** The TV. Opens the room, then only ever shows what the server sends. */
export function Board() {
  const [room, setRoom] = useState<SavedRoom | null>(savedRoom)
  const [joinUrl, setJoinUrl] = useState(window.location.origin)
  const [problem, setProblem] = useState<string | null>(null)
  const [soundOn, setSoundOn] = useState(false)
  const [strikes, setStrikes] = useState(0)
  const strikeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const { view, connected, error, send } = useGame('board', room?.roomCode ?? null, (cue: Cue) => {
    playCue(cue)
    if (cue.cue === 'strike') {
      setStrikes(cue.count)
      clearTimeout(strikeTimer.current)
      strikeTimer.current = setTimeout(() => setStrikes(0), 1700)
    }
  })

  useEffect(() => {
    fetch('/api/info')
      .then((r) => r.json())
      .then((info: { publicUrl: string }) => {
        // In development the page and the server use different ports.
        const url = new URL(info.publicUrl)
        if (import.meta.env.DEV) url.port = window.location.port
        setJoinUrl(url.origin)
      })
      .catch(() => {})
  }, [])

  // Open a room the first time, and again if the saved one has closed.
  const roomGone = error?.code === 'ROOM_NOT_FOUND'
  const needsRoom = room === null || roomGone
  useEffect(() => {
    if (!needsRoom) return
    let cancelled = false
    const open = setTimeout(() => {
      fetch('/api/rooms', { method: 'POST' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
        .then((next: SavedRoom) => {
          if (cancelled) return
          localStorage.setItem(ROOM_KEY, JSON.stringify(next))
          setProblem(null)
          setRoom(next)
        })
        .catch(() => setProblem('The game server is not running. Start it, then reload this page.'))
    })
    return () => {
      cancelled = true
      clearTimeout(open)
    }
  }, [needsRoom])

  useEffect(() => {
    const unlock = () => {
      unlockSound()
      setSoundOn(true)
    }
    const onKey = (e: KeyboardEvent) => {
      unlock()
      if (e.shiftKey && e.key.toLowerCase() === 'h' && room) {
        send('BOARD_RELEASE_HOST', { token: room.boardToken })
      }
    }
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', onKey)
    }
  }, [room, send])

  if (!view) return <main className="tv tv-message">{problem ?? 'Opening a room'}</main>

  return (
    <main className="tv" data-phase={view.phase}>
      <Screen view={view} joinUrl={joinUrl} />
      {strikes > 0 && (
        <div className="big-strikes" role="alert" aria-label={`Strike ${strikes}`}>
          {Array.from({ length: strikes }, (_, i) => (
            <span key={i} className="big-x" />
          ))}
        </div>
      )}
      <div className="tv-notices">
        {!soundOn && <span>Click anywhere to turn on sound</span>}
        {!connected && <span>Reconnecting</span>}
        {connected && !view.hostConnected && view.phase !== 'lobby' && <span>The host is reconnecting</span>}
      </div>
    </main>
  )
}

function Screen({ view, joinUrl }: { view: BoardView; joinUrl: string }) {
  if (view.phase === 'lobby') return <Lobby view={view} joinUrl={joinUrl} />
  if (view.phase === 'gameOver') return <GameOver view={view} />
  if (view.fastMoney) return <FastMoney view={view} fm={view.fastMoney} />
  if (view.phase === 'fmSetup') {
    return (
      <div className="tv-center">
        <p className="tv-lead">{view.winner && view.teams[view.winner].name} win the match</p>
        <h1 className="tv-title">Fast Money</h1>
      </div>
    )
  }
  return <Round view={view} />
}

/* ---------- lobby ---------- */

function Lobby({ view, joinUrl }: { view: BoardView; joinUrl: string }) {
  return (
    <div className="tv-lobby">
      <TeamColumn view={view} team="home" />
      <div className="tv-join">
        <h1 className="tv-title">Family Feud</h1>
        <div className="qr">
          <QRCodeSVG value={`${joinUrl}/?room=${view.roomCode}`} size={512} marginSize={2} />
        </div>
        <p className="tv-lead">Scan to play</p>
        <p>
          or go to <b>{joinUrl.replace(/^https?:\/\//, '')}</b> and enter
        </p>
        <p className="room-code">{view.roomCode}</p>
        {!view.hostConnected && (
          <p className="tv-hint">
            Host: open {joinUrl.replace(/^https?:\/\//, '')}/host/{view.roomCode}
          </p>
        )}
      </div>
      <TeamColumn view={view} team="away" />
    </div>
  )
}

function TeamColumn({ view, team }: { view: BoardView; team: TeamId }) {
  const { name, players } = view.teams[team]
  return (
    <section className="team-column" data-team={team}>
      <h2>{name}</h2>
      <ol>
        {players.map((p) => (
          <li key={p.id} data-offline={!p.connected}>
            {p.name}
          </li>
        ))}
      </ol>
    </section>
  )
}

/* ---------- a round ---------- */

function Round({ view }: { view: BoardView }) {
  return (
    <div className="tv-round">
      <ScoreBox view={view} team="home" />
      <div className="bank" aria-label={`Bank ${view.bank}`}>
        {view.bank}
      </div>
      <ScoreBox view={view} team="away" />

      <h1 className="tv-question" data-long={(view.prompt?.length ?? 0) > 70}>
        {view.prompt ?? `Round ${view.roundNumber}`}
      </h1>

      <ol className="slots" style={{ gridTemplateRows: `repeat(${Math.ceil(view.slots.length / 2)}, 1fr)` }}>
        {view.slots.map((slot, i) => (
          <Slot key={`${view.roundNumber}-${i}`} slot={slot} number={i + 1} />
        ))}
      </ol>

      <Caption view={view} />
    </div>
  )
}

function ScoreBox({ view, team }: { view: BoardView; team: TeamId }) {
  const { name, score } = view.teams[team]
  const lit = (view.answeringTeam ?? view.controllingTeam) === team
  return (
    <section className="score-box" data-team={team} data-lit={lit}>
      <h2>{name}</h2>
      <p>{score}</p>
    </section>
  )
}

function Slot({ slot, number }: { slot: BoardSlot; number: number }) {
  return (
    <li className="slot" data-open={slot !== null}>
      <div className="slot-flap">
        <div className="slot-front">
          <span>{number}</span>
        </div>
        <div className="slot-back">
          <span className="slot-text" data-long={(slot?.text.length ?? 0) > 16}>
            {slot?.text}
          </span>
          <b>{slot?.points}</b>
        </div>
      </div>
    </li>
  )
}

/** One line under the board that says what everyone is waiting for. */
function Caption({ view }: { view: BoardView }) {
  const { phase, teams, submission } = view
  const team = (id: TeamId | null) => (id ? teams[id].name : '')
  const active = nameOf(view, view.activePlayerId)
  const extra = multiplierLabel(view.multiplier)

  if (submission) {
    return (
      <p className="caption" data-team={view.answeringTeam}>
        {nameOf(view, submission.playerId)} says <b className="said">{submission.text}</b>
      </p>
    )
  }
  let text = ''
  switch (phase) {
    case 'faceoffReady':
      text = `${nameOf(view, teams.home.upNextId)} faces ${nameOf(view, teams.away.upNextId)}${extra ? `. ${extra}!` : ''}`
      break
    case 'buzzerOpen':
      text = 'Hit your buzzer!'
      break
    case 'faceoffAnswer':
    case 'play':
      text = `${active}, your answer?`
      break
    case 'controlDecision':
      text = `${team(view.controllingTeam)}: play or pass?`
      break
    case 'steal':
      text = `${team(view.answeringTeam)} can steal. ${active} answers for the team.`
      break
    case 'roundReveal':
    case 'roundOver':
      text = view.lastAward
        ? `${team(view.lastAward.teamId)} ${view.lastAward.stolen ? 'steal' : 'win'} ${view.lastAward.points} points`
        : ''
  }
  return (
    <p className="caption" data-team={view.answeringTeam ?? view.controllingTeam}>
      <span>{text}</span>
      {phase === 'play' && (
        <span className="caption-strikes" aria-label={`${view.strikes} strikes`}>
          {[1, 2, 3].map((n) => (
            <i key={n} className="big-x" data-on={n <= view.strikes} />
          ))}
        </span>
      )}
    </p>
  )
}

/* ---------- fast money ---------- */

function FastMoney({ view, fm }: { view: BoardView; fm: NonNullable<BoardView['fastMoney']> }) {
  const seconds = useSecondsLeft(view.clock)
  return (
    <div className="tv-fm">
      <header>
        {fm.playerIds.map((id, i) => (
          <h2 key={i} data-up={fm.turn === i}>
            {nameOf(view, id)}
          </h2>
        ))}
      </header>
      <ol>
        {fm.rows.map((row, i) => (
          <li key={i}>
            {row.cells.map((cell, turn) => (
              <div key={turn} className="fm-cell" data-open={cell !== null}>
                <span className="slot-text" data-long={(cell?.text.length ?? 0) > 16}>
                  {cell && (cell.text || 'No answer')}
                </span>
                <b>{cell?.points}</b>
              </div>
            ))}
            <p>{row.prompt}</p>
          </li>
        ))}
      </ol>
      <footer>
        {seconds !== null ? (
          <p className="tv-clock">{seconds}</p>
        ) : (
          <p className="tv-total">
            {fm.firstColumnHidden ? 'Get ready' : `${fm.total} of ${view.settings.fmGoal}`}
          </p>
        )}
      </footer>
    </div>
  )
}

function GameOver({ view }: { view: BoardView }) {
  const fm = view.fastMoney
  return (
    <div className="tv-center" data-team={view.winner}>
      <h1 className="tv-title">{view.winner ? `${view.teams[view.winner].name} win!` : 'Game over'}</h1>
      <p className="tv-lead">
        {TEAMS.map((id) => `${view.teams[id].name} ${view.teams[id].score}`).join(', ')}
      </p>
      {fm?.won != null && (
        <p className="tv-lead">
          {fm.won ? `And ${fm.total} points in Fast Money!` : `${fm.total} points in Fast Money`}
        </p>
      )}
    </div>
  )
}
