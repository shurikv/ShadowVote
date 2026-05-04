import { useState } from "react";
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
  provider: AnchorProvider;
  programId: PublicKey;
  daoConfigPDA: PublicKey;
  onCreated: () => void;
}

export function CreateProposal({
  provider,
  programId,
  daoConfigPDA,
  onCreated,
}: Props) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [durationMinutes, setDurationMinutes] = useState(5);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addOption() {
    if (options.length < 10) setOptions([...options, ""]);
  }

  function removeOption(idx: number) {
    if (options.length > 2) setOptions(options.filter((_, i) => i !== idx));
  }

  function updateOption(idx: number, value: string) {
    const next = [...options];
    next[idx] = value;
    setOptions(next);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const idl = await getIdl();
      if (!idl) throw new Error("IDL not found — build the program first");

      const program = new Program(idl, provider);
      const payer = provider.wallet.publicKey;

      // Fetch current proposal count to derive PDA
      const dao: any = await program.account.daoConfig.fetch(daoConfigPDA);
      const proposalCount: BN = dao.proposalCount;

      const [proposalPDA] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("proposal"),
          daoConfigPDA.toBuffer(),
          proposalCount.toArrayLike(Buffer, "le", 8),
        ],
        programId
      );

      // Arcium environment
      const arciumEnv = await getArciumEnv(provider, programId);
      const mxeAddress = getMXEAccAddress(programId);
      const mempoolAddress = getMempoolAccAddress(mxeAddress);
      const executingPoolAddress = getExecutingPoolAccAddress(mxeAddress);
      const clusterAddress = getClusterAccAddress(mxeAddress);

      const initTallyCompDef = getCompDefAccAddress(
        getCompDefAccOffset("init_tally"),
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

      const filteredOptions = options.filter((o) => o.trim().length > 0);
      if (filteredOptions.length < 2) {
        throw new Error("At least 2 options required");
      }

      const durationSeconds = durationMinutes * 60;

      await program.methods
        .createProposal(
          computationOffset,
          title,
          description,
          filteredOptions,
          new BN(durationSeconds)
        )
        .accounts({
          payer,
          signPdaAccount: signPDA,
          mxeAccount: mxeAddress,
          mempoolAccount: mempoolAddress,
          executingPool: executingPoolAddress,
          computationAccount: computationAddress,
          compDefAccount: initTallyCompDef,
          clusterAccount: clusterAddress,
          poolAccount: arciumEnv.feePoolAddress,
          arciumClock: arciumEnv.clockAddress,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumEnv.arciumProgramId,
          daoConfig: daoConfigPDA,
          proposal: proposalPDA,
        })
        .rpc();

      // Wait for init_tally MPC callback
      await awaitComputationFinalization(
        provider,
        computationOffset,
        programId,
        "confirmed"
      );

      onCreated();
    } catch (err: any) {
      console.error("Create proposal failed:", err);
      setError(err.message || "Failed to create proposal");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="create-form" onSubmit={handleSubmit}>
      <h3>New Proposal</h3>

      <div className="form-group">
        <label>Title</label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What should we decide?"
          maxLength={64}
          required
        />
      </div>

      <div className="form-group">
        <label>Description</label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Provide context for voters..."
          maxLength={256}
        />
      </div>

      <div className="form-group">
        <label>Options (2-10)</label>
        <div className="options-list">
          {options.map((opt, i) => (
            <div className="option-row" key={i}>
              <input
                type="text"
                value={opt}
                onChange={(e) => updateOption(i, e.target.value)}
                placeholder={`Option ${i + 1}`}
                maxLength={32}
                required
              />
              {options.length > 2 && (
                <button type="button" onClick={() => removeOption(i)}>
                  x
                </button>
              )}
            </div>
          ))}
        </div>
        {options.length < 10 && (
          <button type="button" className="add-option-btn" onClick={addOption}>
            + Add option
          </button>
        )}
      </div>

      <div className="form-group">
        <label>Voting duration (minutes)</label>
        <input
          type="number"
          value={durationMinutes}
          onChange={(e) => setDurationMinutes(Number(e.target.value))}
          min={1}
          max={10080}
        />
      </div>

      {error && <p style={{ color: "#f87171", fontSize: "0.85rem" }}>{error}</p>}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? "Creating..." : "Create Proposal"}
        </button>
      </div>
    </form>
  );
}
