-- Integrity rules enforced by PostgreSQL itself, whatever code writes to it.

-- Fee definitions: values are fixed once created; change a fee by superseding
-- it. Status only moves on from "active", never back.
CREATE FUNCTION fee_definitions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.intake_id IS DISTINCT FROM OLD.intake_id
     OR NEW.offering_id IS DISTINCT FROM OLD.offering_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.replaces_id IS DISTINCT FROM OLD.replaces_id THEN
    RAISE EXCEPTION 'fee definitions cannot be edited; supersede them instead'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND OLD.status <> 'active' THEN
    RAISE EXCEPTION 'a superseded or withdrawn fee cannot change status'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER fee_definitions_guard BEFORE UPDATE ON fee_definitions
  FOR EACH ROW EXECUTE FUNCTION fee_definitions_guard();
--> statement-breakpoint

-- Fee obligations: must match their fee's kind and currency when charged;
-- afterwards only the status may change, and they are never deleted.
CREATE FUNCTION fee_obligations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fee record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'fee obligations cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT kind, currency INTO fee FROM fee_definitions WHERE id = NEW.fee_definition_id;
    IF fee.kind IS DISTINCT FROM NEW.kind OR fee.currency IS DISTINCT FROM NEW.currency THEN
      RAISE EXCEPTION 'an obligation must match its fee''s kind and currency'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.application_id IS DISTINCT FROM OLD.application_id
     OR NEW.fee_definition_id IS DISTINCT FROM OLD.fee_definition_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'only the status of a fee obligation can change'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER fee_obligations_guard BEFORE INSERT OR UPDATE OR DELETE ON fee_obligations
  FOR EACH ROW EXECUTE FUNCTION fee_obligations_guard();
--> statement-breakpoint

-- Payments: what was paid for, how much, in what currency, how and by whom
-- are fixed.
CREATE FUNCTION payments_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.application_id IS DISTINCT FROM OLD.application_id
     OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.method IS DISTINCT FROM OLD.method THEN
    RAISE EXCEPTION 'a payment''s application, source, amount, currency and method cannot change'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payments_guard BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION payments_guard();
--> statement-breakpoint

-- Payment allocations: lock the payment, then the obligation (always in that
-- order, so concurrent allocations queue rather than deadlock), and refuse
-- totals above either amount, mixed currencies, another application's
-- obligations, or unconfirmed payments. Allocations are never deleted, and
-- the only change allowed is marking one reversed, once.
CREATE FUNCTION payment_allocations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  payment record;
  obligation record;
  allocated bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment allocations cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.payment_id IS DISTINCT FROM OLD.payment_id
       OR NEW.obligation_id IS DISTINCT FROM OLD.obligation_id
       OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR OLD.reversed_at IS NOT NULL
       OR NEW.reversed_at IS NULL THEN
      RAISE EXCEPTION 'payment allocations can only be marked reversed, once'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.reversed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a new allocation cannot already be reversed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT application_id, amount_minor, currency, status INTO payment
    FROM payments WHERE id = NEW.payment_id FOR UPDATE;
  SELECT application_id, amount_minor, currency, status INTO obligation
    FROM fee_obligations WHERE id = NEW.obligation_id FOR UPDATE;
  IF payment.status <> 'confirmed' THEN
    RAISE EXCEPTION 'only confirmed payments can be allocated' USING ERRCODE = 'check_violation';
  END IF;
  IF obligation.status <> 'outstanding' THEN
    RAISE EXCEPTION 'only outstanding obligations can receive payments' USING ERRCODE = 'check_violation';
  END IF;
  IF payment.application_id <> obligation.application_id THEN
    RAISE EXCEPTION 'a payment can only settle its own application''s fees' USING ERRCODE = 'check_violation';
  END IF;
  IF payment.currency <> obligation.currency THEN
    RAISE EXCEPTION 'payment and obligation currencies differ' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(amount_minor), 0) INTO allocated
    FROM payment_allocations WHERE payment_id = NEW.payment_id AND reversed_at IS NULL;
  IF allocated + NEW.amount_minor > payment.amount_minor THEN
    RAISE EXCEPTION 'allocation exceeds the payment amount' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum(amount_minor), 0) INTO allocated
    FROM payment_allocations WHERE obligation_id = NEW.obligation_id AND reversed_at IS NULL;
  IF allocated + NEW.amount_minor > obligation.amount_minor THEN
    RAISE EXCEPTION 'allocation exceeds the amount owed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_allocations_guard BEFORE INSERT OR UPDATE OR DELETE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION payment_allocations_guard();
--> statement-breakpoint

-- Audit events: append-only.
CREATE FUNCTION audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the audit log is append-only' USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_events_no_change BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_append_only();
--> statement-breakpoint
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION audit_events_append_only();
