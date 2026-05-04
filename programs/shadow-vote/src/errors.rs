use anchor_lang::prelude::*;

#[error_code]
pub enum ShadowVoteError {
    #[msg("Invalid authority")]
    InvalidAuthority,
    #[msg("The computation was aborted")]
    AbortedComputation,
    #[msg("MXE cluster not set")]
    ClusterNotSet,
    #[msg("Voting period has not ended yet")]
    VotingNotEnded,
    #[msg("Voting period has ended")]
    VotingEnded,
    #[msg("Proposal is not active")]
    ProposalNotActive,
    #[msg("Insufficient token balance to vote")]
    InsufficientTokens,
    #[msg("Too many options (max 10)")]
    TooManyOptions,
    #[msg("Too few options (min 2)")]
    TooFewOptions,
    #[msg("Voting period too short")]
    VotingPeriodTooShort,
    #[msg("Proposal tally not yet initialized")]
    ProposalNotInitialized,
    #[msg("Invalid token mint")]
    InvalidTokenMint,
}
