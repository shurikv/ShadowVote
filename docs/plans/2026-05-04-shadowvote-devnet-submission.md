# ShadowVote — Devnet-Deployable Submission Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Take the ~85%-scaffolded ShadowVote project from "code present" to "deployed to Solana devnet, demoable end-to-end via the React UI" before the May 11 hackathon deadline.

**Architecture:** Anchor program with Arcium MXE for encrypted vote tallying (already implemented). The remaining work wires real program IDs / IDL into the codebase, adds the missing DAO + comp_def bootstrap UX, fixes a token-gating UI bug, and produces a devnet deployment script + README quickstart.

**Tech Stack:** Rust 1.81+, Anchor 0.32.1, Arcium CLI 0.9.x, Arcis 0.9.6, React 18 + Vite, `@arcium-hq/client` 0.9.6, `@coral-xyz/anchor`, Solana CLI, Surfpool (local MPC simulator) for tests.

**Rationale & Design Decisions:**
- **Local-first, devnet-second.** We want a green `arcium test` on Surfpool before touching devnet so devnet failures are isolated to deployment/network issues, not logic bugs.
- **Bootstrap order is fixed by Arcium.** Per docs.arcium.com: `init_<X>_comp_def` must run for each encrypted instruction *before* any `queue_computation` CPI for that instruction. So devnet deploy script and the UI's "DAO Setup" step must both call all three comp_def initializers exactly once after program deploy.
- **No new features.** Scope B is "ship what's there." We're explicitly *not* adding token-weighted vote sliders, DAO governance, multi-DAO discovery, etc. — only fixing the existing token-gated path so a non-gated demo works cleanly and a gated demo doesn't crash.
- **Env-driven network config.** Hardcoded `localhost:8899` blocks devnet demo. Single Vite env file with `VITE_NETWORK` + `VITE_PROGRAM_ID` covers local/devnet/mainnet.
- **Tests are the safety net.** The 606-line `tests/shadow-vote.ts` is the spec — if it stays green through every change, we trust the program. UI changes get manual smoke tests since there's no UI test harness yet (out of scope to add).

---

## Phase 1 — Real Program ID + IDL (~6 tasks)

### Task 1: Run `arcium build` and capture artifacts

**Files:**
- Generated: `target/deploy/shadow_vote-keypair.json`
- Generated: `target/idl/shadow_vote.json`
- Generated: `target/types/shadow_vote.ts`

**Step 1: Run the build**

```bash
cd /home/shurik/dev/ShadowVote
arcium build
```

Expected: build succeeds, produces files above. If it fails, the failure points to a real bug — fix it before continuing (do not advance to Task 2 with a red build).

**Step 2: Read the generated program ID**

```bash
solana address -k target/deploy/shadow_vote-keypair.json
```

Expected: a base58 pubkey (e.g. `7Xy...kDc`). Record this — call it `$PROGRAM_ID` for the rest of the plan.

**Step 3: Verify IDL has all instructions**

```bash
jq '.instructions[].name' target/idl/shadow_vote.json
```

Expected output (order may vary):
```
"initDao"
"initInitTallyCompDef"
"initAddVoteCompDef"
"initRevealResultsCompDef"
"createProposal"
"castVote"
"finalizeProposal"
```

If any are missing the program didn't compile cleanly — re-check `programs/shadow-vote/src/lib.rs`.

**Step 4: Commit (artifacts only — no code changes yet)**

```bash
git add target/idl/shadow_vote.json
git commit -m "chore: add generated IDL"
```

(Do NOT commit `target/deploy/*-keypair.json` — `.gitignore` should already exclude `target/`. Check `git status` first; if it shows the keypair, fix `.gitignore`.)

---

### Task 2: Replace placeholder program ID in `lib.rs`

**Files:**
- Modify: `programs/shadow-vote/src/lib.rs:22`

**Step 1: Edit `declare_id!`**

Replace:
```rust
declare_id!("11111111111111111111111111111111");
```
with:
```rust
declare_id!("$PROGRAM_ID");  // paste actual ID from Task 1
```

**Step 2: Rebuild and verify the ID didn't shift**

```bash
arcium build
solana address -k target/deploy/shadow_vote-keypair.json
```

Expected: the output equals `$PROGRAM_ID`. If it changed, Anchor regenerated the keypair — copy the new value back into `declare_id!`.

**Step 3: Commit**

```bash
git add programs/shadow-vote/src/lib.rs
git commit -m "fix: use real program ID in declare_id!"
```

---

### Task 3: Update `Anchor.toml` with real program ID

**Files:**
- Modify: `Anchor.toml`

**Step 1: Edit the `[programs.localnet]` section**

Replace `shadow_vote = "11111111111111111111111111111111"` with `shadow_vote = "$PROGRAM_ID"`.

Also add a `[programs.devnet]` section with the same ID — devnet deploy will use this:

```toml
[programs.localnet]
shadow_vote = "$PROGRAM_ID"

[programs.devnet]
shadow_vote = "$PROGRAM_ID"
```

**Step 2: Verify**

```bash
grep -A1 'programs\.' Anchor.toml
```

Expected: both blocks show `$PROGRAM_ID`.

**Step 3: Commit**

```bash
git add Anchor.toml
git commit -m "chore: wire program ID into Anchor.toml for localnet + devnet"
```

---

### Task 4: Copy IDL into frontend

**Files:**
- Create: `app/src/idl/shadow_vote.json`
- Create: `app/src/idl/shadow_vote.ts` (TS types)

**Step 1: Copy generated IDL into `app/src/idl/`**

```bash
mkdir -p app/src/idl
cp target/idl/shadow_vote.json app/src/idl/shadow_vote.json
cp target/types/shadow_vote.ts app/src/idl/shadow_vote.ts
```

**Step 2: Verify the frontend can resolve it**

The dynamic import in `app/src/components/CreateProposal.tsx:22` and `VotePanel.tsx:26` does `import("../idl/shadow_vote.json")`. Confirm:

```bash
ls -la app/src/idl/
```

Expected: both files present, `shadow_vote.json` non-empty.

**Step 3: Commit**

```bash
git add app/src/idl/
git commit -m "chore: copy IDL + types into frontend"
```

---

### Task 5: Add Vite env config + replace hardcoded program ID/network in `App.tsx`

**Files:**
- Create: `app/.env.local.example`
- Modify: `app/src/App.tsx:24-25`
- Modify: `app/vite.config.ts` (only if env loading is broken — most likely no change needed)

**Step 1: Write a failing assertion (manual smoke test setup)**

Open `app/src/App.tsx` and confirm lines 24–25:
```ts
const PROGRAM_ID = new PublicKey("11111111111111111111111111111111");
const NETWORK = "http://localhost:8899";
```

**Step 2: Replace with env-driven config**

```ts
const PROGRAM_ID = new PublicKey(
  import.meta.env.VITE_PROGRAM_ID ?? "11111111111111111111111111111111"
);
const NETWORK = import.meta.env.VITE_NETWORK ?? "http://localhost:8899";
```

**Step 3: Add `app/.env.local.example`**

```
# Copy to .env.local and fill in.
# Localnet:
VITE_NETWORK=http://localhost:8899
VITE_PROGRAM_ID=$PROGRAM_ID

# Devnet (uncomment to use):
# VITE_NETWORK=https://api.devnet.solana.com
# VITE_PROGRAM_ID=$PROGRAM_ID
```

**Step 4: Add `app/.env.local` to `.gitignore`** (if not already)

```bash
grep -q '^app/.env.local$' .gitignore || echo 'app/.env.local' >> .gitignore
```

**Step 5: Run dev server and confirm no regression**

```bash
cd app && npm install && npm run dev
```

Expected: Vite starts, opens at `http://localhost:5173`, no console errors about `import.meta.env` being undefined. With no `.env.local`, it falls back to placeholder ID / localhost (matches old behavior).

**Step 6: Commit**

```bash
git add app/src/App.tsx app/.env.local.example .gitignore
git commit -m "feat(app): drive program ID and network from Vite env vars"
```

---

### Task 6: Replace `App.tsx` references to placeholder ID inside DAO PDA derivation

**Files:**
- Modify: `app/src/App.tsx:43-48` (DAO PDA derivation already uses `PROGRAM_ID` const, so this is a no-op verification step — confirm and move on)

**Step 1: Search for any remaining hardcoded `11111` strings in `app/`**

```bash
grep -rn "11111111111111111111111111111111" app/src/
```

Expected: no matches. If any, replace them with `PROGRAM_ID` reference or env var.

**Step 2: No commit needed if grep was clean.** If you fixed something, commit with message `fix(app): purge remaining placeholder program IDs`.

---

## Phase 2 — Green local test (~3 tasks)

### Task 7: Run `arcium test` and capture failures

**Files:** None (diagnostic step)

**Step 1: Run the local test (boots Surfpool + local MPC + runs the suite)**

```bash
arcium test 2>&1 | tee /tmp/shadow-vote-test.log
```

Expected: either green ("X passing"), or a specific failure with stack trace.

**Step 2: Triage**

If green → skip to Task 9.
If red → categorize the failure:
- **Compile error** in Rust → fix in `programs/` or `encrypted-ixs/`
- **Compile error** in TS test → fix in `tests/shadow-vote.ts`
- **Account mismatch / IDL drift** → re-run Task 1 + 4 (IDL out of sync)
- **MPC timeout** → boost `[test] startup_wait` in `Anchor.toml` (already 600000ms but Arcis can be slow first run)
- **Logic bug** → record specifics, advance to Task 8

**Step 3: No commit (diagnostic only).**

---

### Task 8: Fix surfaced bugs (placeholder — fill in based on Task 7 output)

**This task is shaped at execution time.** For each failure category above:

- Make the smallest possible change to turn the test green.
- Re-run `arcium test` after each fix.
- Commit each fix individually with a focused message: `fix(program): <what>` or `fix(test): <what>`.

**Stop condition:** `arcium test` reports `X passing, 0 failing`.

---

### Task 9: Verify the test exercises the full lifecycle

**Files:**
- Read: `tests/shadow-vote.ts`

**Step 1: Confirm the test asserts on plaintext results**

```bash
grep -n "results" tests/shadow-vote.ts | head -20
```

Expected: there is at least one assertion comparing `proposal.results` to a known plaintext array (e.g. `[2, 1, 0]` after 3 votes).

If there isn't (i.e. test only checks status === Finalized without checking the counts), the privacy claim is unverified. Add one assertion:

```ts
const finalProposal = await program.account.proposal.fetch(proposalPDA);
expect(finalProposal.results.map((n: BN) => n.toNumber())).to.deep.equal([2, 1, 0]);
```

**Step 2: Re-run `arcium test`**

Expected: still green.

**Step 3: Commit (only if you added an assertion)**

```bash
git add tests/shadow-vote.ts
git commit -m "test: assert on plaintext results to verify decrypt path"
```

---

## Phase 3 — DAO + comp_def bootstrap UX (~5 tasks)

**Why this phase exists:** The frontend currently assumes `daoConfigPDA` already exists. A user who connects their wallet sees "No proposals yet" but has no way to create the DAO or initialize the three comp_defs. Without these, every `createProposal` call fails with a cryptic Arcium error.

### Task 10: Add `useDao` hook with status detection

**Files:**
- Create: `app/src/hooks/useDao.ts`
- Test: skip (no UI test harness; covered by manual smoke test in Task 14)

**Step 1: Write the hook**

```ts
import { useEffect, useState } from "react";
import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";

type DaoStatus = "loading" | "missing" | "ready" | "error";

export interface UseDaoResult {
  status: DaoStatus;
  daoAccount: any | null;
  error: string | null;
  refresh: () => void;
}

export function useDao(
  provider: AnchorProvider | null,
  programId: PublicKey,
  daoConfigPDA: PublicKey | null
): UseDaoResult {
  const [status, setStatus] = useState<DaoStatus>("loading");
  const [daoAccount, setDaoAccount] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!provider || !daoConfigPDA) return;
    let cancelled = false;
    (async () => {
      setStatus("loading");
      try {
        const idl = (await import("../idl/shadow_vote.json")).default;
        const program = new Program(idl as any, provider);
        const acct = await program.account.daoConfig.fetchNullable(daoConfigPDA);
        if (cancelled) return;
        if (!acct) {
          setStatus("missing");
          setDaoAccount(null);
        } else {
          setStatus("ready");
          setDaoAccount(acct);
        }
      } catch (e: any) {
        if (cancelled) return;
        setStatus("error");
        setError(e.message ?? "Failed to load DAO");
      }
    })();
    return () => { cancelled = true; };
  }, [provider, daoConfigPDA, tick]);

  return { status, daoAccount, error, refresh: () => setTick((t) => t + 1) };
}
```

**Step 2: Manual verification**

We'll test this through the UI in Task 14. No standalone test.

**Step 3: Commit**

```bash
git add app/src/hooks/useDao.ts
git commit -m "feat(app): add useDao hook to detect DAO bootstrap state"
```

---

### Task 11: Add `InitDaoPanel` component

**Files:**
- Create: `app/src/components/InitDaoPanel.tsx`

**Step 1: Write the component**

```tsx
import { useState } from "react";
import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram } from "@solana/web3.js";

interface Props {
  provider: AnchorProvider;
  programId: PublicKey;
  daoConfigPDA: PublicKey;
  onInitialized: () => void;
}

export function InitDaoPanel({ provider, programId, daoConfigPDA, onInitialized }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minVotingPeriodSec, setMinVotingPeriodSec] = useState(60);

  async function handleInit() {
    setLoading(true);
    setError(null);
    try {
      const idl = (await import("../idl/shadow_vote.json")).default;
      const program = new Program(idl as any, provider);
      await program.methods
        .initDao(PublicKey.default, new BN(minVotingPeriodSec))
        .accounts({
          authority: provider.wallet.publicKey,
          daoConfig: daoConfigPDA,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      onInitialized();
    } catch (e: any) {
      setError(e.message ?? "Failed to initialize DAO");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="init-dao-panel">
      <h2>Initialize your DAO</h2>
      <p>You don't have a DAO yet. Set a minimum voting period (seconds) and create one.</p>
      <input
        type="number"
        value={minVotingPeriodSec}
        onChange={(e) => setMinVotingPeriodSec(Number(e.target.value))}
        min={10}
      />
      {error && <p style={{ color: "#f87171" }}>{error}</p>}
      <button className="btn btn-primary" onClick={handleInit} disabled={loading}>
        {loading ? "Initializing..." : "Initialize DAO"}
      </button>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add app/src/components/InitDaoPanel.tsx
git commit -m "feat(app): add InitDaoPanel for first-time DAO setup"
```

---

### Task 12: Add `SetupCompDefsPanel` component

**Files:**
- Create: `app/src/components/SetupCompDefsPanel.tsx`

**Step 1: Write the component**

```tsx
import { useState } from "react";
import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import {
  getCompDefAccAddress,
  getCompDefAccOffset,
  getMXEAccAddress,
  getArciumEnv,
} from "@arcium-hq/client";

interface Props {
  provider: AnchorProvider;
  programId: PublicKey;
  onComplete: () => void;
}

const IXS = ["init_tally", "add_vote", "reveal_results"] as const;
type Ix = typeof IXS[number];

const METHOD_BY_IX: Record<Ix, string> = {
  init_tally: "initInitTallyCompDef",
  add_vote: "initAddVoteCompDef",
  reveal_results: "initRevealResultsCompDef",
};

export function SetupCompDefsPanel({ provider, programId, onComplete }: Props) {
  const [running, setRunning] = useState<Ix | null>(null);
  const [done, setDone] = useState<Set<Ix>>(new Set());
  const [error, setError] = useState<string | null>(null);

  async function runOne(ix: Ix) {
    setRunning(ix);
    setError(null);
    try {
      const idl = (await import("../idl/shadow_vote.json")).default;
      const program = new Program(idl as any, provider);
      const arciumEnv = await getArciumEnv(provider, programId);
      const mxe = getMXEAccAddress(programId);
      const compDef = getCompDefAccAddress(getCompDefAccOffset(ix), programId);
      const [signPDA] = PublicKey.findProgramAddressSync([Buffer.from("sign")], programId);

      await (program.methods as any)[METHOD_BY_IX[ix]]()
        .accounts({
          payer: provider.wallet.publicKey,
          signPdaAccount: signPDA,
          mxeAccount: mxe,
          compDefAccount: compDef,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumEnv.arciumProgramId,
        })
        .rpc();

      setDone((prev) => new Set(prev).add(ix));
    } catch (e: any) {
      // "already in use" means it's been initialized — count as success
      if (e.message?.includes("already in use")) {
        setDone((prev) => new Set(prev).add(ix));
      } else {
        setError(`${ix}: ${e.message ?? "failed"}`);
      }
    } finally {
      setRunning(null);
    }
  }

  async function runAll() {
    for (const ix of IXS) {
      if (!done.has(ix)) {
        await runOne(ix);
      }
    }
    if (IXS.every((ix) => done.has(ix))) onComplete();
  }

  return (
    <div className="setup-compdefs-panel">
      <h2>Set up MPC computation definitions</h2>
      <p>One-time setup per network. Initializes the three encrypted instructions on Arcium.</p>
      <ul>
        {IXS.map((ix) => (
          <li key={ix}>
            {done.has(ix) ? "✓" : running === ix ? "…" : "○"} {ix}
          </li>
        ))}
      </ul>
      {error && <p style={{ color: "#f87171" }}>{error}</p>}
      <button className="btn btn-primary" onClick={runAll} disabled={running !== null}>
        {running ? `Initializing ${running}...` : "Initialize all"}
      </button>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add app/src/components/SetupCompDefsPanel.tsx
git commit -m "feat(app): add SetupCompDefsPanel for one-time MPC bootstrap"
```

---

### Task 13: Wire bootstrap flow into `App.tsx`

**Files:**
- Modify: `app/src/App.tsx`

**Step 1: Edit `Dashboard()` to branch on DAO status**

After the `useProposals` line, add:

```ts
const dao = useDao(provider, PROGRAM_ID, daoConfigPDA);
const [compDefsReady, setCompDefsReady] = useState(false);
```

Replace the section starting at `if (!connected || !provider || !daoConfigPDA)` through the `return` of the proposals grid with:

```tsx
if (!connected || !provider || !daoConfigPDA) {
  return (
    <div className="connect-prompt">
      <h2>Connect your wallet to get started</h2>
      <p>ShadowVote uses encrypted MPC voting — your choice stays private.</p>
    </div>
  );
}

if (dao.status === "loading") {
  return <p className="loading">Loading DAO...</p>;
}

if (dao.status === "missing") {
  return (
    <InitDaoPanel
      provider={provider}
      programId={PROGRAM_ID}
      daoConfigPDA={daoConfigPDA}
      onInitialized={dao.refresh}
    />
  );
}

if (!compDefsReady) {
  return (
    <SetupCompDefsPanel
      provider={provider}
      programId={PROGRAM_ID}
      onComplete={() => setCompDefsReady(true)}
    />
  );
}

// ... existing dashboard JSX with proposals grid
```

Add the imports at the top:
```ts
import { InitDaoPanel } from "./components/InitDaoPanel";
import { SetupCompDefsPanel } from "./components/SetupCompDefsPanel";
import { useDao } from "./hooks/useDao";
```

**Step 2: Add a "Skip MPC setup" affordance**

Comp_defs only need to be initialized once per program deploy, not per user. After the first user runs the setup on devnet, subsequent users will hit "already in use" — which `SetupCompDefsPanel` already handles. So the panel just runs and finishes quickly for subsequent users. No skip button needed.

**Step 3: Smoke test locally**

```bash
cd app && npm run dev
```

In a browser:
1. Connect Phantom wallet (use a fresh devnet/localnet keypair to test the "missing" path)
2. See `InitDaoPanel` → click Initialize
3. See `SetupCompDefsPanel` → click Initialize all
4. See empty proposals dashboard
5. Click "+ New Proposal" → fill form → submit
6. Wait for MPC callback → proposal appears in list

If any step fails, capture error and fix before committing.

**Step 4: Commit**

```bash
git add app/src/App.tsx
git commit -m "feat(app): wire DAO + comp_def bootstrap into dashboard flow"
```

---

### Task 14: Smoke-test the bootstrap flow against `arcium localnet`

**Files:** None (verification only)

**Step 1: Start Arcium localnet in one terminal**

```bash
arcium localnet
```

Wait for "Surfpool ready" + "MPC cluster ready".

**Step 2: Deploy program to localnet**

```bash
arcium deploy --provider.cluster localnet
```

Expected: program deployed at `$PROGRAM_ID`.

**Step 3: Start the frontend with localnet env**

```bash
cat > app/.env.local <<EOF
VITE_NETWORK=http://localhost:8899
VITE_PROGRAM_ID=$PROGRAM_ID
EOF
cd app && npm run dev
```

**Step 4: Walk the full UI flow**

Connect Phantom (set to localhost RPC) → Init DAO → Setup CompDefs → Create Proposal → Vote → Wait for deadline → Finalize → See plaintext results.

**Step 5: If anything fails, fix it and re-run.** No commit unless code changes were needed.

---

## Phase 4 — Token-gating fix (~2 tasks)

### Task 15: Fix `voterTokenAccount` in `VotePanel.tsx`

**Files:**
- Modify: `app/src/components/VotePanel.tsx:147` (and surrounding lines)
- Modify: `app/src/components/VotePanel.tsx` props (need DAO account passed in)

**Why:** Line 147 currently passes `SystemProgram.programId` as `voterTokenAccount`. This works for non-gated DAOs (where `cast_vote` handler skips the check when `dao.token_mint == Pubkey::default`). But if a DAO has a real token_mint, the handler will try to deserialize `SystemProgram.programId` as a token account and panic.

**Step 1: Read the cast_vote handler to confirm the contract**

```bash
grep -A30 "pub fn handler" programs/shadow-vote/src/handlers/cast_vote.rs
```

Confirm: when `dao.token_mint != Pubkey::default`, the handler expects `voter_token_account` to be the voter's ATA for that mint.

**Step 2: Update `VotePanel.tsx` to derive the right ATA**

Add to imports:
```ts
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
```

Update `Props`:
```ts
interface Props {
  proposal: ProposalAccount;
  provider: AnchorProvider;
  programId: PublicKey;
  daoConfigPDA: PublicKey;
  daoTokenMint: PublicKey;  // PublicKey.default if non-gated
  options: string[];
  onVoted: () => void;
}
```

Replace line 147:
```ts
voterTokenAccount: SystemProgram.programId,
```
with:
```ts
voterTokenAccount: daoTokenMint.equals(PublicKey.default)
  ? SystemProgram.programId
  : getAssociatedTokenAddressSync(daoTokenMint, payer),
```

**Step 3: Pass `daoTokenMint` from `App.tsx`**

In the proposals grid render, change `<ProposalCard ... />` to pass `daoTokenMint={dao.daoAccount.tokenMint}`.

Update `ProposalCard.tsx` to accept and forward to `VotePanel`.

**Step 4: Add `@solana/spl-token` dependency**

```bash
cd app && npm install @solana/spl-token
```

**Step 5: Smoke test the non-gated path**

Run the bootstrap flow from Task 14 again. Vote should still succeed (DAO has `token_mint = Pubkey::default`, so the ternary picks `SystemProgram.programId`).

**Step 6: Commit**

```bash
git add app/src/components/VotePanel.tsx app/src/components/ProposalCard.tsx app/src/App.tsx app/package.json app/package-lock.json
git commit -m "fix(app): pass real ATA as voter_token_account for token-gated DAOs"
```

---

### Task 16: Add minimal token-gated test path (optional but recommended)

**Files:**
- Modify: `tests/shadow-vote.ts`

**Step 1: Add a second `describe` block** that creates a DAO with a real token_mint, mints test tokens to the voter, then runs through create→vote→finalize.

This is non-trivial — only do it if Task 15 felt brittle. If the non-gated smoke test in Task 14 worked cleanly, **skip this task and move on**.

If you do it: model after the existing test, add ~80 lines using `createMint` / `mintTo` from `@solana/spl-token`.

**Step 2: Run `arcium test`**

Expected: both describes pass.

**Step 3: Commit**

```bash
git add tests/shadow-vote.ts
git commit -m "test: cover token-gated voting path"
```

---

## Phase 5 — Devnet deployment (~3 tasks)

### Task 17: Write deploy script in `migrations/deploy.ts`

**Files:**
- Modify: `migrations/deploy.ts` (currently 5 lines)

**Step 1: Replace contents with**

```ts
import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { ShadowVote } from "../target/types/shadow_vote";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import {
  getArciumEnv,
  getCompDefAccAddress,
  getCompDefAccOffset,
  getMXEAccAddress,
} from "@arcium-hq/client";

module.exports = async function (provider: anchor.AnchorProvider) {
  anchor.setProvider(provider);
  const program = anchor.workspace.ShadowVote as Program<ShadowVote>;
  const payer = provider.wallet.publicKey;
  const arciumEnv = await getArciumEnv(provider, program.programId);
  const mxe = getMXEAccAddress(program.programId);
  const [signPDA] = PublicKey.findProgramAddressSync(
    [Buffer.from("sign")],
    program.programId
  );

  const ixs: Array<["init_tally" | "add_vote" | "reveal_results", string]> = [
    ["init_tally", "initInitTallyCompDef"],
    ["add_vote", "initAddVoteCompDef"],
    ["reveal_results", "initRevealResultsCompDef"],
  ];

  for (const [ix, method] of ixs) {
    const compDef = getCompDefAccAddress(getCompDefAccOffset(ix), program.programId);
    try {
      await (program.methods as any)[method]()
        .accounts({
          payer,
          signPdaAccount: signPDA,
          mxeAccount: mxe,
          compDefAccount: compDef,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumEnv.arciumProgramId,
        })
        .rpc();
      console.log(`✓ Initialized comp_def: ${ix}`);
    } catch (e: any) {
      if (e.message?.includes("already in use")) {
        console.log(`= comp_def ${ix} already initialized`);
      } else {
        throw e;
      }
    }
  }

  console.log(`Done. Program: ${program.programId.toBase58()}`);
};
```

**Step 2: Commit**

```bash
git add migrations/deploy.ts
git commit -m "feat(deploy): bootstrap all comp_defs after program deploy"
```

---

### Task 18: Deploy to devnet

**Files:** None (deployment step — produces on-chain state, not files)

**Step 1: Configure Solana CLI for devnet**

```bash
solana config set --url devnet
solana airdrop 5
solana balance
```

Expected: `5 SOL` (or close — devnet airdrops can be flaky; retry with smaller amounts).

**Step 2: Deploy**

```bash
arcium deploy --provider.cluster devnet
```

Expected: program deployed, migration script runs, output includes `✓ Initialized comp_def: init_tally`, `add_vote`, `reveal_results`.

**Step 3: Verify on Solana Explorer**

Open: `https://explorer.solana.com/address/$PROGRAM_ID?cluster=devnet`

Expected: program shown as deployed, recent transactions visible.

**Step 4: No commit (devnet state is on-chain, not in repo).**

---

### Task 19: Smoke-test devnet via the UI

**Files:**
- Modify: `app/.env.local` (point at devnet)

**Step 1: Update `.env.local`**

```
VITE_NETWORK=https://api.devnet.solana.com
VITE_PROGRAM_ID=$PROGRAM_ID
```

**Step 2: Restart Vite dev server**

```bash
cd app && npm run dev
```

**Step 3: Walk the full flow with Phantom set to Devnet**

Same steps as Task 14. The `SetupCompDefsPanel` should immediately show all three as ✓ (already initialized via `migrations/deploy.ts`).

**Step 4: If errors, fix and re-deploy as needed.**

**Step 5: No commit unless code changes were required.**

---

## Phase 6 — Submission polish (~3 tasks)

### Task 20: Update `README.md` with quickstart + program ID

**Files:**
- Modify: `README.md`

**Step 1: Replace placeholder content with sections**

```markdown
# ShadowVote

Private DAO governance on Solana. Votes are encrypted end-to-end via Arcium MPC — only aggregate results are revealed after the deadline.

## Devnet program

`$PROGRAM_ID`

[View on Solana Explorer](https://explorer.solana.com/address/$PROGRAM_ID?cluster=devnet)

## Quick demo (devnet)

1. Install [Phantom](https://phantom.app), switch to **Devnet** in settings.
2. Get devnet SOL: https://faucet.solana.com
3. Visit the deployed UI: <hosted URL or `npm run dev` instructions>
4. Connect → Initialize DAO → Create Proposal → Vote → Finalize → See plaintext results.

## Local development

```bash
# Install Arcium CLI per docs.arcium.com
arcium build
arcium localnet  # in one terminal
arcium deploy --provider.cluster localnet
cd app
cp .env.local.example .env.local  # edit if needed
npm install && npm run dev
```

## Architecture

See [CLAUDE.md](./CLAUDE.md) for full architecture notes.

## Tests

```bash
arcium test
```

Runs the full create → vote → finalize cycle against local Surfpool + MPC simulator.
```

**Step 2: Commit**

```bash
git add README.md
git commit -m "docs: rewrite README for hackathon submission with devnet quickstart"
```

---

### Task 21: Record demo (manual)

**Files:** None (produces external artifact)

**Step 1: Write a script for a 90-second demo**

Bullet outline:
1. (10s) "ShadowVote — private DAO voting on Solana, powered by Arcium MPC."
2. (10s) Connect wallet, show empty dashboard.
3. (15s) Init DAO + setup comp_defs.
4. (15s) Create proposal "Should we ship Friday?" with options Yes / No / Defer.
5. (15s) Cast vote — show that the transaction payload is encrypted (open browser dev tools → network tab → highlight ciphertext bytes).
6. (10s) Wait for deadline / finalize.
7. (15s) Reveal plaintext results.

**Step 2: Record (OBS / QuickTime / etc.) and upload to YouTube unlisted.**

**Step 3: Add link to README.**

```bash
# Edit README.md to insert: ## Demo Video → <link>
git add README.md
git commit -m "docs: add demo video link"
```

---

### Task 22: Final hackathon submission checklist

**Files:** None (verification step)

Verify all of these are true before considering the work shipped:

- [ ] `arcium test` passes locally with 0 failures
- [ ] Program deployed to devnet at `$PROGRAM_ID`
- [ ] Frontend `.env.local.example` documents both local and devnet config
- [ ] README has working quickstart, program ID, demo video link
- [ ] All commits pushed to GitHub master
- [ ] Submission form filled out on the Colosseum hackathon site (link in CLAUDE.md references)

**No code change.** This task closes the plan.

---

## Out of scope (do NOT do these unless asked)

- Token-weighted voting UI (slider for vote weight) — handler supports it, UI doesn't expose it
- Multi-DAO discovery (browse other people's DAOs) — every wallet is its own DAO
- Off-chain proposal metadata (IPFS, Arweave) — title/description live on-chain
- Mobile responsive CSS polish
- Tailwind / shadcn migration
- Subscription to account changes for live updates (currently uses manual refresh)
- E2E test harness (Playwright)
- Mainnet-alpha deployment (post-hackathon)

If any of these come up during execution, **stop and ask** rather than expanding scope.
