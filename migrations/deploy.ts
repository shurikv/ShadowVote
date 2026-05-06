import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import { ShadowVote } from "../target/types/shadow_vote";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { readFileSync } from "fs";
import path from "path";
import {
  getArciumProgram,
  getArciumProgramId,
  getCompDefAccAddress,
  getCompDefAccOffset,
  getLookupTableAddress,
  getMXEAccAddress,
  uploadCircuit,
} from "@arcium-hq/client";

const LUT_PROGRAM_ID = new PublicKey(
  "AddressLookupTab1e1111111111111111111111111"
);

function compDefOffsetU32(circuitName: string): number {
  const bytes = getCompDefAccOffset(circuitName);
  return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
}

const CIRCUITS: Array<[string, "initInitTallyCompDef" | "initAddVoteCompDef" | "initRevealResultsCompDef"]> = [
  ["init_tally", "initInitTallyCompDef"],
  ["add_vote", "initAddVoteCompDef"],
  ["reveal_results", "initRevealResultsCompDef"],
];

module.exports = async function (provider: anchor.AnchorProvider) {
  anchor.setProvider(provider);
  const program = anchor.workspace.ShadowVote as Program<ShadowVote>;
  const payer = provider.wallet.publicKey;
  const arciumProgramId = getArciumProgramId();
  const mxeAccount = getMXEAccAddress(program.programId);

  // The MXE LUT lives at a per-deployment address derived from the MXE's
  // lutOffsetSlot (set at `arcium deploy` time, frozen on the MXE account).
  // Fetch it from the chain rather than hardcoding.
  const arciumProgram = getArciumProgram(provider);
  const mxe: any = await arciumProgram.account.mxeAccount.fetch(mxeAccount);
  const lutOffsetSlot: BN = mxe.lutOffsetSlot;
  const mxeLutAddress = getLookupTableAddress(
    program.programId,
    lutOffsetSlot
  );

  console.log(`Bootstrapping ${program.programId.toBase58()}...`);
  console.log(`  MXE: ${mxeAccount.toBase58()}`);
  console.log(`  MXE LUT (slot ${lutOffsetSlot.toString()}): ${mxeLutAddress.toBase58()}`);

  for (const [name, method] of CIRCUITS) {
    const compDefAccount = getCompDefAccAddress(
      program.programId,
      compDefOffsetU32(name)
    );

    try {
      await (program.methods as any)[method]()
        .accounts({
          payer,
          mxeAccount,
          compDefAccount,
          addressLookupTable: mxeLutAddress,
          lutProgram: LUT_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
          arciumProgram: arciumProgramId,
        })
        .rpc();
      console.log(`  ✓ init_comp_def: ${name}`);
    } catch (e: any) {
      const msg = e?.message ?? "";
      if (msg.includes("already in use") || msg.includes("custom program error: 0x0")) {
        console.log(`  = comp_def ${name} already initialized; skipping init`);
      } else {
        throw e;
      }
    }

    // uploadCircuit() is idempotent — it skips work if the circuit is
    // already finalized on-chain (state !== 'OnchainPending').
    const rawCircuit = readFileSync(
      path.resolve(__dirname, "..", "build", `${name}.arcis`)
    );
    // Public devnet RPC rate-limits and flakes on chunked uploads:
    // - Throttle chunkSize way down from the default 500 to dodge 429s.
    // - Wrap in a retry loop because finalize txs frequently fail with
    //   "Blockhash not found" when the upload phase runs slowly. The
    //   uploadCircuit call is idempotent — already-finalized circuits
    //   short-circuit, already-written chunks are skipped via
    //   EmbiggenRawCircuitAcc length checks.
    let sigs: string[] = [];
    let lastErr: any = null;
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        sigs = await uploadCircuit(
          provider,
          name,
          program.programId,
          new Uint8Array(rawCircuit),
          false,
          5
        );
        lastErr = null;
        break;
      } catch (e: any) {
        lastErr = e;
        const msg = String(e?.message ?? "");
        const transient =
          msg.includes("Blockhash not found") ||
          msg.includes("Too Many Requests") ||
          msg.includes("429") ||
          msg.includes("not confirmed in") ||
          msg.includes("TransactionExpired");
        if (!transient) throw e;
        console.log(
          `  ! upload ${name} attempt ${attempt}/5 hit transient RPC error: ${msg.slice(0, 60)}; retrying`
        );
        await new Promise((r) => setTimeout(r, 5_000 * attempt));
      }
    }
    if (lastErr) throw lastErr;
    if (sigs.length === 0) {
      console.log(`  = circuit ${name} already finalized; skipping upload`);
    } else {
      console.log(
        `  ✓ uploaded + finalized circuit: ${name} (${sigs.length} txs)`
      );
    }
  }

  console.log(`Done. Program: ${program.programId.toBase58()}`);
};
