import { useEffect, useState } from "react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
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
import { VotePanel } from "./VotePanel";
import { ResultsChart } from "./ResultsChart";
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

interface Props {
  proposal: ProposalAccount;
  provider: AnchorProvider;
  programId: PublicKey;
  daoConfigPDA: PublicKey;
  onUpdate: () => void;
}

export function ProposalCard({
  proposal,
  provider,
  programId,
  daoConfigPDA,
  onUpdate,
}: Props) {
  const p = proposal.account;
  const isFinalized = "finalized" in (p.status || {});
  const isActive = !isFinalized;
  const deadline = p.deadline.toNumber() * 1000;
  const [timeLeft, setTimeLeft] = useState("");
  const [canFinalize, setCanFinalize] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  // Countdown timer
  useEffect(() => {
    function update() {
      const now = Date.now();
      const diff = deadline - now;
      if (diff <= 0) {
        setTimeLeft("Ended");
        setCanFinalize(isActive && p.initialized);
        return;
      }
      setCanFinalize(false);
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setTimeLeft(
        h > 0 ? `${h}h ${m}m ${s}s` : m > 0 ? `${m}m ${s}s` : `${s}s`
      );
    }
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [deadline, isActive, p.initialized]);

  async function handleFinalize() {
    setFinalizing(true);
    try {
      const idl = await getIdl();
      if (!idl) throw new Error("IDL not found");

      const program = new Program(idl, provider);
      const payer = provider.wallet.publicKey;

      const arciumEnv = await getArciumEnv(provider, programId);
      const mxeAddress = getMXEAccAddress(programId);
      const mempoolAddress = getMempoolAccAddress(mxeAddress);
      const executingPoolAddress = getExecutingPoolAccAddress(mxeAddress);
      const clusterAddress = getClusterAccAddress(mxeAddress);

      const revealCompDef = getCompDefAccAddress(
        getCompDefAccOffset("reveal_results"),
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

      await program.methods
        .finalizeProposal(computationOffset, p.proposalId)
        .accounts({
          payer,
          signPdaAccount: signPDA,
          mxeAccount: mxeAddress,
          mempoolAccount: mempoolAddress,
          executingPool: executingPoolAddress,
          computationAccount: computationAddress,
          compDefAccount: revealCompDef,
          clusterAccount: clusterAddress,
          poolAccount: arciumEnv.feePoolAddress,
          arciumClock: arciumEnv.clockAddress,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumEnv.arciumProgramId,
          daoConfig: daoConfigPDA,
          proposal: proposal.publicKey,
        })
        .rpc();

      await awaitComputationFinalization(
        provider,
        computationOffset,
        programId,
        "confirmed"
      );

      onUpdate();
    } catch (err: any) {
      console.error("Finalize failed:", err);
    } finally {
      setFinalizing(false);
    }
  }

  const usedOptions = p.options.slice(0, p.numOptions);

  return (
    <div className="proposal-card">
      <div className="proposal-card-header">
        <h3>{p.title}</h3>
        <span className={`status-badge ${isFinalized ? "finalized" : "active"}`}>
          {isFinalized ? "Finalized" : "Active"}
        </span>
      </div>

      {p.description && (
        <p className="proposal-description">{p.description}</p>
      )}

      <div className="proposal-meta">
        <span>Votes: {p.totalVotes.toNumber()}</span>
        <span>Options: {p.numOptions}</span>
        <span>{isFinalized ? "Completed" : `Time left: ${timeLeft}`}</span>
      </div>

      {isFinalized ? (
        <ResultsChart
          options={usedOptions}
          results={p.results.slice(0, p.numOptions).map((r: BN) => r.toNumber())}
        />
      ) : p.initialized ? (
        <>
          <VotePanel
            proposal={proposal}
            provider={provider}
            programId={programId}
            daoConfigPDA={daoConfigPDA}
            options={usedOptions}
            onVoted={onUpdate}
          />
          {canFinalize && (
            <button
              className="btn btn-finalize"
              onClick={handleFinalize}
              disabled={finalizing}
              style={{ marginTop: "0.75rem" }}
            >
              {finalizing ? "Finalizing..." : "Finalize & Reveal Results"}
            </button>
          )}
        </>
      ) : (
        <p className="vote-status">Initializing encrypted tally...</p>
      )}
    </div>
  );
}
