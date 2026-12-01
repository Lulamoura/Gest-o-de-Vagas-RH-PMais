# Íris RH reporting snapshot contract

`POST /backend/v1/access/integrations/iris/rh-reporting/snapshot` is a machine-only, read-only reporting boundary. It does not accept a PocketBase bearer token as authorization and does not create, update, delete, email, publish, or change any workflow status.

## Authentication

Configure a unique `PMAIS_IRIS_RH_REPORT_HMAC_SECRET` of at least 32 characters. It must not reuse any GV/RH login, integration, proof, API, WordPress, e-mail or external-provider credential. The route fails closed when it matches a known secret available to the runtime.

Send:

- `X-PMais-Iris-RH-Reporting-Timestamp`: current ten-digit Unix timestamp;
- `X-PMais-Iris-RH-Reporting-Signature`: lowercase hex HMAC-SHA256 of:

```text
<timestamp>\nPOST\n/backend/v1/access/integrations/iris/rh-reporting/snapshot\n<canonical-json-body>
```

Canonical JSON recursively sorts object keys and preserves array order. Timestamps outside the 60-second window are rejected. Responses use `Cache-Control: no-store`.

## Request

```json
{
  "request_version": 2,
  "resources": ["vacancies", "candidates", "pipeline_history", "candidate_history"],
  "candidate_field_set": "professional"
}
```

`request_version` accepts the exact numeric values `1` and `2`. Version 1 preserves its original response projection. Version 2 is additive and is the contract for the monthly GV management report. `resources` must be a non-empty, duplicate-free subset of the four listed resources. `candidate_field_set` is optional, applies only when `candidates` is requested, and defaults to `professional`.

- `professional` returns stable candidate/vacancy/application identifiers, name, rank, status, operational sequence, integration date, and record dates.
- `contact` returns the professional projection plus only email, phone, city, and bairro.

The response has exactly `schema_version`, `generated_at`, and `resources`; `schema_version` matches the accepted request version. Every requested collection is fully paginated; the route applies no silent page or record cap.

## Version 2 additions

Version 2 adds only these fields to the version 1 projections:

- `vacancies.responsavel_rh_name`: string resolved from the vacancy's `responsavel_rh` relation to the professional user name; empty only when the vacancy has no RH relation;
- `vacancies.despesas_vaga`: non-negative JSON number or `null` when the source field is genuinely inaccessible or absent;
- `candidates.custo_consultas`: non-negative JSON number or `null`;
- `candidates.custo_exames`: non-negative JSON number or `null`;
- `candidates.custo_testes`: non-negative JSON number or `null`;
- `candidates.custo_extras`: non-negative JSON number or `null`.

The candidate cost fields are part of the version 2 professional projection and therefore also appear when `candidate_field_set` is `contact`. A numeric zero is a valid source value. `null` means unavailable and must never be converted into zero or estimated by a consumer. `responsavel_operacional` remains the operational requester and must not be presented as the person responsible for recruitment.

The monthly report must use the existing exact fields `cargo_name` and `cliente_name`; aliases such as `cargo_nome` and `cliente_nome` are outside this contract.

## Privacy and curriculum detail

All resources use explicit field projections. The route never exposes CPF, RG, birth date, parents, emergency contacts, clothing/transport data, unrestricted observations or integration notes, full addresses, or résumé binaries. A final monthly management report must be aggregated and must not expose candidate names, identifiers, phones, e-mails or other candidate-level personal data.

The current GV candidate schema has no authoritative education or experience fields. This snapshot therefore does not invent them. Protected WordPress application context remains the authoritative source for curriculum education and experience detail and must be joined using the stable vacancy/candidate and `wordpress_application_id` identifiers returned here.

## Íris consumer

The governed consumer is `/home/spok/workspace/scripts/pmais_iris_rh_reporting.py`. It accepts only its explicitly approved backend base, refuses redirects, signs without a human GV login, validates version-specific response keys and scalar types, requires `Cache-Control: no-store`, and writes the snapshot to a mode-`0600` file. Its standard output contains only schema, counts, timestamp and the protected output path.

The version 2 implementation is prepared and validated in Preview only. Production publication remains a separate Lula Moura gate. This contract does not authorize a cron or e-mail delivery.
