# ShadowVote — Private DAO Voting on Solana with Arcium

## Project Overview

ShadowVote is a privacy-preserving DAO governance protocol built on Solana using Arcium's encrypted compute (MPC). Votes are encrypted end-to-end — no one (including MPC nodes individually) can see how any participant voted. Only the aggregate result is revealed after the voting deadline.

**Hackathon:** Solana Frontier Hackathon (April 6 – May 11, 2026) by Colosseum
**Stack:** Rust, Anchor, Arcis (Arcium framework), TypeScript, React
**Target:** Privacy track — Arcium is a hackathon sponsor and judges include Arcium engineers

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Client (React + @arcium-hq/client + wallet-adapter)│
│  - Encrypts vote using ECDH shared secret           │
│  - Sends cast_vote tx with encrypted payload        │
└──────────────────────┬──────────────────────────────┘
                       │ Encrypted vote tx
                       ▼
┌─────────────────────────────────────────────────────┐
│  Solana Program (Anchor + Arcis)                    │
│  programs/shadow-vote/src/                          │
│  ├── create_proposal  → init PDA + CPI init_tally  │
│  ├── cast_vote        → check receipt + CPI add_vote│
│  └── finalize_proposal→ CPI reveal_results         │
│                                                     │
│  Callbacks from Arcium update encrypted_tally field │
└──────────────────────┬──────────────────────────────┘
                       │ queue_computation CPI
                       ▼
┌─────────────────────────────────────────────────────┐
│  Arcium MXE (encrypted-ixs/src/lib.rs)              │
│  ├── init_tally     → encrypted [0, 0, ..., 0]     │
│  ├── add_vote       → tally[choice] += weight       │
│  └── reveal_results → decrypt final counts          │
│                                                     │
│  Runs inside MPC cluster — no single node sees data │
└─────────────────────────────────────────────────────┘
```

## Workspace Structure

```
shadow-vote/
├── CLAUDE.md                    # This file
├── Anchor.toml                  # Anchor config with arcium cluster
├── Cargo.toml                   # Workspace root
├── programs/
│   └── shadow-vote/
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs           # Program entrypoint, declare_id!
│           ├── state/
│           │   ├── mod.rs
│           │   ├── proposal.rs  # Proposal PDA account struct
│           │   ├── receipt.rs   # VoteReceipt PDA account struct
│           │   └── dao.rs       # DAOConfig PDA account struct
│           ├── handlers/
│           │   ├── mod.rs
│           │   ├── init_dao.rs
│           │   ├── create_proposal.rs
│           │   ├── cast_vote.rs
│           │   ├── finalize_proposal.rs
│           │   └── callbacks.rs # Arcium callback handlers
│           └── errors.rs
├── encrypted-ixs/
│   ├── Cargo.toml
│   └── src/
│       └── lib.rs               # Arcis confidential instructions
├── app/                         # React frontend
│   ├── package.json
│   ├── src/
│   │   ├── App.tsx
│   │   ├── components/
│   │   │   ├── CreateProposal.tsx
│   │   │   ├── ProposalCard.tsx
│   │   │   ├── VotePanel.tsx
│   │   │   └── ResultsChart.tsx
│   │   ├── hooks/
│   │   │   ├── useArcium.ts     # Arcium client setup + encryption
│   │   │   ├── useProposals.ts  # Fetch and cache proposals
│   │   │   └── useVote.ts       # Cast vote flow
│   │   └── idl/                 # Generated IDL JSON
│   └── tsconfig.json
├── tests/
│   └── shadow-vote.ts           # Integration tests
├── scripts/
│   └── run-tests.bash
└── migrations/
    └── deploy.ts
```

## On-Chain Accounts (PDAs)

### DAOConfig
- **Seeds:** `[b"dao", authority.key()]`
- **Fields:**
  - `authority: Pubkey` — DAO admin
  - `cluster_id: u64` — Arcium MPC cluster offset
  - `comp_def_offset: u64` — computation definition offset
  - `token_mint: Option<Pubkey>` — SPL token for gating (None = open)
  - `min_voting_period: i64` — minimum seconds for voting
  - `proposal_count: u64` — auto-increment counter
  - `bump: u8`

### Proposal
- **Seeds:** `[b"proposal", dao.key(), &proposal_id.to_le_bytes()]`
- **Fields:**
  - `dao: Pubkey`
  - `creator: Pubkey`
  - `proposal_id: u64`
  - `title: String` (max 64 chars)
  - `description: String` (max 256 chars)
  - `options: Vec<String>` (max 10 options, max 32 chars each)
  - `deadline: i64` — Unix timestamp
  - `encrypted_tally: Vec<u8>` — ciphertext from Arcium
  - `tally_nonce: Vec<u8>` — nonce for decryption
  - `results: Option<Vec<u64>>` — None until finalized
  - `total_votes: u64` — public counter (no privacy leak — just total)
  - `status: ProposalStatus` — { Active, Finalized }
  - `bump: u8`

### VoteReceipt
- **Seeds:** `[b"receipt", proposal.key(), voter.key()]`
- **Fields:**
  - `bump: u8`
- **Purpose:** Existence = voter already voted. No data about choice stored.

## Arcium Integration Details

### Call-and-Callback Pattern

1. Solana instruction calls `queue_computation` CPI to Arcium program
2. Arcium program schedules computation on MPC cluster
3. MPC nodes execute encrypted instruction cooperatively
4. Result is returned via callback instruction to our Solana program
5. Callback handler updates on-chain state (e.g., encrypted_tally)

### Encrypted Instructions (encrypted-ixs/src/lib.rs)

```rust
// Pseudocode — actual Arcis syntax may differ, check docs.arcium.com

#[confidential]
fn init_tally(num_options: u8) -> Vec<EncU64> {
    // Returns encrypted vector of zeros
    vec![EncU64::zero(); num_options as usize]
}

#[confidential]
fn add_vote(
    current_tally: Vec<EncU64>,  // encrypted state from on-chain
    choice: EncU8,               // encrypted vote from client
    weight: EncU64,              // encrypted weight (1 or token balance)
) -> Vec<EncU64> {
    // Increment tally[choice] by weight — all in encrypted domain
    let mut tally = current_tally;
    tally[choice as usize] += weight;
    tally
}

#[confidential]
fn reveal_results(encrypted_tally: Vec<EncU64>) -> Vec<u64> {
    // Decrypt and return plaintext results
    encrypted_tally.iter().map(|e| e.decrypt()).collect()
}
```

### Key Arcium Concepts
- **MXE (MPC eXecution Environment):** Our app's encrypted compute context
- **Cluster:** Group of MPC nodes assigned to our computations
- **Computation Definition (CompDef):** On-chain registration of our encrypted instructions
- **queue_computation:** CPI call from Anchor to Arcium to schedule MPC work
- **Callback:** Arcium calls back into our program with encrypted/decrypted output

## Client Encryption Flow

```typescript
// 1. Get MXE public key for ECDH
const mxePubKey = await getMXEPublicKey(provider, programId);

// 2. Generate client keypair, derive shared secret
const clientKeypair = Keypair.generate();
// SDK handles ECDH internally

// 3. Encrypt the vote choice
const encryptedChoice = encrypt(choiceIndex, sharedSecret);

// 4. Build and send cast_vote transaction
const tx = await program.methods
  .castVote(encryptedChoice)
  .accounts({
    proposal: proposalPDA,
    voteReceipt: receiptPDA,
    voter: wallet.publicKey,
    // ... Arcium accounts
  })
  .rpc();

// 5. Wait for MPC computation to finalize
await awaitComputationFinalization(provider, offset, programId, "confirmed");
```

## Token-Gating Logic

In `cast_vote` handler:
```rust
// If DAO has token_mint set, verify voter holds tokens
if let Some(mint) = dao.token_mint {
    let voter_ata = get_associated_token_address(&voter.key(), &mint);
    let token_account = TokenAccount::try_deserialize(&voter_ata_info)?;
    require!(token_account.amount > 0, ErrorCode::InsufficientTokens);
    // For weighted voting: pass token_account.amount as encrypted weight
}
```

## Build & Test Commands

```bash
# Install Arcium CLI (wraps Anchor CLI)
# See: https://docs.arcium.com/developers/installation

# Build everything
arcium build

# Run local tests (uses Surfpool local validator + local MPC)
bash scripts/run-tests.bash
# or directly:
arcium test

# Deploy to devnet
arcium deploy --provider.cluster devnet

# Deploy to mainnet-alpha (for final submission)
arcium deploy --provider.cluster mainnet
```

## Differentiation from Base Voting Example

The official `arcium-hq/examples/voting` covers basic private ballots. ShadowVote adds:

1. **Token-gated access** — only SPL token holders can vote
2. **Weighted voting** — vote weight proportional to token balance
3. **Time-locked reveal** — `finalize_proposal` enforces `Clock::get() > deadline`
4. **Multi-proposal DAO** — one DAO config, multiple concurrent proposals
5. **Full React UI** — create proposals, vote, view encrypted status, see results
6. **Dashboard** — list of proposals with status (Active/Finalized), countdown timers

## Important References

- Arcium Developer Docs: https://docs.arcium.com/developers
- Arcium Examples (voting): https://github.com/arcium-hq/examples/tree/main/voting
- QuikNode election fork (with fixes): https://github.com/quiknode-labs/arcium-election
- Arcium TS SDK: https://ts.arcium.com/docs
- Arcis Mental Model: https://docs.arcium.com/developers/arcis/mental-model
- Computation Lifecycle: https://docs.arcium.com/developers/computation-lifecycle
- Colosseum Discord (for office hours): https://discord.gg/colosseum

## Development Notes

- Use `arcium` CLI instead of `anchor` — it wraps anchor with Arcium extensions
- Encrypted instructions go in `encrypted-ixs/`, NOT in `programs/`
- The Arcium program ID for mainnet-alpha — check Arcium docs for latest
- Cluster offset — pick from available clusters, see docs or Discord
- Local testing requires Docker (for local MPC simulation via Surfpool)
- Always test the full cycle: create → vote → vote → finalize → check results
- The callback keypair is separate from the main program keypair

## Constraints & Limitations

- Arcium mainnet-alpha may have rate limits or deposit caps
- MPC computation is async — there's a delay between `cast_vote` and tally update
- Max options per proposal: keep ≤ 10 to limit encrypted vector size
- Account size: `encrypted_tally` grows with number of options; pre-allocate enough space
- Current Arcium limitations: https://docs.arcium.com/developers/limitations
