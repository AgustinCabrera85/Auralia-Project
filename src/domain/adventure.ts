export type Adventure = {
  xp: number;
  health: number;
  food: number;
  rest: number;
  rations: number;
  played: number;
  defeatedUntil: Record<string, number>;
};

export function levelProgress(xp: number) {
  // Each new level costs 60 more XP than the previous one.
  const level = Math.floor((1 + Math.sqrt(1 + 4 * xp / 30)) / 2);
  return { level, current: xp - 30 * level * (level - 1), next: 60 * level, maxHealth: 100 + 10 * (level - 1) };
}

export function normalizeAdventure(raw?: Partial<Adventure>): Adventure {
  const count = (n: unknown, fallback: number, max: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : fallback;
  const xp = count(raw?.xp, 0, 10000000);
  const {maxHealth} = levelProgress(xp);
  const played = count(raw?.played, 0, Number.MAX_SAFE_INTEGER);
  const defeatedUntil: Record<string,number> = {};
  for (const [id, time] of Object.entries(raw?.defeatedUntil ?? {})) {
    if (/^guard-[a-z]+-\d{1,2}$/.test(id) && Number.isFinite(time) && time > played)
      defeatedUntil[id] = Math.min(time, played + 120);
  }
  return { xp, health: Math.max(1, count(raw?.health, maxHealth, maxHealth)),
    food: count(raw?.food, 100, 100), rest: count(raw?.rest, 100, 100),
    rations: count(raw?.rations, 3, 99), played, defeatedUntil };
}
