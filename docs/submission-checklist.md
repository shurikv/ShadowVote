# Submission checklist — Solana Frontier 2026

As of `git log -1 --format=%h`, run through this before hitting submit.

## Code

- [x] `arcium build` produces `target/deploy/shadow_vote.so` cleanly
- [x] `arcium test` shows **3 passing** with `results = [1, 1, 1, 0, ...]`
- [x] `npx vite build` (in `app/`) is clean
- [x] No placeholder program IDs in source (`grep -rn 11111111111111111111111111111111 programs/ app/src tests/`)
- [x] Real program ID synced into `programs/shadow-vote/src/lib.rs` declare_id! and `Anchor.toml` `[programs.devnet]` block
- [x] IDL copied into `app/src/idl/shadow_vote.json` and `.ts`

## Frontend wiring

- [x] `app/.env.local.example` documents both localnet + devnet config
- [x] `App.tsx` reads `VITE_PROGRAM_ID` and `VITE_NETWORK` from `import.meta.env`
- [x] Bootstrap UX present: `useDao` + `InitDaoPanel` show up for fresh wallets
- [x] Token-gated path: `voterTokenAccount` derived as voter ATA when `dao.tokenMint != PublicKey.default`

## Documentation

- [x] `README.md` quickstart works copy-pasted on a clean machine (Linux/WSL/macOS)
- [x] `README.md` shows a working program ID + Explorer link (or "pending devnet cluster offset" caveat if not yet deployed)
- [x] `docs/local-setup.md` covers Docker group + the `solana-test-validator` shim
- [x] `docs/demo-script.md` has the 90-second video beat sheet
- [x] `CLAUDE.md` matches the design — no diff between docs and program

## Deploy (when cluster offset is available)

- [x] `target/deploy/shadow_vote-keypair.json` backed up to `~/.shadowvote-backup/`
- [x] `arcium deploy -k ~/.config/solana/id.json -o 456 -r 4 -p target/deploy/shadow_vote-keypair.json -n shadow_vote -u devnet` succeeded
- [x] `anchor migrate --provider.cluster devnet` finished (3 comp_defs initialized + circuits uploaded + finalized)
- [x] Devnet program live: https://explorer.solana.com/address/8Wgjx8FNDNPoZKGuJ787Qn33MUDHgL937tFnPyZ1Qfx3?cluster=devnet
- [ ] Frontend `app/.env.local` updated to point at devnet (`VITE_NETWORK=https://api.devnet.solana.com`)
- [ ] Manual UI walk on devnet: connect Phantom (Devnet) → Init DAO → Create proposal → Vote → Finalize → results render

## Demo + submission

- [ ] Demo video recorded against the demo script (≤90s)
- [ ] Video uploaded (YouTube unlisted is fine)
- [ ] README "Demo" section has the video link
- [ ] All commits pushed to GitHub `master`
- [ ] Submission form on Colosseum site filled out:
  - [ ] Project name: ShadowVote
  - [ ] Track: Privacy (Arcium sponsor track if separate)
  - [ ] Repo URL
  - [ ] Demo video URL
  - [ ] Devnet program ID
  - [ ] One-line tagline + longer description (pull from README "Why this matters")

## Smoke tests right before submit

- [ ] Fresh `git clone` on another machine + `bash scripts/demo.bash` works (or document any one-time setup that's missing)
- [ ] `arcium test` still 3/3 on `master`
- [ ] Demo video link plays publicly (not gated to your account)
