-- Tests only: stand-ins for core's event and audit functions. They record what
-- the plugin sent, for tests to read (test/core.ts).
CREATE TABLE test_core_events (
  id serial PRIMARY KEY, org_id text, type text, payload jsonb, subject_type text,
  subject_id text, summary text, link text, notify jsonb, dedupe_key text, actor_user_id text,
  entity_type text, entity_id text
);
CREATE TABLE test_core_audit (
  id serial PRIMARY KEY, org_id text, action text, actor_user_id text, target_type text,
  target_id text, target_label text, changes jsonb
);
-- Tests read them in withOrg, as the plugin reads its own tables; the functions write
-- them as their owner, as core's do.
SELECT core_enable_tenant_rls('test_core_events');
SELECT core_enable_tenant_rls('test_core_audit');
CREATE OR REPLACE FUNCTION core_publish_event(
  p_org_id text, p_source text, p_type text, p_payload jsonb DEFAULT '{}'::jsonb,
  p_subject_type text DEFAULT NULL, p_subject_id text DEFAULT NULL, p_summary text DEFAULT NULL,
  p_link text DEFAULT NULL, p_notify jsonb DEFAULT NULL, p_dedupe_key text DEFAULT NULL,
  p_actor_user_id text DEFAULT NULL, p_entity_type text DEFAULT NULL, p_entity_id text DEFAULT NULL
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF p_type NOT LIKE p_source || '.%' THEN
    RAISE EXCEPTION 'core_publish_event: the type must start with "%."', p_source;
  END IF;
  INSERT INTO test_core_events (org_id, type, payload, subject_type, subject_id, summary, link, notify, dedupe_key, actor_user_id, entity_type, entity_id)
  VALUES (p_org_id, p_type, p_payload, p_subject_type, p_subject_id, p_summary, p_link, p_notify, p_dedupe_key, p_actor_user_id, p_entity_type, p_entity_id);
  RETURN md5(random()::text);
END $$;
CREATE OR REPLACE FUNCTION core_record_audit(
  p_org_id text, p_source text, p_action text, p_actor_user_id text DEFAULT NULL,
  p_target_type text DEFAULT NULL, p_target_id text DEFAULT NULL, p_target_label text DEFAULT NULL,
  p_changes jsonb DEFAULT NULL, p_metadata jsonb DEFAULT NULL, p_ip text DEFAULT NULL,
  p_user_agent text DEFAULT NULL
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF p_action NOT LIKE p_source || '.%' THEN
    RAISE EXCEPTION 'core_record_audit: the action must start with "%."', p_source;
  END IF;
  INSERT INTO test_core_audit (org_id, action, actor_user_id, target_type, target_id, target_label, changes)
  VALUES (p_org_id, p_action, p_actor_user_id, p_target_type, p_target_id, p_target_label, p_changes);
  RETURN md5(random()::text);
END $$;
