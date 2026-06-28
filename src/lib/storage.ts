import type { CalmEventLog, CalmRules } from '../types';

const RULES_KEY = 'calm-layer.rules';
const EVENT_LOGS_KEY = 'calm-layer.eventLogs';

const DEFAULT_RULES: CalmRules = {
  maxExposureKrw: 300000,
  holdingPeriod: '2-3d',
  mode: 'standard',
  requiredRecoveryGates: 2,
  waitSecondsAfterShock: 90,
  hardStopEnabled: true,
  chaseGuardEnabled: true,
  createdAt: new Date().toISOString(),
};

type StoredRules = Partial<CalmRules> & {
  thresholdMode?: 'safe' | 'opportunity';
};

function readJson<T>(key: string): T | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(key, JSON.stringify(value));
}

export function getDefaultRules(): CalmRules {
  return { ...DEFAULT_RULES, createdAt: new Date().toISOString() };
}

export function loadRules(): CalmRules | null {
  const stored = readJson<StoredRules>(RULES_KEY);
  if (!stored) {
    return null;
  }
  const mode = normalizeMode(stored);
  const requiredRecoveryGates = normalizeRecoveryGateCount(stored, mode);
  return {
    ...DEFAULT_RULES,
    ...stored,
    mode,
    requiredRecoveryGates,
    waitSecondsAfterShock: normalizeWaitSeconds(stored.waitSecondsAfterShock),
    maxExposureKrw: Number(stored.maxExposureKrw) || DEFAULT_RULES.maxExposureKrw,
  };
}

export function saveRules(rules: CalmRules): void {
  writeJson(RULES_KEY, rules);
}

export function loadEventLogs(): CalmEventLog[] {
  return readJson<CalmEventLog[]>(EVENT_LOGS_KEY) ?? [];
}

export function saveEventLog(log: CalmEventLog): CalmEventLog[] {
  const logs = loadEventLogs();
  if (log.action === 'seen') {
    const alreadySeen = logs.some(
      (entry) => entry.eventKey === log.eventKey && entry.action === 'seen',
    );
    if (alreadySeen) {
      return logs;
    }
  }
  const next = [log, ...logs].slice(0, 300);
  writeJson(EVENT_LOGS_KEY, next);
  return next;
}

export function clearEventLogs(): void {
  writeJson(EVENT_LOGS_KEY, []);
}

function normalizeMode(stored: StoredRules): CalmRules['mode'] {
  if (stored.mode === 'strict' || stored.mode === 'standard') {
    return stored.mode;
  }
  if (stored.thresholdMode === 'safe') {
    return 'strict';
  }
  return 'standard';
}

function normalizeRecoveryGateCount(
  stored: StoredRules,
  mode: CalmRules['mode'],
): CalmRules['requiredRecoveryGates'] {
  if (stored.requiredRecoveryGates === 2 || stored.requiredRecoveryGates === 3) {
    return stored.requiredRecoveryGates;
  }
  return mode === 'strict' ? 3 : 2;
}

function normalizeWaitSeconds(
  waitSeconds: StoredRules['waitSecondsAfterShock'],
): CalmRules['waitSecondsAfterShock'] {
  if (waitSeconds === 30 || waitSeconds === 90 || waitSeconds === 180) {
    return waitSeconds;
  }
  return DEFAULT_RULES.waitSecondsAfterShock;
}
