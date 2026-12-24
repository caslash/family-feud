import { Board } from './Board'
import { Host } from './Host'
import { Player } from './Player'

/** Three screens, one per kind of device. */
export default function App() {
  const [, screen, code] = window.location.pathname.split('/')
  if (screen === 'board') return <Board />
  if (screen === 'host') return <Host initialCode={code ?? ''} />
  return <Player />
}
