import React, { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Check,
  RefreshCw,
  Scale,
  Sliders,
} from 'lucide-react';
import {
  ActivityTrackingMode,
  BmrModel,
  computeEmpiricalCalibration,
  DynamicDailyMetabolismResult,
  EmpiricalCalibrationResult,
  resolveDynamicConfig,
  TargetVersion,
  UserMetabolicProfile,
} from '@/core/metabolism';
import { useUserStore } from '@/store/userStore';
import { useBiometricsStore } from '@/store/biometricsStore';
import { initDB } from '@/services/db';
import { downloadCloudToLocal } from '@/services/sync';
import { cn } from '@/core/utils';

interface DynamicMetabolismSectionProps {
  profile: UserMetabolicProfile;
  activeTarget: TargetVersion;
  todayStr: string;
  metabolism: DynamicDailyMetabolismResult;
}

const MODEL_LABELS: Record<DynamicDailyMetabolismResult['bmrModelUsed'], string> = {
  muller_2004: 'Müller 2004',
  katch_mcardle: 'Katch-McArdle',
  mifflin_st_jeor: 'Mifflin-St Jeor',
};

export const DynamicMetabolismSection: React.FC<DynamicMetabolismSectionProps> = ({
  profile,
  activeTarget,
  todayStr,
  metabolism,
}) => {
  const updateDynamicConfig = useUserStore((state) => state.updateDynamicConfig);
  const biometricLogs = useBiometricsStore((state) => state.logs);
  const upsertLog = useBiometricsStore((state) => state.upsertLog);

  const config = resolveDynamicConfig(profile);
  const todayLog = biometricLogs.find((l) => l.date === todayStr);

  const [showManualForm, setShowManualForm] = useState(false);
  const [showHistoryLogs, setShowHistoryLogs] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [weightInput, setWeightInput] = useState('');
  const [bfInput, setBfInput] = useState('');
  const [activeInput, setActiveInput] = useState('');
  const [calibration, setCalibration] = useState<EmpiricalCalibrationResult | null>(null);

  useEffect(() => {
    setWeightInput(todayLog?.weightKg !== undefined ? String(todayLog.weightKg) : '');
    setBfInput(todayLog?.bodyFatPct !== undefined ? String(todayLog.bodyFatPct) : '');
    setActiveInput(
      todayLog?.activeEnergyKcal !== undefined ? String(todayLog.activeEnergyKcal) : ''
    );
  }, [todayLog]);

  useEffect(() => {
    if (!showAdvanced) return;
    let active = true;
    initDB()
      .then((db) => db.getAll('history'))
      .then((historyRecords) => {
        if (!active) return;
        const result = computeEmpiricalCalibration({
          historyRecords,
          biometricLogs,
          profile,
          activeTarget,
          endDateStr: todayStr,
        });
        setCalibration(result);
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [showAdvanced, biometricLogs, profile, activeTarget, todayStr]);

  const handleToggleDynamic = () => {
    updateDynamicConfig({ enabled: !config.enabled });
  };

  const handleCloudRefresh = async () => {
    setIsSyncingCloud(true);
    setSyncNotice(null);
    try {
      await downloadCloudToLocal();
      setSyncNotice('Dati cloud aggiornati');
    } catch {
      setSyncNotice('Errore sincronizzazione cloud');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleSaveManualBiometrics = async (e: React.FormEvent) => {
    e.preventDefault();
    const weightKg = parseFloat(weightInput.replace(',', '.'));
    const bodyFatPct = parseFloat(bfInput.replace(',', '.'));
    const activeEnergyKcal = parseFloat(activeInput.replace(',', '.'));

    if (Number.isNaN(weightKg) && Number.isNaN(bodyFatPct) && Number.isNaN(activeEnergyKcal)) {
      return;
    }

    await upsertLog({
      date: todayStr,
      weightKg: Number.isFinite(weightKg) && weightKg > 0 ? weightKg : undefined,
      bodyFatPct: Number.isFinite(bodyFatPct) && bodyFatPct > 0 ? bodyFatPct : undefined,
      activeEnergyKcal:
        Number.isFinite(activeEnergyKcal) && activeEnergyKcal >= 0 ? activeEnergyKcal : undefined,
      source: 'manual',
    });

    setSyncNotice('Misure di oggi salvate');
    setShowManualForm(false);
  };

  const applySuggestedOffset = () => {
    if (!calibration?.hasEnoughData || calibration.suggestedOffsetDeltaKcal === undefined) return;
    updateDynamicConfig({
      bmrOffsetKcal: config.bmrOffsetKcal + calibration.suggestedOffsetDeltaKcal,
    });
  };

  const { smoothed } = metabolism;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-xs font-medium text-zinc-500">Motore metabolico dinamico</h3>
        <span className="text-[11px] text-zinc-500 tabular-nums">
          {biometricLogs.length} {biometricLogs.length === 1 ? 'giorno' : 'giorni'} in archivio
        </span>
      </div>

      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#18181c] border border-white/[0.06] flex items-center justify-center text-zinc-300 shrink-0">
                <Activity size={17} strokeWidth={1.75} />
              </div>
              <div>
                <div className="text-sm font-medium text-zinc-100">Calcolo dinamico (Müller + Salute)</div>
                <div className="text-xs text-zinc-500">
                  {config.enabled
                    ? `${MODEL_LABELS[metabolism.bmrModelUsed]} · media ${config.bmrWindowDays}gg`
                    : 'Disattivato · usa target statico'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleDynamic}
              aria-label="Attiva calcolo dinamico"
              className={cn(
                'w-11 h-6 rounded-full transition-colors relative shrink-0',
                config.enabled ? 'bg-emerald-500' : 'bg-zinc-800'
              )}
            >
              <div
                className={cn(
                  'absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform',
                  config.enabled ? 'translate-x-5.5 left-0' : 'translate-x-0.5 left-0'
                )}
              />
            </button>
          </div>

          {/* Riepilogo medie mobili */}
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/[0.05] tabular-nums">
            <div className="p-2.5 rounded-xl bg-[#18181c] border border-white/[0.05]">
              <div className="text-[11px] text-zinc-500">Peso ({config.bmrWindowDays}gg)</div>
              <div className="text-sm font-semibold text-zinc-100 mt-0.5">{smoothed.weightKg} kg</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#18181c] border border-white/[0.05]">
              <div className="text-[11px] text-zinc-500">FFM / FM</div>
              <div className="text-sm font-semibold text-zinc-100 mt-0.5">
                {smoothed.ffmKg !== undefined ? `${smoothed.ffmKg} / ${smoothed.fmKg}` : 'N/D'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#18181c] border border-white/[0.05]">
              <div className="text-[11px] text-zinc-500">
                {metabolism.activeEnergySource === 'day_sync'
                  ? 'Attive oggi'
                  : metabolism.activeEnergySource === 'rolling_7d'
                    ? `Attive (${smoothed.rolling7dActiveSamplesCount}gg prec.)`
                    : 'Attive (stima)'}
              </div>
              <div className="text-sm font-semibold text-zinc-100 mt-0.5">
                {metabolism.activeEnergyKcal} kcal
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => setShowManualForm((v) => !v)}
            >
              <Scale size={14} strokeWidth={1.75} className="mr-1.5" />
              {showManualForm ? 'Chiudi inserimento' : 'Dati oggi'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              disabled={isSyncingCloud}
              onClick={handleCloudRefresh}
            >
              <RefreshCw
                size={14}
                strokeWidth={1.75}
                className={cn('mr-1.5', isSyncingCloud && 'animate-spin')}
              />
              {isSyncingCloud ? 'Aggiorno...' : 'Aggiorna cloud'}
            </Button>
          </div>

          {syncNotice && (
            <div className="text-xs text-emerald-400 flex items-center gap-1.5 px-1">
              <Check size={13.5} strokeWidth={2} />
              <span>{syncNotice}</span>
            </div>
          )}

          {showManualForm && (
            <form
              onSubmit={handleSaveManualBiometrics}
              className="p-3 rounded-xl bg-[#18181c] border border-white/[0.06] space-y-3"
            >
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Peso (kg)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    placeholder="64.6"
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    className="h-9 text-sm bg-[#09090b] border-white/[0.06]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Grasso (%)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    placeholder="16.1"
                    value={bfInput}
                    onChange={(e) => setBfInput(e.target.value)}
                    className="h-9 text-sm bg-[#09090b] border-white/[0.06]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Attive (kcal)</label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    placeholder="420"
                    value={activeInput}
                    onChange={(e) => setActiveInput(e.target.value)}
                    className="h-9 text-sm bg-[#09090b] border-white/[0.06]"
                  />
                </div>
              </div>
              <Button type="submit" variant="primary" size="sm" fullWidth>
                Salva misure di oggi ({todayStr})
              </Button>
            </form>
          )}

          {/* Storico ultimi giorni sincronizzati */}
          {biometricLogs.length > 0 && (
            <div className="pt-2 border-t border-white/[0.05]">
              <button
                type="button"
                onClick={() => setShowHistoryLogs((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-medium text-zinc-400 hover:text-zinc-200"
              >
                <span>Ultimi dati sincronizzati ({Math.min(biometricLogs.length, 7)} gg)</span>
                {showHistoryLogs ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              {showHistoryLogs && (
                <div className="mt-2 space-y-1.5 text-xs tabular-nums">
                  {[...biometricLogs]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .slice(0, 7)
                    .map((log) => (
                      <div
                        key={log.date}
                        className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-[#18181c] border border-white/[0.05]"
                      >
                        <span className="text-zinc-300 font-medium">{log.date}</span>
                        <span className="text-zinc-400">
                          {log.weightKg !== undefined ? `${log.weightKg} kg` : '—'}
                          {log.bodyFatPct !== undefined ? ` · ${log.bodyFatPct}%` : ''}
                          {' · '}
                          <span className="text-zinc-200 font-medium">
                            {log.activeEnergyKcal !== undefined ? `${log.activeEnergyKcal} kcal` : '—'}
                          </span>
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Parametri avanzati e calibrazione */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full flex items-center justify-between pt-2 border-t border-white/[0.05] text-xs font-medium text-zinc-400 hover:text-zinc-200"
          >
            <span className="flex items-center gap-1.5">
              <Sliders size={13.5} strokeWidth={1.75} />
              Parametri modello e calibrazione
            </span>
            {showAdvanced ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {showAdvanced && (
            <div className="space-y-3 pt-1 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Media mobile BMR</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([7, 14] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => updateDynamicConfig({ bmrWindowDays: days })}
                        className={cn(
                          'py-1.5 rounded-lg border font-medium transition-colors',
                          config.bmrWindowDays === days
                            ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                            : 'bg-[#18181c] text-zinc-400 border-white/[0.06]'
                        )}
                      >
                        {days} giorni
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Calorie attive</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'live', label: 'Oggi' },
                        { id: 'rolling_7d', label: 'Media 7gg' },
                      ] as { id: ActivityTrackingMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateDynamicConfig({ activityMode: m.id })}
                        className={cn(
                          'py-1.5 rounded-lg border font-medium transition-colors',
                          config.activityMode === m.id
                            ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                            : 'bg-[#18181c] text-zinc-400 border-white/[0.06]'
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Formula BMR</label>
                <select
                  value={config.bmrModel}
                  onChange={(e) => updateDynamicConfig({ bmrModel: e.target.value as BmrModel })}
                  className="w-full h-9 px-3 rounded-lg bg-[#18181c] border border-white/[0.06] text-zinc-100 text-xs"
                >
                  <option value="auto">Auto (Müller 2004 con FFM/FM)</option>
                  <option value="muller_2004">Müller 2004</option>
                  <option value="katch_mcardle">Katch-McArdle (solo FFM)</option>
                  <option value="mifflin_st_jeor">Mifflin-St Jeor (peso/altezza)</option>
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Offset BF (%)</label>
                  <Input
                    type="number"
                    step="0.5"
                    value={config.bodyFatCalibrationOffset}
                    onChange={(e) =>
                      updateDynamicConfig({
                        bodyFatCalibrationOffset: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="h-8 text-xs bg-[#18181c] border-white/[0.06]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Scala Zepp</label>
                  <Input
                    type="number"
                    step="0.05"
                    min="0.3"
                    max="1.5"
                    value={config.activeEnergyScale}
                    onChange={(e) =>
                      updateDynamicConfig({
                        activeEnergyScale: Math.max(0.3, parseFloat(e.target.value) || 1),
                      })
                    }
                    className="h-8 text-xs bg-[#18181c] border-white/[0.06]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Offset BMR</label>
                  <Input
                    type="number"
                    step="25"
                    value={config.bmrOffsetKcal}
                    onChange={(e) =>
                      updateDynamicConfig({
                        bmrOffsetKcal: parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="h-8 text-xs bg-[#18181c] border-white/[0.06]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between py-1">
                <span className="text-zinc-300">Includi TEF (termogenesi cibo ~9%)</span>
                <button
                  type="button"
                  onClick={() => updateDynamicConfig({ tefEnabled: !config.tefEnabled })}
                  className={cn(
                    'w-10 h-5 rounded-full transition-colors relative shrink-0',
                    config.tefEnabled ? 'bg-emerald-500' : 'bg-zinc-800'
                  )}
                >
                  <div
                    className={cn(
                      'absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform',
                      config.tefEnabled ? 'translate-x-5.5 left-0' : 'translate-x-0.5 left-0'
                    )}
                  />
                </button>
              </div>

              {/* Calibrazione empirica 21 gg */}
              <div className="p-3 rounded-xl bg-[#18181c] border border-white/[0.05] space-y-2 tabular-nums">
                <div className="font-medium text-zinc-200">Verifica empirica (ultimi 21 giorni)</div>
                {calibration?.hasEnoughData ? (
                  <>
                    <div className="text-zinc-400 leading-relaxed">
                      Introito medio: <span className="text-zinc-200">{calibration.meanIntakeKcal} kcal</span> · Trend
                      peso: <span className="text-zinc-200">{calibration.weightSlopeKgPerWeek} kg/sett</span>
                      <br />
                      TDEE reale osservato:{' '}
                      <span className="text-zinc-100 font-semibold">{calibration.observedTdee} kcal</span> vs modello{' '}
                      <span className="text-zinc-200">{calibration.modelAvgTdee} kcal</span>
                    </div>
                    {calibration.suggestedOffsetDeltaKcal !== undefined &&
                      Math.abs(calibration.suggestedOffsetDeltaKcal) >= 25 && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          fullWidth
                          onClick={applySuggestedOffset}
                        >
                          Applica correzione suggerita ({calibration.suggestedOffsetDeltaKcal > 0 ? '+' : ''}
                          {calibration.suggestedOffsetDeltaKcal} kcal)
                        </Button>
                      )}
                  </>
                ) : (
                  <div className="text-zinc-500">
                    Servono almeno 10 giorni con pasti registrati e 4 pesate su ≥10 giorni (attuali:{' '}
                    {calibration?.daysAnalyzed ?? 0} giorni pasto, {calibration?.weightPointsCount ?? 0} pesate).
                  </div>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default DynamicMetabolismSection;
