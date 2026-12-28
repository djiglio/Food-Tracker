import { create } from 'zustand';
import { BiometricDailyLog, initDB } from '@/services/db';
import { triggerDebouncedSync } from '@/services/sync';

interface BiometricsState {
  logs: BiometricDailyLog[];
  logsByDate: Record<string, BiometricDailyLog>;
  isLoaded: boolean;

  loadLogs: () => Promise<void>;
  upsertLog: (entry: Partial<BiometricDailyLog> & { date: string }) => Promise<BiometricDailyLog>;
  upsertManyLogs: (entries: Array<Partial<BiometricDailyLog> & { date: string }>) => Promise<number>;
}

function normalizeBiometricEntry(
  incoming: Partial<BiometricDailyLog> & { date: string },
  existing?: BiometricDailyLog
): BiometricDailyLog {
  const merged: BiometricDailyLog = {
    ...(existing || {}),
    ...Object.fromEntries(
      Object.entries(incoming).filter(([, value]) => value !== undefined && value !== null)
    ),
    date: incoming.date,
    updatedAt: incoming.updatedAt || new Date().toISOString(),
  };

  if (typeof merged.weightKg === 'number' && typeof merged.bodyFatPct === 'number') {
    const fm = merged.weightKg * (merged.bodyFatPct / 100);
    merged.fmKg = Math.round(fm * 100) / 100;
    merged.ffmKg = Math.round((merged.weightKg - fm) * 100) / 100;
  } else if (
    typeof merged.weightKg === 'number' &&
    typeof merged.ffmKg === 'number' &&
    merged.fmKg === undefined
  ) {
    merged.fmKg = Math.round(Math.max(0, merged.weightKg - merged.ffmKg) * 100) / 100;
    if (merged.weightKg > 0) {
      merged.bodyFatPct = Math.round(((merged.fmKg / merged.weightKg) * 100) * 100) / 100;
    }
  }

  return merged;
}

function sortAndIndex(logs: BiometricDailyLog[]) {
  const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date));
  const logsByDate: Record<string, BiometricDailyLog> = {};
  for (const log of sorted) {
    logsByDate[log.date] = log;
  }
  return { logs: sorted, logsByDate };
}

export const useBiometricsStore = create<BiometricsState>((set, get) => ({
  logs: [],
  logsByDate: {},
  isLoaded: false,

  loadLogs: async () => {
    try {
      const db = await initDB();
      const all = await db.getAll('weightLogs');
      set({ ...sortAndIndex(all), isLoaded: true });
    } catch (error) {
      console.error('Failed to load biometric logs', error);
      set({ isLoaded: true });
    }
  },

  upsertLog: async (entry) => {
    const db = await initDB();
    const existing = await db.get('weightLogs', entry.date);
    const normalized = normalizeBiometricEntry(entry, existing);
    await db.put('weightLogs', normalized);

    const updatedMap = { ...get().logsByDate, [normalized.date]: normalized };
    set({ ...sortAndIndex(Object.values(updatedMap)), isLoaded: true });
    triggerDebouncedSync();
    return normalized;
  },

  upsertManyLogs: async (entries) => {
    if (entries.length === 0) return 0;
    const db = await initDB();
    const tx = db.transaction('weightLogs', 'readwrite');
    const updatedMap = { ...get().logsByDate };
    let count = 0;

    for (const entry of entries) {
      if (!entry.date) continue;
      const existing = await tx.store.get(entry.date);
      const normalized = normalizeBiometricEntry(entry, existing);
      await tx.store.put(normalized);
      updatedMap[normalized.date] = normalized;
      count++;
    }

    await tx.done;
    set({ ...sortAndIndex(Object.values(updatedMap)), isLoaded: true });
    triggerDebouncedSync();
    return count;
  },
}));
