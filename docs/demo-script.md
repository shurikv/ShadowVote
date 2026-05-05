# ShadowVote — 90-second demo video script

Goal: convince judges (Solana Frontier, Privacy track, Arcium engineers on the panel) that the ballot privacy + running-tally privacy + weighted-vote story is real, working, and judging-friendly.

## Setup before you hit record

1. Clean window: browser at `http://localhost:5173`, terminal in the corner showing `arcium localnet` log scrolling, Phantom on Devnet/localhost.
2. Two browser profiles open (or two wallets in Phantom) — you'll cast votes from both.
3. Title slide ready: **ShadowVote — private DAO voting on Solana, powered by Arcium MPC.**

## Beat sheet

### 0:00 – 0:10 | Hook (the Lobby Finance attack)

> *"In 2024, an attacker rented $6.4 million of Arbitrum DAO voting power for nine grand. That's not an exploit — that's the system working as designed. Public on-chain votes are a market for coercion."*

(One slide. Number on screen. No code yet.)

### 0:10 – 0:20 | The fix in one sentence

> *"ShadowVote runs DAO votes inside Arcium MPC. Your choice never leaves your wallet in plaintext. The running tally is encrypted. Only the final result is public — and only after the deadline."*

(Slide: the architecture diagram from the README, ~3 boxes — client → program → MPC cluster.)

### 0:20 – 0:35 | Live: create a proposal

> *"I'm wallet A, the DAO authority. One click to initialize my DAO."*

→ click **Initialize DAO** → toast "DAO created"

> *"Now a proposal: should we ship Friday?"*

→ enter title, three options (Yes / No / Defer), 60-second deadline → submit
→ progress indicator: "Encrypting tally, MPC bootstrap..."

### 0:35 – 0:55 | Live: vote, show the wire

> *"Wallet A votes Yes."*

(Open browser dev tools → Network → highlight the `castVote` transaction's `data` field.)

> *"This is the entire vote: encrypted choice, encrypted weight, sender pubkey, nonce. There is nothing here for an attacker to bribe."*

→ vote completes, MPC callback fires, encrypted_tally on-chain updates (random-looking bytes).

> *"Switch wallets. Wallet B votes Defer."*

→ second vote in <10s.

### 0:55 – 1:15 | Live: finalize, reveal

> *"Deadline hits. I click Finalize. The on-chain handler checks `Clock::get() ≥ deadline` — if it's even one second early, this fails. Then it queues the reveal_results MPC computation."*

→ click **Finalize & Reveal Results** → ~5–10s wait → results chart renders.

> *"And there are the plaintext counts. Yes: 1. No: 0. Defer: 1. Same correctness as a public vote, none of the privacy cost."*

### 1:15 – 1:30 | Differentiation + close

(Three-row table on screen — Cicada, base Arcium voting example, ShadowVote.)

> *"Cicada gave you ballot privacy with time-lock puzzles. The base Arcium voting example gave you encrypted ballots. ShadowVote adds running-tally privacy, weighted token-gated voting, and multi-proposal DAO config — three things that are hard or impossible in pure ZK. Built for Solana Frontier on Solana + Arcium. Code link below."*

(Outro slide: GitHub URL, devnet program ID, "built for Solana Frontier 2026.")

## Recording tips

- Cap at 90 seconds. Judges scrub. Anything longer gets skipped past.
- Hard cut between Lobby Finance hook and demo start; no transitions, no music intro.
- Browser dev tools matter. Showing the encrypted bytes on the wire is the moment that earns belief.
- If MPC compute takes 10+ seconds, jump-cut. The wait isn't the story.
- **Subtitles on.** Audio fails ~30% of the time on judging machines.

## Outro CTA (PR description / submission form)

```
ShadowVote — private DAO voting on Solana with Arcium MPC.

3/3 integration tests green: create proposal → 3 encrypted votes → finalize → plaintext results [1, 1, 1, 0, ...].

Code: https://github.com/<you>/ShadowVote
Demo: <video link>
Devnet: <program ID + Explorer link>

Differentiation: ballot privacy + running-tally privacy + weighted token-gated voting in one program. Cicada has 1, base Arcium voting has 1.5, we have 3.
```
