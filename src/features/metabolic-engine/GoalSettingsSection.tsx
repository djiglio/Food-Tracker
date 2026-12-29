import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Check, ChevronRight, SlidersHorizontal } from 'lucide-react';
import {
  DynamicDailyMetabolismResult,
  inferGoalKcalDelta,
  TargetVersion,
  UserMetabolicProfile,
  WeightGoal,
} from '@/core/metabolism';
import { useUserStore } from '@/store/userStore';
import { cn } from '@/core/utils';

interface GoalSettingsSectionProps {
  profile: UserMetabolicProfile;
  activeTarget: TargetVersion;
  todayStr: string;
  metabolism: DynamicDailyMetabolismResult;
}

const GOAL_OPTIONS: Array<{ id: WeightGoal; label: string; defaultDelta: number }> = [
  { id: 'cut', label: 'Definizione', defaultDelta: -300 },
  { id: 'maintain', label: 'Mantenimento', defaultDelta: 0 },
  { id: 'bulk', label: 'Massa', defaultDelta: 250 },
];

const DELTA_PRESETS: Record<WeightGoal, number[]> = {
  cut: [-500, -350, -250, -150],
  maintain: [0],
  bulk: [150, 250, 350, 500],
};

export const GoalSettingsSection: React.FC<GoalSettingsSectionProps> = ({
  profile,
  activeTarget,
  todayStr,
  metabolism,
}) => {
  const navigate = useNavigate();
  const addTargetVersion = useUserStore((state) => state.addTargetVersion);

  const currentDelta = inferGoalKcalDelta(profile, activeTarget);

  const [goal, setGoal] = useState<WeightGoal>(activeTarget.goal);
  const [deltaStr, setDeltaStr] = useState<string>(String(currentDelta));
  const [proteinStr, setProteinStr] = useState<string>(String(activeTarget.dailyTarget.proteinG));
  const [fatStr, setFatStr] = useState<string>(String(activeTarget.dailyTarget.fatG));
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setGoal(activeTarget.goal);
    setDeltaStr(String(inferGoalKcalDelta(profile, activeTarget)));
    setProteinStr(String(activeTarget.dailyTarget.proteinG));
    setFatStr(String(activeTarget.dailyTarget.fatG));
  }, [activeTarget, profile]);

  const parsedDelta = parseInt(deltaStr, 10);
  const effectiveDelta = Number.isFinite(parsedDelta) ? parsedDelta : 0;

  const handleGoalSwitch = (nextGoal: WeightGoal) => {
    setGoal(nextGoal);
    setSavedNotice(false);
    if (nextGoal === 'maintain') {
      setDeltaStr('0');
    } else if (nextGoal === 'cut' && effectiveDelta >= 0) {
      setDeltaStr('-300');
    } else if (nextGoal === 'bulk' && effectiveDelta <= 0) {
      setDeltaStr('250');
    }
  };

  const handleDeltaInput = (value: string) => {
    setDeltaStr(value);
    setSavedNotice(false);
    const n = parseInt(value, 10);
    if (!Number.isFinite(n)) return;
    if (n < 0) setGoal('cut');
    else if (n > 0) setGoal('bulk');
    else setGoal('maintain');
  };

  const previewKcal = Math.max(1200, Math.round(metabolism.estimatedTdee + effectiveDelta));
  const previewProteinG = Math.max(0, parseInt(proteinStr, 10) || 0);
  const previewFatG = Math.max(0, parseInt(fatStr, 10) || 0);
  const previewCarbsG = Math.max(
    0,
    Math.round((previewKcal - previewProteinG * 4 - previewFatG * 9) / 4)
  );
  const pctOfTdee =
    metabolism.estimatedTdee > 0
      ? Math.round((effectiveDelta / metabolism.estimatedTdee) * 100)
      : 0;
  const estKgPerWeek = Math.round(((effectiveDelta * 7) / 7700) * 100) / 100;

  const handleSave = () => {
    const finalKcal = previewProteinG * 4 + previewCarbsG * 4 + previewFatG * 9;
    const nextVersion: TargetVersion = {
      ...activeTarget,
      id: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(),
      effectiveFromDate: todayStr,
      goal,
      goalKcalDelta: effectiveDelta,
      dailyTarget: {
        kcal: finalKcal,
        proteinG: previewProteinG,
        carbsG: previewCarbsG,
        fatG: previewFatG,
      },
    };
    addTargetVersion(nextVersion);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <div className="space-y-4 tabular-nums">
      {/* Selettore fase */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-zinc-400 block">Fase attuale</label>
        <div className="grid grid-cols-3 gap-1.5">
          {GOAL_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleGoalSwitch(opt.id)}
              className={cn(
                'py-2 rounded-xl border text-xs font-medium transition-colors',
                goal === opt.id
                  ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                  : 'bg-[#18181c] text-zinc-400 border-white/[0.06] hover:text-zinc-200'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Delta arbitrario */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-zinc-400">Deficit / Surplus giornaliero</label>
          <span className="text-[11px] text-zinc-500">
            {pctOfTdee > 0 ? `+${pctOfTdee}%` : `${pctOfTdee}%`} TDEE ·{' '}
            {estKgPerWeek > 0 ? `+${estKgPerWeek}` : estKgPerWeek} kg/sett
          </span>
        </div>
        <div className="relative">
          <Input
            type="number"
            step={50}
            value={deltaStr}
            onChange={(e) => handleDeltaInput(e.target.value)}
            className="h-10 pr-12 font-semibold bg-[#18181c] border-white/[0.06]"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">
            kcal
          </span>
        </div>
        {DELTA_PRESETS[goal].length > 1 && (
          <div className="grid grid-cols-4 gap-1.5">
            {DELTA_PRESETS[goal].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => handleDeltaInput(String(preset))}
                className={cn(
                  'py-1.5 rounded-lg border text-xs font-medium transition-colors',
                  effectiveDelta === preset
                    ? 'bg-white/[0.12] text-zinc-100 border-white/[0.2]'
                    : 'bg-[#18181c] text-zinc-400 border-white/[0.05]'
                )}
              >
                {preset > 0 ? `+${preset}` : preset}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Proteine e grassi ancorati (carbo automatici) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-zinc-400">Macro base (carbo automatici)</label>
          <span className="text-[11px] text-zinc-500">
            Carbo stimati: <strong className="text-zinc-300">{previewCarbsG}g</strong>
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2.5 rounded-xl bg-[#18181c] border border-white/[0.05] space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
              Proteine (g)
            </div>
            <Input
              type="number"
              min={40}
              max={350}
              value={proteinStr}
              onChange={(e) => {
                setProteinStr(e.target.value);
                setSavedNotice(false);
              }}
              className="h-8 text-sm bg-[#09090b] border-white/[0.06]"
            />
          </div>
          <div className="p-2.5 rounded-xl bg-[#18181c] border border-white/[0.05] space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Grassi (g)
            </div>
            <Input
              type="number"
              min={20}
              max={200}
              value={fatStr}
              onChange={(e) => {
                setFatStr(e.target.value);
                setSavedNotice(false);
              }}
              className="h-8 text-sm bg-[#09090b] border-white/[0.06]"
            />
          </div>
        </div>
      </div>

      {/* Anteprima e salvataggio */}
      <div className="p-3 rounded-xl bg-[#18181c] border border-white/[0.05] flex items-center justify-between text-xs">
        <span className="text-zinc-400">Nuovo target di oggi</span>
        <span className="font-semibold text-zinc-100">{previewKcal} kcal</span>
      </div>

      <Button type="button" variant="primary" fullWidth onClick={handleSave}>
        <Check size={15} strokeWidth={2} className="mr-1.5" />
        Salva obiettivo
      </Button>

      {savedNotice && (
        <div className="text-xs text-emerald-400 flex items-center gap-1.5">
          <Check size={13.5} strokeWidth={2} />
          <span>Obiettivo aggiornato a partire da oggi</span>
        </div>
      )}

      {/* Link a ciclizzazione carboidrati */}
      <button
        type="button"
        onClick={() => navigate('/profile/macro-cycling')}
        className="w-full flex items-center justify-between p-3 rounded-xl bg-[#18181c] hover:bg-white/[0.04] transition-colors border border-white/[0.06] text-left"
      >
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal size={15} strokeWidth={1.75} className="text-zinc-400" />
          <div>
            <div className="text-xs font-medium text-zinc-100">Ciclizzazione dei carboidrati</div>
            <div className="text-[11px] text-zinc-500">
              {activeTarget.isMacroCyclingEnabled ? 'Attiva · Giorni personalizzati' : 'Disattivata'}
            </div>
          </div>
        </div>
        <ChevronRight size={14} strokeWidth={1.75} className="text-zinc-500" />
      </button>
    </div>
  );
};

export default GoalSettingsSection;
