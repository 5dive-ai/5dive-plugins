// plugins/teams/phone/assign.ts — let the firm's ACS resource take calls for
// one Teams resource account (DIVE-9956). Run by `phone connect` as root:
//   ACS_CONNECTION_STRING=… bun assign.ts <tenant id> <resource account object id>
// The key comes in the environment, never as an argument.
import { parseConnectionString, assignResourceAccount, isGuid } from './acs.ts'

const [tenant, oid] = process.argv.slice(2)
if (!isGuid(tenant) || !isGuid(oid)) { console.error('usage: assign.ts <tenant id> <resource account object id>'); process.exit(2) }
try {
  await assignResourceAccount(parseConnectionString(process.env.ACS_CONNECTION_STRING ?? ''), tenant, oid)
  console.log('assigned')
} catch (e) {
  console.error(String((e as Error).message ?? e))
  process.exit(1)
}
