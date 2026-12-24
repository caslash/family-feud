import type { HostView, Phase, Player, Settings, TeamId } from '@family-feud/types'
import { type ReactNode, useRef, useState } from 'react'
import { HostFastMoney } from './HostFastMoney'
import './Host.css'
import { findPlayer, multiplierLabel, nameOf, otherTeam, TEAMS } from './lib/names'
import { usePeek } from './lib/peek'
import { useGame } from './lib/useGame'

export type Send = (type: string, data?: object) => void

const LAST_ROOM = 'feud:host:last'
/** A bounced thumb must not become a second strike; there is no undo. */
const DOUBLE_TAP_MS = 400

/** The emcee's cue card. Sized first for a landscape iPhone Duo held open. */
export function Host({ initialCode }: { initialCode: string }) {
  const [roomCode, setRoomCode] = useState(
    initialCode.toUpperCase() || localStorage.getItem(LAST_ROOM),
  )
  const { view, connected, error, send: emit, clearError } = useGame('host', roomCode)
  const lastSent = useRef({ message: '', at: 0 })
  const send: Send = (type, data) => {
    const message = type + JSON.stringify(data ?? {})
    const now = performance.now()
    if (message === lastSent.current.message && now - lastSent.current.at < DOUBLE_TAP_MS) return
    lastSent.current = { message, at: now }
    emit(type, data)
  }

  const fatal = error?.code === 'ROOM_NOT_FOUND' || error?.code === 'HOST_TAKEN'
  if (!roomCode || (fatal && !connected)) {
    return (
      <HostDoor
        message={roomCode ? error?.message : undefined}
        taken={error?.code === 'HOST_TAKEN'}
        onEnter={(code) => {
          localStorage.setItem(LAST_ROOM, code)
          // A new code reconnects; the same one needs a reload to try again.
          if (code === roomCode) window.location.reload()
          else setRoomCode(code)
        }}
      />
    )
  }
  if (!view) return <main className="card card-message">Connecting to {roomCode}</main>

  return (
    <main className="card" data-phase={view.phase}>
      <Header view={view} connected={connected} send={send} />
      <Body view={view} send={send} />
      {error && (
        <button className="toast" onClick={clearError}>
          {error.message}
        </button>
      )}
    </main>
  )
}

function HostDoor({
  message,
  taken,
  onEnter,
}: {
  message?: string
  taken: boolean
  onEnter: (code: string) => void
}) {
  return (
    <main className="card card-message">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const code = String(new FormData(e.currentTarget).get('code')).trim().toUpperCase()
          if (code) onEnter(code)
        }}
      >
        <h1>Host a game</h1>
        <p>
          {message ?? 'Enter the room code on the TV.'}
          {taken && ' To take over, press Shift + H on the MacBook running the board.'}
        </p>
        <input name="code" aria-label="Room code" autoComplete="off" autoCapitalize="characters" maxLength={4} />
        <button className="action action-go">Start hosting</button>
      </form>
    </main>
  )
}

function Header({ view, connected, send }: { view: HostView; connected: boolean; send: Send }) {
  const [confirming, setConfirming] = useState(false)
  const inRound = view.phase !== 'lobby' && !view.phase.startsWith('fm') && view.phase !== 'gameOver'
  const extra = multiplierLabel(view.multiplier)
  return (
    <header className="card-header">
      <div className="card-half">
        <strong>
          {inRound
            ? `Round ${view.roundNumber}`
            : view.phase === 'lobby'
              ? `Room ${view.roomCode}`
              : view.phase === 'gameOver'
                ? 'Game over'
                : 'Fast Money'}
        </strong>
        {inRound && extra && <span className="tag">{extra}</span>}
        {inRound && <span>Bank {view.bank}</span>}
        {!connected && <span className="tag tag-alert">Reconnecting</span>}
        {connected && !view.boardConnected && <span className="tag tag-alert">TV is disconnected</span>}
      </div>
      <div className="card-half">
        {TEAMS.map((id) => (
          <span key={id} className="score" data-team={id}>
            <span className="score-name">{view.teams[id].name}</span> <b>{view.teams[id].score}</b>
          </span>
        ))}
        <button
          className="end"
          onBlur={() => setConfirming(false)}
          onClick={() => (confirming ? send('HOST_END_GAME') : setConfirming(true))}
        >
          {confirming ? 'Tap to end' : 'End'}
        </button>
      </div>
    </header>
  )
}

function Body({ view, send }: { view: HostView; send: Send }) {
  if (view.phase === 'lobby') return <Lobby view={view} send={send} />
  if (view.phase === 'gameOver' || view.phase === 'closed') return <GameOver view={view} send={send} />
  if (view.phase.startsWith('fm')) return <HostFastMoney view={view} send={send} />
  // A new question or a new answer starts with a clean highlighter.
  return (
    <Round
      key={`${view.roundNumber}:${view.question?.prompt}:${view.submission?.id}:${view.phase}:${view.bank}:${view.strikes}`}
      view={view}
      send={send}
    />
  )
}

/* ---------- a round ---------- */

/** The same width for every answer, so its length gives nothing away. */
const Hidden = () => <span className="hidden-answer" role="img" aria-label="hidden" />

const CAN_JUDGE: Phase[] = ['faceoffAnswer', 'play', 'steal']

function Round({ view, send }: { view: HostView; send: Send }) {
  const [picked, setPicked] = useState<number | null>(null)
  const { peeking, button: peekButton } = usePeek()
  const answers = view.question?.answers ?? []
  const judging = CAN_JUDGE.includes(view.phase)
  const revealing = view.phase === 'roundReveal'
  const suggested = view.submission?.suggestion?.slot ?? null
  // Leftovers go up from the bottom, saving the best for last.
  const fallback = revealing ? answers.findLastIndex((a) => !a.revealed) : (suggested ?? -1)
  const selected = picked ?? fallback
  const selectable = judging || revealing
  const canReveal = selectable && !!answers[selected] && !answers[selected].revealed

  return (
    <div className="card-body">
      <section className="card-half" aria-label="Question and answers">
        <h1 className="question" data-long={(view.question?.prompt.length ?? 0) > 80}>
          {view.question?.prompt}
        </h1>
        <ol className="answers">
          {answers.map((answer, i) => (
            <li key={i}>
              <button
                className="answer"
                disabled={!selectable || answer.revealed}
                aria-pressed={i === selected && !answer.revealed}
                data-revealed={answer.revealed}
                onClick={() => setPicked(i)}
              >
                <span className="answer-rank">{i + 1}</span>
                <span className="answer-text">
                  <span>{answer.revealed || peeking ? answer.text : <Hidden />}</span>
                </span>
                <span className="answer-points">{(answer.revealed || peeking) && answer.points}</span>
              </button>
            </li>
          ))}
        </ol>
        {answers.some((a) => !a.revealed) && peekButton}
      </section>

      <section className="card-half card-live" aria-label="Controls">
        <Now view={view} send={send} />
        <Controls
          view={view}
          send={send}
          revealLabel={canReveal ? `Reveal answer ${selected + 1}` : 'Pick an answer'}
          onReveal={canReveal ? () => send('HOST_REVEAL_ANSWER', { slotIndex: selected }) : undefined}
        />
      </section>
    </div>
  )
}

/** The top of the right half: what is happening and who it is about. */
function Now({ view, send }: { view: HostView; send: Send }) {
  const { teams, phase } = view
  const teamName = (id: TeamId | null) => (id ? teams[id].name : 'Nobody')

  if (phase === 'faceoffReady' || phase === 'buzzerOpen') {
    return (
      <div className="now">
        <h2>{phase === 'faceoffReady' ? 'Bring up the next two players' : 'Buzzers are live'}</h2>
        {TEAMS.map((id) => (
          <Lineup key={id} view={view} team={id} current={teams[id].upNextId} send={send} />
        ))}
      </div>
    )
  }
  if (phase === 'controlDecision') {
    return (
      <div className="now">
        <h2>{teamName(view.controllingTeam)} won the face-off</h2>
        <p>Do they want to play or pass?</p>
      </div>
    )
  }
  if (phase === 'roundReveal' || phase === 'roundOver') {
    const award = view.lastAward
    return (
      <div className="now">
        <h2>
          {award
            ? `${teamName(award.teamId)} ${award.stolen ? 'steal' : 'win'} ${award.points} points`
            : 'Round over'}
        </h2>
        <p>{phase === 'roundReveal' ? 'Show the room what they missed.' : 'Ready when you are.'}</p>
      </div>
    )
  }
  if (phase === 'stealConfirm') {
    return (
      <div className="now">
        <h2>That is on the board</h2>
        <p>Give {teamName(view.answeringTeam)} the steal?</p>
      </div>
    )
  }

  return (
    <div className="now">
      <div className="now-title">
        <h2>
          {phase === 'steal'
            ? `${teamName(view.answeringTeam)} can steal`
            : `${nameOf(view, view.activePlayerId)} is up`}
        </h2>
        {phase === 'play' && (
          <span className="strikes" aria-label={`${view.strikes} strikes`}>
            {[1, 2, 3].map((n) => (
              <i key={n} data-on={n <= view.strikes} />
            ))}
          </span>
        )}
      </div>
      {view.answeringTeam && (
        <Lineup view={view} team={view.answeringTeam} current={view.activePlayerId} send={send} />
      )}
      <Typed view={view} send={send} />
    </div>
  )
}

function Typed({ view, send }: { view: HostView; send: Send }) {
  const { submission, question, judge } = view
  if (!submission) {
    return (
      <p className="typed typed-empty">
        Waiting for {nameOf(view, view.activePlayerId)} to type. If they say it out loud, peek and
        tap the match.
      </p>
    )
  }
  const { suggestion } = submission
  const slot = suggestion?.slot ?? null
  const match = slot === null ? null : question?.answers[slot]
  let verdict: string
  if (!suggestion) verdict = 'Checking the board'
  else if (match?.revealed) verdict = `Already on the board as ${match.text}`
  // By number only: the answer itself is still a secret.
  else if (slot !== null) verdict = `${suggestion.confidence === 'high' ? 'Matches' : 'Might be'} answer ${slot + 1}`
  else if (suggestion.source !== 'none') verdict = 'Not on the board'
  else verdict = judge === 'ready' ? 'No suggestion, your call' : 'Matching is off, your call'

  return (
    <div className="typed">
      <p className="typed-text" data-long={submission.text.length > 22}>
        {submission.text}
      </p>
      <p className="typed-verdict">
        {verdict}
        <button className="link" onClick={() => send('HOST_CLEAR_SUBMISSION')}>
          Let them retype
        </button>
      </p>
    </div>
  )
}

function Lineup({
  view,
  team,
  current,
  send,
}: {
  view: HostView
  team: TeamId
  current: string | null
  send: Send
}) {
  return (
    <div className="lineup" data-team={team} role="group" aria-label={`${view.teams[team].name} lineup`}>
      {view.teams[team].players.map((player) => (
        <button
          key={player.id}
          className="chip"
          aria-pressed={player.id === current}
          data-offline={!player.connected}
          onClick={() => send('HOST_SET_ACTIVE_PLAYER', { playerId: player.id })}
        >
          {player.name}
        </button>
      ))}
    </div>
  )
}

function Controls({
  view,
  send,
  revealLabel,
  onReveal,
}: {
  view: HostView
  send: Send
  revealLabel: string
  onReveal?: () => void
}) {
  const row = (...children: ReactNode[]) => <div className="actions">{children}</div>
  const act = (label: string, type: string, kind = 'go', data?: object, team?: TeamId) => (
    <button key={label} className={`action action-${kind}`} data-team={team} onClick={() => send(type, data)}>
      {label}
    </button>
  )
  const reveal = (
    <button key="reveal" className="action action-go" disabled={!onReveal} onClick={onReveal}>
      {revealLabel}
    </button>
  )

  switch (view.phase) {
    case 'faceoffReady':
      return row(
        act('Different question', 'HOST_SKIP_QUESTION', 'plain'),
        act('Open the buzzers', 'HOST_OPEN_BUZZER'),
      )
    case 'buzzerOpen':
      return row(
        ...TEAMS.map((id) =>
          act(`${view.teams[id].name} buzzed`, 'HOST_AWARD_BUZZ', 'team', { teamId: id }, id),
        ),
      )
    case 'controlDecision':
      return row(act('Pass', 'HOST_PASS', 'plain'), act('Play', 'HOST_PLAY'))
    case 'faceoffAnswer':
    case 'play':
    case 'steal':
      return row(act('Strike', 'HOST_STRIKE', 'strike'), reveal)
    case 'stealConfirm':
      return row(
        act('Undo', 'HOST_CANCEL_STEAL', 'plain'),
        act('Award the steal', 'HOST_CONFIRM_STEAL'),
      )
    case 'roundReveal':
      return row(reveal)
    case 'roundOver':
      return row(act('Next round', 'HOST_NEXT_ROUND'))
    default:
      return null
  }
}

/* ---------- lobby ---------- */

function Lobby({ view, send }: { view: HostView; send: Send }) {
  const [selected, setSelected] = useState<string | null>(null)
  const player = findPlayer(view, selected)
  return (
    <div className="card-body">
      <section className="card-half lobby-teams" aria-label="Teams">
        {TEAMS.map((id) => (
          <LobbyTeam key={id} view={view} team={id} selected={selected} onSelect={setSelected} send={send} />
        ))}
      </section>
      <section className="card-half card-live" aria-label="Game setup">
        {player ? (
          <PlayerEditor view={view} player={player} send={send} onDone={() => setSelected(null)} />
        ) : (
          <SettingsEditor settings={view.settings} judge={view.judge} send={send} />
        )}
        <div className="actions">
          <button className="action action-go" disabled={!view.canStart} onClick={() => send('HOST_START_GAME')}>
            {view.canStart ? 'Start the game' : 'Each team needs a player'}
          </button>
        </div>
      </section>
    </div>
  )
}

function LobbyTeam({
  view,
  team,
  selected,
  onSelect,
  send,
}: {
  view: HostView
  team: TeamId
  selected: string | null
  onSelect: (id: string | null) => void
  send: Send
}) {
  const { name, players } = view.teams[team]
  const rename = (value: string) => value.trim() && send('HOST_SET_TEAM_NAME', { teamId: team, name: value })
  return (
    <div className="lobby-team" data-team={team}>
      <input
        className="team-name"
        key={name}
        defaultValue={name}
        maxLength={20}
        aria-label={`Name of ${name}`}
        enterKeyHint="done"
        onBlur={(e) => rename(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <ol className="lobby-players">
        {players.map((player) => (
          <li key={player.id}>
            <button
              className="chip"
              aria-pressed={player.id === selected}
              data-offline={!player.connected}
              onClick={() => onSelect(player.id === selected ? null : player.id)}
            >
              {player.name}
            </button>
          </li>
        ))}
        {players.length === 0 && <li className="hint">Nobody yet. Players scan the code on the TV.</li>}
      </ol>
    </div>
  )
}

function PlayerEditor({
  view,
  player,
  send,
  onDone,
}: {
  view: HostView
  player: Player
  send: Send
  onDone: () => void
}) {
  const { teamId, id: playerId } = player
  const order = view.teams[teamId].players.findIndex((p) => p.id === playerId)
  const last = view.teams[teamId].players.length - 1
  const move = (index: number, team = teamId) => send('HOST_MOVE_PLAYER', { playerId, teamId: team, index })
  const other = otherTeam(teamId)
  return (
    <div className="now">
      <div className="now-title">
        <h2>{player.name}</h2>
        <button className="link" onClick={onDone}>
          Done
        </button>
      </div>
      <div className="editor">
        <button className="action action-plain" disabled={order === 0} onClick={() => move(order - 1)}>
          Earlier in line
        </button>
        <button className="action action-plain" disabled={order === last} onClick={() => move(order + 1)}>
          Later in line
        </button>
        <button className="action action-plain" onClick={() => move(view.teams[other].players.length, other)}>
          Move to {view.teams[other].name}
        </button>
        <button
          className="action action-plain"
          onClick={() => {
            send('HOST_REMOVE_PLAYER', { playerId })
            onDone()
          }}
        >
          Remove
        </button>
      </div>
    </div>
  )
}

function SettingsEditor({
  settings,
  judge,
  send,
}: {
  settings: Settings
  judge: HostView['judge']
  send: Send
}) {
  const { targetScore, fmGoal, fmSeconds } = settings
  const set = (change: Partial<Settings>) => send('HOST_SET_SETTINGS', change)
  return (
    <div className="now settings">
      <Stepper label="Points to win" value={targetScore} step={50} min={50} max={2000} onChange={(v) => set({ targetScore: v })} />
      <Stepper label="Fast Money goal" value={fmGoal} step={25} min={50} max={500} onChange={(v) => set({ fmGoal: v })} />
      <Stepper label="First player seconds" value={fmSeconds[0]} step={5} min={10} max={120} onChange={(v) => set({ fmSeconds: [v, fmSeconds[1]] })} />
      <Stepper label="Second player seconds" value={fmSeconds[1]} step={5} min={10} max={120} onChange={(v) => set({ fmSeconds: [fmSeconds[0], v] })} />
      <p className="hint">
        {judge === 'ready'
          ? 'Answer matching is on.'
          : judge === 'starting'
            ? 'Answer matching is loading. You can start without it.'
            : 'Answer matching is off. Start the LM Studio server, or judge by hand.'}
      </p>
    </div>
  )
}

function Stepper({
  label,
  value,
  step,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  step: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <span>{label}</span>
      <button aria-label="Less" disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>
        −
      </button>
      <output>{value}</output>
      <button aria-label="More" disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>
        +
      </button>
    </div>
  )
}

/* ---------- the end ---------- */

function GameOver({ view, send }: { view: HostView; send: Send }) {
  const fm = view.fastMoney
  return (
    <div className="card-body">
      <section className="card-half">
        <h1 className="question">{view.winner ? `${view.teams[view.winner].name} win the game` : 'Game over'}</h1>
        {fm?.won != null && (
          <p className="aside">
            {fm.won
              ? `They scored ${fm.total} in Fast Money and took the big prize.`
              : `They scored ${fm.total} in Fast Money, short of ${view.settings.fmGoal}.`}
          </p>
        )}
      </section>
      <section className="card-half card-live">
        <div className="now">
          <h2>Same players, new game?</h2>
          <p>Everyone keeps their team. Scores go back to zero.</p>
        </div>
        <div className="actions">
          <button className="action action-go" onClick={() => send('HOST_PLAY_AGAIN')}>
            Play again
          </button>
        </div>
      </section>
    </div>
  )
}
