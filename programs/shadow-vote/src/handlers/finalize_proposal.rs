use anchor_lang::prelude::*;
use arcium_anchor::prelude::*;
use arcium_client::idl::arcium::types::CallbackAccount;

use crate::constants::*;
use crate::errors::ErrorCode;
use crate::handlers::callbacks::RevealResultsCallback;
use crate::state::*;
use crate::{ArciumSignerAccount, ID, ID_CONST};

#[queue_computation_accounts("reveal_results", payer)]
#[derive(Accounts)]
#[instruction(computation_offset: u64, proposal_id: u64)]
pub struct FinalizeProposal<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    // ---- Standard Arcium accounts ----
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
    pub mxe_account: Box<Account<'info, MXEAccount>>,

    #[account(mut, address = derive_mempool_pda!(mxe_account, ErrorCode::ClusterNotSet))]
    /// CHECK: mempool_account
    pub mempool_account: UncheckedAccount<'info>,

    #[account(mut, address = derive_execpool_pda!(mxe_account, ErrorCode::ClusterNotSet))]
    /// CHECK: executing_pool
    pub executing_pool: UncheckedAccount<'info>,

    #[account(mut, address = derive_comp_pda!(computation_offset, mxe_account, ErrorCode::ClusterNotSet))]
    /// CHECK: computation_account
    pub computation_account: UncheckedAccount<'info>,

    #[account(address = derive_comp_def_pda!(COMP_DEF_OFFSET_REVEAL_RESULTS))]
    pub comp_def_account: Box<Account<'info, ComputationDefinitionAccount>>,

    #[account(mut, address = derive_cluster_pda!(mxe_account, ErrorCode::ClusterNotSet))]
    pub cluster_account: Box<Account<'info, Cluster>>,

    #[account(mut, address = ARCIUM_FEE_POOL_ACCOUNT_ADDRESS)]
    pub pool_account: Box<Account<'info, FeePool>>,

    #[account(mut, address = ARCIUM_CLOCK_ACCOUNT_ADDRESS)]
    pub clock_account: Box<Account<'info, ClockAccount>>,

    pub system_program: Program<'info, System>,
    pub arcium_program: Program<'info, Arcium>,

    // ---- Custom accounts ----
    #[account(
        seeds = [b"dao", dao_config.authority.as_ref()],
        bump = dao_config.bump,
        constraint = dao_config.key() == proposal.dao @ ErrorCode::InvalidAuthority,
    )]
    pub dao_config: Box<Account<'info, DaoConfig>>,

    #[account(
        mut,
        seeds = [
            b"proposal",
            dao_config.key().as_ref(),
            &proposal_id.to_le_bytes(),
        ],
        bump = proposal.bump,
    )]
    pub proposal: Box<Account<'info, Proposal>>,
}

pub fn handler(
    ctx: Context<FinalizeProposal>,
    computation_offset: u64,
    _proposal_id: u64,
) -> Result<()> {
    let proposal = &ctx.accounts.proposal;
    let clock = Clock::get()?;

    require!(
        proposal.status == ProposalStatus::Active,
        ErrorCode::ProposalNotActive
    );
    require!(
        clock.unix_timestamp >= proposal.deadline,
        ErrorCode::VotingNotEnded
    );

    // Build args for reveal_results(tally_ctxt: Enc<Mxe, Tally>)
    let computation_args = ArgBuilder::new()
        .plaintext_u128(u128::from_le_bytes(ctx.accounts.proposal.tally_nonce))
        .account(ctx.accounts.proposal.key(), TALLY_OFFSET, TALLY_SIZE)
        .build();

    ctx.accounts.sign_pda_account.bump = ctx.bumps.sign_pda_account;

    queue_computation(
        ctx.accounts,
        computation_offset,
        computation_args,
        vec![RevealResultsCallback::callback_ix(
            computation_offset,
            &ctx.accounts.mxe_account,
            &[CallbackAccount {
                pubkey: ctx.accounts.proposal.key(),
                is_writable: true,
            }],
        )?],
        1,
        0,
    )?;

    Ok(())
}
