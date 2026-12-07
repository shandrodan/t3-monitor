export const VALID_STATES = new Set(["approval", "question", "working", "waiting", "done", "failed"]);

export function sanitizeName(name) {
  const cleaned = String(name ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .trim();
  // 40 characters: the bar cuts a title to the width it has, with "...", so the feed keeps whole words.
  return cleaned.slice(0, 40).trim() || "Unknown";
}

export function deriveInitials(name, explicitInitials) {
  if (typeof explicitInitials === "string") {
    const letters = explicitInitials.replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 2);
    if (letters.length > 0) {
      return letters;
    }
  }

  const words = String(name ?? "")
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .map((w) => w.replace(/[^A-Za-z]/g, ""))
    .filter(Boolean);

  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return "U";
}

export function normalizeState(state) {
  return VALID_STATES.has(state) ? state : "failed";
}

/**
 * Update `since` timestamps across runs.
 * Preserves `since` when a person's state is unchanged; resets to `now` on first observation or state change.
 */
export function updateSince(peopleStates, prevSinceMap = {}, now = Math.floor(Date.now() / 1000)) {
  const nextSinceMap = { ...prevSinceMap };
  const people = [];

  for (const person of peopleStates.slice(0, 8)) {
    const id = String(person.id);
    const state = normalizeState(person.state);
    const prev = prevSinceMap?.[id];
    const since =
      prev && prev.state === state && typeof prev.since === "number" && Number.isFinite(prev.since)
        ? prev.since
        : now;

    nextSinceMap[id] = { state, since };
    people.push({
      id,
      name: sanitizeName(person.name),
      initials: deriveInitials(person.name, person.initials),
      state,
      since,
    });
  }

  return { people, sinceMap: nextSinceMap };
}

export function buildFeed({ people, now = Math.floor(Date.now() / 1000) }) {
  return {
    v: 1,
    updated: now,
    people: people.slice(0, 8).map((person) => ({
      id: String(person.id),
      name: sanitizeName(person.name),
      initials: deriveInitials(person.name, person.initials),
      state: normalizeState(person.state),
      since: Number.isFinite(person.since) ? person.since : now,
    })),
  };
}

/**
 * Compare two feeds ignoring `updated`.
 * Returns true if the version or any person's id, name, initials, state, since, or order changed.
 */
export function changed(prev, next) {
  if (!prev || !next) return true;
  if (prev.v !== next.v) return true;
  if (!Array.isArray(prev.people) || !Array.isArray(next.people)) return true;
  if (prev.people.length !== next.people.length) return true;

  for (let i = 0; i < prev.people.length; i++) {
    const a = prev.people[i];
    const b = next.people[i];
    if (
      a.id !== b.id ||
      a.name !== b.name ||
      a.initials !== b.initials ||
      a.state !== b.state ||
      a.since !== b.since
    ) {
      return true;
    }
  }

  return false;
}
