# ShadowVote

Privacy-preserving DAO governance on Solana, powered by [Arcium](https://arcium.com) MPC.

Votes are encrypted end-to-end. No one — including individual MPC nodes — can see how anyone voted. Only the aggregate result is revealed, and only after the voting deadline.

> Built for the [Solana Frontier Hackathon](https://www.colosseum.org/) (Apr 6 – May 11, 2026), Privacy track.

## Why this matters

> *"...the attacker was able to use Lobby Finance's full 19.26 million ARB ($6.4 million) worth of voting power for a one-time cost of just 5 ETH ($9,138)."*  
> — vote-buying market on Arbitrum, exposed in 2024

Public on-chain votes create an unavoidable market for coercion: anyone can verify that the vote you sold was actually cast. Time-lock puzzles ([Cicada](https://www.paradigm.xyz/2023/01/private-voting)) provide ballot privacy but don't hide the running tally and don't compose with weighted voting.

ShadowVote uses Arcium MPC to deliver:

- **Ballot privacy** — your choice never leaves your wallet in plaintext.
- **Running tally privacy** — even live tallies stay encrypted; only the final reveal is public.
- **Weighted, token-gated voting under encryption** — vote weight = token balance, computed inside MPC.
- **Time-locked reveal** — `Clock::get() ≥ deadline` enforced on-chain before any decrypt.

Three of the four are hard or impossible with pure ZK approaches.

## Status

| | |
|---|---|
| Integration tests | **3/3 passing** (`arcium test`) — full create → vote × 3 → finalize → plaintext-results cycle |
| Local demo (`arcium localnet`) | Working end-to-end |
| Devnet program ID | [`8Wgjx8FNDNPoZKGuJ787Qn33MUDHgL937tFnPyZ1Qfx3`](https://explorer.solana.com/address/8Wgjx8FNDNPoZKGuJ787Qn33MUDHgL937tFnPyZ1Qfx3?cluster=devnet) (live, MXE on cluster offset 456) |
| Demo video | TODO — script in [`docs/demo-script.md`](./docs/demo-script.md) |

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Client (React + @arcium-hq/client + wallet-adapter)│
│  Packs [choice, weight] into one RescueCipher       │
│  payload, encrypted under ECDH(client, MXE)         │
└──────────────────────┬──────────────────────────────┘
                       │ encrypted vote tx
                       ▼
┌─────────────────────────────────────────────────────┐
│  Solana Program (Anchor + Arcium)                   │
│  init_dao · create_proposal · cast_vote · finalize  │
│  Vote-touching ixs CPI into Arcium's queue_comp     │
│  Callbacks (init_tally, add_vote, reveal_results)   │
│  write encrypted state back to the Proposal PDA     │
└──────────────────────┬──────────────────────────────┘
                       │ queue_computation
                       ▼
┌─────────────────────────────────────────────────────┐
│  Arcium MXE (encrypted-ixs/)                        │
│  init_tally     → encrypted [u64; 10] of zeros      │
│  add_vote       → tally[choice] += weight obliv.    │
│  reveal_results → tally.counts.reveal() (plaintext) │
│  Runs across MPC cluster — no single node sees data │
└─────────────────────────────────────────────────────┘
```

See [`CLAUDE.md`](./CLAUDE.md) for the full design doc.

## On-chain accounts

| PDA            | Seeds                              | Stores                                     |
|----------------|------------------------------------|--------------------------------------------|
| `DaoConfig`    | `[b"dao", authority]`              | Token-gating mint, min voting period, counter |
| `Proposal`     | `[b"proposal", dao, proposal_id]`  | Encrypted tally, deadline, plaintext results (after finalize) |
| `VoteReceipt`  | `[b"receipt", proposal, voter]`    | Empty — existence is the double-vote guard |

`VoteReceipt` stores no choice data; its existence is the only signal that a voter has voted.

## Differentiation

|                              | Cicada (Paradigm) | Base Arcium voting example | ShadowVote |
|------------------------------|:-----------------:|:--------------------------:|:----------:|
| Ballot privacy               | ✓                | ✓                          | ✓         |
| Running-tally privacy        | ✓                | (limited)                  | ✓         |
| Weighted token-gated voting  | ✗                | ✗                          | ✓         |
| Multi-proposal DAO config    | (out of scope)   | ✗                          | ✓         |
| Time-locked reveal           | (via puzzle)     | ✗                          | ✓ (on-chain `Clock::get`) |

## Quickstart (local)

The fastest way to see the full cycle work:

```bash
# 1. Install Arcium CLI (Linux/WSL/macOS only — not Windows-native)
curl --proto '=https' --tlsv1.2 -sSfL https://install.arcium.com/ | bash

# 2. Make sure Docker is running and your user is in the docker group
sudo usermod -aG docker "$USER"   # if not already; then re-login

# 3. Build + run the integration test (boots local validator + 2 ARX nodes)
arcium build
arcium test                       # ~2.5 min for the full 3-test suite
```

Expected output: `3 passing` with `results = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0]` for the full-cycle test.

### Frontend (against `arcium localnet`)

```bash
# Terminal 1: bring up the local cluster (validator + ARX nodes)
arcium localnet
# (in another shell, deploy the program + bootstrap comp_defs)
arcium deploy --keypair-path ~/.config/solana/id.json -u localnet

# Terminal 2: frontend
cd app
cp .env.local.example .env.local
npm install
npm run dev
# open http://localhost:5173
```

Connect Phantom (set to localhost RPC), click **Initialize DAO**, then create a proposal, vote on it, and finalize after the deadline.

## Caveats / known workarounds

- **`solana-test-validator` shim.** Agave 3.1.x rejects `--bind-address 0.0.0.0` for gossip, but Arcium 0.9.7 hardcodes that flag. Workaround: a wrapper at `~/.local/bin/solana-test-validator` rewrites `0.0.0.0` → `127.0.0.1`. See [`docs/local-setup.md`](./docs/local-setup.md) for the script — required before `arcium test` will boot. *(Will be fixed upstream; tracking in Arcium Discord.)*
- **Frontend bundle is ~1.4 MB** because `@arcium-hq/client` pulls full Solana web3 + curves; not blocking for the demo, but worth code-splitting before mainnet.

## Build & test

```bash
arcium build                      # compiles encrypted-ixs + Anchor program
arcium test                       # full integration suite
bash scripts/run-tests.bash       # equivalent
```

## Deploy

ShadowVote is deployed to devnet at the program ID above; the steps below let you re-deploy your own copy.

```bash
arcium deploy \
  --keypair-path ~/.config/solana/id.json \
  --cluster-offset 456 \
  --recovery-set-size 4 \
  --program-keypair target/deploy/shadow_vote-keypair.json \
  --program-name shadow_vote \
  -u devnet
```

`456` is the public Arcium devnet cluster used by this project; `4` is its current recovery-set size (it has 4 recovery peers — using `5` will fail with "Only 4 new recovery peers were found, but 5 were requested"). Total cost: ~7 SOL of devnet airdrop, mostly rent for the on-chain raw circuit accounts.

Then run the migration to bootstrap computation definitions and upload the three circuits:

```bash
anchor migrate --provider.cluster devnet
```

The migration script is idempotent (re-running picks up any phase that didn't finish) and includes a retry loop for the public devnet RPC's blockhash flakes and 30-second confirm timeouts.

## References

- [Arcium docs](https://docs.arcium.com/developers)
- [Arcium voting example](https://github.com/arcium-hq/examples/tree/main/voting)
- [Paradigm — Building Cicada (private on-chain voting)](https://www.paradigm.xyz/2023/01/private-voting)
- [a16z — DAO governance attacks, and how to avoid them](https://a16zcrypto.com/posts/article/dao-governance-attacks-and-how-to-avoid-them/)

## License

MIT
