import type {
  Award,
  JudgeStatus,
  Player,
  Question,
  Settings,
  Submission,
  Suggestion,
  Team,
  TeamId,
} from './entities.js';

/** The machine's nested state flattened to one name per screen. */
export type Phase =
  | 'lobby'
  | 'faceoffReady'
  | 'buzzerOpen'
  | 'faceoffAnswer'
  | 'controlDecision'
  | 'play'
  | 'steal'
  | 'stealConfirm'
  | 'roundReveal'
  | 'roundOver'
  | 'fmSetup'
  | 'fmReady'
  | 'fmAnswering'
  | 'fmReview'
  | 'gameOver'
  | 'closed';

export interface TeamView extends Team {
  id: TeamId;
  /** In lineup order. */
  players: Player[];
  /** Whose turn it is on this team (also the face-off player). */
  upNextId: string | null;
}

export interface BaseView {
  roomCode: string;
  phase: Phase;
  roundNumber: number;
  multiplier: number;
  teams: Record<TeamId, TeamView>;
  answeringTeam: TeamId | null;
  controllingTeam: TeamId | null;
  activePlayerId: string | null;
  strikes: number;
  bank: number;
  lastAward: Award | null;
  winner: TeamId | null;
  settings: Settings;
  hostConnected: boolean;
  boardConnected: boolean;
  /** Remaining rather than a deadline: phone clocks disagree. */
  clock: { remainingMs: number; totalMs: number } | null;
}

export interface FmHostEntry {
  text: string | null;
  slot: number | null;
  points: number;
  duplicate: boolean;
  judging: boolean;
  suggestion: Suggestion | null;
  revealed: boolean;
}

export interface FmHostView {
  questions: Question[];
  playerIds: [string, string];
  turn: 0 | 1;
  entries: [FmHostEntry[], FmHostEntry[]];
  total: number;
  won: boolean | null;
}

export interface HostView extends BaseView {
  role: 'host';
  question: Question | null;
  submission: Submission | null;
  judge: JudgeStatus;
  canStart: boolean;
  fastMoney: FmHostView | null;
}

/** An unrevealed slot is null: its text never leaves the server. */
export type BoardSlot = { text: string; points: number } | null;

export interface FmBoardView {
  playerIds: [string, string];
  turn: 0 | 1;
  rows: { prompt: string | null; cells: [BoardSlot, BoardSlot] }[];
  /** True while player 2 is up and player 1's column must stay secret. */
  firstColumnHidden: boolean;
  total: number;
  won: boolean | null;
}

export interface BoardView extends BaseView {
  role: 'board';
  prompt: string | null;
  slots: BoardSlot[];
  submission: { playerId: string; text: string } | null;
  fastMoney: FmBoardView | null;
}

export interface PlayerView extends BaseView {
  role: 'player';
  me: Player | null;
  prompt: string | null;
  canBuzz: boolean;
  canAnswer: boolean;
  canDecide: boolean;
  submittedText: string | null;
  /** Only sent to the Fast Money player whose clock is running. */
  fastMoney: { prompt: string; answered: boolean }[] | null;
}

export type GameView = HostView | BoardView | PlayerView;

/** One-off moments for sound and animation. Never carries game state. */
export type Cue =
  | { cue: 'buzzerOpen' }
  | { cue: 'buzz'; teamId: TeamId }
  | { cue: 'reveal'; slotIndex: number }
  | { cue: 'strike'; count: number }
  | { cue: 'steal' }
  | { cue: 'roundWin'; teamId: TeamId | null }
  | { cue: 'fmReveal'; points: number }
  | { cue: 'fmDuplicate'; questionIndex: number }
  | { cue: 'timeUp' }
  | { cue: 'win' };

export interface SessionMessage {
  /** Secret that restores this device's seat after a refresh or sleep. */
  token: string;
  playerId?: string;
}

export type ErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'HOST_TAKEN'
  | 'BAD_REQUEST'
  | 'NO_QUESTIONS';

export interface ErrorMessage {
  code: ErrorCode;
  message: string;
}
