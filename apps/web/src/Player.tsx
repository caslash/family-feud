import type { Cue, PlayerView } from '@family-feud/types'
import { type FormEvent, useState } from 'react'
import './Player.css'
import { nameOf, otherTeam, TEAMS } from './lib/names'
import { useGame, useSecondsLeft } from './lib/useGame'

const LAST_ROOM = 'feud:player:last'
const MAX_ANSWER = 60

type Send = (type: string, data?: object) => void

/** A player's phone: join, then one big thing to do at a time. */
export function Player() {
  const [roomCode] = useState<string | null>(() => {
    const scanned = new URLSearchParams(window.location.search).get('room')
    return (scanned ?? localStorage.getItem(LAST_ROOM))?.toUpperCase() ?? null
  })
  const [repeat, setRepeat] = useState(0)
  const { view, connected, error, send } = useGame('player', roomCode, (cue: Cue) => {
    if (cue.cue === 'fmDuplicate') setRepeat((n) => n + 1)
  })

  if (!roomCode || (error && !connected && !view) || error?.code === 'ROOM_NOT_FOUND') {
    return (
      <EnterCode
        message={roomCode ? error?.message : undefined}
        onEnter={(code) => {
          localStorage.setItem(LAST_ROOM, code)
          window.location.assign(`/?room=${code}`)
        }}
      />
    )
  }
  if (!view) return <main className="phone phone-message">Joining {roomCode}</main>
  if (!view.me) return <Join view={view} send={send} />

  return (
    <main className="phone" data-team={view.me.teamId}>
      <header>
        <b>{view.me.name}</b>
        <span>
          {view.teams[view.me.teamId].name} {view.teams[view.me.teamId].score}
        </span>
      </header>
      <Turn view={view} send={send} repeat={repeat} />
      {!connected && <p className="phone-offline">Reconnecting</p>}
    </main>
  )
}

function EnterCode({ message, onEnter }: { message?: string; onEnter: (code: string) => void }) {
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code')).trim().toUpperCase()
    if (code) onEnter(code)
  }
  return (
    <main className="phone phone-message">
      <form onSubmit={submit}>
        <h1>Join the game</h1>
        <p>{message ?? 'Enter the code on the TV.'}</p>
        <input
          className="code-input"
          name="code"
          aria-label="Room code"
          maxLength={4}
          autoComplete="off"
          autoCapitalize="characters"
        />
        <button className="big">Join</button>
      </form>
    </main>
  )
}

function Join({ view, send }: { view: PlayerView; send: Send }) {
  const [name, setName] = useState('')
  return (
    <main className="phone phone-message">
      <form onSubmit={(e) => e.preventDefault()}>
        <h1>Who are you?</h1>
        <input
          aria-label="Your name"
          placeholder="Your name"
          maxLength={20}
          autoComplete="given-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <p>{name.trim() ? 'Now pick your team.' : 'Type your name, then pick your team.'}</p>
        {TEAMS.map((id) => (
          <button
            key={id}
            className="big"
            data-team={id}
            disabled={!name.trim()}
            onClick={() => {
              localStorage.setItem(LAST_ROOM, view.roomCode)
              send('JOIN', { name, teamId: id })
            }}
          >
            {view.teams[id].name}
          </button>
        ))}
      </form>
    </main>
  )
}

function Turn({ view, send, repeat }: { view: PlayerView; send: Send; repeat: number }) {
  const me = view.me!
  const other = otherTeam(me.teamId)

  if (view.fastMoney) return <FastMoney view={view} questions={view.fastMoney} send={send} repeat={repeat} />

  if (view.canBuzz) {
    return (
      // Fires on touch, not release: a face-off is won by milliseconds.
      <button className="buzzer" onPointerDown={() => send('BUZZ')} onKeyDown={(e) => e.key === ' ' && send('BUZZ')}>
        Buzz!
      </button>
    )
  }
  if (view.canAnswer) {
    return (
      <AnswerForm
        prompt={view.prompt ?? ''}
        title={view.phase === 'steal' ? 'Answer for your team to steal' : 'Your answer'}
        onSubmit={(text) => send('SUBMIT_ANSWER', { text })}
      />
    )
  }
  if (view.submittedText !== null) {
    return <Wait title={view.submittedText} detail="Survey says" />
  }
  if (view.canDecide) {
    return (
      <div className="choices">
        <h1>You won the face-off</h1>
        <button className="big" onClick={() => send('PLAY')}>
          Play
        </button>
        <button className="big big-plain" onClick={() => send('PASS')}>
          Pass to {view.teams[other].name}
        </button>
      </div>
    )
  }

  switch (view.phase) {
    case 'lobby':
      return (
        <div className="choices">
          <h1>You are in</h1>
          <p>The host will start the game soon.</p>
          <button className="big big-plain" data-team={other} onClick={() => send('JOIN', { name: me.name, teamId: other })}>
            Switch to {view.teams[other].name}
          </button>
        </div>
      )
    case 'faceoffReady':
      return view.teams[me.teamId].upNextId === me.id ? (
        <Wait title="You are up" detail="Step up and get ready to buzz." />
      ) : (
        <Wait title={`Round ${view.roundNumber}`} detail={`${nameOf(view, view.teams[me.teamId].upNextId)} is facing off for your team.`} />
      )
    case 'gameOver':
      return <Wait title={view.winner === me.teamId ? 'You won!' : 'Good game'} detail="Look at the TV." />
    case 'fmSetup':
    case 'fmReady':
    case 'fmAnswering':
    case 'fmReview':
      return <Wait title="Fast Money" detail="The host will tell you if you are playing. Look at the TV." />
    case 'play':
    case 'steal':
    case 'faceoffAnswer':
      return <Wait title={`${nameOf(view, view.activePlayerId)} is answering`} detail={view.prompt ?? ''} />
    default:
      return <Wait title="Look at the TV" detail={view.prompt ?? ''} />
  }
}

const Wait = ({ title, detail }: { title: string; detail: string }) => (
  <div className="wait">
    <h1>{title}</h1>
    <p>{detail}</p>
  </div>
)

function AnswerForm({
  prompt,
  title,
  onSubmit,
  children,
}: {
  prompt: string
  title: string
  onSubmit: (text: string) => void
  children?: React.ReactNode
}) {
  const [text, setText] = useState('')
  return (
    <form
      className="answer-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        onSubmit(text.trim())
        setText('')
      }}
    >
      <h1>{prompt}</h1>
      <label htmlFor="answer">{title}</label>
      <input
        id="answer"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX_ANSWER}
        autoComplete="off"
        autoFocus
        enterKeyHint="send"
      />
      <button className="big" disabled={!text.trim()}>
        Send answer
      </button>
      {children}
    </form>
  )
}

function FastMoney({
  view,
  questions,
  send,
  repeat,
}: {
  view: PlayerView
  questions: NonNullable<PlayerView['fastMoney']>
  send: Send
  repeat: number
}) {
  const seconds = useSecondsLeft(view.clock)
  const [skipped, setSkipped] = useState<number[]>([])
  const [repeatAtStart] = useState(repeat)
  // Skipped questions come back around after the rest.
  const open = questions.map((_, i) => i).filter((i) => !questions[i].answered)
  const queue = [...open.filter((i) => !skipped.includes(i)), ...skipped.filter((i) => open.includes(i))]
  const current = queue[0]
  if (current === undefined) return <Wait title="Done!" detail="Look at the TV." />

  return (
    <>
      <p className="phone-clock">{seconds}</p>
      <AnswerForm
        prompt={questions[current].prompt}
        title={repeat > repeatAtStart ? 'If that was a repeat, try another answer' : `${open.length} to go`}
        onSubmit={(text) => send('SUBMIT_FM_ANSWER', { questionIndex: current, text })}
      >
        {queue.length > 1 && (
          <button
            type="button"
            className="big big-plain"
            onClick={() => setSkipped((s) => [...s.filter((i) => i !== current), current])}
          >
            Skip for now
          </button>
        )}
      </AnswerForm>
    </>
  )
}
