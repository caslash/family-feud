# Family Feud

A party game hosted from a MacBook. The TV shows the board, the emcee runs the
game from a cue card on their phone, and players buzz and type answers on
theirs. A local LLM suggests which board answer they meant; the host decides.

## Game night

1. In LM Studio, start the local server (Developer tab, port 1234). Optional:
   without it the host matches answers by hand.
2. Run `npm install` once, then `npm run game`.
3. Connect the TV and open <http://localhost:3000/board> full screen. Click once
   for sound.
4. **Host first:** open the `/host/CODE` address shown on the TV. The first
   device to open it becomes the host.
5. Players scan the QR code.

Everyone must be on the same Wi-Fi. Allow incoming connections if macOS asks.
Many guest networks block devices from reaching each other, so test yours early.

**Host phone.** Built for an iPhone Duo, open and in landscape; other phones
work too. For a full-screen card, use Share, then Add to Home Screen, and open
it from there *before* claiming host (it does not share the seat with Safari).
Set Auto-Lock to Never so the card stays lit.

The card never shows unrevealed answers, since people may look over your
shoulder. It says "Matches answer 2" instead. Hold the peek button to see them.

**If something goes wrong.** Any screen can be refreshed without losing its
place. If the host phone dies, press Shift + H on the board and open the host
address on another device. If the QR code shows the wrong address, run
`PUBLIC_URL=http://192.168.1.20:3000 npm run game`.

## Settings

| Variable | Default |
| --- | --- |
| `PORT` | `3000` |
| `PUBLIC_URL` | This Mac's Wi-Fi address |
| `LLM_URL` | `http://localhost:1234/v1` (any OpenAI-compatible server) |
| `LLM_MODEL` | `google/gemma-4-12b` |

`npm run eval:judge -- <model>` scores a model on labelled answers.
