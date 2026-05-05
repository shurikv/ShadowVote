import { PublicKey } from "@solana/web3.js";
import {
  getArciumEnv,
  getArciumProgramId,
  getCompDefAccAddress,
  getCompDefAccOffset,
  getMXEAccAddress,
  getMempoolAccAddress,
  getExecutingPoolAccAddress,
  getClusterAccAddress,
  getFeePoolAccAddress,
  getClockAccAddress,
} from "@arcium-hq/client";

// MXE LUT and LUT program addresses required by the new init_comp_def CPI
// surface (arcium-anchor 0.9.6). The MXE LUT is provisioned at genesis by
// `arcium localnet`/`arcium deploy`; this is its canonical localnet address
// (the same value also appears in artifacts/mxe_lut_acc.json after build).
export const LUT_PROGRAM_ID = new PublicKey(
  "AddressLookupTab1e1111111111111111111111111"
);
export const MXE_LUT_ADDRESS = new PublicKey(
  "321ePuwEj5AJLSTHYYA21a6VJowrdTtAuqkvARnJAEf2"
);

/**
 * `getCompDefAccOffset` returns a 4-byte little-endian Uint8Array; the matching
 * `getCompDefAccAddress` parameter wants the value as a u32 number.
 */
export function compDefOffsetU32(circuitName: string): number {
  const bytes = getCompDefAccOffset(circuitName);
  return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
}

/** Bundle of every static + cluster-relative account a queue_computation tx needs. */
export interface ArciumContext {
  arciumProgramId: PublicKey;
  clusterOffset: number;
  mxeAccount: PublicKey;
  mempoolAccount: PublicKey;
  executingPool: PublicKey;
  clusterAccount: PublicKey;
  poolAccount: PublicKey;
  clockAccount: PublicKey;
}

export function buildArciumContext(programId: PublicKey): ArciumContext {
  const env = getArciumEnv();
  const clusterOffset = env.arciumClusterOffset;
  return {
    arciumProgramId: getArciumProgramId(),
    clusterOffset,
    mxeAccount: getMXEAccAddress(programId),
    mempoolAccount: getMempoolAccAddress(clusterOffset),
    executingPool: getExecutingPoolAccAddress(clusterOffset),
    clusterAccount: getClusterAccAddress(clusterOffset),
    poolAccount: getFeePoolAccAddress(),
    clockAccount: getClockAccAddress(),
  };
}

export function compDefAccount(
  programId: PublicKey,
  circuitName: string
): PublicKey {
  return getCompDefAccAddress(programId, compDefOffsetU32(circuitName));
}

export function padTo(arr: number[] | Uint8Array, len: number): number[] {
  const out = new Array(len).fill(0);
  const src = arr instanceof Uint8Array ? Array.from(arr) : arr;
  for (let i = 0; i < Math.min(src.length, len); i++) out[i] = src[i];
  return out;
}
