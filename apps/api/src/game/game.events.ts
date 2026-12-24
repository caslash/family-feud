import type {
  Question,
  Settings,
  Suggestion,
  TeamId,
} from '@family-feud/types';

/** Events the server raises itself. Never accepted off the wire. */
export type ServerEvent =
  | { type: 'DISPLAY_PRESENCE'; role: 'host' | 'board'; connected: boolean }
  | { type: 'PLAYER_PRESENCE'; playerId: string; connected: boolean }
  | { type: 'JUDGE_RESULT'; submissionId: number; suggestion: Suggestion };

/** `playerId` is always filled in from the socket, never the payload. */
export type PlayerEvent =
  | { type: 'JOIN'; playerId: string; name: string; teamId: TeamId }
  | { type: 'BUZZ'; playerId: string }
  | { type: 'PLAY'; playerId: string }
  | { type: 'PASS'; playerId: string }
  | { type: 'SUBMIT_ANSWER'; playerId: string; text: string }
  | {
      type: 'SUBMIT_FM_ANSWER';
      playerId: string;
      questionIndex: number;
      text: string;
    };

/** Host events that need a question attached by the server. */
export type QuestionEvent =
  | { type: 'HOST_START_GAME'; question: Question }
  | { type: 'HOST_SKIP_QUESTION'; question: Question }
  | { type: 'HOST_NEXT_ROUND'; question: Question }
  | {
      type: 'HOST_START_FAST_MONEY';
      questions: Question[];
      playerIds: [string, string];
    };

export type HostEvent =
  | { type: 'HOST_SET_TEAM_NAME'; teamId: TeamId; name: string }
  | { type: 'HOST_SET_SETTINGS'; settings: Partial<Settings> }
  | {
      type: 'HOST_MOVE_PLAYER';
      playerId: string;
      teamId: TeamId;
      index: number;
    }
  | { type: 'HOST_REMOVE_PLAYER'; playerId: string }
  | { type: 'HOST_SET_ACTIVE_PLAYER'; playerId: string }
  | { type: 'HOST_OPEN_BUZZER' }
  | { type: 'HOST_AWARD_BUZZ'; teamId: TeamId }
  | { type: 'HOST_REVEAL_ANSWER'; slotIndex: number }
  | { type: 'HOST_STRIKE' }
  | { type: 'HOST_CLEAR_SUBMISSION' }
  | { type: 'HOST_PLAY' }
  | { type: 'HOST_PASS' }
  | { type: 'HOST_CONFIRM_STEAL' }
  | { type: 'HOST_CANCEL_STEAL' }
  | { type: 'HOST_FM_START_CLOCK' }
  | { type: 'HOST_FM_END_ANSWERING' }
  | { type: 'HOST_FM_SET_SLOT'; questionIndex: number; slot: number | null }
  | { type: 'HOST_FM_REVEAL'; questionIndex: number }
  | { type: 'HOST_FM_CONTINUE' }
  | { type: 'HOST_SKIP_FAST_MONEY' }
  | { type: 'HOST_PLAY_AGAIN' }
  | { type: 'HOST_END_GAME' };

export type GameEvent = ServerEvent | PlayerEvent | QuestionEvent | HostEvent;
