import { supabase } from '@/lib/supabase';
import type { CreateHabitInput, Habit, HabitLog, HabitSchedulePeriod, HabitDate, UpdateHabitInput } from './types';

function ensureOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Habit Tracker requires an internet connection.');
  }
}

function createId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  if (!cryptoApi?.getRandomValues) throw new Error('Secure ID generation is unavailable.');
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function requireUserId(expectedUserId?: string): Promise<string> {
  ensureOnline();
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  const userId = data.user?.id;
  if (!userId) throw new Error('Sign in to use Habit Tracker.');
  if (expectedUserId && userId !== expectedUserId) throw new Error('Your account changed. Reload Habit Tracker and try again.');
  return userId;
}

/** Cloud-only initial implementation. Do not show offline writes as completed. */
export async function listHabits(): Promise<Habit[]> {
  await requireUserId();
  const { data, error } = await supabase.from('habits').select('*').order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Habit[];
}

export async function listHabitSchedules(habitId: string): Promise<HabitSchedulePeriod[]> {
  const userId = await requireUserId();
  const { data, error } = await supabase.from('habit_schedule_periods')
    .select('*').eq('habit_id', habitId).eq('user_id', userId).order('effective_from');
  if (error) throw error;
  return (data ?? []) as HabitSchedulePeriod[];
}

export async function listHabitLogs(habitId: string, from: HabitDate, through: HabitDate): Promise<HabitLog[]> {
  const userId = await requireUserId();
  const { data, error } = await supabase.from('habit_logs')
    .select('*').eq('habit_id', habitId).eq('user_id', userId).gte('checkin_date', from)
    .lte('checkin_date', through).order('checkin_date');
  if (error) throw error;
  return (data ?? []) as HabitLog[];
}

/** Create a habit and its initial schedule atomically through the database function. */
export async function createHabit(input: CreateHabitInput, expectedUserId?: string): Promise<Habit> {
  await requireUserId(expectedUserId);
  const { data, error } = await supabase.rpc('create_habit', {
    p_id: createId(),
    p_schedule_id: createId(),
    p_name: input.name.trim(),
    p_icon: input.icon,
    p_color: input.color,
    p_timezone: input.timezone,
    p_start_date: input.start_date,
    p_weekdays: input.weekdays,
  });
  if (error) throw error;
  if (!data) throw new Error('Habit was not returned after creation.');
  return data as Habit;
}

export async function updateHabit(habitId: string, updates: UpdateHabitInput, expectedUserId?: string): Promise<Habit> {
  const userId = await requireUserId(expectedUserId);
  const { data, error } = await supabase.from('habits').update(updates)
    .eq('id', habitId).eq('user_id', userId).select('*').single();
  if (error) throw error;
  return data as Habit;
}

export async function deleteHabit(habitId: string, expectedUserId?: string): Promise<void> {
  const userId = await requireUserId(expectedUserId);
  const { data, error } = await supabase.from('habits').delete()
    .eq('id', habitId).eq('user_id', userId).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Habit was not found or is no longer accessible.');
}

export async function checkIn(habitId: string, date: HabitDate, expectedUserId?: string): Promise<HabitLog> {
  const userId = await requireUserId(expectedUserId);
  const { data, error } = await supabase.from('habit_logs')
    .upsert({ id: createId(), habit_id: habitId, user_id: userId, checkin_date: date },
      { onConflict: 'habit_id,checkin_date', ignoreDuplicates: true })
    .select('*');
  if (error) throw error;
  if (data?.[0]) return data[0] as HabitLog;
  const { data: existing, error: readError } = await supabase.from('habit_logs')
    .select('*').eq('habit_id', habitId).eq('user_id', userId).eq('checkin_date', date).single();
  if (readError) throw readError;
  return existing as HabitLog;
}

export async function undoCheckIn(habitId: string, date: HabitDate, expectedUserId?: string): Promise<void> {
  const userId = await requireUserId(expectedUserId);
  const { error } = await supabase.from('habit_logs')
    .delete().eq('habit_id', habitId).eq('user_id', userId).eq('checkin_date', date);
  if (error) throw error;
}
