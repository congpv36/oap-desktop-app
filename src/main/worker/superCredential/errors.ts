export class RejectedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RejectedError'
  }
}
