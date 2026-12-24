import type {
  Award,
  Player,
  Question,
  Settings,
  Submission,
  Suggestion,
  Team,
  TeamId,
} from '@family-feud/types';

export interface FmEntry {
  id: number | null;
  text: string | null;
  slot: number | null;
  status: 'empty' | 'judging' | 'judged';
  suggestion: Suggestion | null;
  /** The host picked the slot, so a late judge result must not change it. */
  overridden: boolean;
  revealed: boolean;
}

export interface FastMoneyState {
  questions: Question[];
  playerIds: [string, string];
  turn: 0 | 1;
  entries: [FmEntry[], FmEntry[]];
  won: boolean | null;
}

export interface GameContext {
  roomCode: string;
  settings: Settings;
  teams: Record<TeamId, Team>;
  hostConnected: boolean;
  boardConnected: boolean;
  players: Record<string, Player>;
  /** Player ids in playing order. */
  lineup: Record<TeamId, string[]>;
  /** Index into each lineup of whoever answers next for that team. */
  turn: Record<TeamId, number>;
  currentQuestion: Question | null;
  /** The team whose player may answer right now, in every answering state. */
  answeringTeam: TeamId | null;
  controllingTeam: TeamId | null;
  strikes: number;
  boardBank: number;
  roundNumber: number;
  faceoffPoints: Record<TeamId, number | null>;
  pendingStealSlot: number | null;
  submission: Submission | null;
  nextSubmissionId: number;
  lastAward: Award | null;
  winner: TeamId | null;
  fastMoney: FastMoneyState | null;
  clock: { endsAt: number; totalMs: number } | null;
}

/** Everything that resets between games; players and settings survive. */
export const freshGame = () => ({
  currentQuestion: null,
  answeringTeam: null,
  controllingTeam: null,
  strikes: 0,
  boardBank: 0,
  roundNumber: 1,
  turn: { home: 0, away: 0 },
  faceoffPoints: { home: null, away: null },
  pendingStealSlot: null,
  submission: null,
  lastAward: null,
  winner: null,
  fastMoney: null,
  clock: null,
});

export function initialGameContext(roomCode: string): GameContext {
  return {
    ...freshGame(),
    roomCode,
    settings: { targetScore: 300, fmSeconds: [30, 35], fmGoal: 200 },
    teams: {
      home: { name: 'Team 1', score: 0 },
      away: { name: 'Team 2', score: 0 },
    },
    hostConnected: false,
    boardConnected: false,
    players: {},
    lineup: { home: [], away: [] },
    nextSubmissionId: 1,
  };
}
