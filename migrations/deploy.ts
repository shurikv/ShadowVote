import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { ShadowVote } from "../target/types/shadow_vote";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { readFileSync } from "fs";
import path from "path";
import {
  getArciumProgramId,
  getCompDefAccAddress,
  getCompDefAccOffset,
  getMXEAccAddress,
  uploadCircuit,
} from "@arcium-hq/client";

// MXE LUT and LUT program addresses required by init_comp_def in
// arcium-anchor 0.9.6. The MXE LUT is provisioned at genesis on
// localnet and at first deploy on devnet/mainnet.
const LUT_PROGRAM_ID = new PublicKey(
  "AddressLookupTab1e1111111111111111111111111"
);
const MXE_LUT_ADDRESS = new PublicKey(
  "321ePuwEj5AJLSTHYYA21a6VJowrdTtAuqkvARnJAEf2"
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

  console.log(`Bootstrapping ${program.programId.toBase58()}...`);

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
          addressLookupTable: MXE_LUT_ADDRESS,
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
    const sigs = await uploadCircuit(
      provider,
      name,
      program.programId,
      new Uint8Array(rawCircuit),
      false
    );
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
