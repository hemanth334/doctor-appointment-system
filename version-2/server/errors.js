/** An error whose message is safe and useful to show to the person using the app. */
export class UserError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new UserError(status, message); };
