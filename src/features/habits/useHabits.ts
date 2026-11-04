import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { checkIn, createHabit, deleteHabit, listHabits, undoCheckIn, updateHabit } from './services';
import type { CreateHabitInput, Habit, HabitDate, HabitLog, UpdateHabitInput } from './types';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Habit Tracker could not complete that request.';
}

/** Online-only Habit Tracker state, isolated from Notes and its offline queue. */
export function useHabits(userId: string | null) {
  const [habits, setHabits] = useState<Habit[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const requestId = useRef(0);
  const activeUserId = useRef(userId);
  const pendingActions = useRef(new Map<string, number>());

  useEffect(() => {
    activeUserId.current = userId;
    requestId.current += 1;
    pendingActions.current.clear();
    setHabits([]);
    setSaving(false);
    setError(null);
    if (!userId) {
      setLoading(false);
      setSaving(false);
    }
  }, [userId]);

  useEffect(() => {
    const updateOnlineState = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', updateOnlineState);
    window.addEventListener('offline', updateOnlineState);
    return () => {
      window.removeEventListener('online', updateOnlineState);
      window.removeEventListener('offline', updateOnlineState);
    };
  }, []);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== activeUserId.current) {
        activeUserId.current = session?.user.id ?? null;
        requestId.current += 1;
        pendingActions.current.clear();
        setHabits([]);
        setLoading(false);
        setSaving(false);
        setError(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    const owner = userId;
    const currentRequest = ++requestId.current;
    if (!owner) {
      setHabits([]);
      setLoading(false);
      return [];
    }
    setLoading(true);
    setError(null);
    try {
      const result = await listHabits();
      if (requestId.current === currentRequest && activeUserId.current === owner) setHabits(result);
      return result;
    } catch (cause) {
      if (requestId.current === currentRequest && activeUserId.current === owner) setError(errorMessage(cause));
      throw cause;
    } finally {
      if (requestId.current === currentRequest && activeUserId.current === owner) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) void refresh().catch(() => undefined);
    else {
      setHabits([]);
      setLoading(false);
    }
    return () => { requestId.current += 1; };
  }, [refresh, userId]);

  const mutate = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    const owner = userId;
    if (!owner) throw new Error('Sign in to use Habit Tracker.');
    if (!isOnline) {
      const offlineError = new Error('Habit Tracker requires an internet connection.');
      setError(offlineError.message);
      throw offlineError;
    }
    setSaving(true);
    pendingActions.current.set(owner, (pendingActions.current.get(owner) ?? 0) + 1);
    setError(null);
    try {
      const value = await action();
      if (activeUserId.current === owner) await refresh();
      return value;
    } catch (cause) {
      if (activeUserId.current === owner) setError(errorMessage(cause));
      throw cause;
    } finally {
      const pending = Math.max(0, (pendingActions.current.get(owner) ?? 1) - 1);
      pendingActions.current.set(owner, pending);
      if (activeUserId.current === owner) setSaving(pending > 0);
    }
  }, [isOnline, refresh, userId]);

  return {
    habits,
    loading,
    saving,
    error,
    isOnline,
    refresh,
    create: (input: CreateHabitInput) => mutate(() => createHabit(input, userId ?? undefined)),
    update: (habitId: string, updates: UpdateHabitInput) => mutate(() => updateHabit(habitId, updates, userId ?? undefined)),
    remove: (habitId: string) => mutate(async () => { await deleteHabit(habitId, userId ?? undefined); }),
    checkIn: (habitId: string, date: HabitDate): Promise<HabitLog> => mutate(() => checkIn(habitId, date, userId ?? undefined)),
    undoCheckIn: (habitId: string, date: HabitDate) => mutate(() => undoCheckIn(habitId, date, userId ?? undefined)),
  };
}
