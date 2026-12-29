/**
 * The sync's only log line: an event name and a few counts or ids. Tab's own
 * ids (uuids) and Plaid's error codes only: never a token, an account number
 * or mask, a Plaid id, or a row's details (I2, I3). The I3 test reads every
 * line the sync tests log.
 */
export type LogFields = Record<string, string | number | boolean>;

export function log(event: string, fields: LogFields = {}) {
  console.info(JSON.stringify({ at: "plaid", event, ...fields }));
}
