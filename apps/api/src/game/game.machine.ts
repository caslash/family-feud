import { setup } from 'xstate';
import { actions } from './game.actions';
import { initialGameContext, type GameContext } from './game.context';
import type { GameEvent } from './game.events';
import { guards } from './game.guards';
import { socketActor, type SocketActorInput } from './game.socket.actor';

/** Builds the machine for one room. The caller creates and starts the actor. */
export function createGameMachine(input: SocketActorInput) {
  return setup({
    types: { context: {} as GameContext, events: {} as GameEvent },
    actions,
    guards,
    actors: { socketActor },
    delays: {
      fmClock: ({ context }) =>
        context.settings.fmSeconds[context.fastMoney?.turn ?? 0] * 1000,
    },
  }).createMachine({
    id: 'game',
    initial: 'lobby',
    context: initialGameContext(input.roomId),

    invoke: { id: 'socket', src: 'socketActor', input },

    on: {
      DISPLAY_PRESENCE: { actions: 'setDisplayPresence' },
      PLAYER_PRESENCE: { actions: 'setPlayerPresence' },
      JOIN: { guard: 'isNewPlayer', actions: 'joinPlayer' },
      JUDGE_RESULT: { actions: 'applyJudgeResult' },
      HOST_SET_TEAM_NAME: { actions: 'setTeamName' },
      HOST_MOVE_PLAYER: { actions: 'movePlayer' },
      HOST_REMOVE_PLAYER: { actions: 'removePlayer' },
      HOST_END_GAME: '.closed',
    },

    states: {
      lobby: {
        on: {
          // Before the game starts players may rename or switch teams.
          JOIN: { actions: 'joinPlayer' },
          HOST_SET_SETTINGS: { actions: 'setSettings' },
          HOST_START_GAME: {
            guard: 'canStartGame',
            actions: 'startGame',
            target: 'roundActive',
          },
        },
      },

      roundActive: {
        initial: 'faceoff',
        on: {
          HOST_SET_ACTIVE_PLAYER: { actions: 'setActivePlayer' },
          HOST_CLEAR_SUBMISSION: { actions: 'clearSubmission' },
        },
        states: {
          faceoff: {
            initial: 'ready',
            states: {
              ready: {
                on: {
                  HOST_SKIP_QUESTION: { actions: 'swapQuestion' },
                  HOST_OPEN_BUZZER: 'buzzerOpen',
                },
              },
              buzzerOpen: {
                entry: 'cueBuzzerOpen',
                on: {
                  BUZZ: {
                    guard: 'isUpNext',
                    actions: ['setAnsweringTeam', 'cueBuzz'],
                    target: 'firstAnswer',
                  },
                  HOST_AWARD_BUZZ: {
                    actions: ['setAnsweringTeam', 'cueBuzz'],
                    target: 'firstAnswer',
                  },
                },
              },
              firstAnswer: {
                on: {
                  SUBMIT_ANSWER: {
                    guard: 'canSubmit',
                    actions: 'submitAnswer',
                  },
                  HOST_REVEAL_ANSWER: [
                    {
                      guard: 'isTopAnswer',
                      actions: [
                        'revealSlotAndBank',
                        'recordFaceoffAnswer',
                        'takeControl',
                        'advanceTurn',
                        'cueReveal',
                      ],
                      target: 'controlDecision',
                    },
                    {
                      guard: 'isUnrevealedSlot',
                      actions: [
                        'revealSlotAndBank',
                        'recordFaceoffAnswer',
                        'advanceTurn',
                        'flipAnsweringTeam',
                        'cueReveal',
                      ],
                      target: 'secondAnswer',
                    },
                  ],
                  HOST_STRIKE: {
                    actions: ['advanceTurn', 'flipAnsweringTeam', 'cueMiss'],
                    target: 'secondAnswer',
                  },
                },
              },
              secondAnswer: {
                on: {
                  SUBMIT_ANSWER: {
                    guard: 'canSubmit',
                    actions: 'submitAnswer',
                  },
                  HOST_REVEAL_ANSWER: [
                    {
                      guard: 'secondBeatsFirst',
                      actions: [
                        'revealSlotAndBank',
                        'takeControl',
                        'advanceTurn',
                        'cueReveal',
                      ],
                      target: 'controlDecision',
                    },
                    {
                      guard: 'isUnrevealedSlot',
                      actions: [
                        'revealSlotAndBank',
                        'giveControlToOther',
                        'advanceTurn',
                        'cueReveal',
                      ],
                      target: 'controlDecision',
                    },
                  ],
                  HOST_STRIKE: [
                    {
                      guard: 'firstTeamHasAnswer',
                      actions: ['giveControlToOther', 'advanceTurn', 'cueMiss'],
                      target: 'controlDecision',
                    },
                    {
                      actions: ['advanceTurn', 'flipAnsweringTeam', 'cueMiss'],
                      target: 'bounceBack',
                    },
                  ],
                },
              },
              // Both missed: alternate teams until somebody is on the board.
              bounceBack: {
                on: {
                  SUBMIT_ANSWER: {
                    guard: 'canSubmit',
                    actions: 'submitAnswer',
                  },
                  HOST_REVEAL_ANSWER: {
                    guard: 'isUnrevealedSlot',
                    actions: [
                      'revealSlotAndBank',
                      'takeControl',
                      'advanceTurn',
                      'cueReveal',
                    ],
                    target: 'controlDecision',
                  },
                  HOST_STRIKE: {
                    actions: ['advanceTurn', 'flipAnsweringTeam', 'cueMiss'],
                  },
                },
              },
              controlDecision: {
                on: {
                  PLAY: {
                    guard: 'isDecidingTeam',
                    target: '#game.roundActive.play',
                  },
                  PASS: {
                    guard: 'isDecidingTeam',
                    actions: 'flipControl',
                    target: '#game.roundActive.play',
                  },
                  HOST_PLAY: '#game.roundActive.play',
                  HOST_PASS: {
                    actions: 'flipControl',
                    target: '#game.roundActive.play',
                  },
                },
              },
            },
          },

          play: {
            initial: 'awaitingGuess',
            entry: 'beginPlay',
            states: {
              awaitingGuess: {
                on: {
                  SUBMIT_ANSWER: {
                    guard: 'canSubmit',
                    actions: 'submitAnswer',
                  },
                  HOST_REVEAL_ANSWER: {
                    guard: 'isUnrevealedSlot',
                    actions: ['revealSlotAndBank', 'advanceTurn', 'cueReveal'],
                    target: 'checkingProgress',
                  },
                  HOST_STRIKE: {
                    actions: ['incrementStrike', 'advanceTurn', 'cueStrike'],
                    target: 'checkingProgress',
                  },
                },
              },
              checkingProgress: {
                always: [
                  {
                    guard: 'isBoardComplete',
                    actions: 'commitBankToController',
                    target: '#game.roundEnd',
                  },
                  { guard: 'reachedMaxStrikes', target: 'steal' },
                  { target: 'awaitingGuess' },
                ],
              },
              steal: {
                initial: 'awaitingStealGuess',
                entry: ['beginSteal', 'cueSteal'],
                states: {
                  awaitingStealGuess: {
                    on: {
                      SUBMIT_ANSWER: {
                        guard: 'canSubmit',
                        actions: 'submitAnswer',
                      },
                      HOST_REVEAL_ANSWER: {
                        guard: 'isUnrevealedSlot',
                        actions: ['stageStealReveal', 'cueReveal'],
                        target: 'confirmingSteal',
                      },
                      HOST_STRIKE: {
                        actions: ['cueMiss', 'commitBankToController'],
                        target: '#game.roundEnd',
                      },
                    },
                  },
                  confirmingSteal: {
                    on: {
                      HOST_CONFIRM_STEAL: {
                        actions: 'commitSteal',
                        target: '#game.roundEnd',
                      },
                      HOST_CANCEL_STEAL: {
                        actions: 'cancelStealReveal',
                        target: 'awaitingStealGuess',
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },

      roundEnd: {
        initial: 'revealingBoard',
        entry: 'cueRoundWin',
        states: {
          revealingBoard: {
            always: { guard: 'isBoardComplete', target: 'checkWin' },
            on: {
              HOST_REVEAL_ANSWER: {
                guard: 'isUnrevealedSlot',
                actions: ['revealSlotOnly', 'cueReveal'],
              },
            },
          },
          checkWin: {
            always: [
              {
                guard: 'targetReached',
                actions: 'setWinner',
                target: '#game.fastMoney',
              },
              { target: 'awaitingNextRound' },
            ],
          },
          awaitingNextRound: {
            on: {
              HOST_NEXT_ROUND: {
                actions: 'startNextRound',
                target: '#game.roundActive',
              },
            },
          },
        },
      },

      // Runs twice, once per player; `fastMoney.turn` says who is up.
      fastMoney: {
        initial: 'setup',
        on: { HOST_SKIP_FAST_MONEY: '#game.gameOver' },
        states: {
          setup: {
            on: {
              HOST_START_FAST_MONEY: {
                guard: 'areWinningPlayers',
                actions: 'startFastMoney',
                target: 'ready',
              },
            },
          },
          ready: { on: { HOST_FM_START_CLOCK: 'answering' } },
          answering: {
            entry: 'startClock',
            exit: 'stopClock',
            always: { guard: 'allFmAnswered', target: 'review' },
            after: { fmClock: { target: 'review', actions: 'cueTimeUp' } },
            on: {
              SUBMIT_FM_ANSWER: [
                { guard: 'isFmRepeat', actions: 'cueFmDuplicate' },
                { guard: 'isOpenFmQuestion', actions: 'submitFmAnswer' },
              ],
              HOST_FM_END_ANSWERING: 'review',
            },
          },
          review: {
            on: {
              HOST_FM_SET_SLOT: {
                guard: 'canEditFmEntry',
                actions: 'setFmSlot',
              },
              HOST_FM_REVEAL: {
                guard: 'canEditFmEntry',
                actions: ['revealFmEntry', 'cueFmReveal'],
              },
              HOST_FM_CONTINUE: [
                {
                  guard: 'isFmFinished',
                  actions: 'settleFastMoney',
                  target: '#game.gameOver',
                },
                {
                  guard: 'allFmRevealed',
                  actions: 'nextFmPlayer',
                  target: 'ready',
                },
              ],
            },
          },
        },
      },

      gameOver: {
        entry: 'cueWin',
        on: { HOST_PLAY_AGAIN: { actions: 'playAgain', target: 'lobby' } },
      },

      closed: { type: 'final' },
    },
  });
}
