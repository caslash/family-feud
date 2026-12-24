export type TeamId = 'home' | 'away';
export type ClientRole = 'host' | 'board' | 'player';

export interface Answer {
  text: string;
  points: number;
  revealed: boolean;
}

export interface Question {
  prompt: string;
  answers: Answer[];
}

export interface Team {
  name: string;
  score: number;
}

export interface Player {
  id: string;
  name: string;
  teamId: TeamId;
  connected: boolean;
}

export interface Settings {
  targetScore: number;
  /** Fast Money clock for the first and second player, in seconds. */
  fmSeconds: [number, number];
  fmGoal: number;
}

/** What the judge thinks a typed answer matches. The host always decides. */
export interface Suggestion {
  /** Index into the question's answers, or null for "not on the board". */
  slot: number | null;
  /** `none` means the judge could not give an opinion (offline or timed out). */
  source: 'exact' | 'ai' | 'none';
  confidence: 'high' | 'low';
}

export interface Submission {
  id: number;
  playerId: string;
  text: string;
  status: 'judging' | 'judged';
  suggestion: Suggestion | null;
}

export interface Award {
  teamId: TeamId;
  points: number;
  stolen: boolean;
}

export type JudgeStatus = 'starting' | 'ready' | 'offline';
