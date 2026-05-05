import { useState } from "react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import { randomBytes, createHash } from "crypto";
import {
  awaitComputationFinalization,
  getComputationAccAddress,
  getMXEPublicKey,
  RescueCipher,
  x25519,
} from "@arcium-hq/client";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { ProposalAccount } from "../hooks/useProposals";
import { buildArciumContext, compDefAccount, padTo } from "../lib/arcium";

let cachedIdl: any = null;
async function getIdl(): Promise<any> {
  if (cachedIdl) return cachedIdl;
  cachedIdl = (await import("../idl/shadow_vote.json")).default;
  return cachedIdl;
}

interface Props {
  proposal: ProposalAccount;
  provider: AnchorProvider;
  programId: PublicKey;
  daoConfigPDA: PublicKey;
  /** DAO's gating mint, or PublicKey.default if the DAO is open. */
  daoTokenMint: PublicKey;
  options: string[];
  onVoted: () => void;
}

export function VotePanel({
  proposal,
  provider,
  programId,
  daoConfigPDA,
  daoTokenMint,
  options,
  onVoted,
}: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voted, setVoted] = useState(false);

  async function handleVote() {
    if (selected === null) return;
    setLoading(true);
    setError(null);

    try {
      const idl = await getIdl();
      const program = new Program(idl, provider);
      const payer = provider.wallet.publicKey;

      // Wallet adapters never expose the secret key, so we derive a
      // per-wallet X25519 keypair from a deterministic signMessage hash.
      const message = Buffer.from("shadow-vote-encryption-key-v1");
      // signMessage is on the underlying adapter, not on AnchorProvider.wallet.
      const signMessage = (provider.wallet as any).signMessage as
        | ((msg: Uint8Array) => Promise<Uint8Array>)
        | undefined;
      if (!signMessage) {
        throw new Error("Connected wallet does not support signMessage");
      }
      const signed = await signMessage(message);
      const hash = createHash("sha256").update(signed).digest();
      const encPrivKey = new Uint8Array(hash.slice(0, 32));
      const encPubKey = x25519.getPublicKey(encPrivKey);

      const mxePubKey = await getMXEPublicKey(provider, programId);
      if (!mxePubKey) throw new Error("MXE public key not yet provisioned");
      const sharedSecret = x25519.getSharedSecret(encPrivKey, mxePubKey);
      const nonce = new Uint8Array(randomBytes(16));
      const cipher = new RescueCipher(sharedSecret);

      // Pack [choice, weight] into a single two-element RescueCipher stream
      // (the encrypted-ix expects them aligned in the same payload).
      const voteCt = cipher.encrypt([BigInt(selected), 1n], nonce);

      const ax = buildArciumContext(programId);
      const computationOffset = new BN(randomBytes(8));
      const computationAccount = getComputationAccAddress(
        ax.clusterOffset,
        computationOffset
      );

      const [receiptPDA] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("receipt"),
          proposal.publicKey.toBuffer(),
          payer.toBuffer(),
        ],
        programId
      );

      // Token-gated DAOs verify that voter holds the gating token; the
      // handler reads the voter's ATA. For open DAOs (token_mint default)
      // any account works because the handler skips the check.
      const isGated = !daoTokenMint.equals(PublicKey.default);
      const voterTokenAccount = isGated
        ? getAssociatedTokenAddressSync(daoTokenMint, payer)
        : SystemProgram.programId;

      await program.methods
        .castVote(
          computationOffset,
          proposal.account.proposalId,
          padTo(Array.from(voteCt[0]), 32),
          padTo(Array.from(voteCt[1]), 32),
          Array.from(encPubKey),
          Array.from(nonce)
        )
        .accounts({
          payer,
          mxeAccount: ax.mxeAccount,
          mempoolAccount: ax.mempoolAccount,
          executingPool: ax.executingPool,
          computationAccount,
          compDefAccount: compDefAccount(programId, "add_vote"),
          clusterAccount: ax.clusterAccount,
          poolAccount: ax.poolAccount,
          clockAccount: ax.clockAccount,
          systemProgram: SystemProgram.programId,
          arciumProgram: ax.arciumProgramId,
          daoConfig: daoConfigPDA,
          proposal: proposal.publicKey,
          voteReceipt: receiptPDA,
          voterTokenAccount,
        })
        .rpc();

      await awaitComputationFinalization(
        provider,
        computationOffset,
        programId,
        "confirmed"
      );

      setVoted(true);
      onVoted();
    } catch (err: any) {
      console.error("Vote failed:", err);
      if (String(err?.message ?? "").includes("already in use")) {
        setError("You have already voted on this proposal.");
        setVoted(true);
      } else {
        setError(err?.message ?? "Vote failed");
      }
    } finally {
      setLoading(false);
    }
  }

  if (voted) {
    return (
      <div className="vote-panel">
        <p className="vote-status">Your encrypted vote has been recorded.</p>
      </div>
    );
  }

  return (
    <div className="vote-panel">
      <div className="vote-options">
        {options.map((opt, i) => (
          <label
            key={i}
            className={`vote-option ${selected === i ? "selected" : ""}`}
          >
            <input
              type="radio"
              name={`vote-${proposal.publicKey.toBase58()}`}
              checked={selected === i}
              onChange={() => setSelected(i)}
              disabled={loading}
            />
            {opt}
          </label>
        ))}
      </div>

      {error && (
        <p
          style={{
            color: "#f87171",
            fontSize: "0.85rem",
            marginBottom: "0.5rem",
          }}
        >
          {error}
        </p>
      )}

      <button
        className="btn btn-vote"
        onClick={handleVote}
        disabled={selected === null || loading}
      >
        {loading ? "Encrypting & submitting..." : "Cast Encrypted Vote"}
      </button>
    </div>
  );
}
