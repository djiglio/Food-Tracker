import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Check } from 'lucide-react';
import {
  ActivityLevel,
  calculateTDEE,
  DEFAULT_DYNAMIC_CONFIG,
  Gender,
  generateBaseTarget,
  getDefaultMeals,
  UserMetabolicProfile,
} from '@/core/metabolism';
import { useUserStore } from '@/store/userStore';
import { cn } from '@/core/utils';

interface PersonalDataSectionProps {
  profile: UserMetabolicProfile | null;
  todayStr: string;
  hasActiveTarget: boolean;
}

const ACTIVITY_OPTIONS: Array<{ id: ActivityLevel; label: string }> = [
  { id: 'sedentary', label: 'Sedentario (<5k passi)' },
  { id: 'light', label: 'Leggermente attivo (5–8k)' },
  { id: 'moderate', label: 'Moderatamente attivo (8–10k)' },
  { id: 'active', label: 'Molto attivo (10–12k)' },
  { id: 'very_active', label: 'Estremamente attivo (>12k)' },
];

export const PersonalDataSection: React.FC<PersonalDataSectionProps> = ({
  profile,
  todayStr,
  hasActiveTarget,
}) => {
  const setProfile = useUserStore((state) => state.setProfile);
  const addTargetVersion = useUserStore((state) => state.addTargetVersion);

  const [gender, setGender] = useState<Gender>(profile?.gender || 'M');
  const [ageStr, setAgeStr] = useState<string>(profile ? String(profile.age) : '');
  const [heightStr, setHeightStr] = useState<string>(profile ? String(profile.heightCm) : '');
  const [weightStr, setWeightStr] = useState<string>(profile ? String(profile.weightKg) : '');
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    profile?.activityLevel || 'light'
  );
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setGender(profile.gender);
    setAgeStr(String(profile.age));
    setHeightStr(String(profile.heightCm));
    setWeightStr(String(profile.weightKg));
    setActivityLevel(profile.activityLevel);
  }, [profile]);

  const age = parseInt(ageStr, 10);
  const heightCm = parseInt(heightStr, 10);
  const weightKg = parseFloat(weightStr.replace(',', '.'));

  const isValid =
    Number.isFinite(age) &&
    age >= 14 &&
    age <= 100 &&
    Number.isFinite(heightCm) &&
    heightCm >= 120 &&
    heightCm <= 235 &&
    Number.isFinite(weightKg) &&
    weightKg >= 30 &&
    weightKg <= 300;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;

    const nextProfile: UserMetabolicProfile = {
      ...(profile || {}),
      gender,
      age,
      heightCm,
      weightKg,
      activityLevel,
      dynamicConfig: profile?.dynamicConfig || { ...DEFAULT_DYNAMIC_CONFIG, enabled: true },
    };

    setProfile(nextProfile);

    if (!hasActiveTarget) {
      const tdee = calculateTDEE(nextProfile);
      const dailyTarget = generateBaseTarget(tdee, weightKg, 'maintain');
      addTargetVersion({
        id: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(),
        effectiveFromDate: todayStr,
        goal: 'maintain',
        goalKcalDelta: 0,
        dailyTarget,
        meals: getDefaultMeals(),
      });
    }

    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-zinc-400 block">Sesso biologico</label>
        <div className="grid grid-cols-2 gap-2">
          {(['M', 'F'] as Gender[]).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => {
                setGender(g);
                setSavedNotice(false);
              }}
              className={cn(
                'py-2 rounded-xl border text-xs font-medium transition-colors',
                gender === g
                  ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                  : 'bg-[#18181c] text-zinc-400 border-white/[0.06]'
              )}
            >
              {g === 'M' ? 'Uomo' : 'Donna'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="text-[11px] text-zinc-400 block mb-1">Età (anni)</label>
          <Input
            type="number"
            min={14}
            max={100}
            placeholder="28"
            value={ageStr}
            onChange={(e) => {
              setAgeStr(e.target.value);
              setSavedNotice(false);
            }}
            className="h-9 text-sm bg-[#18181c] border-white/[0.06]"
          />
        </div>
        <div>
          <label className="text-[11px] text-zinc-400 block mb-1">Altezza (cm)</label>
          <Input
            type="number"
            min={120}
            max={235}
            placeholder="168"
            value={heightStr}
            onChange={(e) => {
              setHeightStr(e.target.value);
              setSavedNotice(false);
            }}
            className="h-9 text-sm bg-[#18181c] border-white/[0.06]"
          />
        </div>
        <div>
          <label className="text-[11px] text-zinc-400 block mb-1">Peso base (kg)</label>
          <Input
            type="text"
            inputMode="decimal"
            placeholder="64.6"
            value={weightStr}
            onChange={(e) => {
              setWeightStr(e.target.value);
              setSavedNotice(false);
            }}
            className="h-9 text-sm bg-[#18181c] border-white/[0.06]"
          />
        </div>
      </div>

      <div>
        <label className="text-[11px] text-zinc-400 block mb-1">
          Livello attività (fallback senza Salute)
        </label>
        <select
          value={activityLevel}
          onChange={(e) => {
            setActivityLevel(e.target.value as ActivityLevel);
            setSavedNotice(false);
          }}
          className="w-full h-9 px-3 rounded-lg bg-[#18181c] border border-white/[0.06] text-zinc-100 text-xs"
        >
          {ACTIVITY_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <Button type="submit" variant="primary" fullWidth disabled={!isValid}>
        <Check size={15} strokeWidth={2} className="mr-1.5" />
        {profile ? 'Salva dati personali' : 'Crea profilo'}
      </Button>

      {savedNotice && (
        <div className="text-xs text-emerald-400 flex items-center gap-1.5">
          <Check size={13.5} strokeWidth={2} />
          <span>Dati personali salvati</span>
        </div>
      )}
    </form>
  );
};

export default PersonalDataSection;
