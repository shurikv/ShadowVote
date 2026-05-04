use anchor_lang::prelude::*;

/// Existence of this PDA means the voter already voted on this proposal.
/// No vote data is stored — only the bump for PDA derivation.
#[account]
#[derive(InitSpace)]
pub struct VoteReceipt {
    pub bump: u8,
}
