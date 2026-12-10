-- ============================================================
-- Migration 071 — Property CRM: team logins, assignment-scoped
-- visibility, lead routing, AI lead scoring details, and the
-- real-estate objects (properties, calls, follow-ups / site visits).
--
-- 1. Team logins
--    Admins can now create a teammate's login directly (email +
--    password) instead of the invite-link dance. The API route does
--    that with the service-role key and stamps the new auth user's
--    app_metadata with `join_account_id` / `join_account_role`.
--    `handle_new_user` reads those and puts the profile straight into
--    that account. app_metadata is writable only by the service role,
--    so a public sign-up can never use it to join someone else's
--    account.
--
-- 2. Assignment-scoped visibility
--    `accounts.lead_visibility`:
--       'assigned' (default) — agents and viewers only see the leads,
--                              chats, deals, calls and follow-ups that
--                              are assigned to them. Owners and admins
--                              see everything.
--       'all'                — every member sees everything (the old
--                              behaviour).
--    Enforced in RLS, so the API, the inbox, realtime and the public
--    REST API all agree.
--
--    One owner per lead: assigning a conversation also assigns its
--    contact, and assigning a contact also assigns its conversations.
--
-- 3. Lead routing
--    `accounts.auto_assign_mode`: 'off' | 'round_robin' | 'ai'.
--    Per-member `profiles.specialties` (free text, e.g. "Rentals,
--    Downtown, Luxury villas") and `profiles.accepting_leads`.
--
-- 4. Lead scoring
--    `lead_score_reason` / `lead_scored_at` on conversations, and the
--    score mirrored onto contacts together with the buyer requirements
--    the AI pulls out of the chat (budget, location, property type …).
--
-- 5. Real estate objects
--    properties, contact_properties (lead ↔ listing interest), calls,
--    tasks (follow-ups, scheduled calls, site visits, meetings).
--
-- Idempotent — safe to run more than once.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Account + member settings
-- ------------------------------------------------------------
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS lead_visibility TEXT NOT NULL DEFAULT 'assigned',
  ADD COLUMN IF NOT EXISTS auto_assign_mode TEXT NOT NULL DEFAULT 'ai';

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_lead_visibility_check;
ALTER TABLE accounts
  ADD CONSTRAINT accounts_lead_visibility_check
  CHECK (lead_visibility IN ('assigned', 'all'));

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_auto_assign_mode_check;
ALTER TABLE accounts
  ADD CONSTRAINT accounts_auto_assign_mode_check
  CHECK (auto_assign_mode IN ('off', 'round_robin', 'ai'));

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS specialties TEXT,
  ADD COLUMN IF NOT EXISTS accepting_leads BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS job_title TEXT,
  ADD COLUMN IF NOT EXISTS last_assigned_at TIMESTAMPTZ;

-- ------------------------------------------------------------
-- 2. Lead fields on contacts / conversations
-- ------------------------------------------------------------
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lead_score TEXT,
  ADD COLUMN IF NOT EXISTS lead_score_reason TEXT,
  ADD COLUMN IF NOT EXISTS lead_scored_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lead_source TEXT,
  ADD COLUMN IF NOT EXISTS purpose TEXT,
  ADD COLUMN IF NOT EXISTS property_type TEXT,
  ADD COLUMN IF NOT EXISTS preferred_location TEXT,
  ADD COLUMN IF NOT EXISTS budget_min NUMERIC,
  ADD COLUMN IF NOT EXISTS budget_max NUMERIC,
  ADD COLUMN IF NOT EXISTS bedrooms TEXT,
  ADD COLUMN IF NOT EXISTS timeline TEXT;

ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_lead_score_check;
ALTER TABLE contacts
  ADD CONSTRAINT contacts_lead_score_check
  CHECK (lead_score IS NULL OR lead_score IN ('hot', 'warm', 'cold'));

ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_purpose_check;
ALTER TABLE contacts
  ADD CONSTRAINT contacts_purpose_check
  CHECK (purpose IS NULL OR purpose IN ('buy', 'rent', 'invest', 'sell', 'lease_out'));

CREATE INDEX IF NOT EXISTS idx_contacts_assigned_to ON contacts(assigned_to);
CREATE INDEX IF NOT EXISTS idx_contacts_lead_score
  ON contacts(account_id, lead_score) WHERE lead_score IS NOT NULL;

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS lead_score_reason TEXT,
  ADD COLUMN IF NOT EXISTS lead_scored_at TIMESTAMPTZ,
  -- Why the router picked this assignee ("AI: speaks Arabic, covers
  -- Marina rentals" / "Round robin: fewest open leads").
  ADD COLUMN IF NOT EXISTS assignment_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_conversations_assigned_agent
  ON conversations(account_id, assigned_agent_id);

-- Backfill: a contact's owner is whoever holds its most recent
-- assigned conversation.
UPDATE contacts ct
SET assigned_to = c.assigned_agent_id
FROM (
  SELECT DISTINCT ON (contact_id) contact_id, assigned_agent_id
  FROM conversations
  WHERE assigned_agent_id IS NOT NULL
  ORDER BY contact_id, updated_at DESC
) c
WHERE c.contact_id = ct.id
  AND ct.assigned_to IS NULL;

UPDATE contacts ct
SET lead_score = c.lead_score
FROM (
  SELECT DISTINCT ON (contact_id) contact_id, lead_score
  FROM conversations
  WHERE lead_score IS NOT NULL
  ORDER BY contact_id, updated_at DESC
) c
WHERE c.contact_id = ct.id
  AND ct.lead_score IS NULL;

-- AI usage log: lead scoring and lead routing spend tokens too.
-- (The lead-qualify logger has been writing mode='lead_qualify' since
-- migration 061 and every row was being rejected by this check.)
ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log
  ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'lead_qualify', 'lead_route'));

-- ------------------------------------------------------------
-- 3. Visibility helper
--
-- True when the caller may see a record owned by `p_owner_user_id`
-- inside `p_account_id`:
--   * owner / admin                → always
--   * account set to 'all'         → any member
--   * otherwise                    → only when they are the owner
-- SECURITY DEFINER so RLS on profiles/accounts doesn't recurse.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_view_assigned(
  p_account_id UUID,
  p_owner_user_id UUID
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM profiles p
    JOIN accounts a ON a.id = p.account_id
    WHERE p.user_id = auth.uid()
      AND p.account_id = p_account_id
      AND (
        p.account_role IN ('owner', 'admin')
        OR a.lead_visibility = 'all'
        OR (p_owner_user_id IS NOT NULL AND p_owner_user_id = auth.uid())
      )
  );
$$;

ALTER FUNCTION public.can_view_assigned(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.can_view_assigned(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_assigned(UUID, UUID) TO authenticated, service_role;

-- True when the caller is admin+ in the account (used by the insert
-- defaults below).
CREATE OR REPLACE FUNCTION public.caller_is_account_admin(target_account_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT is_account_member(target_account_id, 'admin');
$$;

ALTER FUNCTION public.caller_is_account_admin(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.caller_is_account_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_is_account_admin(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 4. RLS — conversations, contacts, deals, notes
-- Writes keep the plain membership check in WITH CHECK so an agent
-- can hand a lead to a teammate (after which they no longer see it).
-- ------------------------------------------------------------
DROP POLICY IF EXISTS conversations_select ON conversations;
CREATE POLICY conversations_select ON conversations FOR SELECT
  USING (can_view_assigned(account_id, assigned_agent_id));

DROP POLICY IF EXISTS conversations_update ON conversations;
CREATE POLICY conversations_update ON conversations FOR UPDATE
  USING (
    is_account_member(account_id, 'agent')
    AND can_view_assigned(account_id, assigned_agent_id)
  )
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS conversations_delete ON conversations;
CREATE POLICY conversations_delete ON conversations FOR DELETE
  USING (
    is_account_member(account_id, 'agent')
    AND can_view_assigned(account_id, assigned_agent_id)
  );

DROP POLICY IF EXISTS contacts_select ON contacts;
CREATE POLICY contacts_select ON contacts FOR SELECT
  USING (can_view_assigned(account_id, assigned_to));

DROP POLICY IF EXISTS contacts_update ON contacts;
CREATE POLICY contacts_update ON contacts FOR UPDATE
  USING (
    is_account_member(account_id, 'agent')
    AND can_view_assigned(account_id, assigned_to)
  )
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS contacts_delete ON contacts;
CREATE POLICY contacts_delete ON contacts FOR DELETE
  USING (
    is_account_member(account_id, 'agent')
    AND can_view_assigned(account_id, assigned_to)
  );

-- Deals: visible through their own assignee or through their contact
-- (the contacts subquery is itself filtered by RLS).
DROP POLICY IF EXISTS deals_select ON deals;
CREATE POLICY deals_select ON deals FOR SELECT
  USING (
    can_view_assigned(
      account_id,
      (SELECT p.user_id FROM profiles p WHERE p.id = deals.assigned_to)
    )
    OR (
      contact_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = deals.contact_id)
    )
  );

DROP POLICY IF EXISTS deals_update ON deals;
CREATE POLICY deals_update ON deals FOR UPDATE
  USING (
    is_account_member(account_id, 'agent')
    AND (
      can_view_assigned(
        account_id,
        (SELECT p.user_id FROM profiles p WHERE p.id = deals.assigned_to)
      )
      OR (
        contact_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = deals.contact_id)
      )
    )
  )
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS contact_notes_select ON contact_notes;
CREATE POLICY contact_notes_select ON contact_notes FOR SELECT
  USING (
    is_account_member(account_id)
    AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_notes.contact_id)
  );

-- ------------------------------------------------------------
-- 5. Insert defaults: a record an agent creates belongs to them, so
-- it doesn't vanish from their own view the moment it's saved.
-- Admins create unassigned records (routing / manual assignment).
-- Only applies to user sessions — the service role (webhook,
-- automations) is untouched.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.default_record_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL OR current_setting('role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF caller_is_account_admin(NEW.account_id) THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'contacts' THEN
    NEW.assigned_to := COALESCE(NEW.assigned_to, v_uid);
  ELSIF TG_TABLE_NAME = 'conversations' THEN
    NEW.assigned_agent_id := COALESCE(NEW.assigned_agent_id, v_uid);
  ELSIF TG_TABLE_NAME = 'deals' THEN
    IF NEW.assigned_to IS NULL THEN
      SELECT id INTO NEW.assigned_to FROM profiles WHERE user_id = v_uid;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.default_record_owner() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.default_record_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS contacts_default_owner ON contacts;
CREATE TRIGGER contacts_default_owner
  BEFORE INSERT ON contacts
  FOR EACH ROW EXECUTE FUNCTION public.default_record_owner();

DROP TRIGGER IF EXISTS conversations_default_owner ON conversations;
CREATE TRIGGER conversations_default_owner
  BEFORE INSERT ON conversations
  FOR EACH ROW EXECUTE FUNCTION public.default_record_owner();

DROP TRIGGER IF EXISTS deals_default_owner ON deals;
CREATE TRIGGER deals_default_owner
  BEFORE INSERT ON deals
  FOR EACH ROW EXECUTE FUNCTION public.default_record_owner();

-- ------------------------------------------------------------
-- 6. One owner per lead — keep contact.assigned_to and its
-- conversations' assigned_agent_id in step. The IS DISTINCT FROM
-- guards stop the two triggers from ping-ponging.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_contact_owner_from_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.assigned_agent_id IS NULL OR NEW.contact_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.assigned_agent_id IS NOT DISTINCT FROM OLD.assigned_agent_id THEN
    RETURN NEW;
  END IF;
  UPDATE contacts
  SET assigned_to = NEW.assigned_agent_id
  WHERE id = NEW.contact_id
    AND assigned_to IS DISTINCT FROM NEW.assigned_agent_id;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.sync_contact_owner_from_conversation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.sync_contact_owner_from_conversation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS conversations_sync_contact_owner ON conversations;
CREATE TRIGGER conversations_sync_contact_owner
  AFTER INSERT OR UPDATE OF assigned_agent_id ON conversations
  FOR EACH ROW EXECUTE FUNCTION public.sync_contact_owner_from_conversation();

CREATE OR REPLACE FUNCTION public.validate_contact_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- The new owner must be in the same account; otherwise keep the
  -- previous one (mirrors enforce_conversation_assignee_membership).
  IF NEW.assigned_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM profiles
    WHERE user_id = NEW.assigned_to AND account_id = NEW.account_id
  ) THEN
    NEW.assigned_to := CASE WHEN TG_OP = 'UPDATE' THEN OLD.assigned_to ELSE NULL END;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.validate_contact_owner() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.validate_contact_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS contacts_validate_owner ON contacts;
CREATE TRIGGER contacts_validate_owner
  BEFORE INSERT OR UPDATE OF assigned_to, account_id ON contacts
  FOR EACH ROW EXECUTE FUNCTION public.validate_contact_owner();

CREATE OR REPLACE FUNCTION public.sync_conversation_owner_from_contact()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN
    RETURN NEW;
  END IF;
  UPDATE conversations
  SET assigned_agent_id = NEW.assigned_to
  WHERE contact_id = NEW.id
    AND status <> 'closed'
    AND assigned_agent_id IS DISTINCT FROM NEW.assigned_to;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.sync_conversation_owner_from_contact() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.sync_conversation_owner_from_contact() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS contacts_sync_conversation_owner ON contacts;
CREATE TRIGGER contacts_sync_conversation_owner
  AFTER UPDATE OF assigned_to ON contacts
  FOR EACH ROW EXECUTE FUNCTION public.sync_conversation_owner_from_contact();

-- Reassigning through a user session can't be a plain UPDATE: under
-- 'assigned' visibility the agent handing a lead off can no longer
-- see the new row, and Postgres checks the SELECT policy against the
-- updated row. These RPCs do the visibility + role check up front and
-- then write as definer. Both return the stored assignee (the
-- membership trigger may have dropped an invalid one).
CREATE OR REPLACE FUNCTION public.assign_conversation(
  p_conversation_id UUID,
  p_assignee UUID
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_owner UUID;
  v_result UUID;
BEGIN
  SELECT account_id, assigned_agent_id INTO v_account, v_owner
  FROM conversations WHERE id = p_conversation_id;
  IF NOT FOUND
     OR NOT is_account_member(v_account, 'agent')
     OR NOT can_view_assigned(v_account, v_owner) THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = '42501';
  END IF;

  UPDATE conversations
  SET assigned_agent_id = p_assignee
  WHERE id = p_conversation_id
  RETURNING assigned_agent_id INTO v_result;

  IF v_result IS NOT NULL THEN
    UPDATE profiles SET last_assigned_at = NOW()
    WHERE user_id = v_result AND account_id = v_account;
  END IF;
  RETURN v_result;
END;
$$;

ALTER FUNCTION public.assign_conversation(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assign_conversation(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_conversation(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.assign_contact(
  p_contact_id UUID,
  p_assignee UUID
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_owner UUID;
  v_result UUID;
BEGIN
  SELECT account_id, assigned_to INTO v_account, v_owner
  FROM contacts WHERE id = p_contact_id;
  IF NOT FOUND
     OR NOT is_account_member(v_account, 'agent')
     OR NOT can_view_assigned(v_account, v_owner) THEN
    RAISE EXCEPTION 'Contact not found' USING ERRCODE = '42501';
  END IF;

  UPDATE contacts
  SET assigned_to = p_assignee
  WHERE id = p_contact_id
  RETURNING assigned_to INTO v_result;

  IF v_result IS NOT NULL THEN
    UPDATE profiles SET last_assigned_at = NOW()
    WHERE user_id = v_result AND account_id = v_account;
  END IF;
  RETURN v_result;
END;
$$;

ALTER FUNCTION public.assign_contact(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assign_contact(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_contact(UUID, UUID) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 7. Signup trigger: join an account straight from app_metadata
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_account_id UUID;
  v_join_account UUID;
  v_join_role TEXT;
BEGIN
  v_full_name := COALESCE(NEW.raw_user_meta_data->>'full_name', '');

  -- Created by an admin from Settings → Team. Only the service role
  -- can write app_metadata, so this branch is unreachable from a
  -- public sign-up.
  BEGIN
    v_join_account := NULLIF(NEW.raw_app_meta_data->>'join_account_id', '')::UUID;
  EXCEPTION WHEN invalid_text_representation THEN
    v_join_account := NULL;
  END;
  v_join_role := NEW.raw_app_meta_data->>'join_account_role';
  IF v_join_role IS NULL OR v_join_role NOT IN ('admin', 'agent', 'viewer') THEN
    v_join_role := 'agent';
  END IF;

  IF v_join_account IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.accounts WHERE id = v_join_account) THEN
    INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
    VALUES (NEW.id, v_full_name, NEW.email, v_join_account, v_join_role::account_role_enum);
    RETURN NEW;
  END IF;

  INSERT INTO public.accounts (name, owner_user_id)
  VALUES (COALESCE(NULLIF(v_full_name, ''), NEW.email, 'My account'), NEW.id)
  RETURNING id INTO v_account_id;

  INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
  VALUES (NEW.id, v_full_name, NEW.email, v_account_id, 'owner');

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Failed to bootstrap account/profile for user % (email: %): % (SQLSTATE: %)',
    NEW.id, NEW.email, SQLERRM, SQLSTATE;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 8. Properties (listings inventory)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  reference TEXT,
  listing_type TEXT NOT NULL DEFAULT 'sale'
    CHECK (listing_type IN ('sale', 'rent')),
  property_type TEXT NOT NULL DEFAULT 'apartment'
    CHECK (property_type IN ('apartment', 'villa', 'townhouse', 'penthouse', 'plot', 'office', 'retail', 'warehouse', 'other')),
  status TEXT NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'reserved', 'sold', 'rented', 'off_market')),
  price NUMERIC CHECK (price IS NULL OR price >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  location TEXT,
  city TEXT,
  bedrooms INTEGER CHECK (bedrooms IS NULL OR bedrooms >= 0),
  bathrooms INTEGER CHECK (bathrooms IS NULL OR bathrooms >= 0),
  area_sqft NUMERIC CHECK (area_sqft IS NULL OR area_sqft >= 0),
  description TEXT,
  image_url TEXT,
  listing_url TEXT,
  amenities TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_properties_account ON properties(account_id, status);

DROP TRIGGER IF EXISTS set_updated_at ON properties;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON properties
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE properties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS properties_select ON properties;
CREATE POLICY properties_select ON properties FOR SELECT
  USING (is_account_member(account_id));
DROP POLICY IF EXISTS properties_insert ON properties;
CREATE POLICY properties_insert ON properties FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS properties_update ON properties;
CREATE POLICY properties_update ON properties FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS properties_delete ON properties;
CREATE POLICY properties_delete ON properties FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- Lead ↔ listing interest.
CREATE TABLE IF NOT EXISTS contact_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'shared'
    CHECK (status IN ('suggested', 'shared', 'interested', 'visited', 'offer', 'rejected')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (contact_id, property_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_properties_property ON contact_properties(property_id);

DROP TRIGGER IF EXISTS set_updated_at ON contact_properties;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON contact_properties
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE contact_properties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_properties_select ON contact_properties;
CREATE POLICY contact_properties_select ON contact_properties FOR SELECT
  USING (
    is_account_member(account_id)
    AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_properties.contact_id)
  );
DROP POLICY IF EXISTS contact_properties_modify ON contact_properties;
CREATE POLICY contact_properties_modify ON contact_properties FOR ALL
  USING (
    is_account_member(account_id, 'agent')
    AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_properties.contact_id)
  )
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND EXISTS (
      SELECT 1 FROM contacts c
      WHERE c.id = contact_properties.contact_id
        AND c.account_id = contact_properties.account_id
    )
    AND EXISTS (
      SELECT 1 FROM properties p
      WHERE p.id = contact_properties.property_id
        AND p.account_id = contact_properties.account_id
    )
  );

-- ------------------------------------------------------------
-- 9. Calls (call log)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  direction TEXT NOT NULL DEFAULT 'outbound'
    CHECK (direction IN ('outbound', 'inbound')),
  channel TEXT NOT NULL DEFAULT 'phone'
    CHECK (channel IN ('phone', 'whatsapp')),
  outcome TEXT NOT NULL DEFAULT 'connected'
    CHECK (outcome IN ('connected', 'no_answer', 'busy', 'voicemail', 'wrong_number', 'callback_requested')),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  notes TEXT,
  called_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calls_account_called ON calls(account_id, called_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_contact ON calls(contact_id);
CREATE INDEX IF NOT EXISTS idx_calls_assigned ON calls(assigned_to);

DROP TRIGGER IF EXISTS set_updated_at ON calls;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON calls
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calls_select ON calls;
CREATE POLICY calls_select ON calls FOR SELECT
  USING (can_view_assigned(account_id, assigned_to));
DROP POLICY IF EXISTS calls_insert ON calls;
CREATE POLICY calls_insert ON calls FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS calls_update ON calls;
CREATE POLICY calls_update ON calls FOR UPDATE
  USING (is_account_member(account_id, 'agent') AND can_view_assigned(account_id, assigned_to))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS calls_delete ON calls;
CREATE POLICY calls_delete ON calls FOR DELETE
  USING (is_account_member(account_id, 'agent') AND can_view_assigned(account_id, assigned_to));

-- ------------------------------------------------------------
-- 10. Tasks — follow-ups, scheduled calls, site visits, meetings
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT 'follow_up'
    CHECK (type IN ('follow_up', 'call', 'site_visit', 'meeting', 'documents')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  notes TEXT,
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'done', 'cancelled')),
  completed_at TIMESTAMPTZ,
  outcome TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_account_due ON tasks(account_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_due ON tasks(assigned_to, status, due_at);
CREATE INDEX IF NOT EXISTS idx_tasks_contact ON tasks(contact_id);

DROP TRIGGER IF EXISTS set_updated_at ON tasks;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tasks_select ON tasks;
CREATE POLICY tasks_select ON tasks FOR SELECT
  USING (can_view_assigned(account_id, assigned_to));
DROP POLICY IF EXISTS tasks_insert ON tasks;
CREATE POLICY tasks_insert ON tasks FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS tasks_update ON tasks;
CREATE POLICY tasks_update ON tasks FOR UPDATE
  USING (is_account_member(account_id, 'agent') AND can_view_assigned(account_id, assigned_to))
  WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS tasks_delete ON tasks;
CREATE POLICY tasks_delete ON tasks FOR DELETE
  USING (is_account_member(account_id, 'agent') AND can_view_assigned(account_id, assigned_to));

-- Calls / tasks an agent logs default to themselves, and the
-- assignee must be a member of the same account.
CREATE OR REPLACE FUNCTION public.default_activity_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_by := COALESCE(NEW.created_by, auth.uid());
    IF NEW.assigned_to IS NULL AND NOT caller_is_account_admin(NEW.account_id) THEN
      NEW.assigned_to := auth.uid();
    END IF;
  END IF;
  -- An admin logging a call / follow-up without picking anyone: give
  -- it to the lead's owner, else to the admin themself.
  IF TG_OP = 'INSERT' AND NEW.assigned_to IS NULL THEN
    IF NEW.contact_id IS NOT NULL THEN
      SELECT c.assigned_to INTO NEW.assigned_to
      FROM contacts c
      WHERE c.id = NEW.contact_id AND c.account_id = NEW.account_id;
    END IF;
    IF NEW.assigned_to IS NULL THEN
      NEW.assigned_to := auth.uid();
    END IF;
  END IF;
  IF NEW.assigned_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM profiles
    WHERE user_id = NEW.assigned_to AND account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'assignee is not a member of this account'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_TABLE_NAME = 'tasks' THEN
    IF NEW.status = 'done' AND NEW.completed_at IS NULL THEN
      NEW.completed_at := NOW();
    ELSIF NEW.status <> 'done' THEN
      NEW.completed_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.default_activity_owner() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.default_activity_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS calls_default_owner ON calls;
CREATE TRIGGER calls_default_owner
  BEFORE INSERT OR UPDATE OF assigned_to, account_id ON calls
  FOR EACH ROW EXECUTE FUNCTION public.default_activity_owner();

DROP TRIGGER IF EXISTS tasks_default_owner ON tasks;
CREATE TRIGGER tasks_default_owner
  BEFORE INSERT OR UPDATE OF assigned_to, account_id, status ON tasks
  FOR EACH ROW EXECUTE FUNCTION public.default_activity_owner();

-- ------------------------------------------------------------
-- 11. Grants
-- ------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON properties, contact_properties, calls, tasks TO authenticated;
GRANT ALL ON properties, contact_properties, calls, tasks TO service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON properties, contact_properties, calls, tasks FROM anon, authenticated;
REVOKE ALL ON properties, contact_properties, calls, tasks FROM anon;
