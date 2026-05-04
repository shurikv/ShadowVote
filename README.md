# ShadowVote

Privacy-preserving DAO governance on Solana, powered by [Arcium](https://arcium.com) encrypted compute (MPC).

Votes are encrypted end-to-end — no one (including individual MPC nodes) can see how any participant voted. Only the aggregate result is revealed, and only after the voting deadline.

> Built for the [Solana Frontier Hackathon](https://www.colosseum.org/) (Apr 6 – May 11, 2026), Privacy track.

## Features

- **Encrypted ballots** — votes are encrypted client-side via ECDH and tallied inside an Arcium MXE; the on-chain state only ever holds ciphertext.
- **Token-gated voting** — DAOs can require an SPL token to participate.
- **Weighted voting** — vote weight can be tied to token balance (also encrypted).
- **Time-locked reveal** — results decrypt only after the proposal deadline passes.
- **Multi-proposal DAOs** — one DAO config, many concurrent proposals.
- **React frontend** — wallet-adapter UI for creating proposals, casting votes, and viewing results.

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Client (React + @arcium-hq/client + wallet-adapter)│
│  Encrypts vote with ECDH shared secret              │
└──────────────────────┬──────────────────────────────┘
                       │ encrypted vote tx
                       ▼
┌─────────────────────────────────────────────────────┐
│  Solana Program (Anchor)                            │
│  init_dao · create_proposal · cast_vote · finalize  │
│  Each vote-touching ix CPIs into Arcium             │
└──────────────────────┬──────────────────────────────┘
                       │ queue_computation
                       ▼
┌─────────────────────────────────────────────────────┐
│  Arcium MXE (encrypted-ixs/)                        │
│  init_tally · add_vote · reveal_results             │
│  Runs across MPC cluster — no single node sees data │
└─────────────────────────────────────────────────────┘
```

See [`CLAUDE.md`](./CLAUDE.md) for the full design doc.

## Workspace layout

```
shadow-vote/
├── programs/shadow-vote/   # Anchor program (handlers, state, callbacks)
├── encrypted-ixs/          # Arcis confidential instructions (init_tally, add_vote, reveal_results)
├── app/                    # React frontend (wallet adapter, Arcium client hooks)
├── tests/                  # Integration tests (full vote cycle + double-vote prevention)
├── migrations/             # Deploy scripts
├── scripts/                # Helper scripts (run-tests.bash)
├── Anchor.toml
├── Arcium.toml
└── Cargo.toml
```

## Prerequisites

The Arcium CLI does **not** run on Windows — use WSL2 (Ubuntu) or Linux/macOS.

| Tool        | Version       |
|-------------|---------------|
| Rust        | 1.85+         |
| Solana CLI  | 2.3.0         |
| Anchor      | 0.32.1        |
| Arcium CLI  | latest        |
| Node        | 18+           |
| Docker      | required for local MPC simulator |

Install Arcium CLI:

```bash
curl --proto '=https' --tlsv1.2 -sSfL https://install.arcium.com/ | bash
```

## Build & test

```bash
# Build the Solana program + encrypted instructions
arcium build

# Run integration tests against Surfpool + local MPC
bash scripts/run-tests.bash
# or:
arcium test
```

## Deploy

```bash
# Devnet
arcium deploy --provider.cluster devnet

# Mainnet-alpha
arcium deploy --provider.cluster mainnet
```

After the first build, replace the placeholder program ID in:

- `programs/shadow-vote/src/lib.rs` (`declare_id!`)
- `app/src/App.tsx`
- `Anchor.toml`

Then copy the generated IDL from `target/idl/shadow_vote.json` to `app/src/idl/`.

## Frontend

```bash
cd app
npm install
npm run dev
```

## On-chain accounts

| PDA          | Seeds                                              | Purpose                              |
|--------------|----------------------------------------------------|--------------------------------------|
| `DAOConfig`  | `[b"dao", authority]`                              | DAO settings, token gate, counter    |
| `Proposal`   | `[b"proposal", dao, proposal_id]`                  | Proposal data + encrypted tally      |
| `VoteReceipt`| `[b"receipt", proposal, voter]`                    | Existence-only double-vote guard     |

`VoteReceipt` stores no choice data — only its existence proves the voter has already voted.

## References

- [Arcium docs](https://docs.arcium.com/developers)
- [Arcium voting example](https://github.com/arcium-hq/examples/tree/main/voting)
- [QuikNode election fork](https://github.com/quiknode-labs/arcium-election)
- [Arcium TS SDK](https://ts.arcium.com/docs)

## License

MIT
