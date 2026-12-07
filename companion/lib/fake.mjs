export const DEFAULT_FAKE_TEAM = [
  { id: "fake-1", name: "Anna", initials: "AN" },
  { id: "fake-2", name: "Ben", initials: "BE" },
  { id: "fake-3", name: "Chloe", initials: "CH" },
  { id: "fake-4", name: "Dan", initials: "DA" },
  { id: "fake-5", name: "Eva", initials: "EV" },
  { id: "fake-6", name: "Finn", initials: "FI" },
];

const STATE_CYCLE = ["done", "approval", "working", "question", "failed", "waiting"];
const BASE_OFFSETS = [0, 1, 2, 0, 3, 1];
export const FAKE_STEP_SECONDS = 20;

/**
 * Deterministic demo team of 6 (or configured people) that changes exactly one person's state every 20 s.
 */
export function fetchFakePresence({
  people,
  now = Math.floor(Date.now() / 1000),
} = {}) {
  const team = Array.isArray(people) && people.length > 0 ? people.slice(0, 8) : DEFAULT_FAKE_TEAM;
  const count = team.length;
  const tick = Math.max(0, Math.floor(now / FAKE_STEP_SECONDS));
  const rounds = Math.floor(tick / count);
  const remainder = tick % count;

  return {
    people: team.map((person, index) => {
      const transitions = rounds + (index <= remainder ? 1 : 0);
      const base = BASE_OFFSETS[index % BASE_OFFSETS.length];
      const state = STATE_CYCLE[(base + transitions) % STATE_CYCLE.length];
      return {
        id: person.id || person.email || `fake-${index + 1}`,
        name: person.name,
        initials: person.initials,
        state,
      };
    }),
  };
}
