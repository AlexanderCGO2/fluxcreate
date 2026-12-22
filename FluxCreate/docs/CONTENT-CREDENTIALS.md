# Content Credentials on AI results

FluxCreate can mark AI pictures, speech, music and video on the server, before the browser receives them. This page describes what the files carry. It is not legal advice and makes no claim of compliance with any law.

## What a file carries

1. **A label.** An XMP packet with the IPTC `DigitalSourceType` term for AI media, the model, the date and the approval. Other software can read it, and anyone can remove or change it.
2. **Signed Content Credentials.** A C2PA manifest with the same record, signed with your certificate. A later change to the file makes the check fail. This part needs the settings below.

Both parts are metadata. A screenshot, a re-encode or a site that strips metadata removes them. The files carry no watermark in the picture or sound.

| Result | Label | Signed |
|---|---|---|
| PNG, JPEG, WebP, MP3, WAV, MP4 | Yes | Yes |
| WebM | No | No |
| Text | No | No |

Pixels and samples stay the same. If the provider already added Content Credentials, a signed file keeps them as its history. Without a signing certificate that file stays unchanged, because a label would break the provider's signature.

## The record

`FluxCreate/shared/ai-record.mjs` defines `aiRecord`: model, provider, gateway, operation, creation date, request ID and approval. The approval is the time a person approved that one request. If nobody recorded it, the file and the screen say so. Prompts, prices, names and email addresses are never written into the file.

The job runner calls `markResult(result)` from `FluxCreate/server/credentials/index.mjs` before it stores a result. For video, `videoContent` returns `aiRecord` and the download route marks the file. A result without `aiRecord` is returned unchanged with the status `unmarked`.

`result.credentials.status` is one of `signed`, `labelled`, `provider` or `unmarked`, with a reason where useful. A marking problem never discards a paid result.

## Turn on signing

Set these server-only values. Never commit them.

| Setting | Value |
|---|---|
| `FLUXCREATE_C2PA_CERTIFICATE` | The signing certificate, then its chain, in PEM form |
| `FLUXCREATE_C2PA_KEY` | The matching private key in PEM form: EC P-256, EC P-384 or RSA |
| `FLUXCREATE_C2PA_TIMESTAMP_URL` | Optional RFC 3161 timestamp service. It receives a hash, not the file. If it fails, the file is signed without a timestamp. |

Line breaks may be written as `\n`. The certificate must come from a certificate authority; the library rejects a self-signed one. Public checkers show the signer as trusted only when its authority is on their trust list. Your certificate name is visible in every signed file.

Signing runs on 64-bit Linux, which includes the hosted version. The npm package already contains that library, so its install script stays disabled in `pnpm-workspace.yaml`. On Windows and macOS files get the label only. `vercel.json` includes the library in the hosted function, because the bundler does not find it.

## Limits

- Editors export new files. Those exports do not carry the record of the AI results inside them yet.
- A video is held in memory while it is marked, up to 64 MiB.
- If marking would bring a JSON result within 128 KiB of the 4 MiB limit, the unmarked result is returned. The gap leaves room for its job details.
