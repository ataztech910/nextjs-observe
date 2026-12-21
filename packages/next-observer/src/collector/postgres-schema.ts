export const POSTGRES_TELEMETRY_SCHEMA = `
  DO $schema$
  BEGIN
    IF to_regnamespace('observer_telemetry') IS NULL THEN
      CREATE SCHEMA observer_telemetry;
    END IF;
  END
  $schema$;
  CREATE TABLE IF NOT EXISTS observer_telemetry.traces (
    trace_id text PRIMARY KEY, start_ms double precision NOT NULL, end_ms double precision NOT NULL
  );
  CREATE INDEX IF NOT EXISTS observer_traces_page ON observer_telemetry.traces (start_ms DESC, trace_id DESC);
  CREATE INDEX IF NOT EXISTS observer_traces_expiry ON observer_telemetry.traces (end_ms);

  CREATE TABLE IF NOT EXISTS observer_telemetry.spans (
    seq bigint GENERATED ALWAYS AS IDENTITY,
    trace_id text NOT NULL REFERENCES observer_telemetry.traces(trace_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    span_id text NOT NULL, service text NOT NULL, service_version text,
    name text NOT NULL, kind text NOT NULL, status text NOT NULL, request_status text NOT NULL,
    start_ms double precision NOT NULL, duration_ms double precision NOT NULL,
    framework boolean NOT NULL, first_key text, body jsonb NOT NULL,
    PRIMARY KEY (trace_id, span_id)
  );
  CREATE INDEX IF NOT EXISTS observer_spans_start ON observer_telemetry.spans (start_ms);
  CREATE INDEX IF NOT EXISTS observer_spans_service_start ON observer_telemetry.spans (service, start_ms);
  CREATE INDEX IF NOT EXISTS observer_spans_overview ON observer_telemetry.spans (start_ms)
    INCLUDE (trace_id, span_id, service, name, duration_ms, request_status, first_key, seq) WHERE kind = 'server';
  CREATE TABLE IF NOT EXISTS observer_telemetry.first_requests (
    first_key text PRIMARY KEY, trace_id text NOT NULL, span_id text NOT NULL, start_ms double precision NOT NULL
  );

  CREATE TABLE IF NOT EXISTS observer_telemetry.metrics (
    seq bigint GENERATED ALWAYS AS IDENTITY, key text PRIMARY KEY, fingerprint text NOT NULL,
    service text, name text NOT NULL, time_ns numeric(20,0) NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(), body text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS observer_metrics_time ON observer_telemetry.metrics (time_ns, seq);
  CREATE INDEX IF NOT EXISTS observer_metrics_name ON observer_telemetry.metrics (name, time_ns);
  CREATE INDEX IF NOT EXISTS observer_metrics_expiry ON observer_telemetry.metrics (received_at);
  CREATE TABLE IF NOT EXISTS observer_telemetry.metadata (key text PRIMARY KEY);
`
