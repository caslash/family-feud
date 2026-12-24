import type {
  BoardView,
  ClientRole,
  Cue,
  ErrorMessage,
  HostView,
  PlayerView,
  SessionMessage,
} from '@family-feud/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'

interface Views {
  host: HostView
  board: BoardView
  player: PlayerView
}

const tokenKey = (role: ClientRole, roomCode: string) => `feud:${role}:${roomCode}`

/** A phone asleep longer than this may be holding a dead connection. */
const STALE_AFTER_MS = 5_000

/**
 * Connects to a room and mirrors what the server says. There are no game rules
 * here: the server sends the whole view after every change, so a reload or a
 * nap needs no special handling beyond reconnecting.
 */
export function useGame<R extends ClientRole>(
  role: R,
  roomCode: string | null,
  onCue?: (cue: Cue) => void,
) {
  const [view, setView] = useState<Views[R] | null>(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<ErrorMessage | null>(null)
  const socketRef = useRef<Socket | null>(null)
  const cueRef = useRef(onCue)
  useEffect(() => {
    cueRef.current = onCue
  })

  useEffect(() => {
    if (!roomCode) return
    const key = tokenKey(role, roomCode)
    const socket = io('/game', {
      autoConnect: false,
      // Read on every attempt, so a reconnect always presents the saved seat.
      auth: (send) => send({ role, roomCode, token: localStorage.getItem(key) ?? undefined }),
      reconnectionDelayMax: 2_000,
    })
    socketRef.current = socket

    socket.on('connect', () => {
      setConnected(true)
      setError(null)
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('connect_error', (e: Error & { data?: ErrorMessage }) => {
      setConnected(false)
      if (e.data) setError(e.data)
    })
    socket.on('SESSION', (s: SessionMessage) => localStorage.setItem(key, s.token))
    socket.on('STATE', (next: Views[R]) => setView(next))
    socket.on('CUE', (cue: Cue) => cueRef.current?.(cue))
    socket.on('ERROR', (e: ErrorMessage) => setError(e))

    let hiddenAt = 0
    const onVisibility = () => {
      if (document.hidden) hiddenAt = Date.now()
      else if (!socket.connected || Date.now() - hiddenAt > STALE_AFTER_MS) {
        socket.disconnect().connect()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    // Deferred so StrictMode's throwaway first mount never claims a seat.
    const start = setTimeout(() => socket.connect())
    return () => {
      clearTimeout(start)
      document.removeEventListener('visibilitychange', onVisibility)
      socket.disconnect()
      socketRef.current = null
      setView(null)
      setConnected(false)
      setError(null)
    }
  }, [role, roomCode])

  const send = useCallback((type: string, data: object = {}) => {
    // Never queue: a buzz or a strike replayed after a reconnect would be wrong.
    if (socketRef.current?.connected) socketRef.current.emit(type, data)
  }, [])

  return { view, connected, error, send, clearError: () => setError(null) }
}

/** Whole seconds left, counted locally from the server's remaining time. */
export function useSecondsLeft(clock: { remainingMs: number } | null): number | null {
  const [left, setLeft] = useState<number | null>(null)
  const remainingMs = clock?.remainingMs ?? null
  useEffect(() => {
    if (remainingMs === null) return
    const endsAt = performance.now() + remainingMs
    const tick = () => setLeft(Math.max(0, Math.ceil((endsAt - performance.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 200)
    return () => {
      clearInterval(timer)
      setLeft(null)
    }
  }, [remainingMs])
  return left
}
