#![allow(unexpected_cfgs)]

use anchor_lang::prelude::*;
use arcium_anchor::prelude::*;

pub mod constants;
pub mod errors;
pub mod handlers;
pub mod state;

use constants::*;
use errors::ShadowVoteError;
use state::*;

// Re-export handler account structs so Anchor can find them
pub use handlers::callbacks::{AddVoteCallback, InitTallyCallback, RevealResultsCallback};
pub use handlers::cast_vote::CastVote;
pub use handlers::create_proposal::CreateProposal;
pub use handlers::finalize_proposal::FinalizeProposal;
pub use handlers::init_dao::InitDao;

declare_id!("11111111111111111111111111111111");

#[arcium_program]
pub mod shadow_vote {
    use super::*;

    // =====================================================================
    // DAO
    // =====================================================================

    pub fn init_dao(
        ctx: Context<InitDao>,
        token_mint: Pubkey,
        min_voting_period: i64,
    ) -> Result<()> {
        handlers::init_dao::handler(ctx, token_mint, min_voting_period)
    }

    // =====================================================================
    // Computation Definition Init (one-time setup per encrypted instruction)
    // =====================================================================

    pub fn init_init_tally_comp_def(ctx: Context<InitInitTallyCompDef>) -> Result<()> {
        init_comp_def(ctx.accounts, None, None)?;
        Ok(())
    }

    pub fn init_add_vote_comp_def(ctx: Context<InitAddVoteCompDef>) -> Result<()> {
        init_comp_def(ctx.accounts, None, None)?;
        Ok(())
    }

    pub fn init_reveal_results_comp_def(ctx: Context<InitRevealResultsCompDef>) -> Result<()> {
        init_comp_def(ctx.accounts, None, None)?;
        Ok(())
    }

    // =====================================================================
    // Proposal
    // =====================================================================

    pub fn create_proposal(
        ctx: Context<CreateProposal>,
        computation_offset: u64,
        title: String,
        description: String,
        options: Vec<String>,
        duration: i64,
    ) -> Result<()> {
        handlers::create_proposal::handler(
            ctx,
            computation_offset,
            title,
            description,
            options,
            duration,
        )
    }

    #[arcium_callback(encrypted_ix = "init_tally")]
    pub fn init_tally_callback(
        ctx: Context<InitTallyCallback>,
        output: SignedComputationOutputs<InitTallyOutput>,
    ) -> Result<()> {
        let encrypted_output = output
            .verify_output(
                &ctx.accounts.cluster_account,
                &ctx.accounts.computation_account,
            )
            .map_err(|_| ShadowVoteError::AbortedComputation)?
            .field_0;

        let proposal = &mut ctx.accounts.proposal;
        for i in 0..10 {
            proposal.encrypted_tally[i] = encrypted_output.ciphertexts[i];
        }
        proposal.tally_nonce = encrypted_output.nonce;
        proposal.initialized = true;
        Ok(())
    }

    // =====================================================================
    // Voting
    // =====================================================================

    pub fn cast_vote(
        ctx: Context<CastVote>,
        computation_offset: u64,
        proposal_id: u64,
        choice_ciphertext: [u8; 32],
        weight_ciphertext: [u8; 32],
        vote_encryption_pubkey: [u8; 32],
        vote_nonce: [u8; 16],
    ) -> Result<()> {
        handlers::cast_vote::handler(
            ctx,
            computation_offset,
            proposal_id,
            choice_ciphertext,
            weight_ciphertext,
            vote_encryption_pubkey,
            vote_nonce,
        )
    }

    #[arcium_callback(encrypted_ix = "add_vote")]
    pub fn add_vote_callback(
        ctx: Context<AddVoteCallback>,
        output: SignedComputationOutputs<AddVoteOutput>,
    ) -> Result<()> {
        let encrypted_output = output
            .verify_output(
                &ctx.accounts.cluster_account,
                &ctx.accounts.computation_account,
            )
            .map_err(|_| ShadowVoteError::AbortedComputation)?
            .field_0;

        let proposal = &mut ctx.accounts.proposal;
        for i in 0..10 {
            proposal.encrypted_tally[i] = encrypted_output.ciphertexts[i];
        }
        proposal.tally_nonce = encrypted_output.nonce;
        Ok(())
    }

    // =====================================================================
    // Finalize
    // =====================================================================

    pub fn finalize_proposal(
        ctx: Context<FinalizeProposal>,
        computation_offset: u64,
        proposal_id: u64,
    ) -> Result<()> {
        handlers::finalize_proposal::handler(ctx, computation_offset, proposal_id)
    }

    #[arcium_callback(encrypted_ix = "reveal_results")]
    pub fn reveal_results_callback(
        ctx: Context<RevealResultsCallback>,
        output: SignedComputationOutputs<RevealResultsOutput>,
    ) -> Result<()> {
        let result = output
            .verify_output(
                &ctx.accounts.cluster_account,
                &ctx.accounts.computation_account,
            )
            .map_err(|_| ShadowVoteError::AbortedComputation)?
            .field_0;

        let proposal = &mut ctx.accounts.proposal;
        proposal.results = result.counts;
        proposal.status = ProposalStatus::Finalized;
        Ok(())
    }
}

// =========================================================================
// Computation Definition Init account structs (outside arcium_program module)
// =========================================================================

#[init_computation_definition_accounts("init_tally", payer)]
#[derive(Accounts)]
pub struct InitInitTallyCompDef<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init_if_needed,
        space = 9,
        payer = payer,
        seeds = [&SIGN_PDA_SEED],
        bump,
        address = derive_sign_pda!(),
    )]
    pub sign_pda_account: Account<'info, ArciumSignerAccount>,
    #[account(address = derive_mxe_pda!())]
    pub mxe_account: Account<'info, MXEAccount>,
    #[account(mut)]
    /// CHECK: comp_def_account
    pub comp_def_account: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub arcium_program: Program<'info, Arcium>,
}

#[init_computation_definition_accounts("add_vote", payer)]
#[derive(Accounts)]
pub struct InitAddVoteCompDef<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init_if_needed,
        space = 9,
        payer = payer,
        seeds = [&SIGN_PDA_SEED],
        bump,
        address = derive_sign_pda!(),
    )]
    pub sign_pda_account: Account<'info, ArciumSignerAccount>,
    #[account(address = derive_mxe_pda!())]
    pub mxe_account: Account<'info, MXEAccount>,
    #[account(mut)]
    /// CHECK: comp_def_account
    pub comp_def_account: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub arcium_program: Program<'info, Arcium>,
}

#[init_computation_definition_accounts("reveal_results", payer)]
#[derive(Accounts)]
pub struct InitRevealResultsCompDef<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init_if_needed,
        space = 9,
        payer = payer,
        seeds = [&SIGN_PDA_SEED],
        bump,
        address = derive_sign_pda!(),
    )]
    pub sign_pda_account: Account<'info, ArciumSignerAccount>,
    #[account(address = derive_mxe_pda!())]
    pub mxe_account: Account<'info, MXEAccount>,
    #[account(mut)]
    /// CHECK: comp_def_account
    pub comp_def_account: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub arcium_program: Program<'info, Arcium>,
}
