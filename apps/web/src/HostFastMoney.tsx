import type { FmHostEntry, HostView } from '@family-feud/types'
import { useState } from 'react'
import type { Send } from './Host'
import { nameOf } from './lib/names'
import { usePeek } from './lib/peek'
import { useSecondsLeft } from './lib/useGame'

export function HostFastMoney({ view, send }: { view: HostView; send: Send }) {
  if (view.phase === 'fmSetup' || !view.fastMoney) return <Setup view={view} send={send} />
  return <Run view={view} fm={view.fastMoney} send={send} />
}

function Setup({ view, send }: { view: HostView; send: Send }) {
  const team = view.teams[view.winner ?? 'home']
  const [picked, setPicked] = useState<string[]>([])
  // A team of one plays both turns.
  const solo = team.players.length === 1
  const ids = solo ? [team.players[0].id, team.players[0].id] : picked
  const toggle = (id: string) =>
    setPicked((now) => (now.includes(id) ? now.filter((p) => p !== id) : [...now, id].slice(-2)))
  return (
    <div className="card-body">
      <section className="card-half">
        <h1 className="question">{team.name} play Fast Money</h1>
        <p className="aside">
          Pick two players in the order they will play. Together they need {view.settings.fmGoal}{' '}
          points.
        </p>
      </section>
      <section className="card-half card-live">
        <div className="now">
          <h2>
            {solo
              ? `${team.players[0].name} plays both turns`
              : ids.length === 0
                ? 'Who goes first?'
                : ids.length === 1
                  ? `${nameOf(view, ids[0])}, then who?`
                  : `${nameOf(view, ids[0])}, then ${nameOf(view, ids[1])}`}
          </h2>
          <div className="lineup" data-team={team.id}>
            {team.players.map((p) => (
              <button
                key={p.id}
                className="chip"
                aria-pressed={ids.includes(p.id)}
                data-offline={!p.connected}
                onClick={() => toggle(p.id)}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>
        <div className="actions">
          <button className="action action-plain" onClick={() => send('HOST_SKIP_FAST_MONEY')}>
            Skip Fast Money
          </button>
          <button
            className="action action-go"
            disabled={ids.length !== 2}
            onClick={() => send('HOST_START_FAST_MONEY', { playerIds: ids })}
          >
            Get ready
          </button>
        </div>
      </section>
    </div>
  )
}

const matchLabel = (entry: FmHostEntry): string => {
  if (entry.judging) return 'Checking'
  if (entry.duplicate) return 'Same as the first player'
  if (entry.slot !== null) return `Matches answer ${entry.slot + 1}`
  if (entry.text === null) return 'No answer'
  // The AI never answered, so this is unchecked rather than wrong.
  if (entry.suggestion?.source === 'none') return 'Not checked, peek and pick'
  return 'Not on the board'
}

function Run({
  view,
  fm,
  send,
}: {
  view: HostView
  fm: NonNullable<HostView['fastMoney']>
  send: Send
}) {
  const [picked, setPicked] = useState<number | null>(null)
  const { peeking, button: peekButton } = usePeek()
  const seconds = useSecondsLeft(view.clock)
  const { turn } = fm
  const entries = fm.entries[turn]
  const name = nameOf(view, fm.playerIds[turn])
  const reviewing = view.phase === 'fmReview'

  const next = entries.findIndex((e) => !e.revealed)
  const at = picked !== null && !entries[picked].revealed ? picked : next
  const entry = at >= 0 ? entries[at] : null
  const done = reviewing && next === -1
  const finished = turn === 1 || fm.total >= view.settings.fmGoal

  return (
    <div className="card-body">
      <section className="card-half" aria-label="Fast Money questions">
        <ol className="fm-list">
          {fm.questions.map((question, i) => (
            <li key={i}>
              <button
                className="fm-row"
                disabled={!reviewing || entries[i].revealed}
                aria-pressed={reviewing && i === at}
                data-revealed={entries[i].revealed}
                onClick={() => setPicked(i)}
              >
                <span className="fm-prompt">{question.prompt}</span>
                <span className="fm-typed">{entries[i].text ?? ''}</span>
                <span className="answer-points">{entries[i].revealed ? entries[i].points : ''}</span>
              </button>
            </li>
          ))}
        </ol>
      </section>

      <section className="card-half card-live" aria-label="Controls">
        {view.phase === 'fmReady' && (
          <>
            <div className="now">
              <h2>{name} is up</h2>
              <p>
                {turn === 0
                  ? `Send ${nameOf(view, fm.playerIds[1])} out of the room first.`
                  : `The TV has hidden the first answers. They need ${Math.max(0, view.settings.fmGoal - fm.total)} more points.`}
              </p>
              <p>Questions appear on their phone when you start the clock.</p>
            </div>
            <div className="actions">
              <button className="action action-go" onClick={() => send('HOST_FM_START_CLOCK')}>
                Start {view.settings.fmSeconds[turn]} seconds
              </button>
            </div>
          </>
        )}

        {view.phase === 'fmAnswering' && (
          <>
            <div className="now">
              <h2>{name} is answering</h2>
              <p className="fm-clock">{seconds}</p>
              <p>{entries.filter((e) => e.text !== null).length} of 5 answered</p>
            </div>
            <div className="actions">
              <button className="action action-strike" onClick={() => send('HOST_FM_END_ANSWERING')}>
                Stop the clock
              </button>
            </div>
          </>
        )}

        {reviewing && entry && (
          <>
            <div className="now">
              <div className="now-title">
                <h2>{name} said</h2>
                <span className="fm-total">Total {fm.total}</span>
              </div>
              <div className="typed">
                <p className="typed-text" data-long={(entry.text?.length ?? 0) > 22}>
                  {entry.text ?? 'Nothing'}
                </p>
                <p className="typed-verdict">
                  {matchLabel(entry)}
                </p>
              </div>
              <div className="fm-options" role="group" aria-label="Correct the match">
                {[...fm.questions[at].answers.map((a, slot) => ({ slot: slot as number | null, ...a })), { slot: null, text: 'No match', points: 0 }].map(
                  (option) => (
                    <button
                      key={String(option.slot)}
                      className="answer"
                      aria-pressed={option.slot === entry.slot}
                      onClick={() => send('HOST_FM_SET_SLOT', { questionIndex: at, slot: option.slot })}
                    >
                      <span className="answer-text">
                        <span>{peeking || option.slot === null ? option.text : `Answer ${option.slot + 1}`}</span>
                      </span>
                      <span className="answer-points">
                        {peeking && option.slot !== null && option.points}
                      </span>
                    </button>
                  ),
                )}
              </div>
              {peekButton}
            </div>
            <div className="actions">
              <button
                className="action action-go"
                disabled={entry.judging}
                onClick={() => {
                  setPicked(null)
                  send('HOST_FM_REVEAL', { questionIndex: at })
                }}
              >
                {entry.judging ? 'Checking the board' : `Reveal for ${entry.points}`}
              </button>
            </div>
          </>
        )}

        {done && (
          <>
            <div className="now">
              <h2>{fm.total} points so far</h2>
              <p>
                {fm.total >= view.settings.fmGoal
                  ? 'They made it.'
                  : turn === 0
                    ? `${nameOf(view, fm.playerIds[1])} needs ${view.settings.fmGoal - fm.total} more. The TV hides these answers when you continue.`
                    : `They fell ${view.settings.fmGoal - fm.total} short.`}
              </p>
            </div>
            <div className="actions">
              <button className="action action-go" onClick={() => send('HOST_FM_CONTINUE')}>
                {finished ? 'Finish the game' : `Bring in ${nameOf(view, fm.playerIds[1])}`}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
