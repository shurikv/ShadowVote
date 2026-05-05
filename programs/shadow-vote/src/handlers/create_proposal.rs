use anchor_lang::prelude::*;
use arcium_anchor::prelude::*;
use arcium_client::idl::arcium::types::CallbackAccount;

use crate::constants::*;
use crate::errors::ErrorCode;
use crate::handlers::callbacks::InitTallyCallback;
use crate::state::*;
use crate::{ArciumSignerAccount, ID, ID_CONST};

#[queue_computation_accounts("init_tally", payer)]
#[derive(Accounts)]
#[instruction(computation_offset: u64)]
pub struct CreateProposal<'info> {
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

    #[account(address = derive_comp_def_pda!(COMP_DEF_OFFSET_INIT_TALLY))]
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
        mut,
        seeds = [b"dao", dao_config.authority.as_ref()],
        bump = dao_config.bump,
    )]
    pub dao_config: Box<Account<'info, DaoConfig>>,

    #[account(
        init,
        payer = payer,
        space = 8 + Proposal::INIT_SPACE,
        seeds = [
            b"proposal",
            dao_config.key().as_ref(),
            &dao_config.proposal_count.to_le_bytes(),
        ],
        bump,
    )]
    pub proposal: Box<Account<'info, Proposal>>,
}

pub fn handler(
    ctx: Context<CreateProposal>,
    computation_offset: u64,
    title: String,
    description: String,
    options: Vec<String>,
    duration: i64,
) -> Result<()> {
    let clock = Clock::get()?;

    require!(options.len() >= 2, ErrorCode::TooFewOptions);
    require!(options.len() <= 10, ErrorCode::TooManyOptions);
    require!(
        duration >= ctx.accounts.dao_config.min_voting_period,
        ErrorCode::VotingPeriodTooShort
    );

    // Read values before mutable borrows
    let proposal_id = ctx.accounts.dao_config.proposal_count;
    let dao_key = ctx.accounts.dao_config.key();
    let payer_key = ctx.accounts.payer.key();
    let proposal_key = ctx.accounts.proposal.key();

    ctx.accounts.dao_config.proposal_count += 1;

    let proposal = &mut ctx.accounts.proposal;
    proposal.bump = ctx.bumps.proposal;
    proposal.encrypted_tally = [[0u8; 32]; 10];
    proposal.tally_nonce = [0u8; 16];
    proposal.dao = dao_key;
    proposal.creator = payer_key;
    proposal.proposal_id = proposal_id;
    proposal.num_options = options.len() as u8;
    proposal.deadline = clock.unix_timestamp + duration;
    proposal.results = [0u64; 10];
    proposal.total_votes = 0;
    proposal.status = ProposalStatus::Active;
    proposal.initialized = false;
    proposal.title = title;
    proposal.description = description;
    proposal.options = options;

    // Queue init_tally computation (no args — creates encrypted zeros)
    let computation_args = ArgBuilder::new().build();

    ctx.accounts.sign_pda_account.bump = ctx.bumps.sign_pda_account;

    queue_computation(
        ctx.accounts,
        computation_offset,
        computation_args,
        vec![InitTallyCallback::callback_ix(
            computation_offset,
            &ctx.accounts.mxe_account,
            &[CallbackAccount {
                pubkey: proposal_key,
                is_writable: true,
            }],
        )?],
        1,
        0,
    )?;

    Ok(())
}
