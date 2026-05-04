use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct DaoConfig {
    pub authority: Pubkey,
    /// SPL token mint for gating. Pubkey::default() means open (no gating).
    pub token_mint: Pubkey,
    /// Minimum voting duration in seconds.
    pub min_voting_period: i64,
    /// Auto-increment counter for proposal IDs.
    pub proposal_count: u64,
    pub bump: u8,
}
