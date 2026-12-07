export type MemberState = "approval" | "question" | "working" | "waiting" | "done" | "failed";

export interface TeamMember {
  id: string;
  name: string;
  initials: string;
  state: MemberState;
  since: number;
}

export interface TeamFeed {
  v: 1;
  updated: number;
  people: TeamMember[];
}

export interface AppSettings {
  sound: boolean;
  staleMinutes: number;
}

export type ViewPhase = "row" | "thread";

/** In the thread view: turning the wheel to pick, then Start to confirm (DESIGN.md rule 3). */
export type ThreadStep = "choose" | "confirm";

export interface OneShot {
  kind: "approval" | "question" | "done";
  initials: string;
  name: string;
}
