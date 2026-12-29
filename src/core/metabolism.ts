import type { BiometricDailyLog, DiaryDayRecord } from '@/services/db';

export type Gender = 'M' | 'F';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type WeightGoal = 'cut' | 'maintain' | 'bulk';
export type BmrModel = 'auto' | 'muller_2004' | 'katch_mcardle' | 'mifflin_st_jeor';
export type ActivityTrackingMode = 'live' | 'rolling_7d';

export interface DynamicEnergyConfig {
  enabled: boolean;
  bmrWindowDays: 7 | 14;
  bmrModel: BmrModel;
  activityMode: ActivityTrackingMode;
  bodyFatCalibrationOffset: number; // punti % (es. -2.5)
  activeEnergyScale: number; // moltiplicatore calorie attive Amazfit/Zepp (default 1.0)
  tefEnabled: boolean; // termogenesi indotta dalla dieta (~8-10%)
  bmrOffsetKcal: number; // offset manuale o da calibrazione empirica
}

export const DEFAULT_DYNAMIC_CONFIG: DynamicEnergyConfig = {
  enabled: false,
  bmrWindowDays: 14,
  bmrModel: 'auto',
  activityMode: 'live',
  bodyFatCalibrationOffset: 0,
  activeEnergyScale: 1,
  tefEnabled: true,
  bmrOffsetKcal: 0,
};

export interface UserMetabolicProfile {
  age: number;
  weightKg: number;
  heightCm: number;
  gender: Gender;
  activityLevel: ActivityLevel;
  bodyFatPct?: number;
  dynamicConfig?: DynamicEnergyConfig;
}

export interface DailyMacroTarget {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MealTargetConfig {
  id: string;
  name: string;
  percentage: number;
}

export interface TargetVersion {
  id: string;
  effectiveFromDate: string; // YYYY-MM-DD
  goal: WeightGoal;
  goalKcalDelta?: number; // differenza rispetto al TDEE di mantenimento (es. -500 o +300)
  dailyTarget: DailyMacroTarget;
  meals: MealTargetConfig[];

  // Macro-Cycling
  isMacroCyclingEnabled?: boolean;
  cyclingTargets?: Record<number, DailyMacroTarget>;
}

export interface SmoothedBiometrics {
  weightKg: number;
  bodyFatPct?: number;
  ffmKg?: number;
  fmKg?: number;
  weightSamplesCount: number;
  bodyFatSamplesCount: number;
  rolling7dActiveKcal?: number;
  rolling7dActiveSamplesCount: number;
}

export interface DynamicDailyMetabolismResult {
  isDynamic: boolean;
  target: DailyMacroTarget;
  bmr: number;
  bmrModelUsed: Exclude<BmrModel, 'auto'>;
  activeEnergyKcal: number;
  activeEnergySource: 'day_sync' | 'rolling_7d' | 'static_multiplier';
  tefKcal: number;
  bmrOffsetKcal: number;
  estimatedTdee: number;
  goalDeltaKcal: number;
  smoothed: SmoothedBiometrics;
}

export interface EmpiricalCalibrationResult {
  hasEnoughData: boolean;
  daysAnalyzed: number;
  weightPointsCount: number;
  meanIntakeKcal?: number;
  weightSlopeKgPerWeek?: number;
  observedTdee?: number;
  modelAvgTdee?: number;
  suggestedOffsetDeltaKcal?: number;
}

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

const MJ_TO_KCAL = 1000 / 4.184;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function getLocalDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateToUtcMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const ms = parseDateToUtcMs(dateStr) + deltaDays * 86400000;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

export function resolveDynamicConfig(profile: UserMetabolicProfile): DynamicEnergyConfig {
  return {
    ...DEFAULT_DYNAMIC_CONFIG,
    ...(profile.dynamicConfig || {}),
  };
}

export function calculateMifflinBMR(profile: Pick<UserMetabolicProfile, 'weightKg' | 'heightCm' | 'age' | 'gender'>): number {
  const { weightKg, heightCm, age, gender } = profile;
  let bmr = 10 * weightKg + 6.25 * heightCm - 5 * age;
  bmr += gender === 'M' ? 5 : -161;
  return Math.round(bmr);
}

/**
 * Müller et al. (2004) — AJCN:
 * REE (MJ/d) = 0.05192*FFM + 0.04036*FM + 0.869*sex - 0.01181*age + 2.992
 */
export function calculateMullerBMR(params: {
  ffmKg: number;
  fmKg: number;
  age: number;
  gender: Gender;
}): number {
  const sexNum = params.gender === 'M' ? 1 : 0;
  const reeMj =
    0.05192 * params.ffmKg +
    0.04036 * params.fmKg +
    0.869 * sexNum -
    0.01181 * params.age +
    2.992;
  return Math.round(reeMj * MJ_TO_KCAL);
}

export function calculateKatchMcArdleBMR(ffmKg: number): number {
  return Math.round(370 + 21.6 * ffmKg);
}

export function calculateBMR(profile: UserMetabolicProfile): number {
  const config = resolveDynamicConfig(profile);
  if (
    typeof profile.bodyFatPct === 'number' &&
    profile.bodyFatPct > 0 &&
    config.bmrModel !== 'mifflin_st_jeor'
  ) {
    const correctedBf = clamp(profile.bodyFatPct + config.bodyFatCalibrationOffset, 3, 60);
    const fmKg = profile.weightKg * (correctedBf / 100);
    const ffmKg = profile.weightKg - fmKg;
    if (config.bmrModel === 'katch_mcardle') {
      return calculateKatchMcArdleBMR(ffmKg);
    }
    return calculateMullerBMR({
      ffmKg,
      fmKg,
      age: profile.age,
      gender: profile.gender,
    });
  }
  return calculateMifflinBMR(profile);
}

export function calculateTDEE(profile: UserMetabolicProfile): number {
  const bmr = calculateBMR(profile);
  return Math.round(bmr * ACTIVITY_MULTIPLIERS[profile.activityLevel]);
}

function extractBodyFatPct(log: BiometricDailyLog): number | undefined {
  if (typeof log.bodyFatPct === 'number' && log.bodyFatPct > 0 && log.bodyFatPct < 70) {
    return log.bodyFatPct;
  }
  if (
    typeof log.fmKg === 'number' &&
    typeof log.weightKg === 'number' &&
    log.weightKg > 0 &&
    log.fmKg >= 0
  ) {
    return (log.fmKg / log.weightKg) * 100;
  }
  if (
    typeof log.ffmKg === 'number' &&
    typeof log.weightKg === 'number' &&
    log.weightKg > 0 &&
    log.ffmKg <= log.weightKg
  ) {
    return ((log.weightKg - log.ffmKg) / log.weightKg) * 100;
  }
  return undefined;
}

export function computeSmoothedBiometrics(
  logs: BiometricDailyLog[],
  targetDate: string,
  profile: UserMetabolicProfile,
  windowDays: 7 | 14 = 14,
  bodyFatOffsetPct = 0
): SmoothedBiometrics {
  const windowStart = addDaysToDateStr(targetDate, -(windowDays - 1));
  // Media mobile attività sui 7 giorni precedenti, escluso targetDate ("oggi")
  const activityStart = addDaysToDateStr(targetDate, -7);
  const activityEnd = addDaysToDateStr(targetDate, -1);

  const upToTarget = logs
    .filter((l) => l.date <= targetDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  const inWindow = upToTarget.filter((l) => l.date >= windowStart);

  const weightSamples = inWindow
    .map((l) => l.weightKg)
    .filter((w): w is number => typeof w === 'number' && w > 0);

  let smoothedWeightKg = profile.weightKg;
  if (weightSamples.length > 0) {
    smoothedWeightKg = weightSamples.reduce((acc, w) => acc + w, 0) / weightSamples.length;
  } else {
    const latestWeightLog = [...upToTarget].reverse().find((l) => typeof l.weightKg === 'number' && l.weightKg > 0);
    if (latestWeightLog?.weightKg) {
      smoothedWeightKg = latestWeightLog.weightKg;
    }
  }

  const bfSamples = inWindow
    .map(extractBodyFatPct)
    .filter((bf): bf is number => typeof bf === 'number');

  let rawBf: number | undefined;
  if (bfSamples.length > 0) {
    rawBf = bfSamples.reduce((acc, bf) => acc + bf, 0) / bfSamples.length;
  } else {
    const latestBfLog = [...upToTarget].reverse().find((l) => extractBodyFatPct(l) !== undefined);
    rawBf = latestBfLog ? extractBodyFatPct(latestBfLog) : profile.bodyFatPct;
  }

  let bodyFatPct: number | undefined;
  let fmKg: number | undefined;
  let ffmKg: number | undefined;
  if (typeof rawBf === 'number') {
    bodyFatPct = Math.round(clamp(rawBf + bodyFatOffsetPct, 3, 60) * 100) / 100;
    fmKg = Math.round(smoothedWeightKg * (bodyFatPct / 100) * 100) / 100;
    ffmKg = Math.round((smoothedWeightKg - fmKg) * 100) / 100;
  }

  const activityWindow = upToTarget.filter(
    (l) =>
      l.date >= activityStart &&
      l.date <= activityEnd &&
      typeof l.activeEnergyKcal === 'number' &&
      l.activeEnergyKcal > 0
  );
  const rolling7dActiveKcal =
    activityWindow.length > 0
      ? Math.round(
          activityWindow.reduce((acc, l) => acc + (l.activeEnergyKcal || 0), 0) /
            activityWindow.length
        )
      : undefined;

  return {
    weightKg: Math.round(smoothedWeightKg * 100) / 100,
    bodyFatPct,
    ffmKg,
    fmKg,
    weightSamplesCount: weightSamples.length,
    bodyFatSamplesCount: bfSamples.length,
    rolling7dActiveKcal,
    rolling7dActiveSamplesCount: activityWindow.length,
  };
}

function resolveBmrWithSmoothed(
  profile: UserMetabolicProfile,
  smoothed: SmoothedBiometrics,
  model: BmrModel
): { bmr: number; modelUsed: Exclude<BmrModel, 'auto'> } {
  if (
    model !== 'mifflin_st_jeor' &&
    typeof smoothed.ffmKg === 'number' &&
    typeof smoothed.fmKg === 'number'
  ) {
    if (model === 'katch_mcardle') {
      return {
        bmr: calculateKatchMcArdleBMR(smoothed.ffmKg),
        modelUsed: 'katch_mcardle',
      };
    }
    return {
      bmr: calculateMullerBMR({
        ffmKg: smoothed.ffmKg,
        fmKg: smoothed.fmKg,
        age: profile.age,
        gender: profile.gender,
      }),
      modelUsed: 'muller_2004',
    };
  }

  return {
    bmr: calculateMifflinBMR({
      weightKg: smoothed.weightKg,
      heightCm: profile.heightCm,
      age: profile.age,
      gender: profile.gender,
    }),
    modelUsed: 'mifflin_st_jeor',
  };
}

function computeTefFactor(target: DailyMacroTarget): number {
  const macroKcal = target.proteinG * 4 + target.carbsG * 4 + target.fatG * 9;
  if (macroKcal <= 0) return 0.09;
  const pShare = (target.proteinG * 4) / macroKcal;
  const cShare = (target.carbsG * 4) / macroKcal;
  const fShare = (target.fatG * 9) / macroKcal;
  return clamp(0.25 * pShare + 0.07 * cShare + 0.02 * fShare, 0.06, 0.15);
}

function adjustMacrosForTargetKcal(
  baseTarget: DailyMacroTarget,
  targetKcal: number
): DailyMacroTarget {
  const clampedKcal = Math.max(1200, Math.round(targetKcal));
  const proteinG = Math.max(0, Math.round(baseTarget.proteinG));
  let fatG = Math.max(0, Math.round(baseTarget.fatG));
  const proteinKcal = proteinG * 4;

  let remainingForCarbs = clampedKcal - (proteinKcal + fatG * 9);
  let carbsG = 0;

  if (remainingForCarbs >= 0) {
    carbsG = Math.round(remainingForCarbs / 4);
  } else {
    carbsG = 0;
    const maxFatKcal = Math.max(20 * 9, clampedKcal - proteinKcal);
    fatG = Math.max(20, Math.round(maxFatKcal / 9));
  }

  const finalKcal = proteinG * 4 + carbsG * 4 + fatG * 9;
  return {
    kcal: finalKcal,
    proteinG,
    carbsG,
    fatG,
  };
}

export function inferGoalKcalDelta(
  profile: UserMetabolicProfile,
  activeTarget: TargetVersion
): number {
  if (typeof activeTarget.goalKcalDelta === 'number') {
    return activeTarget.goalKcalDelta;
  }
  const staticTdee = calculateTDEE(profile);
  return activeTarget.dailyTarget.kcal - staticTdee;
}

export function computeDynamicDailyMetabolism(params: {
  profile: UserMetabolicProfile;
  activeTarget: TargetVersion;
  dateStr: string;
  biometricLogs: BiometricDailyLog[];
}): DynamicDailyMetabolismResult {
  const { profile, activeTarget, dateStr, biometricLogs } = params;
  const config = resolveDynamicConfig(profile);
  const baseTarget = getMacroTargetForDate(activeTarget, dateStr);
  const smoothed = computeSmoothedBiometrics(
    biometricLogs,
    dateStr,
    profile,
    config.bmrWindowDays,
    config.bodyFatCalibrationOffset
  );

  const { bmr, modelUsed } = resolveBmrWithSmoothed(profile, smoothed, config.bmrModel);
  const baseGoalDelta = inferGoalKcalDelta(profile, activeTarget);
  const cyclingOffset = baseTarget.kcal - activeTarget.dailyTarget.kcal;
  const goalDeltaKcal = baseGoalDelta + cyclingOffset;

  if (!config.enabled) {
    const staticMult = ACTIVITY_MULTIPLIERS[profile.activityLevel];
    const staticTdee = Math.round(bmr * staticMult);
    return {
      isDynamic: false,
      target: baseTarget,
      bmr,
      bmrModelUsed: modelUsed,
      activeEnergyKcal: Math.max(0, staticTdee - bmr),
      activeEnergySource: 'static_multiplier',
      tefKcal: 0,
      bmrOffsetKcal: 0,
      estimatedTdee: staticTdee,
      goalDeltaKcal,
      smoothed,
    };
  }

  const dayLog = biometricLogs.find((l) => l.date === dateStr);
  let rawActiveKcal: number;
  let activeEnergySource: DynamicDailyMetabolismResult['activeEnergySource'];

  if (config.activityMode === 'rolling_7d') {
    if (typeof smoothed.rolling7dActiveKcal === 'number') {
      rawActiveKcal = smoothed.rolling7dActiveKcal;
      activeEnergySource = 'rolling_7d';
    } else if (typeof dayLog?.activeEnergyKcal === 'number' && dayLog.activeEnergyKcal > 0) {
      rawActiveKcal = dayLog.activeEnergyKcal;
      activeEnergySource = 'day_sync';
    } else {
      rawActiveKcal = Math.round(bmr * (ACTIVITY_MULTIPLIERS[profile.activityLevel] - 1));
      activeEnergySource = 'static_multiplier';
    }
  } else {
    if (typeof dayLog?.activeEnergyKcal === 'number' && dayLog.activeEnergyKcal > 0) {
      rawActiveKcal = dayLog.activeEnergyKcal;
      activeEnergySource = 'day_sync';
    } else if (typeof smoothed.rolling7dActiveKcal === 'number') {
      rawActiveKcal = smoothed.rolling7dActiveKcal;
      activeEnergySource = 'rolling_7d';
    } else {
      rawActiveKcal = Math.round(bmr * (ACTIVITY_MULTIPLIERS[profile.activityLevel] - 1));
      activeEnergySource = 'static_multiplier';
    }
  }

  const scaledActiveKcal = Math.max(0, Math.round(rawActiveKcal * config.activeEnergyScale));
  const preTefSpend = bmr + scaledActiveKcal + config.bmrOffsetKcal;
  const tefFactor = computeTefFactor(baseTarget);
  // TEF proporzionale all'introito atteso (stima stabile lungo la giornata)
  const expectedIntake = Math.max(1200, preTefSpend + goalDeltaKcal);
  const tefKcal = config.tefEnabled ? Math.round(expectedIntake * tefFactor) : 0;

  const estimatedTdee = Math.max(1000, Math.round(preTefSpend + tefKcal));
  const targetKcal = Math.max(1200, estimatedTdee + goalDeltaKcal);
  const dynamicTarget = adjustMacrosForTargetKcal(baseTarget, targetKcal);

  return {
    isDynamic: true,
    target: dynamicTarget,
    bmr,
    bmrModelUsed: modelUsed,
    activeEnergyKcal: scaledActiveKcal,
    activeEnergySource,
    tefKcal,
    bmrOffsetKcal: config.bmrOffsetKcal,
    estimatedTdee,
    goalDeltaKcal,
    smoothed,
  };
}

export function computeEmpiricalCalibration(params: {
  historyRecords: DiaryDayRecord[];
  biometricLogs: BiometricDailyLog[];
  profile: UserMetabolicProfile;
  activeTarget: TargetVersion;
  endDateStr: string;
  windowDays?: number;
}): EmpiricalCalibrationResult {
  const { historyRecords, biometricLogs, profile, activeTarget, endDateStr, windowDays = 21 } = params;
  const startDateStr = addDaysToDateStr(endDateStr, -(windowDays - 1));

  const validIntakeDays: Array<{ date: string; kcal: number; modelTdee: number }> = [];
  for (const day of historyRecords) {
    if (day.date < startDateStr || day.date > endDateStr || !day.meals) continue;
    let kcal = 0;
    for (const meal of Object.values(day.meals)) {
      for (const item of meal.items) {
        kcal += item.macros.kcal;
      }
    }
    // Escludi giorni vuoti/incompleti sotto 400 kcal
    if (kcal >= 400) {
      const modelDay = computeDynamicDailyMetabolism({
        profile,
        activeTarget,
        dateStr: day.date,
        biometricLogs,
      });
      validIntakeDays.push({ date: day.date, kcal, modelTdee: modelDay.estimatedTdee });
    }
  }

  const weightPoints = biometricLogs
    .filter((l) => l.date >= startDateStr && l.date <= endDateStr && typeof l.weightKg === 'number' && l.weightKg > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((l) => ({
      dayIndex: Math.round((parseDateToUtcMs(l.date) - parseDateToUtcMs(startDateStr)) / 86400000),
      weightKg: l.weightKg as number,
    }));

  const spanDays =
    weightPoints.length >= 2
      ? weightPoints[weightPoints.length - 1].dayIndex - weightPoints[0].dayIndex
      : 0;

  if (validIntakeDays.length < 10 || weightPoints.length < 4 || spanDays < 10) {
    return {
      hasEnoughData: false,
      daysAnalyzed: validIntakeDays.length,
      weightPointsCount: weightPoints.length,
    };
  }

  const meanIntake =
    validIntakeDays.reduce((acc, d) => acc + d.kcal, 0) / validIntakeDays.length;
  const modelAvgTdee =
    validIntakeDays.reduce((acc, d) => acc + d.modelTdee, 0) / validIntakeDays.length;

  // Regressione lineare su (dayIndex, weightKg) per ridurre il rumore idrico giornaliero
  const n = weightPoints.length;
  const meanX = weightPoints.reduce((acc, p) => acc + p.dayIndex, 0) / n;
  const meanY = weightPoints.reduce((acc, p) => acc + p.weightKg, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of weightPoints) {
    const dx = p.dayIndex - meanX;
    num += dx * (p.weightKg - meanY);
    den += dx * dx;
  }
  const slopeKgPerDay = den > 0 ? num / den : 0;
  const observedTdee = Math.round(meanIntake - 7700 * slopeKgPerDay);
  const rawDelta = Math.round(observedTdee - modelAvgTdee);
  const clampedDelta = clamp(rawDelta, -400, 400);

  return {
    hasEnoughData: true,
    daysAnalyzed: validIntakeDays.length,
    weightPointsCount: weightPoints.length,
    meanIntakeKcal: Math.round(meanIntake),
    weightSlopeKgPerWeek: Math.round(slopeKgPerDay * 7 * 100) / 100,
    observedTdee,
    modelAvgTdee: Math.round(modelAvgTdee),
    suggestedOffsetDeltaKcal: clampedDelta,
  };
}

/**
 * Calcola i macro base partendo dal TDEE e dall'obiettivo di peso.
 */
export function generateBaseTarget(
  tdee: number,
  weightKg: number,
  goal: WeightGoal
): DailyMacroTarget {
  let targetKcal = tdee;

  if (goal === 'cut') {
    targetKcal -= 500;
  } else if (goal === 'bulk') {
    targetKcal += 300;
  }

  targetKcal = Math.max(targetKcal, 1200);

  const proteinG = Math.round(weightKg * 2.2);
  const fatG = Math.round(weightKg * 0.9);

  const proteinKcal = proteinG * 4;
  const fatKcal = fatG * 9;

  const remainingKcal = targetKcal - (proteinKcal + fatKcal);
  const carbsG = Math.max(0, Math.round(remainingKcal / 4));

  const finalKcal = proteinG * 4 + fatG * 9 + carbsG * 4;

  return {
    kcal: finalKcal,
    proteinG,
    fatG,
    carbsG,
  };
}

/**
 * Ritorna una configurazione di pasti predefinita.
 */
export function getDefaultMeals(): MealTargetConfig[] {
  return [
    { id: 'breakfast', name: 'Colazione', percentage: 0.2 },
    { id: 'lunch', name: 'Pranzo', percentage: 0.35 },
    { id: 'snack', name: 'Spuntino', percentage: 0.1 },
    { id: 'dinner', name: 'Cena', percentage: 0.35 },
  ];
}

/**
 * Ritorna i target macro calcolati per una specifica data tenendo conto del Macro-Cycling.
 */
export function getMacroTargetForDate(target: TargetVersion, dateStr: string): DailyMacroTarget {
  if (target.isMacroCyclingEnabled && target.cyclingTargets) {
    const parts = dateStr.split('-').map(Number);
    const dayOfWeek =
      parts.length === 3
        ? new Date(parts[0], parts[1] - 1, parts[2]).getDay()
        : new Date(dateStr).getDay();
    if (target.cyclingTargets[dayOfWeek]) {
      return target.cyclingTargets[dayOfWeek];
    }
    const configuredDays = Object.values(target.cyclingTargets);
    if (configuredDays.length > 0) {
      return configuredDays[0];
    }
  }
  return target.dailyTarget;
}
