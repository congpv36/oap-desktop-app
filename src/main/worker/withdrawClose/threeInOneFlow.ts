import { type DownlineLog, WITHDRAW_CLOSE_GAP, type WithdrawCloseItem } from '@shared/withdrawClose'

import type { AgentSession } from '../createAccount/threeInOne/auth'
import { checkStop, errorText, gap, type MasterReporter, wait } from './control'
import {
  type AccountRow,
  type AccountType,
  clearCredit,
  closeAccount,
  findMaster,
  listAgents,
  listMembers,
  openAccountList,
  ROLE_OF_TYPE
} from './threeInOne'

const TAG = '[WithdrawClose:3IN1BET]'

const clearRows = async (
  site: AgentSession,
  type: AccountType,
  rows: AccountRow[],
  { log, report }: MasterReporter
) => {
  const entries = rows.map<DownlineLog>((row) => ({
    account: row.username,
    role: ROLE_OF_TYPE[type],
    parent: row.parent,
    credit: row.credit,
    result: 'pending'
  }))
  log.accounts.push(...entries)
  report('processing')

  let failed = 0
  for (const [index, row] of rows.entries()) {
    checkStop()
    const entry = entries[index]
    if (row.credit === 0) {
      entry.result = 'zero'
      report('processing')
      continue
    }
    try {
      await clearCredit(site, row)
      entry.result = 'withdrawn'
      console.log(`${TAG} ${type} ${row.username}: credit ${row.credit} -> 0`)
    } catch (error) {
      failed++
      entry.result = 'failed'
      entry.message = errorText(error)
      console.log(`${TAG} ${entry.message}`)
    }
    report('processing')
    await gap()
  }
  return failed
}

export const processThreeInOneMaster = async (
  site: AgentSession,
  item: WithdrawCloseItem,
  reporter: MasterReporter
) => {
  const { log, report, skip } = reporter
  const name = item.master.trim()

  await openAccountList(site)
  const master = await findMaster(site, name)
  if (!master) {
    console.log(`${TAG} Master ${name} not found`)
    skip('not_found', `Master account ${name} not found`)
    return
  }

  if (master.closed && !item.closedByRun) {
    console.log(`${TAG} Master ${master.username} is already closed, skipped`)
    skip('already_closed')
    return
  }

  if (!master.closed) {
    checkStop()
    await closeAccount(site, master)
    console.log(`${TAG} Master ${master.username} closed`)
    await gap()
  }
  log.closed = true
  report('processing')

  let failed = 0

  checkStop()
  const members = await listMembers(site, master.username)
  failed += await clearRows(site, 'MEM', members, reporter)

  checkStop()
  await wait(WITHDRAW_CLOSE_GAP.read)
  const agents = await listAgents(site, master.username)
  failed += await clearRows(site, 'AG', agents, reporter)

  checkStop()
  await wait(WITHDRAW_CLOSE_GAP.read)
  const fresh = await findMaster(site, master.username)
  if (!fresh) throw new Error(`Master account ${master.username} is no longer found`)
  failed += await clearRows(site, 'MA', [fresh], reporter)

  if (failed) report('failed', `${failed} accounts could not be set to credit 0`)
  else report('success')
}
