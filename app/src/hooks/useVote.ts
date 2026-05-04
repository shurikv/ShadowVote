import { useState } from "react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import { AnchorProvider, Program, BN } from "@coral-xyz/anchor";
import { randomBytes } from "crypto";
import {
  awaitComputationFinalization,
  getCompDefAccOffset,
  getCompDefAccAddress,
  getMXEAccAddress,
  getMempoolAccAddress,
  getExecutingPoolAccAddress,
  getComputationAccAddress,
  getClusterAccAddress,
  getArciumEnv,
} from "@arcium-hq/client";
import { useArcium, EncryptedVote } from "./useArcium";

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

export function useVote(
  provider: AnchorProvider | null,
  programId: PublicKey,
  walletKeypair: anchor.web3.Keypair | null
) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { encrypt, isReady } = useArcium(provider, programId, walletKeypair);

  async function castVote(
    proposalPDA: PublicKey,
    proposalId: BN,
    daoConfigPDA: PublicKey,
    choice: number,
    weight: bigint
  ) {
    if (!provider || !isReady) {
      setError("Wallet not connected");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const idl = await getIdl();
      if (!idl) throw new Error("IDL not found");

      const program = new Program(idl, provider);
      const payer = provider.wallet.publicKey;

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
        [Buffer.from("receipt"), proposalPDA.toBuffer(), payer.toBuffer()],
        programId
      );

      // Encrypt vote
      const encrypted: EncryptedVote = await encrypt(choice, weight);

      await program.methods
        .castVote(
          computationOffset,
          proposalId,
          encrypted.choiceCiphertext,
          encrypted.weightCiphertext,
          encrypted.publicKey,
          encrypted.nonce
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
          proposal: proposalPDA,
          voteReceipt: receiptPDA,
          voterTokenAccount: SystemProgram.programId, // dummy for non-gated DAOs
        })
        .rpc();

      // Wait for MPC callback
      await awaitComputationFinalization(
        provider,
        computationOffset,
        programId,
        "confirmed"
      );
    } catch (err: any) {
      console.error("Vote failed:", err);
      setError(err.message || "Vote failed");
    } finally {
      setLoading(false);
    }
  }

  return { castVote, loading, error };
}
