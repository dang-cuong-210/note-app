-- Validate habit timezone and state at the database boundary, and reject
-- malformed weekday arrays before they reach calendar calculations.
ALTER TABLE public.habit_schedule_periods
  ADD CONSTRAINT habit_schedule_periods_weekdays_shape_check
  CHECK (cardinality(weekdays) BETWEEN 1 AND 7 AND array_ndims(weekdays) = 1);

CREATE FUNCTION public.validate_habit_timezone()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names tz WHERE tz.name = NEW.timezone
  ) THEN
    RAISE EXCEPTION 'Invalid habit timezone';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.timezone IS DISTINCT FROM OLD.timezone
     AND EXISTS (SELECT 1 FROM public.habit_logs l WHERE l.habit_id = OLD.id) THEN
    RAISE EXCEPTION 'Habit timezone cannot change after check-ins exist';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER validate_habit_timezone_before_write
BEFORE INSERT OR UPDATE OF timezone ON public.habits
FOR EACH ROW EXECUTE FUNCTION public.validate_habit_timezone();

-- Lock the owning habit so concurrent schedule edits are serialized. Once a
-- period has begun, its dates, weekdays and pause state are historical facts;
-- only its end may be set to today or a later date to schedule a future change.
CREATE OR REPLACE FUNCTION public.validate_habit_schedule_period()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE h_start date; h_tz text; local_today date;
BEGIN
  SELECT start_date, timezone INTO h_start, h_tz FROM public.habits
    WHERE id = NEW.habit_id AND user_id = NEW.user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Habit not found'; END IF;
  local_today := (now() AT TIME ZONE h_tz)::date;
  IF NEW.effective_from < h_start THEN RAISE EXCEPTION 'Schedule starts before habit'; END IF;

  IF TG_OP = 'INSERT' AND NEW.effective_from <= local_today
     AND EXISTS (SELECT 1 FROM public.habit_schedule_periods p WHERE p.habit_id = NEW.habit_id) THEN
    RAISE EXCEPTION 'A new schedule period cannot rewrite past dates';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.effective_from <= local_today AND (
      NEW.habit_id IS DISTINCT FROM OLD.habit_id
      OR NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
      OR NEW.weekdays IS DISTINCT FROM OLD.weekdays
      OR NEW.is_paused IS DISTINCT FROM OLD.is_paused
    ) THEN
      RAISE EXCEPTION 'Started schedule periods cannot be rewritten';
    END IF;
    IF OLD.effective_from > local_today AND NEW.effective_from <= local_today
       AND NEW.effective_from IS DISTINCT FROM OLD.effective_from THEN
      RAISE EXCEPTION 'A future schedule cannot be backdated';
    END IF;
    IF OLD.effective_until IS NOT NULL AND OLD.effective_until < local_today
       AND NEW.effective_until IS DISTINCT FROM OLD.effective_until THEN
      RAISE EXCEPTION 'Expired schedule periods cannot be extended';
    END IF;
    IF NEW.effective_until IS NOT NULL AND NEW.effective_until < local_today THEN
      RAISE EXCEPTION 'A schedule cannot be shortened into the past';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.habit_schedule_periods p
    WHERE p.habit_id = NEW.habit_id AND p.id <> NEW.id
      AND daterange(p.effective_from, p.effective_until, '[]')
          && daterange(NEW.effective_from, NEW.effective_until, '[]')
  ) THEN RAISE EXCEPTION 'Overlapping schedule periods'; END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.prevent_habit_schedule_period_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE h_tz text;
BEGIN
  SELECT timezone INTO h_tz FROM public.habits
    WHERE id = OLD.habit_id AND user_id = OLD.user_id FOR UPDATE;
  -- Parent deletion cascades to its schedule after the parent row is gone.
  IF NOT FOUND THEN RETURN OLD; END IF;
  IF OLD.effective_from <= (now() AT TIME ZONE h_tz)::date THEN
    RAISE EXCEPTION 'Started schedule periods cannot be deleted';
  END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER prevent_habit_schedule_period_delete_before_write
BEFORE DELETE ON public.habit_schedule_periods
FOR EACH ROW EXECUTE FUNCTION public.prevent_habit_schedule_period_delete();

-- A globally paused habit cannot accept check-ins, even if an older schedule
-- period remains active. Schedule-specific pauses are still checked below.
CREATE OR REPLACE FUNCTION public.validate_habit_log_date()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE h_start date; h_tz text; h_status text; iso_day integer;
BEGIN
  SELECT start_date, timezone, status INTO h_start, h_tz, h_status
  FROM public.habits WHERE id = NEW.habit_id AND user_id = NEW.user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Habit not found'; END IF;
  IF NEW.checkin_date < h_start OR NEW.checkin_date > (now() AT TIME ZONE h_tz)::date THEN
    RAISE EXCEPTION 'Check-in date outside permitted range';
  END IF;
  IF h_status <> 'active' THEN RAISE EXCEPTION 'Inactive habit cannot be checked in'; END IF;
  iso_day := EXTRACT(ISODOW FROM NEW.checkin_date)::integer;
  IF NOT EXISTS (
    SELECT 1 FROM public.habit_schedule_periods p
    WHERE p.habit_id = NEW.habit_id AND p.user_id = NEW.user_id
      AND p.effective_from <= NEW.checkin_date
      AND (p.effective_until IS NULL OR p.effective_until >= NEW.checkin_date)
      AND NOT p.is_paused AND iso_day = ANY(p.weekdays)
  ) THEN RAISE EXCEPTION 'Date not scheduled for this habit'; END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.validate_habit_timezone() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prevent_habit_schedule_period_delete() FROM PUBLIC;

-- Create the parent and its first schedule in one transaction so clients can
-- never leave behind a habit with no schedule when a second request fails.
CREATE FUNCTION public.create_habit(
  p_id text,
  p_schedule_id text,
  p_name text,
  p_icon text,
  p_color text,
  p_timezone text,
  p_start_date date,
  p_weekdays integer[]
)
RETURNS public.habits
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE owner_id uuid; created public.habits%ROWTYPE;
BEGIN
  owner_id := auth.uid();
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Sign in before creating a habit'; END IF;

  INSERT INTO public.habits (id, user_id, name, icon, color, timezone, start_date)
  VALUES (p_id, owner_id, p_name, p_icon, p_color, p_timezone, p_start_date)
  RETURNING * INTO created;

  INSERT INTO public.habit_schedule_periods
    (id, habit_id, user_id, effective_from, weekdays, is_paused)
  VALUES (p_schedule_id, created.id, owner_id, created.start_date, p_weekdays, false);

  RETURN created;
END $$;

REVOKE ALL ON FUNCTION public.create_habit(text, text, text, text, text, text, date, integer[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_habit(text, text, text, text, text, text, date, integer[]) TO authenticated;
