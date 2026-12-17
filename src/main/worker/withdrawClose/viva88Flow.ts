import { type DownlineLog, WITHDRAW_CLOSE_GAP, type WithdrawCloseItem } from '@shared/withdrawClose'

import { checkStop, errorText, gap, type MasterReporter, wait } from './control'
import {
  closeAccount,
  type CreditRow,
  findMaster,
  listDownlines,
  ROLE_OF,
  type ViVaSession,
  withdrawCredit
} from './viva88'

export const processViva88Master = async (
  site: ViVaSession,
  upline: string,
  item: WithdrawCloseItem,
  { log, report, skip }: MasterReporter
) => {
  const master = await findMaster(site, item.master.trim())
  if (!master) {
    console.log(`[WithdrawClose] Master ${item.master} not found under ${upline}`)
    skip('not_found')
    return
  }

  if (master.closed && !item.closedByRun) {
    console.log(`[WithdrawClose] Master ${master.username} is already closed, skipped`)
    skip('already_closed')
    return
  }

  if (!master.closed) {
    checkStop()
    await closeAccount(site, master)
    await gap()
  }
  log.closed = true
  report('processing')

  const tree: { row: CreditRow; parent: string }[] = []
  const agents = await listDownlines(site, master)
  for (const agent of agents) {
    checkStop()
    await wait(WITHDRAW_CLOSE_GAP.read)
    const members = await listDownlines(site, agent)
    members.forEach((member) => tree.push({ row: member, parent: agent.username }))
    tree.push({ row: agent, parent: master.username })
  }
  tree.push({ row: master, parent: upline })

  log.accounts = tree.map<DownlineLog>(({ row, parent }) => ({
    account: row.username,
    role: ROLE_OF[row.roleId] ?? 'member',
    parent,
    credit: row.credit,
    result: 'pending'
  }))
  report('processing')

  let failed = 0
  for (const [index, { row }] of tree.entries()) {
    checkStop()
    const entry = log.accounts[index]
    try {
      const withdrawn = row.credit === 0 ? 0 : await withdrawCredit(site, row)
      entry.credit = withdrawn || entry.credit
      entry.result = withdrawn ? 'withdrawn' : 'zero'
      if (withdrawn) await gap()
    } catch (error) {
      failed++
      entry.result = 'failed'
      entry.message = errorText(error)
    }
    report('processing')
  }

  if (failed) report('failed', `${failed} accounts could not be withdrawn`)
  else report('success')
}
