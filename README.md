# auto-atv

[![CI](https://github.com/josuebass09/auto-atv/actions/workflows/ci.yml/badge.svg)](https://github.com/josuebass09/auto-atv/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?logo=nodedotjs&logoColor=white)

Issues Costa Rican electronic invoices without a billing platform. It builds a Hacienda **Factura Electrónica v4.4**,
signs it with the issuer's certificate (XAdES-EPES), submits it to Hacienda's reception API and waits for the verdict.
It runs two ways:

- **Weekly cron on Railway:** every Monday at 13:00 Costa Rica time it reads that day's USD exchange rate from the
  Central Bank (BCCR), issues the invoice and stores the next sequence number for the following week.
- **CLI:** issue a single invoice, or look up invoices already filed with Hacienda.

## How the cron works

```mermaid
flowchart LR
    A[Railway cron<br/>Mon 19:00 UTC] --> B[BCCR API<br/>sell rate, indicator 318]
    B --> C[Build XML v4.4<br/>clave + consecutivo]
    C --> D[Sign XAdES-EPES<br/>.p12, RSA-SHA256]
    D --> E[Hacienda IdP<br/>OAuth token]
    E --> F[POST /recepcion]
    F --> G[Poll status<br/>every 5 s, up to 2 min]
    G --> H[Store CONSECUTIVO + 1<br/>Railway GraphQL API]
    H --> I{Accepted?}
    I -->|no| J[Exit 1]
```

1. **Exchange rate.** Fetches the BCCR sell rate for the day. There is none on weekends and holidays, so the job stops
   instead of guessing.
2. **XML.** Generates the 50-digit `Clave` and the 20-digit `NumeroConsecutivo` (branch, terminal, document type,
   sequence) and the v4.4 document, including the VAT exemption block.
3. **Signature.** Reads the `.p12` with node-forge and signs with xadesjs (XAdES-EPES, RSA-SHA256), as Hacienda requires.
4. **Submission.** Gets an OAuth token from Hacienda's identity provider, posts the signed document and polls
   `/recepcion/{clave}` until it is `aceptado`, `rechazado` or `error`.
5. **Records.** Saves the XML, the signed XML and Hacienda's response under `output/<env>/<date>_<n>/`.
6. **Numbering.** Hacienda keeps a consecutive number as soon as it receives the document, even if it then rejects
   it. So the job stores the next number whenever Hacienda received the invoice, and only then fails the run if the
   invoice was not accepted. If the invoice never reached Hacienda, the number is kept for the next run.

## Safety rails

- **Sandbox by default.** Production runs only with `API_ENV=production` or `--env=production`.
- **Production guard.** In production, the exemption document type (`TipoDocumentoEX1`) must be `04`, or the
  invoice is not built. Sandbox swaps in its own value through `sandboxOverrides`.
- **Explicit confirmation.** The CLI asks you to type `CONFIRMAR` before sending a production invoice (`--yes` skips
  it; the cron uses it).
- **Dry run.** `--dry-run` builds and signs the invoice without sending it.
- **No secrets in the repo.** Credentials come from environment variables. On Railway the certificate and the client
  configuration arrive as variables and are written to `/tmp` at runtime. `certs/`, `.env` and the client folders
  under `config/templates/` are gitignored.

## CLI

```bash
npm ci
mkdir -p config/templates/acme
cp config/factura.config.example.json config/templates/acme/factura.config.json   # then fill in real data
cp /path/to/your-certificate.p12 certs/emisor.p12                                  # path set in "cert.path"
```

```bash
# Issue invoice #1 at an exchange rate of 530.45, in sandbox
npm run factura -- --cliente=acme --tc=530.45 --seq=1

# Build and sign only, without sending
npm run factura -- --cliente=acme --tc=530.45 --seq=1 --dry-run

# Production (asks for confirmation)
npm run factura -- --cliente=acme --tc=530.45 --seq=1 --env=production

# Look up one invoice by its clave, or list invoices for an issuer
npm run factura -- --consulta --cliente=acme --clave=506...
npm run factura -- --consulta --cliente=acme --emisor=01100000000 --limit=10
```

Run `npm run factura` with no options for the full list.

## Configuration

Each client has a `factura.config.json` with the issuer, the receiver, the invoice line and its taxes, the totals,
the signing certificate path and the numbering (branch, terminal). See
[`config/factura.config.example.json`](config/factura.config.example.json); all of its data is fictitious.

| Variable | Used by | Purpose |
|---|---|---|
| `API_ENV` | CLI, cron | `sandbox` (default) or `production` |
| `HACIENDA_USERNAME_SANDBOX`, `HACIENDA_USERNAME_PRODUCTION` | CLI, cron | Reception API user for each environment |
| `HACIENDA_PASSWORD_SANDBOX`, `HACIENDA_PASSWORD_PRODUCTION` | CLI, cron | Reception API password |
| `CERT_PASSWORD_SANDBOX`, `CERT_PASSWORD_PRODUCTION` | CLI, cron | PIN of the `.p12` certificate |
| `BCCR_TOKEN` | cron | Token for the BCCR economic indicators API |
| `CONSECUTIVO` | cron | Sequence number of the next invoice |
| `CLIENTE` or `FACTURA_CONFIG_JSON` | cron | Client folder under `config/templates/`, or the whole config as JSON |
| `CERT_P12_BASE64` | cron | The `.p12` certificate, base64-encoded |
| `RAILWAY_TOKEN` | cron | Lets the job store the next `CONSECUTIVO` (Railway provides the project, environment and service IDs) |

The variables without a suffix (`HACIENDA_USERNAME`, `HACIENDA_PASSWORD`, `CERT_PASSWORD`) still work as a fallback.

## Deployment

[`railway.json`](railway.json) defines the job: Railway builds with Nixpacks (`npm run build`), runs
`node dist/cron.js` on the schedule `0 19 * * 1` and does not restart it after it exits. Set the cron variables above
on the Railway service.

## Development

```bash
npm ci
npx tsc --noEmit   # typecheck
npm run build      # compile to dist/
npm test           # 35 tests
```

The tests check the generated XML against the v4.4 structure (element names and parents, decimal places, namespace
and schema location), the production guard, the sandbox overrides and how credentials are picked for each
environment, plus the numbering rule above. CI runs the same steps on every push and pull request.

```text
src/
  index.ts             CLI entry point (issue or look up)
  cron.ts              scheduled job
  commands/            emitir (issue), consultar (look up)
  xml-generator.ts     v4.4 XML, clave and consecutivo
  signer.ts            XAdES-EPES signature
  api-client.ts        Hacienda OAuth, reception and lookup endpoints
  services/            BCCR exchange rate, Railway variables
  config.ts, env.ts    client config and credentials per environment
tests/                 Jest tests
config/                example client config
```
