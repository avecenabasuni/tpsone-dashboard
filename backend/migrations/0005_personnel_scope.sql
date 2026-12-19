-- Scope is constructed only from the authenticated actor. Tenant predicates stay
-- on the calling query. In particular a GM does not inherit global admin rights.
CREATE FUNCTION radar_people(scope jsonb) RETURNS SETOF text
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT p.id FROM personnel p
    WHERE (scope->>'filter' IS NULL OR p.id=scope->>'filter')
      AND (scope->>'role'='admin'
           OR (scope->>'role'='gm' AND p.role<>'admin')
           OR (scope->>'role'='team' AND p.id IN (
                SELECT jsonb_array_elements_text(scope->'ids')
           )))
$$;
