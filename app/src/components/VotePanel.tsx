import { useState } from "react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import { randomBytes, createHash } from "crypto";
import nacl from "tweetnacl";
import {
  awaitComputationFinalization,
  getCompDefAccOffset,
  getCompDefAccAddress,
  getMXEAccAddress,
  getMXEPublicKey,
  getMempoolAccAddress,
  getExecutingPoolAccAddress,
  getComputationAccAddress,
  getClusterAccAddress,
  getArciumEnv,
  RescueCipher,
  x25519,
} from "@arcium-hq/client";
import { ProposalAccount } from "../hooks/useProposals";

let cachedIdl: any = null;
async function getIdl(): Promise<any> {
  if (cachedIdl) return cachedIdl;
  try {
    cachedIdl = (await import("../idl/shadow_vote.json")).default;
  } catch {
    return null;
  }
  return cachedIdl;
}

function padTo(arr: number[], len: number): number[] {
  const out = new Array(len).fill(0);
  for (let i = 0; i < Math.min(arr.length, len); i++) out[i] = arr[i];
  return out;
}

interface Props {
  proposal: ProposalAccount;
  provider: AnchorProvider;
  programId: PublicKey;
  daoConfigPDA: PublicKey;
  options: string[];
  onVoted: () => void;
}

export function VotePanel({
  proposal,
  provider,
  programId,
  daoConfigPDA,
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
      if (!idl) throw new Error("IDL not found");

      const program = new Program(idl, provider);
      const payer = provider.wallet.publicKey;

      // Derive encryption keys from wallet
      // Note: in a real app, the wallet adapter doesn't expose the secretKey.
      // For hackathon demo, we use signMessage as the entropy source.
      const message = Buffer.from("shadow-vote-encryption-key-v1");
      const signedMessage = await provider.wallet.signMessage(message);
      const hash = createHash("sha256").update(signedMessage).digest();
      const encPrivKey = new Uint8Array(hash.slice(0, 32));
      const encPubKey = x25519.getPublicKey(encPrivKey);

      const mxePubKey = await getMXEPublicKey(provider, programId);
      const sharedSecret = x25519.getSharedSecret(encPrivKey, mxePubKey);
      const nonce = new Uint8Array(randomBytes(16));
      const cipher = new RescueCipher(sharedSecret);

      const choiceCt = cipher.encrypt([BigInt(selected)], nonce);
      const weightCt = cipher.encrypt([1n], nonce); // weight = 1 for non-gated

      // Arcium environment
      const arciumEnv = await getArciumEnv(provider, programId);
      const mxeAddress = getMXEAccAddress(programId);
      const mempoolAddress = getMempoolAccAddress(mxeAddress);
      const executingPoolAddress = getExecutingPoolAccAddress(mxeAddress);
      const clusterAddress = getClusterAccAddress(mxeAddress);

      const addVoteCompDef = getCompDefAccAddress(
        getCompDefAccOffset("add_vote"),
        programId
      );

      const computationOffset = new BN(randomBytes(8));
      const computationAddress = getComputationAccAddress(
        computationOffset,
        mxeAddress
      );

      const [signPDA] = PublicKey.findProgramAddressSync(
        [Buffer.from("sign")],
        programId
      );

      const [receiptPDA] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("receipt"),
          proposal.publicKey.toBuffer(),
          payer.toBuffer(),
        ],
        programId
      );

      await program.methods
        .castVote(
          computationOffset,
          proposal.account.proposalId,
          padTo(Array.from(choiceCt[0]), 32),
          padTo(Array.from(weightCt[0]), 32),
          Array.from(encPubKey),
          Array.from(nonce)
        )
        .accounts({
          payer,
          signPdaAccount: signPDA,
          mxeAccount: mxeAddress,
          mempoolAccount: mempoolAddress,
          executingPool: executingPoolAddress,
          computationAccount: computationAddress,
          compDefAccount: addVoteCompDef,
          clusterAccount: clusterAddress,
          poolAccount: arciumEnv.feePoolAddress,
          arciumClock: arciumEnv.clockAddress,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumEnv.arciumProgramId,
          daoConfig: daoConfigPDA,
          proposal: proposal.publicKey,
          voteReceipt: receiptPDA,
          voterTokenAccount: SystemProgram.programId,
        })
        .rpc();

      // Wait for MPC callback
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
      if (err.message?.includes("already in use")) {
        setError("You have already voted on this proposal.");
        setVoted(true);
      } else {
        setError(err.message || "Vote failed");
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
        <p style={{ color: "#f87171", fontSize: "0.85rem", marginBottom: "0.5rem" }}>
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
