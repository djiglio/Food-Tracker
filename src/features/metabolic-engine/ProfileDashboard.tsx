import React, { useState } from 'react';
import { useUserStore } from '@/store/userStore';
import { Card, CardContent } from '@/components/ui/Card';
import { CollapsibleCard } from '@/components/ui/CollapsibleCard';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Cloud,
  Copy,
  Database,
  Edit2,
  LogOut,
  Plus,
  Share,
  Target,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { exportAllData } from '@/core/export';
import {
  auth,
  listenToAuthStatus,
  loginWithGoogle,
  logoutGoogle,
  resolveAuthRedirect,
  subscribeToAuthError,
} from '@/services/firebase';
import {
  computeDynamicDailyMetabolism,
  getLocalDateStr,
  inferGoalKcalDelta,
  MealTargetConfig,
  resolveDynamicConfig,
} from '@/core/metabolism';
import { useBiometricsStore } from '@/store/biometricsStore';
import DynamicMetabolismSection from './DynamicMetabolismSection';
import GoalSettingsSection from './GoalSettingsSection';
import PersonalDataSection from './PersonalDataSection';
import { cn } from '@/core/utils';

const MODEL_SHORT_LABELS = {
  muller_2004: 'Müller 2004',
  katch_mcardle: 'Katch-McArdle',
  mifflin_st_jeor: 'Mifflin-St Jeor',
} as const;

export const ProfileDashboard: React.FC = () => {
  const profile = useUserStore((state) => state.profile);
  const getActiveTarget = useUserStore((state) => state.getActiveTarget);
  const addTargetVersion = useUserStore((state) => state.addTargetVersion);
  const biometricLogs = useBiometricsStore((state) => state.logs);

  const [user, setUser] = React.useState(auth.currentUser);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [copiedUid, setCopiedUid] = useState(false);
  const [showUid, setShowUid] = useState(false);

  const [isEditingMeals, setIsEditingMeals] = useState(false);
  const [draftMeals, setDraftMeals] = useState<{ id: string; name: string; percStr: string }[]>([]);

  React.useEffect(() => {
    let isMounted = true;
    setIsAuthBusy(true);
    resolveAuthRedirect().finally(() => {
      if (isMounted) setIsAuthBusy(false);
    });

    const unsubscribeAuth = listenToAuthStatus((u) => setUser(u));
    const unsubscribeErr = subscribeToAuthError((err) => setAuthError(err));
    return () => {
      isMounted = false;
      unsubscribeAuth();
      unsubscribeErr();
    };
  }, []);

  const handleGoogleLogin = async () => {
    setIsAuthBusy(true);
    try {
      await loginWithGoogle();
    } finally {
      setIsAuthBusy(false);
    }
  };

  const today = getLocalDateStr();
  const activeTarget = getActiveTarget(today);

  const metabolism =
    profile && activeTarget
      ? computeDynamicDailyMetabolism({
          profile,
          activeTarget,
          dateStr: today,
          biometricLogs,
        })
      : null;

  const dailyTarget = metabolism?.target ?? null;
  const meals = activeTarget?.meals ?? [];
  const goal = activeTarget?.goal ?? 'maintain';
  const currentDelta = profile && activeTarget ? inferGoalKcalDelta(profile, activeTarget) : 0;
  const dynamicConfig = profile ? resolveDynamicConfig(profile) : null;

  const startEditingMeals = () => {
    setDraftMeals(
      meals.map((m) => ({
        id: m.id,
        name: m.name,
        percStr: Math.round(m.percentage * 100).toString(),
      }))
    );
    setIsEditingMeals(true);
  };

  const mealsTotalPerc = draftMeals.reduce((acc, m) => acc + (parseInt(m.percStr, 10) || 0), 0);

  const moveMeal = (index: number, direction: 'up' | 'down') => {
    const newMeals = [...draftMeals];
    if (direction === 'up' && index > 0) {
      [newMeals[index - 1], newMeals[index]] = [newMeals[index], newMeals[index - 1]];
    } else if (direction === 'down' && index < newMeals.length - 1) {
      [newMeals[index + 1], newMeals[index]] = [newMeals[index], newMeals[index + 1]];
    }
    setDraftMeals(newMeals);
  };

  const updateMeal = (index: number, field: 'name' | 'percStr', value: string) => {
    const newMeals = [...draftMeals];
    newMeals[index] = { ...newMeals[index], [field]: value };
    setDraftMeals(newMeals);
  };

  const deleteMeal = (index: number) => {
    if (draftMeals.length <= 1) return;
    const newMeals = [...draftMeals];
    newMeals.splice(index, 1);
    setDraftMeals(newMeals);
  };

  const addMeal = () => {
    setDraftMeals([
      ...draftMeals,
      {
        id: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(),
        name: 'Nuovo Pasto',
        percStr: '0',
      },
    ]);
  };

  const handleSaveMeals = () => {
    if (mealsTotalPerc !== 100 || !activeTarget) return;

    const finalMeals: MealTargetConfig[] = draftMeals.map((m) => ({
      id: m.id,
      name: m.name.trim() || 'Pasto',
      percentage: (parseInt(m.percStr, 10) || 0) / 100,
    }));

    addTargetVersion({
      ...activeTarget,
      id: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(),
      effectiveFromDate: today,
      meals: finalMeals,
    });

    setIsEditingMeals(false);
  };

  const goalLabel = goal === 'cut' ? 'Definizione' : goal === 'bulk' ? 'Massa' : 'Mantenimento';
  const deltaBadgeText =
    currentDelta === 0 ? goalLabel : `${goalLabel} ${currentDelta > 0 ? `+${currentDelta}` : currentDelta}`;

  const macroSplit = dailyTarget
    ? [
        {
          label: 'Proteine',
          grams: dailyTarget.proteinG,
          perc: Math.round(((dailyTarget.proteinG * 4) / dailyTarget.kcal) * 100),
          dotColor: 'bg-indigo-400',
        },
        {
          label: 'Carbo',
          grams: dailyTarget.carbsG,
          perc: Math.round(((dailyTarget.carbsG * 4) / dailyTarget.kcal) * 100),
          dotColor: 'bg-amber-400',
        },
        {
          label: 'Grassi',
          grams: dailyTarget.fatG,
          perc: Math.round(((dailyTarget.fatG * 9) / dailyTarget.kcal) * 100),
          dotColor: 'bg-emerald-400',
        },
      ]
    : [];

  return (
    <div className="flex flex-col pb-8">
      <header className="sticky top-0 z-40 glass-header px-4 pb-3 pt-safe mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Profilo e obiettivi</h1>
        <p className="text-zinc-500 text-xs mt-0.5">Fabbisogno dinamico e configurazione account</p>
      </header>

      <div className="px-4 space-y-3">
        {/* Hero Card Operativa — solo il necessario a colpo d'occhio */}
        {profile && activeTarget && metabolism && dailyTarget ? (
          <Card>
            <CardContent className="p-5 space-y-4 tabular-nums">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-zinc-400 mb-1">Fabbisogno di oggi</div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-4xl font-semibold tracking-tight text-zinc-100">
                      {dailyTarget.kcal}
                    </span>
                    <span className="text-sm text-zinc-500 font-medium">kcal</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-1">
                    {metabolism.isDynamic
                      ? `TDEE ~${metabolism.estimatedTdee} · BMR ${metabolism.bmr} + Attive ${metabolism.activeEnergyKcal}${metabolism.tefKcal > 0 ? ` + TEF ${metabolism.tefKcal}` : ''}`
                      : `BMR ${metabolism.bmr} · TDEE stimato ${metabolism.estimatedTdee} kcal`}
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-[#18181c] text-xs font-medium text-zinc-300 rounded-lg border border-white/[0.06] shrink-0">
                  {deltaBadgeText}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/[0.05]">
                {macroSplit.map((m) => (
                  <div
                    key={m.label}
                    className="px-2.5 py-2 rounded-xl bg-[#18181c] border border-white/[0.05]"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', m.dotColor)} />
                      <span>{m.label}</span>
                    </div>
                    <div className="text-base font-semibold text-zinc-100 mt-0.5">{m.grams}g</div>
                    <div className="text-[10px] text-zinc-500">{m.perc}%</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-4 text-xs text-zinc-400 leading-relaxed">
              Inserisci i tuoi <strong className="text-zinc-200">Dati personali</strong> qui sotto oppure
              accedi con Google da <strong className="text-zinc-200">Dati e sincronizzazione</strong> per
              ripristinare il tuo profilo dal cloud.
            </CardContent>
          </Card>
        )}

        {/* 1. Obiettivo e deficit/surplus */}
        {profile && activeTarget && metabolism && (
          <CollapsibleCard
            title="Obiettivo e deficit/surplus"
            subtitle={`${goalLabel} · ${currentDelta > 0 ? `+${currentDelta}` : currentDelta} kcal/die${activeTarget.isMacroCyclingEnabled ? ' · Ciclizzazione attiva' : ''}`}
            icon={<Target size={16} strokeWidth={1.75} />}
          >
            <GoalSettingsSection
              profile={profile}
              activeTarget={activeTarget}
              todayStr={today}
              metabolism={metabolism}
            />
          </CollapsibleCard>
        )}

        {/* 2. Motore dinamico e Apple Salute */}
        {profile && activeTarget && metabolism && dynamicConfig && (
          <CollapsibleCard
            title="Motore dinamico e Salute"
            subtitle={
              dynamicConfig.enabled
                ? `${MODEL_SHORT_LABELS[metabolism.bmrModelUsed]} · ${metabolism.smoothed.weightKg} kg · Attive ${metabolism.activeEnergyKcal} kcal`
                : 'Disattivato · target statico'
            }
            icon={<Activity size={16} strokeWidth={1.75} />}
            badge={
              dynamicConfig.enabled ? (
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                  Attivo
                </span>
              ) : undefined
            }
          >
            <DynamicMetabolismSection
              profile={profile}
              activeTarget={activeTarget}
              todayStr={today}
              metabolism={metabolism}
            />
          </CollapsibleCard>
        )}

        {/* 3. Ripartizione pasti */}
        {profile && activeTarget && dailyTarget && (
          <CollapsibleCard
            title="Ripartizione pasti"
            subtitle={`${meals.length} pasti · ${meals.map((m) => m.name).join(', ')}`}
            icon={<Clock size={16} strokeWidth={1.75} />}
          >
            <div className="space-y-3 tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-400">Distribuzione calorica giornaliera</span>
                {!isEditingMeals ? (
                  <button
                    type="button"
                    onClick={startEditingMeals}
                    className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white bg-[#18181c] border border-white/[0.06] px-2.5 py-1 rounded-lg transition-colors active:scale-95"
                  >
                    <Edit2 size={12} strokeWidth={1.75} />
                    Modifica
                  </button>
                ) : (
                  <span
                    className={cn(
                      'text-xs font-semibold',
                      mealsTotalPerc === 100 ? 'text-emerald-400' : 'text-rose-400'
                    )}
                  >
                    Totale: {mealsTotalPerc}%
                  </span>
                )}
              </div>

              {!isEditingMeals ? (
                <div className="divide-y divide-white/[0.04] rounded-xl bg-[#18181c] border border-white/[0.05]">
                  {meals.map((meal) => (
                    <div key={meal.id} className="flex justify-between items-center px-3.5 py-2.5">
                      <span className="text-sm font-medium text-zinc-100">{meal.name}</span>
                      <div className="text-right">
                        <div className="text-xs font-semibold text-zinc-100">
                          {Math.round(meal.percentage * 100)}%
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {Math.round(dailyTarget.kcal * meal.percentage)} kcal
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {draftMeals.map((meal, index) => {
                    const mealPerc = parseInt(meal.percStr, 10) || 0;
                    const mealKcal = Math.round(dailyTarget.kcal * (mealPerc / 100));
                    return (
                      <div
                        key={meal.id}
                        className="flex items-center gap-2 p-2.5 bg-[#18181c] border border-white/[0.06] rounded-xl"
                      >
                        <div className="flex flex-col gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => moveMeal(index, 'up')}
                            className="p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-30"
                          >
                            <ArrowUp size={14} strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            disabled={index === draftMeals.length - 1}
                            onClick={() => moveMeal(index, 'down')}
                            className="p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-30"
                          >
                            <ArrowDown size={14} strokeWidth={1.75} />
                          </button>
                        </div>

                        <div className="flex-1 space-y-1.5">
                          <Input
                            value={meal.name}
                            onChange={(e) => updateMeal(index, 'name', e.target.value)}
                            className="h-8 text-sm font-medium bg-transparent border-none px-1"
                            placeholder="Nome pasto"
                          />
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                              <Input
                                type="number"
                                value={meal.percStr}
                                onChange={(e) => updateMeal(index, 'percStr', e.target.value)}
                                className="h-8 text-sm pr-6 bg-[#09090b] border-white/[0.06] rounded-lg"
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500">
                                %
                              </span>
                            </div>
                            <span className="text-xs text-zinc-500 min-w-[65px] text-right font-medium">
                              {mealKcal} kcal
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={draftMeals.length <= 1}
                          onClick={() => deleteMeal(index)}
                          className="p-2 text-zinc-500 hover:text-rose-400 disabled:opacity-30 shrink-0"
                        >
                          <Trash2 size={16} strokeWidth={1.75} />
                        </button>
                      </div>
                    );
                  })}

                  <Button
                    variant="secondary"
                    fullWidth
                    onClick={addMeal}
                    className="text-zinc-300 border-dashed border border-white/[0.1]"
                  >
                    <Plus size={15} strokeWidth={2} className="mr-1.5" /> Aggiungi pasto
                  </Button>

                  {mealsTotalPerc !== 100 && (
                    <div className="bg-rose-500/10 border border-rose-500/20 p-3 rounded-xl flex gap-2 items-start text-xs text-rose-300">
                      <AlertTriangle size={15} strokeWidth={1.75} className="text-rose-400 shrink-0 mt-0.5" />
                      <p>La somma delle percentuali deve essere esattamente 100% (attualmente {mealsTotalPerc}%).</p>
                    </div>
                  )}

                  <div className="flex gap-2 pt-1">
                    <Button
                      variant="secondary"
                      className="flex-1"
                      onClick={() => setIsEditingMeals(false)}
                    >
                      <X size={15} strokeWidth={1.75} className="mr-1.5" /> Annulla
                    </Button>
                    <Button
                      variant="primary"
                      className="flex-1"
                      disabled={mealsTotalPerc !== 100}
                      onClick={handleSaveMeals}
                    >
                      <Check size={15} strokeWidth={2} className="mr-1.5" /> Salva pasti
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </CollapsibleCard>
        )}

        {/* 4. Dati personali (sostituisce Onboarding) */}
        <CollapsibleCard
          title="Dati personali"
          subtitle={
            profile
              ? `${profile.gender === 'M' ? 'Uomo' : 'Donna'} · ${profile.age} anni · ${profile.heightCm} cm`
              : 'Imposta sesso, età, altezza e peso base'
          }
          icon={<UserIcon size={16} strokeWidth={1.75} />}
          defaultOpen={!profile}
        >
          <PersonalDataSection
            profile={profile}
            todayStr={today}
            hasActiveTarget={!!activeTarget}
          />
        </CollapsibleCard>

        {/* 5. Dati e sincronizzazione */}
        <CollapsibleCard
          title="Dati e sincronizzazione"
          subtitle={user ? `Connesso · ${user.email}` : 'Account non collegato'}
          icon={<Cloud size={16} strokeWidth={1.75} />}
          defaultOpen={!profile && !user}
        >
          <div className="space-y-2.5">
            {!user ? (
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="primary"
                  fullWidth
                  disabled={isAuthBusy}
                  onClick={handleGoogleLogin}
                >
                  <Cloud size={15} strokeWidth={1.75} className="mr-2" />
                  {isAuthBusy ? 'Accesso in corso...' : 'Accedi con Google'}
                </Button>
                {authError && (
                  <div className="bg-rose-500/10 border border-rose-500/20 p-3 rounded-xl flex gap-2 items-start text-xs text-rose-300">
                    <AlertTriangle size={15} strokeWidth={1.75} className="text-rose-400 shrink-0 mt-0.5" />
                    <p>{authError}</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#18181c] border border-white/[0.05]">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-200 truncate">{user.email}</div>
                    <div className="text-[11px] text-zinc-500">Sincronizzazione cloud attiva</div>
                  </div>
                  <button
                    type="button"
                    onClick={logoutGoogle}
                    className="shrink-0 flex items-center gap-1.5 text-xs font-medium text-rose-400 bg-rose-500/10 border border-rose-500/20 px-2.5 py-1.5 rounded-lg active:scale-95"
                  >
                    <LogOut size={13} strokeWidth={1.75} />
                    Esci
                  </button>
                </div>

                {/* Dettaglio tecnico UID nascosto di default */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowUid((v) => !v)}
                    className="text-[11px] text-zinc-500 hover:text-zinc-300 px-1"
                  >
                    {showUid ? 'Nascondi dettagli tecnici (UID)' : 'Mostra dettagli tecnici (UID)'}
                  </button>
                  {showUid && (
                    <div className="mt-1.5 flex items-center justify-between p-2.5 rounded-xl bg-[#18181c] border border-white/[0.05] gap-2">
                      <span className="text-[11px] text-zinc-300 font-mono truncate">{user.uid}</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(user.uid);
                          setCopiedUid(true);
                          setTimeout(() => setCopiedUid(false), 2000);
                        }}
                        className="shrink-0 flex items-center gap-1 text-[11px] font-medium text-zinc-200 bg-[#09090b] border border-white/[0.06] px-2 py-1 rounded-md active:scale-95"
                      >
                        {copiedUid ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                        {copiedUid ? 'Copiato' : 'Copia'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={exportAllData}
              className="w-full flex items-center justify-between p-3 rounded-xl bg-[#18181c] hover:bg-white/[0.04] transition-colors border border-white/[0.05] text-left active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5">
                <Database size={15} strokeWidth={1.75} className="text-zinc-400" />
                <div>
                  <div className="text-xs font-medium text-zinc-100">Esporta backup JSON</div>
                  <div className="text-[11px] text-zinc-500">Salva una copia completa sul dispositivo</div>
                </div>
              </div>
              <Share size={14} strokeWidth={1.75} className="text-zinc-500" />
            </button>
          </div>
        </CollapsibleCard>
      </div>
    </div>
  );
};

export default ProfileDashboard;
